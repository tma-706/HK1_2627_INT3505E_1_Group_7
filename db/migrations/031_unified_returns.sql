-- Run with API writers stopped. A chat timestamp may be the last message, not
-- the first vote. Give an outstanding legacy vote a full confirmation window.
LOCK TABLE public.posts, public.claim_conversations, public.post_interactions, public.post_returns
    IN SHARE ROW EXCLUSIVE MODE;
WITH pending AS (
    INSERT INTO public.post_returns
        (request_id, post_id, interaction_kind, interaction_id, initiator_id, counterpart_id, started_at, status)
    SELECT gen_random_uuid()::text, p.post_id, i.interaction_kind, i.interaction_id, c.handover_first_agreed_by,
        CASE WHEN c.handover_first_agreed_by = p.author_account_id THEN i.sender_account_id ELSE p.author_account_id END,
        statement_timestamp(), 'pending'
    FROM public.claim_conversations c
    JOIN public.posts p USING (post_id)
    JOIN public.post_interactions i ON i.post_id = c.post_id
        AND i.interaction_kind = CASE WHEN c.claim_id IS NOT NULL THEN 'claim' ELSE 'response' END
        AND i.interaction_id = COALESCE(c.claim_id, c.response_id)
    WHERE c.match_cancelled_at IS NULL AND c.handover_completed_at IS NULL
        AND c.handover_first_agreed_by IN (p.author_account_id, i.sender_account_id)
        AND p.status = 'open' AND i.status IN ('approved','accepted')
    RETURNING post_id, started_at
)
UPDATE public.posts p SET status = 'pendingReturnConfirmation', lifecycle_changed_at = r.started_at
FROM pending r WHERE p.post_id = r.post_id;

-- Fail the transaction on inconsistent historical data instead of silently
-- exposing an impossible state to the new API.
DO $$
BEGIN
    IF EXISTS (
        SELECT FROM public.posts p
        LEFT JOIN public.post_returns r ON p.post_id = r.post_id AND r.status = 'pending'
        WHERE (p.status = 'pendingReturnConfirmation') <> (r.request_id IS NOT NULL)
    ) OR EXISTS (
        SELECT FROM public.claim_conversations c JOIN public.posts p USING (post_id)
        WHERE p.status='open' AND c.handover_first_agreed_by IS NOT NULL
          AND c.match_cancelled_at IS NULL AND c.handover_completed_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Resolve inconsistent pending handovers before upgrading';
    END IF;
END;
$$;

-- Keep historical columns for previously completed chats and audit only.
REVOKE UPDATE (handover_first_agreed_by, handover_completed_at) ON public.claim_conversations FROM core_identity;

CREATE UNIQUE INDEX one_confirmed_post_return ON public.post_returns(post_id) WHERE status = 'confirmed';
CREATE INDEX return_reminder_due_idx ON public.post_returns(started_at, request_id) WHERE status = 'pending';

-- Both writes are in one transaction. Validate their final state, including
-- the match cancellation path, instead of requiring a specific write order.
CREATE FUNCTION public.check_pending_return() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    target text := COALESCE(NEW.post_id, OLD.post_id);
BEGIN
    IF EXISTS (
        SELECT FROM public.posts p WHERE p.post_id = target
        AND (p.status = 'pendingReturnConfirmation') IS DISTINCT FROM
            EXISTS (SELECT FROM public.post_returns r WHERE r.post_id = target AND r.status = 'pending')
    ) THEN
        RAISE EXCEPTION 'Return request and post status disagree' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.check_pending_return() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_pending_on_insert AFTER INSERT ON public.posts
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.status = 'pendingReturnConfirmation')
    EXECUTE FUNCTION public.check_pending_return();
CREATE CONSTRAINT TRIGGER check_return_on_post AFTER UPDATE OF status ON public.posts
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION public.check_pending_return();
CREATE CONSTRAINT TRIGGER check_return_on_request AFTER INSERT OR DELETE OR UPDATE OF status ON public.post_returns
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_pending_return();

CREATE OR REPLACE FUNCTION public.deliver_return_reminders() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
    INSERT INTO public.return_reminders (request_id, post_id, recipient_id, hours, created_at)
    SELECT r.request_id, r.post_id, r.counterpart_id, m.hours, statement_timestamp()
    FROM public.post_returns r CROSS JOIN (VALUES (24), (48)) AS m(hours)
    WHERE r.status = 'pending'
      AND r.started_at > statement_timestamp() - interval '72 hours'
      AND r.started_at <= statement_timestamp() - m.hours * interval '1 hour'
      AND NOT EXISTS (SELECT FROM public.return_reminders sent
                      WHERE sent.request_id = r.request_id AND sent.hours = m.hours)
    ORDER BY r.started_at, r.request_id, m.hours LIMIT 50
    FOR SHARE OF r SKIP LOCKED
    ON CONFLICT (request_id, hours) DO NOTHING;
$$;
-- Allow a web-only deployment to catch up without an email worker.
GRANT EXECUTE ON FUNCTION public.deliver_return_reminders() TO core_identity;
