-- Preserve the legacy activity inbox on new installations. Existing staging
-- already has this table under its distinct historical migration 023.
CREATE TABLE public.return_activity (
    notification_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event text NOT NULL,
    post_id text COLLATE "C" NOT NULL REFERENCES public.posts,
    resource_id text COLLATE "C" NOT NULL,
    target text NOT NULL CHECK (target IN ('conversation', 'claim', 'finderResponse')),
    recipient_id uuid NOT NULL REFERENCES public.identity_accounts,
    created_at timestamptz(3) NOT NULL,
    dedupe_key text NOT NULL,
    UNIQUE (dedupe_key, event, target, resource_id, recipient_id)
);
CREATE INDEX return_activity_recipient_idx ON public.return_activity
    (recipient_id, created_at DESC, notification_id DESC);
GRANT SELECT ON public.return_activity TO core_identity;
