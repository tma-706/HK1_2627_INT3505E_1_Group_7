\set ON_ERROR_STOP on
\getenv push_worker_password LF_PUSH_WORKER_DB_PASSWORD
SELECT current_database() AS database_name \gset

BEGIN;
SELECT 'CREATE ROLE core_push_worker LOGIN NOINHERIT'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'core_push_worker') \gexec
ALTER ROLE core_push_worker PASSWORD :'push_worker_password';
GRANT CONNECT ON DATABASE :"database_name" TO core_push_worker;
GRANT USAGE ON SCHEMA public TO core_push_worker;
GRANT SELECT (account_id, verified_at, moderation_until) ON public.identity_accounts TO core_push_worker;
GRANT SELECT (token_digest, revoked_at, expires_at) ON public.identity_sessions TO core_push_worker;
GRANT SELECT, UPDATE (disabled_at) ON public.push_devices TO core_push_worker;
GRANT SELECT, UPDATE (expanded_at) ON public.push_events TO core_push_worker;
GRANT SELECT, INSERT, UPDATE ON public.push_deliveries TO core_push_worker;
COMMIT;
