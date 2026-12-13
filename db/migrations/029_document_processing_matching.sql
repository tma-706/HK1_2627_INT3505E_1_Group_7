-- Additive integration. Original upload normalization remains independent.
ALTER TABLE public.post_drafts ADD COLUMN document_details jsonb NOT NULL DEFAULT '{}'
    CHECK (jsonb_typeof(document_details) = 'object');

CREATE TABLE public.document_processing_jobs (
    job_id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES public.identity_accounts(account_id),
    upload_id text NOT NULL REFERENCES public.draft_photo_uploads(upload_id) ON DELETE CASCADE,
    source_version text NOT NULL,
    policy_version text NOT NULL,
    status text NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'processing', 'needsReview', 'approved', 'blocked', 'failed')),
    rendition_key text,
    ocr_private jsonb,
    review_reasons text[] NOT NULL DEFAULT '{}',
    attempts integer NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    lease_id uuid,
    lease_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (upload_id, source_version, policy_version),
    CHECK (status NOT IN ('needsReview', 'approved') OR (rendition_key IS NOT NULL AND ocr_private IS NOT NULL))
);
CREATE INDEX document_processing_due_idx ON public.document_processing_jobs(next_attempt_at, job_id)
    WHERE status IN ('queued', 'processing');

-- Private background projections exclude private_note, credentials and claim answers.
CREATE VIEW public.document_processing_sources WITH (security_barrier = true) AS
SELECT u.upload_id, u.source_version, u.content_type, u.size_bytes, u.sha256,
    d.category_id, d.account_id
FROM public.draft_photo_uploads u JOIN public.post_drafts d USING (draft_id)
WHERE u.source_version IS NOT NULL AND u.status IN ('processing', 'ready');
CREATE VIEW public.document_matching_sources WITH (security_barrier = true) AS
SELECT p.post_id, p.type, p.category_id, p.title, p.description, p.author_account_id,
    d.draft_id, d.revision, d.document_details
FROM public.posts p JOIN public.post_drafts d ON d.published_post_id = p.post_id
WHERE p.status = 'open' AND p.visibility = 'visible'
    AND p.category_id IN ('student_card','identity_document','driving_license','passport',
        'bank_card','membership_card','document_other');
GRANT SELECT ON public.document_processing_sources, public.document_matching_sources TO identity_worker;

ALTER TABLE public.document_processing_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY document_jobs_owner ON public.document_processing_jobs TO core_identity
    USING (account_id = NULLIF(current_setting('app.document_actor', true), '')::uuid)
    WITH CHECK (account_id = NULLIF(current_setting('app.document_actor', true), '')::uuid);
CREATE POLICY document_jobs_background ON public.document_processing_jobs TO identity_worker
    USING (EXISTS (SELECT 1 FROM public.document_processing_sources s
        WHERE s.upload_id = document_processing_jobs.upload_id
          AND s.source_version = document_processing_jobs.source_version))
    WITH CHECK (EXISTS (SELECT 1 FROM public.document_processing_sources s
        WHERE s.upload_id = document_processing_jobs.upload_id
          AND s.source_version = document_processing_jobs.source_version));
GRANT SELECT (job_id, upload_id, source_version, policy_version, status, rendition_key, review_reasons),
    INSERT (job_id, account_id, upload_id, source_version, policy_version),
    UPDATE (status, attempts, next_attempt_at, updated_at)
    ON public.document_processing_jobs TO core_identity;
GRANT SELECT, UPDATE ON public.document_processing_jobs TO identity_worker;

ALTER TABLE public.post_match_outbox
    ADD COLUMN attempts integer NOT NULL DEFAULT 0,
    ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN lease_id uuid,
    ADD COLUMN lease_until timestamptz,
    ADD COLUMN delivery_status text NOT NULL DEFAULT 'queued'
        CHECK (delivery_status IN ('queued', 'processing', 'completed', 'failed'));
