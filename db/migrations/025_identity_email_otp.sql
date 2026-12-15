ALTER TABLE public.identity_verification_tokens ADD COLUMN otp_digest bytea CHECK (octet_length(otp_digest) = 32);
ALTER TABLE public.identity_password_reset_tokens ADD COLUMN otp_digest bytea CHECK (octet_length(otp_digest) = 32);

CREATE UNIQUE INDEX identity_verification_current_otp
    ON public.identity_verification_tokens (account_id) WHERE otp_digest IS NOT NULL;
CREATE UNIQUE INDEX identity_password_reset_current_otp
    ON public.identity_password_reset_tokens (account_id) WHERE otp_digest IS NOT NULL;

CREATE TABLE public.identity_email_otp_windows (
    purpose text NOT NULL CHECK (purpose IN ('verification', 'passwordReset')),
    email_digest bytea NOT NULL,
    failures timestamptz[] NOT NULL DEFAULT '{}' CHECK (cardinality(failures) < 5),
    locked_until timestamptz,
    discard_after timestamptz NOT NULL,
    PRIMARY KEY (purpose, email_digest)
);

CREATE INDEX identity_email_otp_windows_discard_after
    ON public.identity_email_otp_windows (discard_after);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.identity_email_otp_windows TO core_identity;
GRANT UPDATE (otp_digest) ON public.identity_verification_tokens, public.identity_password_reset_tokens TO core_identity;
GRANT SELECT (otp_digest) ON public.identity_verification_tokens, public.identity_password_reset_tokens TO identity_worker;
