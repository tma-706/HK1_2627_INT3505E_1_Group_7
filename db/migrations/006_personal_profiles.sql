CREATE TABLE public.profile_uploads (
    upload_id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES public.identity_accounts ON DELETE CASCADE,
    idempotency_key text NOT NULL,
    content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
    size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 10000000),
    sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    form_fields jsonb NOT NULL,
    upload_expires_at timestamptz NOT NULL,
    confirmation_expires_at timestamptz NOT NULL,
    source_version text,
    rendition_key text UNIQUE,
    status text NOT NULL DEFAULT 'pendingUpload'
        CHECK (status IN ('pendingUpload', 'processing', 'ready', 'rejected', 'failed', 'expired')),
    failure_code text,
    cleaned_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now(),
    next_attempt_at timestamptz,
    lease_id uuid,
    lease_until timestamptz,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 4),
    UNIQUE (account_id, idempotency_key),
    UNIQUE (account_id, upload_id),
    CHECK (status <> 'ready' OR rendition_key IS NOT NULL)
);
CREATE INDEX profile_upload_jobs ON public.profile_uploads (next_attempt_at, upload_id)
    WHERE status = 'processing';
CREATE INDEX profile_upload_cleanup ON public.profile_uploads (updated_at, upload_id)
    WHERE cleaned_at IS NULL AND status <> 'processing';

CREATE TABLE public.personal_profiles (
    account_id uuid PRIMARY KEY REFERENCES public.identity_accounts ON DELETE CASCADE,
    display_name text NOT NULL DEFAULT 'Thành viên' CHECK (char_length(display_name) BETWEEN 2 AND 50),
    avatar_upload_id uuid,
    avatar_public_id uuid UNIQUE,
    FOREIGN KEY (account_id, avatar_upload_id) REFERENCES public.profile_uploads (account_id, upload_id),
    CHECK ((avatar_upload_id IS NULL) = (avatar_public_id IS NULL))
);

CREATE TABLE public.password_change_windows (
    account_id uuid PRIMARY KEY REFERENCES public.identity_accounts ON DELETE CASCADE,
    failures timestamptz[] NOT NULL CHECK (cardinality(failures) <= 4),
    locked_until timestamptz,
    CHECK (locked_until IS NULL OR cardinality(failures) = 0)
);

CREATE TABLE public.account_lookup_permissions (
    account_id uuid PRIMARY KEY REFERENCES public.identity_accounts ON DELETE CASCADE
);

ALTER TABLE public.identity_accounts ADD COLUMN created_at timestamptz NOT NULL DEFAULT '-infinity';
ALTER TABLE public.identity_accounts ALTER COLUMN created_at SET DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX identity_accounts_lookup_order ON public.identity_accounts (created_at DESC, account_id DESC);

CREATE TABLE public.profile_audit (
    event_id uuid PRIMARY KEY,
    actor_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN ('profile_updated', 'password_changed', 'admin_accounts_read')),
    target_id uuid,
    occurred_at timestamptz NOT NULL,
    outcome text NOT NULL DEFAULT 'success' CHECK (outcome = 'success')
);

CREATE TABLE public.password_change_mail_jobs (
    event_id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES public.identity_accounts ON DELETE CASCADE,
    state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING', 'SENDING', 'SENT', 'DEAD')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 4),
    next_attempt_at timestamptz NOT NULL,
    lease_id uuid,
    lease_until timestamptz
);
CREATE INDEX password_change_mail_due ON public.password_change_mail_jobs (next_attempt_at, event_id)
    WHERE state IN ('PENDING', 'SENDING');

ALTER TABLE public.posts ADD COLUMN author_account_id uuid
    REFERENCES public.identity_accounts ON DELETE SET NULL;
CREATE INDEX posts_author_account ON public.posts (author_account_id) WHERE author_account_id IS NOT NULL;

CREATE VIEW public.public_profile_authors AS
    SELECT account_id, display_name, avatar_public_id
    FROM public.personal_profiles;

CREATE VIEW public.attached_avatar_renditions AS
    SELECT profile.avatar_public_id, upload.rendition_key
    FROM public.personal_profiles profile
    JOIN public.profile_uploads upload ON upload.account_id = profile.account_id
        AND upload.upload_id = profile.avatar_upload_id
    WHERE upload.status = 'ready';
