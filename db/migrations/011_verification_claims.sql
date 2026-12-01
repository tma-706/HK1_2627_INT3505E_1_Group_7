ALTER TABLE public.posts
    ADD COLUMN first_claim_at timestamptz,
    ADD COLUMN verification_history_unresolved boolean NOT NULL DEFAULT false,
    ADD COLUMN verification_revision bigint NOT NULL DEFAULT 0;

-- A projection without a verified submission needs review before question writes.
WITH history AS (
    SELECT i.post_id, min(e.occurred_at) AS first_submission
    FROM public.post_interactions i
    LEFT JOIN public.post_interaction_events e
        ON e.interaction_kind = i.interaction_kind AND e.interaction_id = i.interaction_id
        AND e.post_id = i.post_id AND e.event_type = 'claimSubmitted'
    WHERE i.interaction_kind = 'claim'
    GROUP BY i.post_id
)
UPDATE public.posts p SET first_claim_at = h.first_submission,
    verification_history_unresolved = h.first_submission IS NULL
FROM history h WHERE p.post_id = h.post_id AND p.type = 'found';

ALTER TABLE public.published_verification_questions ADD UNIQUE (post_id, question_id);

CREATE TABLE public.claim_submissions (
    interaction_kind text NOT NULL DEFAULT 'claim' CHECK (interaction_kind = 'claim'),
    claim_id text COLLATE "C" PRIMARY KEY,
    post_id text COLLATE "C" NOT NULL,
    created_at timestamptz NOT NULL,
    UNIQUE (claim_id, post_id),
    FOREIGN KEY (interaction_kind, claim_id, post_id)
        REFERENCES public.post_interactions (interaction_kind, interaction_id, post_id)
);

CREATE INDEX claim_submissions_post_created_idx ON public.claim_submissions (post_id, created_at);

CREATE TABLE public.claim_verification_answers (
    claim_id text COLLATE "C" NOT NULL,
    post_id text COLLATE "C" NOT NULL,
    question_id uuid NOT NULL,
    answer text NOT NULL CHECK (length(answer) > 0),
    PRIMARY KEY (claim_id, question_id),
    FOREIGN KEY (claim_id, post_id) REFERENCES public.claim_submissions (claim_id, post_id),
    FOREIGN KEY (post_id, question_id) REFERENCES public.published_verification_questions (post_id, question_id)
);

CREATE POLICY verification_posts_update ON public.posts FOR UPDATE TO core_identity
    USING (type = 'found') WITH CHECK (type = 'found');

GRANT SELECT (first_claim_at, verification_revision, verification_history_unresolved),
    UPDATE (first_claim_at, verification_revision)
    ON public.posts TO core_identity;
GRANT SELECT, DELETE ON public.published_verification_questions TO core_identity;
GRANT SELECT, INSERT ON public.claim_submissions, public.claim_verification_answers TO core_identity;
GRANT SELECT (sender_account_id), INSERT ON public.post_interactions TO core_identity;
GRANT INSERT ON public.post_interaction_events TO core_identity;
