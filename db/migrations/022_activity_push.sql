ALTER TABLE public.push_events DROP CONSTRAINT push_events_event_type_check;
ALTER TABLE public.push_events ADD CONSTRAINT push_events_event_type_check CHECK (event_type IN (
    'developmentTest', 'newClaim', 'claimApproved', 'claimDecision', 'newFinderResponse',
    'finderResponseAccepted', 'finderResponseDecision', 'newMessage', 'returnReminder'
));

CREATE OR REPLACE FUNCTION public.deliver_return_reminders() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
    WITH due AS (
        SELECT r.request_id, r.post_id, r.counterpart_id, m.hours, r.started_at,
            clock_timestamp() AS created_at, r.finished_at
        FROM public.post_returns r CROSS JOIN (VALUES (24), (48)) AS m(hours)
        WHERE r.started_at + m.hours * interval '1 hour' <= clock_timestamp()
          AND (r.finished_at IS NULL OR r.finished_at > r.started_at + m.hours * interval '1 hour')
          AND NOT EXISTS (
            SELECT FROM public.return_reminders sent WHERE sent.request_id = r.request_id AND sent.hours = m.hours)
        ORDER BY r.started_at + m.hours * interval '1 hour', r.request_id LIMIT 50
        FOR SHARE OF r SKIP LOCKED
    ), recorded AS (
        INSERT INTO public.return_reminders (request_id, post_id, recipient_id, hours, created_at)
        SELECT request_id, post_id, counterpart_id, hours, created_at FROM due
        ON CONFLICT (request_id, hours) DO NOTHING
        RETURNING notification_id, request_id, recipient_id, hours
    )
    INSERT INTO public.push_events (event_id, recipient_id, event_type)
    SELECT recorded.notification_id::uuid, recorded.recipient_id, 'returnReminder'
    FROM recorded JOIN due USING (request_id, hours)
    WHERE due.finished_at IS NULL AND due.created_at < due.started_at + interval '72 hours'
    ON CONFLICT DO NOTHING;
$$;
