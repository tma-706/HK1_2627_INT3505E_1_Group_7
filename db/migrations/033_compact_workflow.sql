-- Run inside init-local.sql's transaction with writers stopped.
-- Freeze the four sources until the copy, comparison and retirement commit together.
LOCK TABLE public.claim_submissions, public.published_post_search_areas,
    public.claim_notifications, public.return_reminders IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT FROM public.claim_notifications n LEFT JOIN public.claim_submissions c USING (claim_id)
               WHERE c.claim_id IS NULL)
    THEN RAISE EXCEPTION '033: orphan claim notifications'; END IF;
    IF EXISTS (SELECT FROM public.return_reminders r JOIN public.post_returns p USING (request_id)
               WHERE (r.post_id,r.recipient_id) <> (p.post_id,p.counterpart_id))
    THEN RAISE EXCEPTION '033: inconsistent reminder recipients'; END IF;
    IF EXISTS (SELECT FROM public.return_reminders JOIN public.claim_notifications USING (notification_id))
    THEN RAISE EXCEPTION '033: duplicate notification IDs'; END IF;
END;
$$;

CREATE SCHEMA media_fixture;
CREATE SCHEMA lf_archive;
REVOKE ALL ON SCHEMA media_fixture, lf_archive FROM PUBLIC;
ALTER TABLE public.media_members SET SCHEMA media_fixture;
ALTER TABLE public.media_sessions SET SCHEMA media_fixture;
ALTER TABLE public.media_uploads SET SCHEMA media_fixture;
GRANT USAGE ON SCHEMA media_fixture TO core_media;
GRANT SELECT ON ALL TABLES IN SCHEMA media_fixture TO core_media;
GRANT INSERT ON media_fixture.media_uploads TO core_media;

ALTER TABLE public.activity_notification_outbox SET SCHEMA lf_archive;
ALTER TABLE public.message_reports SET SCHEMA lf_archive;
ALTER TABLE public.message_notifications SET SCHEMA lf_archive;
ALTER TABLE public.return_dispute_reports SET SCHEMA lf_archive;
ALTER TABLE public.finder_response_details SET SCHEMA lf_archive;
REVOKE ALL ON ALL TABLES IN SCHEMA lf_archive FROM PUBLIC, core_identity, identity_worker, core_reader;

-- Only real submissions get a claim key. Older projections and responses
-- must not become addressable through the claim API.
ALTER TABLE public.post_interactions ADD COLUMN submitted_at timestamptz,
    ADD CONSTRAINT submission_kind CHECK (submitted_at IS NULL OR interaction_kind='claim');
UPDATE public.post_interactions i SET submitted_at=c.created_at
FROM public.claim_submissions c WHERE (i.interaction_kind,i.interaction_id,i.post_id)
    = (c.interaction_kind,c.claim_id,c.post_id);
ALTER TABLE public.post_interactions ADD COLUMN claim_id text COLLATE "C"
    GENERATED ALWAYS AS (CASE WHEN submitted_at IS NOT NULL THEN interaction_id END) STORED,
    ADD UNIQUE (claim_id,post_id);
CREATE INDEX submitted_by_post ON public.post_interactions(post_id,submitted_at DESC,claim_id DESC)
    WHERE submitted_at IS NOT NULL;
GRANT SELECT (submitted_at,claim_id) ON public.post_interactions TO core_identity;

ALTER TABLE public.claim_conversations DROP CONSTRAINT claim_conversations_claim_id_post_id_fkey,
    ADD FOREIGN KEY (claim_id,post_id) REFERENCES public.post_interactions(claim_id,post_id);
ALTER TABLE public.claim_verification_answers DROP CONSTRAINT claim_verification_answers_claim_id_post_id_fkey,
    ADD FOREIGN KEY (claim_id,post_id) REFERENCES public.post_interactions(claim_id,post_id);

-- Explicit public opt-in only. Never derive it from author-only coordinates.
ALTER TABLE public.posts ADD COLUMN public_subarea_id text
    CHECK (public_subarea_id IS NULL OR (type='found' AND length(public_subarea_id)>0));
UPDATE public.posts p SET public_subarea_id=s.subarea_id
FROM public.published_post_search_areas s WHERE s.post_id=p.post_id;
GRANT SELECT (public_subarea_id) ON public.posts TO core_identity, core_reader;

