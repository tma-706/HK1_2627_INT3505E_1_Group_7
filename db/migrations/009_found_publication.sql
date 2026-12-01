CREATE POLICY found_publication_insert ON public.posts FOR INSERT TO core_identity
    WITH CHECK (author_account_id IS NOT NULL AND status = 'open' AND visibility = 'visible');

CREATE TABLE public.post_drafts (
    draft_id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES public.identity_accounts(account_id),
    type text NOT NULL CHECK (type IN ('found', 'lost')),
    title text NOT NULL CHECK (length(title) BETWEEN 5 AND 100),
    description text NOT NULL CHECK (length(description) BETWEEN 20 AND 2000),
    category_id text NOT NULL CHECK (length(category_id) > 0),
    occurred_at timestamptz NOT NULL,
    custody text CHECK (custody IN ('heldByFinder', 'handedToAuthorities')),
    private_note text CHECK (length(private_note) <= 1000),
    location jsonb,
    area_id text REFERENCES public.geo_areas(area_id),
    photo_ids text[] NOT NULL DEFAULT '{}' CHECK (cardinality(photo_ids) <= 5),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    published_post_id text COLLATE "C" UNIQUE REFERENCES public.posts(post_id),
    CHECK ((type = 'found') = (custody IS NOT NULL)),
    CHECK (type = 'found' OR private_note IS NULL),
    CHECK ((location IS NULL) = (area_id IS NULL))
);

CREATE TABLE public.draft_verification_questions (
    draft_id uuid NOT NULL REFERENCES public.post_drafts(draft_id) ON DELETE CASCADE,
    position smallint NOT NULL CHECK (position BETWEEN 1 AND 3),
    question_id uuid NOT NULL UNIQUE,
    text text NOT NULL CHECK (length(text) BETWEEN 10 AND 200),
    PRIMARY KEY (draft_id, position)
);

CREATE TABLE public.draft_text_reviews (
    review_id uuid PRIMARY KEY,
    draft_id uuid NOT NULL REFERENCES public.post_drafts(draft_id) ON DELETE CASCADE,
    revision integer NOT NULL,
    title_preview text NOT NULL,
    description_preview text NOT NULL,
    mode text NOT NULL CHECK (mode IN ('assisted', 'manualRequired', 'manual')),
    publishable boolean NOT NULL,
    warning_count smallint CHECK (warning_count BETWEEN 0 AND 3),
    reviewed_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (draft_id, revision)
);

CREATE TABLE public.draft_photo_uploads (
    upload_id text PRIMARY KEY CHECK (upload_id LIKE 'post-%'),
    draft_id uuid NOT NULL REFERENCES public.post_drafts(draft_id) ON DELETE CASCADE,
    idempotency_key text NOT NULL,
    content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
    size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 10000000),
    sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    form_fields jsonb NOT NULL,
    upload_expires_at timestamptz NOT NULL,
    confirmation_expires_at timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'pendingUpload'
        CHECK (status IN ('pendingUpload', 'processing', 'awaitingRedaction', 'ready', 'rejected', 'failed', 'expired')),
    source_version text,
    rendition_key text,
    public_clues text[],
    regions jsonb,
    redaction_mode text CHECK (redaction_mode IN ('assisted', 'manualRequired', 'manual')),
    failure_code text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0,
    lease_id uuid,
    lease_until timestamptz,
    UNIQUE (draft_id, idempotency_key),
    CHECK (status <> 'ready' OR (rendition_key IS NOT NULL AND source_version IS NOT NULL AND public_clues IS NOT NULL))
);
CREATE INDEX draft_photo_due_idx ON public.draft_photo_uploads (next_attempt_at, upload_id)
    WHERE status = 'processing';

CREATE TABLE public.published_verification_questions (
    post_id text COLLATE "C" NOT NULL REFERENCES public.posts(post_id) ON DELETE CASCADE,
    position smallint NOT NULL CHECK (position BETWEEN 1 AND 3),
    question_id uuid NOT NULL UNIQUE,
    text text NOT NULL CHECK (length(text) BETWEEN 10 AND 200),
    PRIMARY KEY (post_id, position)
);

CREATE TABLE public.published_post_photos (
    post_id text COLLATE "C" NOT NULL REFERENCES public.posts(post_id) ON DELETE CASCADE,
    image_id text NOT NULL UNIQUE,
    position smallint NOT NULL CHECK (position BETWEEN 1 AND 5),
    rendition_key text NOT NULL,
    PRIMARY KEY (post_id, position)
);

CREATE VIEW public.public_post_renditions AS
SELECT photo.post_id, photo.image_id, photo.position, photo.rendition_key
FROM public.published_post_photos photo JOIN public.posts post USING (post_id)
WHERE post.status = 'open' AND post.visibility = 'visible';

CREATE TABLE public.post_match_outbox (
    event_id uuid PRIMARY KEY,
    post_id text COLLATE "C" NOT NULL REFERENCES public.posts(post_id) ON DELETE CASCADE,
    revision integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (post_id, revision)
);
