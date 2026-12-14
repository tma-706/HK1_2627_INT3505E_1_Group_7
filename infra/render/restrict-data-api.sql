\set ON_ERROR_STOP on

-- Run as the migration owner in the dedicated Supabase staging project.
BEGIN;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated, service_role, PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated, service_role, PUBLIC;
REVOKE ALL ON FUNCTION public.record_conversation_closure() FROM anon, authenticated, service_role, PUBLIC;
REVOKE ALL ON SCHEMA lf_archive, media_fixture FROM anon, authenticated, service_role, PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA lf_archive, media_fixture FROM anon, authenticated, service_role, PUBLIC;
COMMIT;