CREATE INDEX post_match_due_idx ON public.post_match_outbox(next_attempt_at, event_id)
    WHERE delivery_status IN ('queued', 'processing');
GRANT SELECT, UPDATE ON public.post_match_outbox TO identity_worker;

CREATE TABLE public.document_post_profiles (
    post_id text COLLATE "C" PRIMARY KEY REFERENCES public.posts(post_id) ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES public.identity_accounts(account_id),
    revision integer NOT NULL,
    category_id text NOT NULL,
    post_type text NOT NULL CHECK (post_type IN ('lost', 'found')),
    profiles_private jsonb NOT NULL DEFAULT '[]',
    state text NOT NULL CHECK (state IN ('ready', 'insufficientData')),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX document_profiles_category_idx ON public.document_post_profiles(category_id, post_type, post_id);
CREATE TABLE public.document_match_suggestions (
    lost_post_id text COLLATE "C" REFERENCES public.posts(post_id) ON DELETE CASCADE,
    found_post_id text COLLATE "C" REFERENCES public.posts(post_id) ON DELETE CASCADE,
    lost_account_id uuid NOT NULL REFERENCES public.identity_accounts(account_id),
    lost_revision integer NOT NULL,
    found_revision integer NOT NULL,
    score double precision NOT NULL CHECK (score BETWEEN 0 AND 100),
    evidence_level text NOT NULL CHECK (evidence_level IN ('weak', 'moderate', 'strong')),
    matched_fields text[] NOT NULL,
    conflicting_fields text[] NOT NULL,
    matcher_version text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (lost_post_id, found_post_id)
);
ALTER TABLE public.document_post_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_match_suggestions ENABLE ROW LEVEL SECURITY;
CREATE POLICY document_profiles_owner ON public.document_post_profiles FOR SELECT TO core_identity
    USING (account_id = NULLIF(current_setting('app.document_actor', true), '')::uuid);
CREATE POLICY document_suggestions_owner ON public.document_match_suggestions FOR SELECT TO core_identity
    USING (lost_account_id = NULLIF(current_setting('app.document_actor', true), '')::uuid);
CREATE POLICY document_profiles_background ON public.document_post_profiles TO identity_worker
    USING (post_id IN (SELECT post_id FROM public.document_matching_sources))
    WITH CHECK (post_id IN (SELECT post_id FROM public.document_matching_sources));
CREATE POLICY document_suggestions_background ON public.document_match_suggestions TO identity_worker
    USING (lost_post_id IN (SELECT post_id FROM public.document_matching_sources WHERE type = 'lost')
       AND found_post_id IN (SELECT post_id FROM public.document_matching_sources WHERE type = 'found'))
    WITH CHECK (lost_post_id IN (SELECT post_id FROM public.document_matching_sources WHERE type = 'lost')
       AND found_post_id IN (SELECT post_id FROM public.document_matching_sources WHERE type = 'found'));
GRANT SELECT (post_id, revision, state) ON public.document_post_profiles TO core_identity;
GRANT SELECT ON public.document_match_suggestions TO core_identity;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_post_profiles, public.document_match_suggestions TO identity_worker;

CREATE VIEW public.document_published_ocr WITH (security_barrier = true) AS
SELECT p.post_id, j.ocr_private->'documents' AS documents, p.image_id
FROM public.document_processing_jobs j JOIN public.published_post_photos p ON p.image_id=j.upload_id
JOIN public.document_matching_sources s ON s.post_id=p.post_id
WHERE j.status='approved' AND j.policy_version IN ('document-redaction-v1','document-redaction-v2') AND j.rendition_key=p.rendition_key;
GRANT SELECT ON public.document_published_ocr TO identity_worker;

CREATE VIEW public.document_match_delivery WITH (security_barrier = true) AS
SELECT o.post_id,o.revision,o.delivery_status,p.author_account_id
FROM public.post_match_outbox o JOIN public.posts p USING (post_id);
GRANT SELECT ON public.document_match_delivery TO core_identity;
