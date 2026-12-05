CREATE TABLE public.claim_conversations (
    conversation_id text COLLATE "C" PRIMARY KEY CHECK (length(conversation_id) > 0),
    claim_id text COLLATE "C" NOT NULL UNIQUE,
    post_id text COLLATE "C" NOT NULL,
    updated_at timestamptz(3) NOT NULL,
    FOREIGN KEY (claim_id, post_id) REFERENCES public.claim_submissions (claim_id, post_id)
);

CREATE TABLE public.conversation_messages (
    message_id text COLLATE "C" PRIMARY KEY CHECK (length(message_id) > 0),
    conversation_id text COLLATE "C" NOT NULL REFERENCES public.claim_conversations,
    sender_account_id uuid NOT NULL REFERENCES public.identity_accounts,
    text text NOT NULL CHECK (length(text) BETWEEN 1 AND 2000),
    sent_at timestamptz(3) NOT NULL
);

CREATE INDEX conversation_messages_page_idx
    ON public.conversation_messages (conversation_id, sent_at DESC, message_id DESC);
CREATE INDEX post_claims_sent_idx ON public.post_interactions (sender_account_id, post_id)
    WHERE interaction_kind = 'claim';
CREATE INDEX post_interaction_event_history_idx ON public.post_interaction_events
    (interaction_kind, interaction_id, post_id, occurred_at DESC);

-- The UC20 consumer can deliver these intents without reading claim answers or message text.
CREATE TABLE public.activity_notification_outbox (
    event text NOT NULL CHECK (event IN ('newClaim', 'claimDecision', 'newMessage')),
    resource_id text COLLATE "C" NOT NULL,
    recipient_account_id uuid NOT NULL,
    created_at timestamptz(3) NOT NULL,
    PRIMARY KEY (event, resource_id, recipient_account_id)
);

ALTER TABLE public.posts
    ADD COLUMN chat_read_only_since timestamptz(3),
    ADD COLUMN chat_history_before timestamptz(3);

CREATE FUNCTION public.record_conversation_closure() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF NEW.status IN ('closed', 'returned') THEN
        NEW.chat_read_only_since := COALESCE(OLD.chat_read_only_since, clock_timestamp());
    ELSE
        -- If a post reopens after the cutoff, its expired history must stay hidden.
        IF OLD.chat_read_only_since + interval '12 months' <= clock_timestamp() THEN
            NEW.chat_history_before := OLD.chat_read_only_since;
        END IF;
        NEW.chat_read_only_since := NULL;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER record_conversation_closure BEFORE UPDATE OF status ON public.posts
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.record_conversation_closure();

GRANT SELECT (chat_read_only_since, chat_history_before) ON public.posts TO core_identity;
GRANT UPDATE (status) ON public.post_interactions TO core_identity;
GRANT SELECT, INSERT, UPDATE (updated_at) ON public.claim_conversations TO core_identity;
GRANT SELECT, INSERT ON public.conversation_messages TO core_identity;
GRANT INSERT ON public.activity_notification_outbox TO core_identity;
