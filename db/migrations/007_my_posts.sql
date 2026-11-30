ALTER TABLE public.posts ADD COLUMN private_note text
    CHECK (private_note IS NULL OR (type = 'found' AND char_length(private_note) <= 1000));

CREATE INDEX posts_owner_page_idx
    ON public.posts (author_account_id, published_at DESC, post_id DESC)
    WHERE author_account_id IS NOT NULL;
CREATE INDEX posts_owner_type_page_idx
    ON public.posts (author_account_id, type, published_at DESC, post_id DESC)
    WHERE author_account_id IS NOT NULL;

ALTER TABLE public.posts ADD CONSTRAINT posts_id_type_unique UNIQUE (post_id, type);

CREATE TABLE public.post_interactions (
    interaction_kind text NOT NULL,
    interaction_id text COLLATE "C" NOT NULL CHECK (length(interaction_id) > 0),
    post_id text COLLATE "C" NOT NULL,
    post_type text NOT NULL,
    sender_account_id uuid NOT NULL REFERENCES public.identity_accounts,
    status text NOT NULL,
    author_readable boolean NOT NULL DEFAULT false,
    PRIMARY KEY (interaction_kind, interaction_id),
    UNIQUE (interaction_kind, interaction_id, post_id),
    FOREIGN KEY (post_id, post_type) REFERENCES public.posts (post_id, type),
    CHECK (
        (interaction_kind = 'claim' AND post_type = 'found'
            AND status IN ('pending', 'approved', 'rejected', 'withdrawn', 'expired', 'superseded'))
        OR
        (interaction_kind = 'response' AND post_type = 'lost'
            AND status IN ('pending', 'accepted', 'declined', 'withdrawn', 'superseded'))
    )
);

CREATE UNIQUE INDEX post_interactions_accepted_idx
    ON public.post_interactions (post_id) WHERE status IN ('approved', 'accepted');
CREATE INDEX post_interactions_pending_author_idx ON public.post_interactions (post_id)
    WHERE status = 'pending' AND author_readable;

CREATE TABLE public.post_interaction_events (
    event_id text COLLATE "C" PRIMARY KEY CHECK (length(event_id) > 0),
    interaction_kind text NOT NULL,
    interaction_id text COLLATE "C" NOT NULL,
    post_id text COLLATE "C" NOT NULL,
    event_type text NOT NULL,
    occurred_at timestamptz(3) NOT NULL,
    FOREIGN KEY (interaction_kind, interaction_id, post_id)
        REFERENCES public.post_interactions (interaction_kind, interaction_id, post_id),
    CHECK (
        (interaction_kind = 'claim' AND event_type IN ('claimSubmitted', 'claimReviewed', 'returnUpdated'))
        OR
        (interaction_kind = 'response' AND event_type IN ('responseSubmitted', 'responseReviewed', 'returnUpdated'))
    )
);

CREATE INDEX post_interaction_events_page_idx
    ON public.post_interaction_events (post_id, occurred_at DESC, event_id DESC);
