\set ON_ERROR_STOP on
\getenv email_worker_password LF_EMAIL_WORKER_DB_PASSWORD
SELECT current_database() AS database_name \gset

BEGIN;
SELECT 'CREATE ROLE core_email_worker LOGIN NOINHERIT'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'core_email_worker') \gexec
ALTER ROLE core_email_worker PASSWORD :'email_worker_password';
GRANT CONNECT ON DATABASE :"database_name" TO core_email_worker;
GRANT USAGE ON SCHEMA public TO core_email_worker;
GRANT SELECT (account_id, email_normalized, verified_at) ON public.identity_accounts TO core_email_worker;
GRANT SELECT (token_digest, account_id, expires_at) ON public.identity_verification_tokens TO core_email_worker;
GRANT SELECT (event_id, token_digest, encrypted_token, state, attempts, next_attempt_at, lease_id, lease_until),
    UPDATE (state, attempts, next_attempt_at, encrypted_token, lease_id, lease_until, terminal_reason)
    ON public.identity_email_jobs TO core_email_worker;
COMMIT;
