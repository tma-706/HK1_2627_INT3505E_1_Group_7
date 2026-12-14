DO $$
BEGIN
  IF (SELECT count(*) FROM pg_tables WHERE schemaname='public') <> 41
     OR (SELECT count(*) FROM pg_tables WHERE schemaname='lf_archive') <> 5
     OR (SELECT count(*) FROM pg_tables WHERE schemaname='media_fixture') <> 3
     OR NOT EXISTS(SELECT FROM lf_archive.message_reports WHERE report_id='history')
     OR NOT EXISTS(SELECT FROM posts WHERE post_id='legacy-pending' AND public_subarea_id='xuan-thuy-library')
     OR NOT EXISTS(SELECT FROM post_interactions WHERE claim_id='legacy-pending' AND submitted_at='2026-01-01 12:00:00.123456+00')
     OR NOT EXISTS(SELECT FROM notifications WHERE notification_id='prior-reminder' AND hours=24)
     OR has_schema_privilege('core_identity','lf_archive','USAGE')
     OR has_schema_privilege('core_reader','media_fixture','USAGE')
     OR has_column_privilege('core_reader','posts','private_note','SELECT')
  THEN RAISE EXCEPTION 'Migration 033 data or grants mismatch'; END IF;
END;
$$;
SET ROLE core_media;
DO $$
BEGIN
  IF NOT EXISTS(SELECT FROM media_fixture.media_sessions JOIN media_fixture.media_members USING(member_id)
     WHERE token_hash='fixture-token' AND email_verified) THEN RAISE EXCEPTION 'Missing media fixture'; END IF;
END;
$$;
RESET ROLE;
SET ROLE core_identity;
DO $$
BEGIN
  IF EXISTS(SELECT FROM notifications) THEN RAISE EXCEPTION 'Inbox visible without viewer'; END IF;
END;
$$;
RESET ROLE;