ALTER TABLE public.post_returns ADD UNIQUE (request_id,post_id,counterpart_id);
CREATE TABLE public.notifications (
    notification_id text COLLATE "C" PRIMARY KEY,
    event text NOT NULL,
    recipient_account_id uuid NOT NULL REFERENCES public.identity_accounts,
    created_at timestamptz(3) NOT NULL,
    post_id text COLLATE "C" NOT NULL,
    claim_id text COLLATE "C",
    request_id text COLLATE "C",
    hours integer,
    FOREIGN KEY (claim_id,post_id) REFERENCES public.post_interactions(claim_id,post_id),
    FOREIGN KEY (request_id,post_id,recipient_account_id)
        REFERENCES public.post_returns(request_id,post_id,counterpart_id),
    CHECK ((event IN ('newClaim','claimDecision') AND claim_id IS NOT NULL AND request_id IS NULL AND hours IS NULL)
        OR (event='returnReminder' AND claim_id IS NULL AND request_id IS NOT NULL AND hours IS NOT NULL AND hours IN (24,48)))
);
CREATE UNIQUE INDEX notification_claim_once ON public.notifications(claim_id,recipient_account_id) WHERE claim_id IS NOT NULL;
CREATE UNIQUE INDEX notification_reminder_once ON public.notifications(request_id,hours) WHERE request_id IS NOT NULL;
CREATE INDEX notification_inbox ON public.notifications(recipient_account_id,created_at DESC,notification_id DESC);
INSERT INTO public.notifications(notification_id,event,recipient_account_id,created_at,post_id,claim_id)
SELECT n.notification_id,n.event,n.recipient_account_id,n.created_at,c.post_id,n.claim_id
FROM public.claim_notifications n LEFT JOIN public.claim_submissions c USING(claim_id);
INSERT INTO public.notifications(notification_id,event,recipient_account_id,created_at,post_id,request_id,hours)
SELECT notification_id,'returnReminder',recipient_id,created_at,post_id,request_id,hours FROM public.return_reminders;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY notification_read ON public.notifications FOR SELECT TO core_identity
    USING (recipient_account_id = NULLIF(current_setting('app.notification_recipient',true),'')::uuid);
CREATE POLICY notification_claim_write ON public.notifications FOR INSERT TO core_identity
    WITH CHECK (event IN ('newClaim','claimDecision'));
GRANT SELECT,INSERT ON public.notifications TO core_identity;

CREATE OR REPLACE FUNCTION public.deliver_return_reminders() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
    INSERT INTO public.notifications (notification_id,event,request_id,post_id,recipient_account_id,hours,created_at)
    SELECT gen_random_uuid()::text,'returnReminder',r.request_id,r.post_id,r.counterpart_id,m.hours,statement_timestamp()
    FROM public.post_returns r CROSS JOIN (VALUES (24),(48)) AS m(hours)
    WHERE r.status='pending' AND r.started_at > statement_timestamp()-interval '72 hours'
      AND r.started_at <= statement_timestamp()-m.hours*interval '1 hour'
      AND NOT EXISTS (SELECT FROM public.notifications n WHERE n.request_id=r.request_id AND n.hours=m.hours)
    ORDER BY r.started_at,r.request_id,m.hours LIMIT 50 FOR SHARE OF r SKIP LOCKED
    ON CONFLICT (request_id,hours) WHERE request_id IS NOT NULL DO NOTHING;
$$;

-- Source keys are unique. Check every value before retiring each original.
DO $$
BEGIN
    IF EXISTS (SELECT claim_id,post_id,created_at FROM public.claim_submissions EXCEPT
               SELECT claim_id,post_id,submitted_at FROM public.post_interactions WHERE submitted_at IS NOT NULL)
    OR EXISTS (SELECT post_id,post_type,subarea_id FROM public.published_post_search_areas EXCEPT
               SELECT post_id,type,public_subarea_id FROM public.posts WHERE public_subarea_id IS NOT NULL)
    OR EXISTS (SELECT notification_id,event,claim_id,recipient_account_id,created_at FROM public.claim_notifications EXCEPT
               SELECT notification_id,event,claim_id,recipient_account_id,created_at FROM public.notifications WHERE claim_id IS NOT NULL)
    OR EXISTS (SELECT notification_id,request_id,post_id,recipient_id,hours,created_at FROM public.return_reminders EXCEPT
               SELECT notification_id,request_id,post_id,recipient_account_id,hours,created_at FROM public.notifications WHERE request_id IS NOT NULL)
    THEN RAISE EXCEPTION 'Workflow copy mismatch. Aborting migration 033'; END IF;
END;
$$;
DROP TABLE public.claim_submissions, public.published_post_search_areas, public.claim_notifications, public.return_reminders;
