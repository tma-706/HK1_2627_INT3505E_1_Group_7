ALTER TABLE public.identity_password_reset_tokens
    DROP CONSTRAINT identity_password_reset_tokens_check,
    ADD CONSTRAINT identity_password_reset_token_lifetime
        CHECK (expires_at = issued_at + interval '30 minutes'
            OR (otp_digest IS NULL AND expires_at = issued_at + interval '10 minutes'));

ALTER TABLE public.identity_email_jobs
    DROP CONSTRAINT identity_email_jobs_terminal_reason_check,
    ADD CONSTRAINT identity_email_jobs_terminal_reason_check
        CHECK (terminal_reason IN ('expired', 'verified', 'delivery_failed', 'superseded'));

ALTER TABLE public.identity_password_reset_jobs
    DROP CONSTRAINT identity_password_reset_jobs_terminal_reason_check,
    ADD CONSTRAINT identity_password_reset_jobs_terminal_reason_check
        CHECK (terminal_reason IN ('expired', 'invalidated', 'delivery_failed', 'superseded'));
