ALTER TABLE public.post_returns
    DROP CONSTRAINT post_returns_status_check,
    ADD CHECK (status IN ('pending', 'confirmed', 'cancelled', 'expired', 'legacyUnresolved')),
    ADD COLUMN initiator_confirmed_at timestamptz(3),
    ADD COLUMN counterpart_confirmed_at timestamptz(3),
    ADD COLUMN cancelled_by uuid REFERENCES public.identity_accounts,
    ADD COLUMN deadline_at timestamptz(3)
        GENERATED ALWAYS AS (((started_at AT TIME ZONE 'UTC') + interval '168 hours') AT TIME ZONE 'UTC') STORED;
CREATE INDEX post_returns_due_idx ON public.post_returns (deadline_at) WHERE status = 'pending';
CREATE INDEX post_returns_interaction_idx ON public.post_returns (interaction_kind, interaction_id, post_id);
ALTER TABLE public.post_interactions
    ADD COLUMN held_by_return text COLLATE "C" REFERENCES public.post_returns,
    ADD COLUMN end_reason text CHECK (end_reason IN ('returned', 'cancelled', 'expired', 'closed', 'legacyUnresolved')),
    ADD CHECK (held_by_return IS NULL OR status = 'pending');
GRANT SELECT (post_type, held_by_return, end_reason), UPDATE (held_by_return, end_reason) ON public.post_interactions TO core_identity;
GRANT UPDATE (initiator_confirmed_at, counterpart_confirmed_at) ON public.post_returns TO core_identity;

-- The decision writes the review event and creates the chat atomically. Chat.updated_at
-- can advance with messages and cannot serve as the selection timestamp.
CREATE TEMP TABLE uc10_selection ON COMMIT DROP AS
SELECT i.post_id, i.interaction_kind, i.interaction_id, i.sender_account_id, p.author_account_id,
       min(e.occurred_at) AS selected_at
FROM public.post_interactions i
JOIN public.posts p USING (post_id)
JOIN public.claim_conversations c ON c.post_id = i.post_id
    AND (c.claim_id = i.interaction_id AND i.interaction_kind = 'claim'
         OR c.response_id = i.interaction_id AND i.interaction_kind = 'response')
JOIN public.post_interaction_events e ON (e.interaction_kind, e.interaction_id, e.post_id) =
    (i.interaction_kind, i.interaction_id, i.post_id)
WHERE i.status IN ('approved', 'accepted')
  AND e.event_type = CASE i.interaction_kind WHEN 'claim' THEN 'claimReviewed' ELSE 'responseReviewed' END
GROUP BY i.post_id, i.interaction_kind, i.interaction_id, i.sender_account_id, p.author_account_id;

UPDATE public.post_returns SET initiator_confirmed_at = started_at, counterpart_confirmed_at = finished_at
WHERE status = 'confirmed';

UPDATE public.post_returns r SET started_at = s.selected_at,
    initiator_confirmed_at = r.started_at
FROM uc10_selection s
WHERE r.status = 'pending'
  AND (r.interaction_kind, r.interaction_id, r.post_id) = (s.interaction_kind, s.interaction_id, s.post_id)
  AND r.started_at >= s.selected_at AND r.started_at < s.selected_at + interval '168 hours';

UPDATE public.post_returns r SET status = 'legacyUnresolved', finished_at = clock_timestamp()
WHERE r.status = 'pending' AND r.initiator_confirmed_at IS NULL;

INSERT INTO public.post_returns
    (request_id, post_id, interaction_kind, interaction_id, initiator_id, counterpart_id, started_at, status)
SELECT gen_random_uuid()::text, s.post_id, s.interaction_kind, s.interaction_id,
    s.author_account_id, s.sender_account_id, s.selected_at, 'pending'
FROM uc10_selection s JOIN public.posts p USING (post_id)
WHERE p.status = 'open' AND s.author_account_id IS DISTINCT FROM s.sender_account_id AND s.author_account_id IS NOT NULL
  AND NOT EXISTS (SELECT FROM public.post_returns r WHERE
      (r.interaction_kind, r.interaction_id, r.post_id) = (s.interaction_kind, s.interaction_id, s.post_id));

-- Keep historical return records and chats. Release orphaned accepted rows without
-- guessing a selection time or reviving requests superseded under the old rules.
UPDATE public.post_interactions i SET status = 'superseded', end_reason = COALESCE((
    SELECT CASE r.status WHEN 'cancelled' THEN 'cancelled' WHEN 'confirmed' THEN 'returned'
             ELSE 'legacyUnresolved' END
    FROM public.post_returns r WHERE (r.interaction_kind, r.interaction_id, r.post_id) =
        (i.interaction_kind, i.interaction_id, i.post_id)
    ORDER BY r.started_at DESC, r.request_id DESC LIMIT 1), 'legacyUnresolved')
