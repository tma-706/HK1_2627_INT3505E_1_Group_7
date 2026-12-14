-- A NULL override uses the original loss time, including for existing posts.
ALTER TABLE public.posts ADD COLUMN lost_renewed_until timestamptz(3)
    CHECK (lost_renewed_until IS NULL OR type = 'lost');
GRANT SELECT (lost_renewed_until), UPDATE (lost_renewed_until) ON public.posts TO core_identity;

-- Cursor for the semantic Found job's scan of open Lost posts.
ALTER TABLE public.post_match_outbox ADD COLUMN after_lost_id text COLLATE "C";
GRANT SELECT, UPDATE (delivery_status, lease_id, lease_until, next_attempt_at, attempts, after_lost_id)
    ON public.post_match_outbox TO core_identity;
CREATE INDEX posts_open_lost_matching_idx ON public.posts (post_id)
    WHERE type = 'lost' AND status = 'open' AND visibility = 'visible';

ALTER TABLE public.notifications
    ADD COLUMN suggested_found_post_id text COLLATE "C" REFERENCES public.posts(post_id),
    DROP CONSTRAINT notifications_check,
    ADD CONSTRAINT notification_event_payload CHECK (
        (event IN ('newClaim','claimDecision') AND claim_id IS NOT NULL AND request_id IS NULL
            AND hours IS NULL AND suggested_found_post_id IS NULL)
        OR (event = 'returnReminder' AND claim_id IS NULL AND request_id IS NOT NULL
            AND hours IS NOT NULL AND hours IN (24,48) AND suggested_found_post_id IS NULL)
        OR (event = 'matchSuggestion' AND claim_id IS NULL AND request_id IS NULL
            AND hours IS NULL AND suggested_found_post_id IS NOT NULL)
    );
CREATE UNIQUE INDEX notification_match_once ON public.notifications(post_id, suggested_found_post_id)
    WHERE suggested_found_post_id IS NOT NULL;

-- Serialize the last eligibility check with edits, approval and dismissal.
-- Derive the recipient from the Lost post and never trust caller-supplied account IDs.
CREATE FUNCTION public.notify_match_suggestion(lost_id text, found_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    recipient uuid;
BEGIN
    SELECT l.author_account_id INTO recipient FROM public.posts l WHERE l.post_id = lost_id AND l.type = 'lost';
    IF recipient IS NULL OR EXISTS (SELECT FROM public.notifications n
        WHERE n.post_id = lost_id AND n.suggested_found_post_id = found_id) THEN
        RETURN;
    END IF;

    -- Session writes lock the account before the post. Retry instead of waiting
    -- for that lock while a multi-pair notification transaction holds posts.
    PERFORM FROM public.identity_accounts a WHERE a.account_id = recipient FOR KEY SHARE NOWAIT;
    PERFORM p.post_id FROM public.posts p WHERE p.post_id IN (lost_id, found_id)
    ORDER BY p.post_id FOR SHARE;

    INSERT INTO public.notifications
        (notification_id, event, recipient_account_id, created_at, post_id, suggested_found_post_id)
    SELECT gen_random_uuid()::text, 'matchSuggestion', l.author_account_id, statement_timestamp(), l.post_id, f.post_id
    FROM public.posts l CROSS JOIN public.posts f
    WHERE l.post_id = lost_id AND f.post_id = found_id
        AND l.type = 'lost' AND l.status = 'open' AND l.visibility = 'visible'
        AND COALESCE(l.lost_renewed_until, l.occurred_at + interval '336 hours') > clock_timestamp()
        AND f.type = 'found' AND f.status = 'open' AND f.visibility = 'visible'
        AND l.author_account_id = recipient AND recipient IS DISTINCT FROM f.author_account_id
        AND NOT EXISTS (SELECT FROM public.dismissed_found_posts d
            WHERE d.account_id = l.author_account_id AND d.found_post_id = f.post_id)
        AND NOT EXISTS (SELECT FROM public.post_interactions i WHERE i.post_id = f.post_id
            AND (i.status IN ('approved', 'accepted') OR (i.interaction_kind = 'claim'
                AND i.sender_account_id = l.author_account_id AND i.status IN ('pending', 'rejected'))))
    ON CONFLICT (post_id, suggested_found_post_id) WHERE suggested_found_post_id IS NOT NULL DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_match_suggestion(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notify_match_suggestion(text, text) TO core_identity, identity_worker;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'core_image_worker') THEN
        GRANT EXECUTE ON FUNCTION public.notify_match_suggestion(text, text) TO core_image_worker;
    END IF;
END;
$$;
