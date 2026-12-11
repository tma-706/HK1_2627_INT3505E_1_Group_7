ALTER TABLE public.claim_conversations
    ADD COLUMN IF NOT EXISTS match_cancelled_at timestamptz(3);

GRANT UPDATE (match_cancelled_at) ON public.claim_conversations TO core_identity;
