-- Bridge the legacy staging history (020 push, 021 returns, 022 push, 023 handover)
-- to the claim-notification schema numbered 021 in this checkout. Do not run on
-- a fresh database: db/init-local.sql already applies that migration there.
BEGIN;
SELECT pg_advisory_xact_lock(141501);
DO $guard$
BEGIN
    IF EXISTS (
        SELECT required.version FROM (VALUES ('020'), ('021'), ('022'), ('023')) required(version)
        WHERE NOT EXISTS (SELECT 1 FROM public.schema_migrations m WHERE m.version = required.version)
    ) OR to_regclass('public.post_returns') IS NULL
      OR to_regprocedure('public.finish_post_return(text,text,timestamp with time zone,uuid)') IS NULL THEN
        RAISE EXCEPTION 'Expected the legacy staging migration history through 023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.schema_migrations WHERE version = '021_claim_notifications_staging')
       OR to_regclass('public.claim_notifications') IS NOT NULL THEN
        RAISE EXCEPTION 'Claim notifications already exist or are recorded; inspect before proceeding';
    END IF;
END
$guard$;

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

INSERT INTO public.schema_migrations VALUES ('021_claim_notifications_staging');
COMMIT;