FROM public.posts p
WHERE i.post_id = p.post_id AND p.status IN ('open', 'pendingReturnConfirmation')
  AND i.status IN ('approved', 'accepted')
  AND NOT EXISTS (SELECT FROM public.post_returns r WHERE r.status = 'pending' AND
    (r.interaction_kind, r.interaction_id, r.post_id) = (i.interaction_kind, i.interaction_id, i.post_id));

UPDATE public.posts SET status = 'open' WHERE status = 'pendingReturnConfirmation';
UPDATE public.post_interactions i SET held_by_return = r.request_id
FROM public.post_returns r WHERE r.status = 'pending' AND i.post_id = r.post_id AND i.status = 'pending';

CREATE TABLE public.return_activity (
    notification_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event text NOT NULL,
    post_id text COLLATE "C" NOT NULL REFERENCES public.posts,
    resource_id text COLLATE "C" NOT NULL,
    target text NOT NULL CHECK (target IN ('conversation', 'claim', 'finderResponse')),
    recipient_id uuid NOT NULL REFERENCES public.identity_accounts,
    created_at timestamptz(3) NOT NULL,
    dedupe_key text NOT NULL,
    UNIQUE (dedupe_key, event, target, resource_id, recipient_id)
);
CREATE INDEX return_activity_recipient_idx ON public.return_activity
    (recipient_id, created_at DESC, notification_id DESC);
GRANT SELECT, INSERT ON public.return_activity TO core_identity;

