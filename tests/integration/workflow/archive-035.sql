-- Recreate only the legacy extension on the populated clean fixture. Roll it
-- back so the rest of the HTTP tests still run against a clean installation.
BEGIN;
CREATE ROLE core_push_worker;
CREATE TABLE public.push_devices(id int);
CREATE TABLE public.push_events(expanded_at timestamptz);
CREATE TABLE public.push_deliveries(state text);
CREATE TABLE public.return_activity(id int);
CREATE TABLE public.uc10_staging_reconcile_backup(id int);
INSERT INTO public.push_events VALUES (now());
INSERT INTO public.push_deliveries VALUES ('delivered');
INSERT INTO public.return_activity VALUES (1);
INSERT INTO public.uc10_staging_reconcile_backup VALUES (2);
ALTER TABLE public.post_interactions ADD held_by_return text, ADD end_reason text;
ALTER TABLE public.post_returns ADD initiator_confirmed_at timestamptz,
    ADD counterpart_confirmed_at timestamptz, ADD cancelled_by uuid,
    ADD deadline_at timestamptz GENERATED ALWAYS AS
      (((started_at AT TIME ZONE 'UTC') + interval '168 hours') AT TIME ZONE 'UTC') STORED;
UPDATE public.post_interactions SET end_reason='returned';
UPDATE public.post_returns SET initiator_confirmed_at=started_at, cancelled_by=initiator_id;
CREATE FUNCTION public.queue_return_activity_push() RETURNS trigger LANGUAGE plpgsql AS
  $$ BEGIN RETURN NEW; END $$;
CREATE TRIGGER queue_return_activity_push AFTER INSERT ON public.return_activity
  FOR EACH ROW EXECUTE FUNCTION public.queue_return_activity_push();
CREATE FUNCTION public.finish_post_return(text,text,timestamptz,uuid) RETURNS void
  LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
CREATE FUNCTION public.return_push_target(uuid,uuid) RETURNS void
  LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
SET CONSTRAINTS ALL IMMEDIATE;
\i migrations/035_cleanup_staging_schema.sql
DO $$
BEGIN
    IF (SELECT count(*) FROM pg_tables WHERE schemaname='public')<>41
       OR (SELECT count(*) FROM pg_tables WHERE schemaname='lf_archive')<>12
       OR NOT EXISTS (SELECT FROM lf_archive.uc10_interactions WHERE end_reason='returned')
       OR NOT EXISTS (SELECT FROM lf_archive.uc10_returns a JOIN public.post_returns r USING(request_id)
           WHERE a.initiator_confirmed_at=r.started_at AND a.cancelled_by=r.initiator_id
           AND a.deadline_at=r.started_at+interval '168 hours')
       OR NOT EXISTS (SELECT FROM lf_archive.push_deliveries WHERE state='delivered')
       OR NOT EXISTS (SELECT FROM lf_archive.uc10_staging_reconcile_backup WHERE id=2)
       OR has_schema_privilege('core_identity','lf_archive','USAGE')
    THEN RAISE EXCEPTION '035 archive regression'; END IF;
END $$;
ROLLBACK;
