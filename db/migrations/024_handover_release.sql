CREATE TABLE IF NOT EXISTS public.claim_notifications (
    notification_id text COLLATE "C" PRIMARY KEY,
    claim_id text COLLATE "C" NOT NULL,
    recipient_account_id uuid NOT NULL REFERENCES public.identity_accounts,
    created_at timestamptz(3) NOT NULL,
    UNIQUE (claim_id, recipient_account_id)
);

CREATE INDEX IF NOT EXISTS claim_notifications_inbox_idx ON public.claim_notifications
    (recipient_account_id, created_at DESC, notification_id DESC);
CREATE INDEX IF NOT EXISTS pending_claim_notifications_idx ON public.activity_notification_outbox
    (created_at, resource_id) WHERE event = 'newClaim';

DROP POLICY IF EXISTS claim_outbox_read ON public.activity_notification_outbox;
DROP POLICY IF EXISTS claim_outbox_drain ON public.activity_notification_outbox;
CREATE POLICY claim_outbox_read ON public.activity_notification_outbox
    FOR SELECT TO identity_worker USING (event = 'newClaim');
CREATE POLICY claim_outbox_drain ON public.activity_notification_outbox
    FOR DELETE TO identity_worker USING (event = 'newClaim');

GRANT SELECT ON public.claim_notifications TO core_identity;
GRANT INSERT, SELECT (claim_id, recipient_account_id) ON public.claim_notifications TO identity_worker;

ALTER TABLE public.claim_conversations
    ADD COLUMN IF NOT EXISTS handover_first_agreed_by uuid REFERENCES public.identity_accounts,
    ADD COLUMN IF NOT EXISTS handover_completed_at timestamptz(3);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.claim_conversations'::regclass AND conname = 'valid_completed_handover') THEN
    ALTER TABLE public.claim_conversations ADD CONSTRAINT valid_completed_handover CHECK (
      handover_completed_at IS NULL OR (handover_first_agreed_by IS NOT NULL AND match_cancelled_at IS NULL));
  END IF;
END $$;

GRANT UPDATE (match_cancelled_at, handover_first_agreed_by, handover_completed_at)
    ON public.claim_conversations TO core_identity;
