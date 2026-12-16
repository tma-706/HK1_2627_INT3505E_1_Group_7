-- Run in a transaction after db/archive-036.sql. Empty fresh installs need no backup token.
-- Explicit names and RESTRICT protect unexpected objects and external dependencies.
DO $$
DECLARE
    fingerprint text;
    extra_count int;
BEGIN
    IF NOT EXISTS (SELECT FROM public.schema_migrations WHERE version='035_cleanup_staging_schema')
    THEN RAISE EXCEPTION '036: expected 035'; END IF;

    LOCK TABLE lf_archive.activity_notification_outbox, lf_archive.finder_response_details,
        lf_archive.message_notifications, lf_archive.message_reports,
        lf_archive.return_dispute_reports, media_fixture.media_uploads,
        media_fixture.media_sessions, media_fixture.media_members IN ACCESS EXCLUSIVE MODE;
    SELECT count(*) INTO extra_count FROM pg_catalog.pg_tables WHERE schemaname='lf_archive'
        AND tablename IN ('push_deliveries','push_devices','push_events','return_activity',
                         'uc10_interactions','uc10_returns','uc10_staging_reconcile_backup');
    IF extra_count NOT IN (0,7) THEN RAISE EXCEPTION '036: incomplete UC10 archive'; END IF;
    IF extra_count=7 THEN
        LOCK TABLE lf_archive.push_deliveries, lf_archive.push_devices, lf_archive.push_events,
            lf_archive.return_activity, lf_archive.uc10_interactions, lf_archive.uc10_returns,
            lf_archive.uc10_staging_reconcile_backup IN ACCESS EXCLUSIVE MODE;
    END IF;

    fingerprint := pg_temp.archive_036_sha256();
    IF fingerprint IS NOT NULL AND fingerprint IS DISTINCT FROM current_setting('app.archive_036_sha256',true)
    THEN RAISE EXCEPTION '036: missing or mismatched restored backup fingerprint'; END IF;

    IF extra_count=7 THEN
        DROP TABLE lf_archive.push_deliveries, lf_archive.push_devices, lf_archive.push_events,
            lf_archive.return_activity, lf_archive.uc10_interactions, lf_archive.uc10_returns,
            lf_archive.uc10_staging_reconcile_backup RESTRICT;
    END IF;
    DROP TABLE lf_archive.activity_notification_outbox, lf_archive.finder_response_details,
        lf_archive.message_notifications, lf_archive.message_reports,
        lf_archive.return_dispute_reports, media_fixture.media_uploads,
        media_fixture.media_sessions, media_fixture.media_members RESTRICT;
    DROP SCHEMA lf_archive RESTRICT;
    DROP SCHEMA media_fixture RESTRICT;
END $$;
