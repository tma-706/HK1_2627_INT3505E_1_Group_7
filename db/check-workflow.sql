\set ON_ERROR_STOP on
-- Run as migration owner after 033. Aggregate counts only.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
DO $$
BEGIN
    IF (SELECT count(*) FROM public.schema_migrations
        WHERE version IN ('031_unified_returns','032_delivery','033_compact_workflow')) <> 3
        OR NOT has_column_privilege('core_reader','public.posts','public_subarea_id','SELECT')
        OR NOT has_column_privilege('core_identity','public.post_interactions','submitted_at','SELECT')
        OR has_schema_privilege('core_identity','lf_archive','USAGE')
        OR NOT has_table_privilege('core_identity','public.notifications','INSERT')
        OR NOT has_function_privilege('core_identity','public.deliver_return_reminders()','EXECUTE')
        OR NOT has_function_privilege('identity_worker','public.deliver_return_reminders()','EXECUTE')
        OR has_column_privilege('core_identity','public.claim_conversations','handover_first_agreed_by','UPDATE')
    THEN RAISE EXCEPTION 'Unexpected workflow version or permissions'; END IF;

    IF EXISTS (SELECT FROM public.posts p
        LEFT JOIN public.post_returns r ON p.post_id = r.post_id AND r.status = 'pending'
        WHERE (p.status='pendingReturnConfirmation') <> (r.request_id IS NOT NULL))
    OR EXISTS (SELECT FROM public.post_returns r
        JOIN public.posts p USING (post_id)
        JOIN public.post_interactions i USING (post_id, interaction_kind, interaction_id)
        WHERE (r.status='confirmed' AND p.status <> 'returned')
           OR (r.status='pending' AND (i.status NOT IN ('approved','accepted') OR p.author_account_id IS NULL
               OR p.author_account_id NOT IN (r.initiator_id,r.counterpart_id)
               OR i.sender_account_id NOT IN (r.initiator_id,r.counterpart_id))))
    THEN RAISE EXCEPTION 'Inconsistent post, match or return'; END IF;
END;
$$;

SELECT count(*) AS pending, count(*) FILTER (WHERE started_at <= now()-interval '72 hours') AS expired,
    count(*) FILTER (WHERE started_at <= now()-interval '168 hours') AS needs_review
FROM public.post_returns WHERE status='pending';

SELECT delivery_status, count(*) AS jobs,
    count(*) FILTER (WHERE delivery_status='processing' AND lease_until<now()) AS expired_leases,
    count(*) FILTER (WHERE delivery_status='queued' AND next_attempt_at<=now() AND s.post_id IS NOT NULL) AS due,
    count(*) FILTER (WHERE delivery_status='queued' AND s.post_id IS NULL) AS unavailable_source
FROM public.post_match_outbox o LEFT JOIN public.document_matching_sources s USING(post_id,revision)
WHERE delivery_status IN ('queued','processing','failed') GROUP BY delivery_status;

SELECT event, count(*) AS historical_events, max(created_at) AS last_created
FROM lf_archive.activity_notification_outbox GROUP BY event;
COMMIT;
