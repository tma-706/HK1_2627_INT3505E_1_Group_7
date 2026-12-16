\set ON_ERROR_STOP on
-- Run as migration owner after 036, 037 or 038. Aggregate counts only.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
DO $$
DECLARE
    with_match_notifications boolean := EXISTS (
        SELECT FROM public.schema_migrations WHERE version = '037_lost_expiry_match_notifications');
    with_handover boolean := EXISTS (
        SELECT FROM public.schema_migrations WHERE version = '038_conversation_handover');
BEGIN
    IF (SELECT count(*) FROM public.schema_migrations
        WHERE version IN ('031_unified_returns','032_delivery','033_compact_workflow',
                          '034_found_public_description','035_cleanup_staging_schema',
                          '036_remove_legacy_schemas')) <> 6
        OR (SELECT count(*) FROM pg_tables WHERE schemaname='public') <> 41
        OR (SELECT count(*) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
            WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p')
              AND a.attnum>0 AND NOT a.attisdropped) <> (CASE WHEN with_handover THEN 310 WHEN with_match_notifications THEN 309 ELSE 306 END)
        OR (SELECT count(*) FROM pg_constraint
            WHERE connamespace='public'::regnamespace AND contype='f') <> (CASE WHEN with_match_notifications THEN 48 ELSE 47 END)
        OR NOT has_column_privilege('core_reader','public.posts','public_subarea_id','SELECT')
        OR NOT has_column_privilege('core_identity','public.post_interactions','submitted_at','SELECT')
        OR to_regnamespace('lf_archive') IS NOT NULL OR to_regnamespace('media_fixture') IS NOT NULL
        OR NOT has_table_privilege('core_identity','public.notifications','INSERT')
        OR NOT has_function_privilege('core_identity','public.deliver_return_reminders()','EXECUTE')
        OR NOT has_function_privilege('identity_worker','public.deliver_return_reminders()','EXECUTE')
        OR has_column_privilege('core_identity','public.claim_conversations','handover_first_agreed_by','UPDATE')
    THEN RAISE EXCEPTION 'Unexpected workflow version or permissions'; END IF;

    IF with_match_notifications THEN
        IF NOT has_function_privilege('core_identity','public.notify_match_suggestion(text,text)','EXECUTE')
           OR NOT has_function_privilege('identity_worker','public.notify_match_suggestion(text,text)','EXECUTE')
           OR NOT has_column_privilege('core_identity','public.posts','lost_renewed_until','UPDATE')
        THEN RAISE EXCEPTION 'Missing Lost search permissions'; END IF;
    END IF;

    IF with_handover AND (NOT has_column_privilege('core_identity','public.claim_conversations','ownership_confirmed_at','UPDATE')
        OR to_regclass('public.post_interactions_accepted_sender_idx') IS NULL)
    THEN RAISE EXCEPTION 'Missing handover permissions or index'; END IF;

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

COMMIT;
