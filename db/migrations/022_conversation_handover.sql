ALTER TABLE public.claim_conversations
    ADD COLUMN IF NOT EXISTS match_cancelled_at timestamptz(3),
    ADD COLUMN handover_first_agreed_by uuid REFERENCES public.identity_accounts,
    ADD COLUMN handover_completed_at timestamptz(3),
    ADD CONSTRAINT valid_completed_handover CHECK (
        handover_completed_at IS NULL OR (handover_first_agreed_by IS NOT NULL AND match_cancelled_at IS NULL)
    );

GRANT UPDATE (match_cancelled_at, handover_first_agreed_by, handover_completed_at)
    ON public.claim_conversations TO core_identity;
