-- Apply inside the migration transaction, with the legacy push worker retired.
-- Clean installs never had the UC10 staging extension. Reject partial installs.
DO $migration$
DECLARE
    tables_found integer;
    columns_found integer;
BEGIN
    SELECT count(*) INTO tables_found FROM pg_catalog.pg_tables
    WHERE schemaname='public' AND tablename IN
      ('push_devices','push_events','push_deliveries','return_activity','uc10_staging_reconcile_backup');
    SELECT count(*) INTO columns_found FROM pg_catalog.pg_attribute
    WHERE NOT attisdropped AND (
        (attrelid='public.post_interactions'::regclass AND attname IN ('held_by_return','end_reason'))
        OR (attrelid='public.post_returns'::regclass AND attname IN
            ('initiator_confirmed_at','counterpart_confirmed_at','cancelled_by','deadline_at')));
    IF tables_found=0 AND columns_found=0 THEN RETURN; END IF;
    IF tables_found<>5 OR columns_found<>6 THEN
        RAISE EXCEPTION '035: incomplete legacy staging extension';
    END IF;

    LOCK TABLE public.post_interactions, public.post_returns, public.push_devices,
        public.push_events, public.push_deliveries, public.return_activity,
        public.uc10_staging_reconcile_backup IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (SELECT FROM public.push_devices)
       OR EXISTS (SELECT FROM public.push_events WHERE expanded_at IS NULL)
       OR EXISTS (SELECT FROM public.push_deliveries WHERE state <> 'delivered')
       OR EXISTS (SELECT FROM public.post_interactions WHERE held_by_return IS NOT NULL)
    THEN RAISE EXCEPTION '035: active push or held interaction'; END IF;

    -- Snapshot all rows, including NULLs and the generated legacy 168-hour deadline.
    -- No FK to active rows: deleting live requests must not invalidate this snapshot.
    CREATE TABLE lf_archive.uc10_interactions AS
        SELECT interaction_kind, interaction_id, held_by_return, end_reason
        FROM public.post_interactions;
    ALTER TABLE lf_archive.uc10_interactions ADD PRIMARY KEY (interaction_kind,interaction_id);
    CREATE TABLE lf_archive.uc10_returns AS
        SELECT request_id, initiator_confirmed_at, counterpart_confirmed_at, cancelled_by, deadline_at
        FROM public.post_returns;
    ALTER TABLE lf_archive.uc10_returns ADD PRIMARY KEY (request_id);
    IF EXISTS (SELECT interaction_kind,interaction_id,held_by_return,end_reason
               FROM public.post_interactions EXCEPT ALL SELECT * FROM lf_archive.uc10_interactions)
       OR EXISTS (SELECT request_id,initiator_confirmed_at,counterpart_confirmed_at,cancelled_by,deadline_at
                  FROM public.post_returns EXCEPT ALL SELECT * FROM lf_archive.uc10_returns)
    THEN RAISE EXCEPTION '035: UC10 snapshot mismatch'; END IF;

    -- The old routines contain hard-coded public.* references. Retire them together.
    -- Keep check_pending_return and deliver_return_reminders used by the current API.
    DROP TRIGGER queue_return_activity_push ON public.return_activity;
    DROP FUNCTION public.queue_return_activity_push();
    DROP FUNCTION public.return_push_target(uuid,uuid);
    DROP FUNCTION public.finish_post_return(text,text,timestamptz,uuid);

    ALTER TABLE public.push_devices SET SCHEMA lf_archive;
    ALTER TABLE public.push_events SET SCHEMA lf_archive;
    ALTER TABLE public.push_deliveries SET SCHEMA lf_archive;
    ALTER TABLE public.return_activity SET SCHEMA lf_archive;
    ALTER TABLE public.uc10_staging_reconcile_backup SET SCHEMA lf_archive;
    REVOKE ALL ON lf_archive.push_devices, lf_archive.push_events, lf_archive.push_deliveries,
        lf_archive.return_activity, lf_archive.uc10_staging_reconcile_backup,
        lf_archive.uc10_interactions, lf_archive.uc10_returns
        FROM PUBLIC, core_identity, identity_worker, core_push_worker;

    ALTER TABLE public.post_interactions DROP COLUMN held_by_return, DROP COLUMN end_reason;
    ALTER TABLE public.post_returns DROP COLUMN initiator_confirmed_at,
        DROP COLUMN counterpart_confirmed_at, DROP COLUMN cancelled_by, DROP COLUMN deadline_at;
END;
$migration$;
