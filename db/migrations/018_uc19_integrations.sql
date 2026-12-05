ALTER TABLE public.claim_conversations ALTER COLUMN claim_id DROP NOT NULL;
ALTER TABLE public.claim_conversations ADD COLUMN response_id text COLLATE "C" UNIQUE;
ALTER TABLE public.claim_conversations ADD COLUMN response_kind text GENERATED ALWAYS AS ('response'::text) STORED;
ALTER TABLE public.claim_conversations
    ADD CONSTRAINT conversation_interaction CHECK (num_nonnulls(claim_id, response_id) = 1),
    ADD FOREIGN KEY (response_kind, response_id, post_id)
        REFERENCES public.post_interactions (interaction_kind, interaction_id, post_id);

-- Permit a row lock for the decision without permitting updates to a Lost post.
CREATE POLICY finder_response_post_lock ON public.posts FOR UPDATE TO core_identity
    USING (type = 'lost') WITH CHECK (false);

CREATE TABLE public.finder_response_details (
    response_kind text GENERATED ALWAYS AS ('response'::text) STORED,
    response_id text COLLATE "C" PRIMARY KEY,
    post_id text COLLATE "C" NOT NULL,
    description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 1000),
    created_at timestamptz(3) NOT NULL,
    updated_at timestamptz(3) NOT NULL,
    FOREIGN KEY (response_kind, response_id, post_id)
        REFERENCES public.post_interactions (interaction_kind, interaction_id, post_id)
);

CREATE TABLE public.message_notifications (
    notification_id text COLLATE "C" PRIMARY KEY,
    message_id text COLLATE "C" NOT NULL,
    recipient_account_id uuid NOT NULL REFERENCES public.identity_accounts,
    created_at timestamptz(3) NOT NULL,
    UNIQUE (message_id, recipient_account_id)
);
CREATE INDEX message_notifications_inbox_idx ON public.message_notifications
    (recipient_account_id, created_at DESC, notification_id DESC);
CREATE INDEX pending_message_notifications_idx ON public.activity_notification_outbox
    (created_at, resource_id) WHERE event = 'newMessage';

GRANT SELECT, UPDATE (updated_at) ON public.finder_response_details TO core_identity;
GRANT SELECT ON public.message_notifications TO core_identity;
ALTER TABLE public.activity_notification_outbox
    DROP CONSTRAINT activity_notification_outbox_event_check,
    ADD CHECK (event IN ('newClaim', 'claimDecision', 'newMessage', 'finderResponseDecision'));

ALTER TABLE public.activity_notification_outbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY activity_outbox_insert ON public.activity_notification_outbox
    FOR INSERT TO core_identity WITH CHECK (true);
CREATE POLICY message_outbox_read ON public.activity_notification_outbox
    FOR SELECT TO identity_worker USING (event = 'newMessage');
CREATE POLICY message_outbox_drain ON public.activity_notification_outbox
    FOR DELETE TO identity_worker USING (event = 'newMessage');
GRANT SELECT, DELETE ON public.activity_notification_outbox TO identity_worker;
GRANT SELECT, INSERT ON public.message_notifications TO identity_worker;
CREATE TABLE public.message_reports (
    report_id text COLLATE "C" PRIMARY KEY,
    message_id text COLLATE "C" NOT NULL,
    reporter_account_id uuid NOT NULL REFERENCES public.identity_accounts,
    reason text NOT NULL CHECK (reason IN ('spam', 'fraud', 'harmfulContent', 'other')),
    note text,
    created_at timestamptz(3) NOT NULL
);
GRANT SELECT, INSERT ON public.message_reports TO core_identity;
