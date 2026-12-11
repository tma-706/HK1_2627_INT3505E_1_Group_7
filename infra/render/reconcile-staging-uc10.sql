-- Run on the verified legacy staging database only. Before BEGIN, set the
-- session parameters lost_found.uc10_snapshot_md5 and
-- lost_found.uc10_reminder_md5 to the reviewed read-only fingerprints.
-- A missing or stale fingerprint aborts.
BEGIN;
SELECT pg_advisory_xact_lock(141501);
LOCK TABLE public.posts, public.post_returns, public.post_interactions,
    public.return_reminders, public.return_activity, public.return_dispute_reports,
    public.post_interaction_events IN SHARE ROW EXCLUSIVE MODE;

DO $guard$
DECLARE actual text;
DECLARE expected text := current_setting('lost_found.uc10_snapshot_md5', true);
DECLARE expected_function text := current_setting('lost_found.uc10_reminder_md5', true);
BEGIN
    IF EXISTS (
        SELECT required.version FROM (VALUES ('020'), ('021'), ('022'), ('023'),
            ('021_claim_notifications_staging')) required(version)
        WHERE NOT EXISTS (SELECT FROM public.schema_migrations m WHERE m.version = required.version)
    ) OR to_regprocedure('public.finish_post_return(text,text,timestamp with time zone,uuid)') IS NULL
      OR to_regclass('public.claim_notifications') IS NULL
      OR to_regclass('public.return_activity') IS NULL THEN
        RAISE EXCEPTION 'Unexpected legacy staging schema or migration history';
    END IF;
    IF EXISTS (SELECT FROM public.schema_migrations WHERE version = 'uc10_staging_reconcile_0_3') THEN
        RAISE EXCEPTION 'UC10 reconciliation is already recorded; inspect before proceeding';
    END IF;
    IF EXISTS (SELECT FROM public.post_returns WHERE status IN ('expired', 'legacyUnresolved')) THEN
        RAISE EXCEPTION 'Legacy terminal states require individual review';
    END IF;
    IF expected_function IS NULL OR expected_function !~ '^[0-9a-f]{32}$' OR
       md5(pg_get_functiondef('public.deliver_return_reminders()'::regprocedure)) <> expected_function THEN
        RAISE EXCEPTION 'Approved reminder function fingerprint is missing or has changed';
    END IF;
    IF (SELECT count(*) FROM public.post_returns WHERE status = 'pending') <> 2 OR
       (SELECT count(*) FROM public.post_returns r
        JOIN public.posts p USING (post_id)
        JOIN public.post_interactions i USING (interaction_kind, interaction_id, post_id)
        WHERE r.status = 'pending' AND p.status = 'open'
          AND r.initiator_confirmed_at IS NULL AND r.counterpart_confirmed_at IS NULL
          AND r.initiator_consent IS NULL AND r.counterpart_consent IS NULL
          AND p.author_account_id IS NOT NULL AND i.sender_account_id IS NOT NULL
          AND ((r.initiator_id = p.author_account_id AND r.counterpart_id = i.sender_account_id)
            OR (r.counterpart_id = p.author_account_id AND r.initiator_id = i.sender_account_id))
          AND i.status IN ('approved', 'accepted')) <> 2 OR
       EXISTS (SELECT FROM public.post_interactions WHERE held_by_return IS NOT NULL) THEN
        RAISE EXCEPTION 'Pending returns differ from the approved staging preflight';
    END IF;
    IF EXISTS (SELECT FROM public.return_reminders m JOIN public.post_returns r USING (request_id)
               WHERE r.status = 'pending') OR
       EXISTS (SELECT FROM public.return_activity a JOIN public.post_returns r ON a.dedupe_key = r.request_id
               WHERE r.status = 'pending' AND a.event IN ('returnReminder24', 'returnReminder12')) THEN
        RAISE EXCEPTION 'Existing reminder history for a pending request requires review';
    END IF;
    SELECT md5(coalesce(jsonb_agg(jsonb_build_array(
        r.request_id, r.post_id, r.interaction_kind, r.interaction_id,
        r.initiator_id, r.counterpart_id, extract(epoch FROM r.started_at),
        r.status, r.initiator_consent, r.counterpart_consent,
        r.initiator_confirmed_at, r.counterpart_confirmed_at,
        p.status, extract(epoch FROM p.lifecycle_changed_at), p.author_account_id,
        i.status, i.sender_account_id,
        coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.notification_id)
                  FROM public.return_activity a WHERE a.dedupe_key = r.request_id), '[]'::jsonb),
        coalesce((SELECT jsonb_agg(to_jsonb(d) ORDER BY d.report_id)
                  FROM public.return_dispute_reports d WHERE d.request_id = r.request_id), '[]'::jsonb),
        coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.notification_id)
                  FROM public.return_reminders m WHERE m.request_id = r.request_id), '[]'::jsonb),
        coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.event_id)
                  FROM public.post_interaction_events e
                  WHERE (e.interaction_kind, e.interaction_id, e.post_id) =
                        (r.interaction_kind, r.interaction_id, r.post_id)), '[]'::jsonb)
    ) ORDER BY r.request_id)::text, '[]')) INTO actual
    FROM public.post_returns r JOIN public.posts p USING (post_id)
    JOIN public.post_interactions i USING (interaction_kind, interaction_id, post_id)
    WHERE r.status = 'pending';
    IF expected IS NULL OR expected !~ '^[0-9a-f]{32}$' OR actual <> expected THEN
        RAISE EXCEPTION 'Approved UC10 snapshot is missing or has changed';
    END IF;
