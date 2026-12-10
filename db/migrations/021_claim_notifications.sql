CREATE TABLE public.claim_notifications (
    notification_id text COLLATE "C" PRIMARY KEY,
    claim_id text COLLATE "C" NOT NULL,
    recipient_account_id uuid NOT NULL REFERENCES public.identity_accounts,
    created_at timestamptz(3) NOT NULL,
    UNIQUE (claim_id, recipient_account_id)
);

CREATE INDEX claim_notifications_inbox_idx ON public.claim_notifications
    (recipient_account_id, created_at DESC, notification_id DESC);
CREATE INDEX pending_claim_notifications_idx ON public.activity_notification_outbox
    (created_at, resource_id) WHERE event = 'newClaim';

CREATE POLICY claim_outbox_read ON public.activity_notification_outbox
    FOR SELECT TO identity_worker USING (event = 'newClaim');
CREATE POLICY claim_outbox_drain ON public.activity_notification_outbox
    FOR DELETE TO identity_worker USING (event = 'newClaim');

GRANT SELECT ON public.claim_notifications TO core_identity;
GRANT INSERT, SELECT (claim_id, recipient_account_id) ON public.claim_notifications TO identity_worker;
