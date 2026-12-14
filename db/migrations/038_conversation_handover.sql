ALTER TABLE public.claim_conversations ADD COLUMN ownership_confirmed_at timestamptz(3);
GRANT SELECT (ownership_confirmed_at), UPDATE (ownership_confirmed_at)
    ON public.claim_conversations TO core_identity;

-- A chat agreement reserves this sender's place, not the Found post.
DROP INDEX public.post_interactions_accepted_idx;
CREATE UNIQUE INDEX post_interactions_accepted_sender_idx
    ON public.post_interactions (post_id, sender_account_id) WHERE status IN ('approved', 'accepted');

CREATE OR REPLACE FUNCTION public.notify_match_suggestion(lost_id text, found_id text) RETURNS void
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
            AND i.interaction_kind = 'claim' AND i.sender_account_id = recipient
            AND i.status IN ('pending', 'approved', 'rejected'))
    ON CONFLICT (post_id, suggested_found_post_id) WHERE suggested_found_post_id IS NOT NULL DO NOTHING;
END;
$$;
