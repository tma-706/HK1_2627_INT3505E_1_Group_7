CREATE TABLE public.push_devices (
    installation_digest bytea PRIMARY KEY CHECK (octet_length(installation_digest) = 32),
    binding_id uuid NOT NULL UNIQUE,
    account_id uuid NOT NULL REFERENCES public.identity_accounts ON DELETE CASCADE,
    session_digest bytea NOT NULL REFERENCES public.identity_sessions ON DELETE CASCADE,
    expo_token text NOT NULL UNIQUE,
    disabled_at timestamptz
);
CREATE INDEX push_devices_account ON public.push_devices (account_id) WHERE disabled_at IS NULL;
CREATE INDEX push_devices_session ON public.push_devices (session_digest);

CREATE TABLE public.push_events (
    event_id uuid NOT NULL,
    recipient_id uuid NOT NULL REFERENCES public.identity_accounts ON DELETE CASCADE,
    event_type text NOT NULL CHECK (event_type IN (
        'developmentTest', 'newClaim', 'claimDecision', 'newFinderResponse',
        'finderResponseDecision', 'newMessage', 'returnReminder'
    )),
    created_at timestamptz NOT NULL DEFAULT now(),
    expanded_at timestamptz,
    PRIMARY KEY (event_id, recipient_id)
);
CREATE INDEX push_events_pending ON public.push_events (created_at, event_id) WHERE expanded_at IS NULL;

CREATE TABLE public.push_deliveries (
    event_id uuid NOT NULL,
    recipient_id uuid NOT NULL,
    binding_id uuid NOT NULL,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'receipt', 'delivered', 'dead', 'skipped')),
    send_attempts integer NOT NULL DEFAULT 0,
    receipt_attempts integer NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    lease_id uuid,
    lease_until timestamptz,
    ticket_id text,
    failure_code text,
    PRIMARY KEY (event_id, recipient_id, binding_id),
    FOREIGN KEY (event_id, recipient_id) REFERENCES public.push_events ON DELETE CASCADE,
    CHECK ((lease_id IS NULL) = (lease_until IS NULL)),
    CHECK ((state = 'receipt') = (ticket_id IS NOT NULL))
);
CREATE INDEX push_deliveries_due ON public.push_deliveries (next_attempt_at)
    WHERE state IN ('pending', 'receipt');