-- Transition the selected interaction and its held siblings in the same transaction.
-- Core and Worker both acquire the post lock before invoking this function.
CREATE FUNCTION public.finish_post_return(p_request text, p_status text, p_at timestamptz, p_actor uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE r public.post_returns;
BEGIN
    UPDATE public.post_returns SET status = p_status, finished_at = p_at, cancelled_by =
        CASE WHEN p_status = 'cancelled' THEN p_actor END
    WHERE request_id = p_request AND status = 'pending' RETURNING * INTO r;
    IF NOT FOUND THEN RETURN; END IF;

    IF p_status = 'confirmed' THEN
        UPDATE public.posts SET status = 'returned', lifecycle_changed_at = p_at WHERE post_id = r.post_id;
    END IF;

    WITH changed AS (
        UPDATE public.post_interactions i
        SET status = CASE
                WHEN i.held_by_return IS NOT NULL AND p_status = 'cancelled' THEN 'pending'
                WHEN i.held_by_return IS NULL AND p_status = 'confirmed' THEN i.status
                ELSE 'superseded' END,
            end_reason = CASE
                WHEN i.held_by_return IS NOT NULL AND p_status = 'cancelled' THEN NULL
                WHEN p_status = 'confirmed' THEN 'returned' ELSE p_status END,
            held_by_return = NULL
        WHERE i.held_by_return = p_request OR
              (i.interaction_kind, i.interaction_id, i.post_id) = (r.interaction_kind, r.interaction_id, r.post_id)
        RETURNING i.*
    ), history AS (
        INSERT INTO public.post_interaction_events
        SELECT gen_random_uuid()::text, interaction_kind, interaction_id, post_id, 'returnUpdated', p_at FROM changed
    )
    INSERT INTO public.return_activity (event, post_id, resource_id, target, recipient_id, created_at, dedupe_key)
    SELECT CASE p_status WHEN 'confirmed' THEN 'itemReturned' WHEN 'cancelled' THEN 'itemReviewResumed'
             ELSE 'itemReturnExpired' END,
        post_id, interaction_id, CASE interaction_kind WHEN 'claim' THEN 'claim' ELSE 'finderResponse' END,
        sender_account_id, p_at, p_request
    FROM changed WHERE interaction_id <> r.interaction_id;

    INSERT INTO public.return_activity (event, post_id, resource_id, target, recipient_id, created_at, dedupe_key)
    SELECT CASE p_status WHEN 'confirmed' THEN 'returnCompleted' WHEN 'expired' THEN 'returnExpired'
               ELSE CASE WHEN (c.claim_id IS NOT NULL) = (p_actor = p.author_account_id)
                         THEN 'returnCancelledByFinder' ELSE 'returnCancelledByOwner' END END,
           r.post_id, c.conversation_id, 'conversation', member.id, p_at, p_request
    FROM public.claim_conversations c JOIN public.posts p USING (post_id)
    CROSS JOIN (VALUES (r.initiator_id), (r.counterpart_id)) member(id)
    WHERE c.post_id = r.post_id
      AND ((r.interaction_kind = 'claim' AND c.claim_id = r.interaction_id)
        OR (r.interaction_kind = 'response' AND c.response_id = r.interaction_id))
      AND member.id IS DISTINCT FROM p_actor;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_post_return(text, text, timestamptz, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.finish_post_return(text, text, timestamptz, uuid) TO core_identity;
GRANT UPDATE (cancelled_by) ON public.post_returns TO core_identity;

-- Keep previously delivered reminders in the inbox, but never schedule them again.
CREATE OR REPLACE FUNCTION public.deliver_return_reminders() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE r public.post_returns;
DECLARE locked_post text;
DECLARE at_time timestamptz;
DECLARE hours_left integer;
BEGIN
    FOR locked_post IN
        SELECT p.post_id FROM public.posts p JOIN public.post_returns pending USING (post_id)
        WHERE pending.status = 'pending' AND pending.deadline_at <= statement_timestamp() + interval '24 hours'
          AND (pending.deadline_at <= statement_timestamp() OR EXISTS (
            SELECT FROM (VALUES (pending.initiator_id, pending.initiator_confirmed_at),
                                (pending.counterpart_id, pending.counterpart_confirmed_at)) member(id, confirmed)
            WHERE member.confirmed IS NULL AND NOT EXISTS (
                SELECT FROM public.return_activity a WHERE a.dedupe_key = pending.request_id
                  AND a.event = CASE WHEN pending.deadline_at <= statement_timestamp() + interval '12 hours'
                                  THEN 'returnReminder12' ELSE 'returnReminder24' END
                  AND a.recipient_id = member.id)))
        ORDER BY pending.deadline_at, p.post_id LIMIT 50 FOR UPDATE OF p SKIP LOCKED
    LOOP
        SELECT * INTO r FROM public.post_returns WHERE post_id = locked_post AND status = 'pending';
        IF NOT FOUND THEN CONTINUE; END IF;
        at_time := date_trunc('milliseconds', clock_timestamp());
        IF at_time >= r.deadline_at THEN
            PERFORM public.finish_post_return(r.request_id, 'expired', r.deadline_at, NULL);
        ELSIF at_time >= r.deadline_at - interval '24 hours' THEN
            hours_left := CASE WHEN at_time >= r.deadline_at - interval '12 hours' THEN 12 ELSE 24 END;
            INSERT INTO public.return_activity (event, post_id, resource_id, target, recipient_id, created_at, dedupe_key)
            SELECT 'returnReminder' || hours_left, r.post_id, c.conversation_id, 'conversation',
                member.id, at_time, r.request_id
            FROM public.claim_conversations c
            CROSS JOIN (VALUES (r.initiator_id, r.initiator_confirmed_at),
                               (r.counterpart_id, r.counterpart_confirmed_at)) member(id, confirmed)
            WHERE c.post_id = r.post_id AND member.confirmed IS NULL
              AND ((r.interaction_kind = 'claim' AND c.claim_id = r.interaction_id)
                OR (r.interaction_kind = 'response' AND c.response_id = r.interaction_id))
            ON CONFLICT DO NOTHING;
        END IF;
    END LOOP;
END;
$$;

-- Keep the delivery lease/retry machinery shared with the existing Expo outbox.
ALTER TABLE public.push_events DROP CONSTRAINT push_events_event_type_check;
ALTER TABLE public.push_events ADD CONSTRAINT push_events_event_type_check CHECK (event_type IN (
    'developmentTest', 'newClaim', 'claimApproved', 'claimDecision', 'newFinderResponse',
    'finderResponseAccepted', 'finderResponseDecision', 'newMessage', 'returnReminder', 'returnActivity'
));
CREATE FUNCTION public.queue_return_activity_push() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    INSERT INTO public.push_events (event_id, recipient_id, event_type)
    VALUES (NEW.notification_id, NEW.recipient_id, 'returnActivity') ON CONFLICT DO NOTHING;
    RETURN NEW;
END;
$$;
CREATE TRIGGER queue_return_activity_push AFTER INSERT ON public.return_activity
FOR EACH ROW EXECUTE FUNCTION public.queue_return_activity_push();

CREATE FUNCTION public.return_push_target(p_id uuid, p_recipient uuid)
RETURNS TABLE(event text, target text, "postId" text, "resourceId" text, "recipientRole" text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT a.event, a.target, a.post_id, a.resource_id,
        CASE WHEN a.target = 'conversation' AND r.request_id IS NOT NULL THEN
            CASE WHEN (r.interaction_kind = 'claim') = (a.recipient_id = p.author_account_id)
                 THEN 'finder' ELSE 'owner' END
        END
    FROM public.return_activity a JOIN public.posts p ON p.post_id = a.post_id
    LEFT JOIN public.post_returns r ON r.request_id = a.dedupe_key
    WHERE a.notification_id = p_id AND a.recipient_id = p_recipient
      AND (a.event NOT IN ('returnInvitation', 'returnReminder24', 'returnReminder12')
        OR (r.status = 'pending' AND r.deadline_at > clock_timestamp()
          AND CASE WHEN r.initiator_id = p_recipient
                   THEN r.initiator_confirmed_at IS NULL ELSE r.counterpart_confirmed_at IS NULL END
          AND (a.event <> 'returnReminder24' OR r.deadline_at > clock_timestamp() + interval '12 hours')));
$$;
REVOKE ALL ON FUNCTION public.return_push_target(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.return_push_target(uuid, uuid) TO identity_worker;
