ALTER TABLE public.identity_accounts ALTER COLUMN password_hash DROP NOT NULL;

ALTER TABLE public.identity_sessions
    ADD COLUMN auth_method text NOT NULL DEFAULT 'password' CHECK (auth_method IN ('password', 'google'));
CREATE INDEX identity_google_sessions_by_account
    ON public.identity_sessions (account_id) WHERE auth_method = 'google' AND revoked_at IS NULL;

CREATE TABLE public.identity_google_links (
    account_id uuid PRIMARY KEY REFERENCES public.identity_accounts ON DELETE CASCADE,
    google_subject text NOT NULL UNIQUE CHECK (length(google_subject) BETWEEN 1 AND 255)
);

CREATE TABLE public.identity_google_challenges (
    token_digest bytea PRIMARY KEY CHECK (octet_length(token_digest) = 32),
    nonce_digest bytea CHECK (octet_length(nonce_digest) = 32),
    purpose text NOT NULL CHECK (purpose IN ('login', 'register', 'link', 'confirm')),
    session_digest bytea CHECK (octet_length(session_digest) = 32),
    expires_at timestamptz NOT NULL,
    google_subject text,
    email_normalized text,
    CHECK ((purpose = 'link') = (session_digest IS NOT NULL)),
    CHECK ((purpose = 'confirm') = (nonce_digest IS NULL)),
    CHECK ((purpose = 'confirm') = (google_subject IS NOT NULL AND email_normalized IS NOT NULL))
);
CREATE INDEX identity_google_challenges_expiry ON public.identity_google_challenges (expires_at);

CREATE TABLE public.identity_google_rate_windows (
    rate_key bytea PRIMARY KEY CHECK (octet_length(rate_key) = 32),
    attempts integer NOT NULL CHECK (attempts > 0),
    expires_at timestamptz NOT NULL
);
CREATE INDEX identity_google_rate_windows_expiry ON public.identity_google_rate_windows (expires_at);

GRANT INSERT (auth_method) ON public.identity_sessions TO core_identity;
GRANT SELECT, INSERT, DELETE ON public.identity_google_links, public.identity_google_challenges TO core_identity;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.identity_google_rate_windows TO core_identity;

-- Supabase can grant public-schema privileges to API roles by default.
REVOKE ALL PRIVILEGES ON public.identity_google_links, public.identity_google_challenges,
    public.identity_google_rate_windows FROM PUBLIC;
DO $roles$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL PRIVILEGES ON public.identity_google_links, public.identity_google_challenges, public.identity_google_rate_windows FROM %I', api_role);
    END LOOP;
END
$roles$;
