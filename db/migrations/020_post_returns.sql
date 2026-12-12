ALTER TABLE public.posts ADD COLUMN lifecycle_changed_at timestamptz(3);
CREATE POLICY post_lifecycle_write ON public.posts FOR UPDATE TO core_identity
    USING (true) WITH CHECK (true);
GRANT SELECT (lifecycle_changed_at), UPDATE (status, lifecycle_changed_at) ON public.posts TO core_identity;

CREATE TABLE public.post_returns (
    request_id text COLLATE "C" PRIMARY KEY,
    post_id text COLLATE "C" NOT NULL,
    interaction_kind text NOT NULL,
    interaction_id text COLLATE "C" NOT NULL,
    initiator_id uuid NOT NULL REFERENCES public.identity_accounts,
    counterpart_id uuid NOT NULL REFERENCES public.identity_accounts,
    started_at timestamptz(3) NOT NULL,
    finished_at timestamptz(3),
    status text NOT NULL CHECK (status IN ('pending', 'confirmed', 'cancelled')),
    initiator_consent boolean,
    counterpart_consent boolean,
    FOREIGN KEY (interaction_kind, interaction_id, post_id)
        REFERENCES public.post_interactions (interaction_kind, interaction_id, post_id),
    CHECK (initiator_id <> counterpart_id),
    CHECK ((status = 'pending') = (finished_at IS NULL))
);
CREATE UNIQUE INDEX one_pending_post_return ON public.post_returns (post_id) WHERE status = 'pending';
GRANT SELECT, INSERT, UPDATE (finished_at, status, initiator_consent, counterpart_consent)
    ON public.post_returns TO core_identity;

CREATE TABLE public.return_review_readers (
    account_id uuid PRIMARY KEY REFERENCES public.identity_accounts
);
GRANT SELECT ON public.return_review_readers TO core_identity;

CREATE TABLE public.return_dispute_reports (
    report_id text COLLATE "C" PRIMARY KEY,
    request_id text COLLATE "C" NOT NULL REFERENCES public.post_returns,
    reporter_id uuid NOT NULL REFERENCES public.identity_accounts,
    note text,
    created_at timestamptz(3) NOT NULL,
    UNIQUE (request_id, reporter_id)
);
GRANT SELECT, INSERT ON public.return_dispute_reports TO core_identity;

CREATE TABLE public.return_reminders (
    notification_id text COLLATE "C" PRIMARY KEY DEFAULT gen_random_uuid()::text,
    request_id text COLLATE "C" NOT NULL REFERENCES public.post_returns,
    post_id text COLLATE "C" NOT NULL REFERENCES public.posts,
    recipient_id uuid NOT NULL REFERENCES public.identity_accounts,
    hours integer NOT NULL CHECK (hours IN (24, 48)),
    created_at timestamptz(3) NOT NULL,
    UNIQUE (request_id, hours)
);
CREATE INDEX return_reminders_recipient ON public.return_reminders
    (recipient_id, created_at DESC, notification_id DESC);
GRANT SELECT ON public.return_reminders TO core_identity;
CREATE FUNCTION public.deliver_return_reminders() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
    INSERT INTO public.return_reminders (request_id, post_id, recipient_id, hours, created_at)
    SELECT r.request_id, r.post_id, r.counterpart_id, m.hours, clock_timestamp()
    FROM public.post_returns r CROSS JOIN (VALUES (24), (48)) AS m(hours)
    WHERE r.started_at + m.hours * interval '1 hour' <= clock_timestamp()
      AND (r.finished_at IS NULL OR r.finished_at > r.started_at + m.hours * interval '1 hour')
      AND NOT EXISTS (
        SELECT FROM public.return_reminders sent WHERE sent.request_id = r.request_id AND sent.hours = m.hours)
    ORDER BY r.started_at + m.hours * interval '1 hour', r.request_id LIMIT 50
    FOR SHARE OF r SKIP LOCKED
    ON CONFLICT (request_id, hours) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.deliver_return_reminders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.deliver_return_reminders() TO identity_worker;
