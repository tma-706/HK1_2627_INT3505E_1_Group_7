-- Password registration and recovery own this email namespace.
ALTER TABLE public.identity_accounts DROP CONSTRAINT identity_accounts_email_normalized_key;
CREATE UNIQUE INDEX identity_password_accounts_email_key
    ON public.identity_accounts (email_normalized) WHERE password_hash IS NOT NULL;

-- Keep the association history while reserving active Google identities for Google-only accounts.
ALTER TABLE public.identity_google_links ADD COLUMN retired_at timestamptz;
UPDATE public.identity_google_links AS google
SET retired_at = transaction_timestamp()
FROM public.identity_accounts AS account
WHERE account.account_id = google.account_id AND account.password_hash IS NOT NULL;
ALTER TABLE public.identity_google_links DROP CONSTRAINT identity_google_links_google_subject_key;
CREATE UNIQUE INDEX identity_google_active_subject_key
    ON public.identity_google_links (google_subject) WHERE retired_at IS NULL;

UPDATE public.identity_sessions AS session
SET revoked_at = transaction_timestamp()
FROM public.identity_google_links AS google
WHERE session.account_id = google.account_id
    AND google.retired_at IS NOT NULL
    AND session.auth_method = 'google'
    AND session.revoked_at IS NULL
    AND session.expires_at > transaction_timestamp();

-- Retire credentials issued for the previous split registration, sign-in and linking flows.
DELETE FROM public.identity_google_challenges;
ALTER TABLE public.identity_google_challenges
    DROP CONSTRAINT identity_google_challenges_purpose_check,
    ADD CONSTRAINT identity_google_challenges_purpose_check CHECK (purpose IN ('continue', 'confirm'));