END
$guard$;

-- A local/off-database backup and tested recovery are also required before use.
-- This restricted in-database record captures the exact before image and SQL.
CREATE TABLE public.uc10_staging_reconcile_backup (
    backup_id text PRIMARY KEY,
    captured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    posts jsonb NOT NULL,
    returns jsonb NOT NULL,
    reminder_function text NOT NULL
);
REVOKE ALL ON public.uc10_staging_reconcile_backup
    FROM PUBLIC, anon, authenticated, service_role, core_identity, identity_worker;
INSERT INTO public.uc10_staging_reconcile_backup (backup_id, posts, returns, reminder_function)
SELECT 'uc10_staging_reconcile_0_3',
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.post_id) FROM public.posts p
        JOIN public.post_returns r USING (post_id) WHERE r.status = 'pending'),
    (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.request_id) FROM public.post_returns r WHERE r.status = 'pending'),
    pg_get_functiondef('public.deliver_return_reminders()'::regprocedure);

UPDATE public.posts p SET status = 'pendingReturnConfirmation', lifecycle_changed_at = r.started_at
FROM public.post_returns r WHERE r.post_id = p.post_id AND r.status = 'pending';

CREATE OR REPLACE FUNCTION public.deliver_return_reminders() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
    INSERT INTO public.return_reminders (request_id, post_id, recipient_id, hours, created_at)
    SELECT r.request_id, r.post_id, r.counterpart_id, m.hours, clock_timestamp()
    FROM public.post_returns r CROSS JOIN (VALUES (24), (48)) AS m(hours)
    WHERE r.started_at + m.hours * interval '1 hour' <= clock_timestamp()
      AND (r.finished_at IS NULL OR r.finished_at > r.started_at + m.hours * interval '1 hour')
      AND NOT EXISTS (
        SELECT FROM public.return_reminders sent WHERE sent.request_id = r.request_id AND sent.hours = m.hours)
    ORDER BY r.started_at + m.hours * interval '1 hour', r.request_id LIMIT 50
    FOR SHARE OF r SKIP LOCKED
    ON CONFLICT (request_id, hours) DO NOTHING;
$$;

INSERT INTO public.schema_migrations VALUES ('uc10_staging_reconcile_0_3');
COMMIT;
