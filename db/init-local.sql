\set ON_ERROR_STOP on
\getenv core_password CORE_DB_PASSWORD
SELECT current_database() AS database_name \gset

BEGIN;
SELECT pg_advisory_xact_lock(141501);
CREATE TABLE IF NOT EXISTS public.schema_migrations (version text PRIMARY KEY);
SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '001') AS apply_migration \gset
\if :apply_migration
    \ir migrations/001_public_posts.sql
    INSERT INTO public.schema_migrations VALUES ('001');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '002') AS apply_migration \gset
\if :apply_migration
    \ir migrations/002_private_media.sql
    INSERT INTO public.schema_migrations VALUES ('002');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '003') AS apply_migration \gset
\if :apply_migration
    \ir migrations/003_account_verification.sql
    INSERT INTO public.schema_migrations VALUES ('003');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '004') AS apply_migration \gset
\if :apply_migration
    \ir migrations/004_password_sessions.sql
    INSERT INTO public.schema_migrations VALUES ('004');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '005') AS apply_migration \gset
\if :apply_migration
    \ir migrations/005_password_reset.sql
    INSERT INTO public.schema_migrations VALUES ('005');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '006') AS apply_migration \gset
\if :apply_migration
    \ir migrations/006_personal_profiles.sql
    INSERT INTO public.schema_migrations VALUES ('006');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '007') AS apply_migration \gset
\if :apply_migration
    \ir migrations/007_my_posts.sql
    INSERT INTO public.schema_migrations VALUES ('007');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '008') AS apply_migration \gset
\if :apply_migration
    \ir migrations/008_geo.sql
    INSERT INTO public.schema_migrations VALUES ('008');
\endif

SELECT 'CREATE ROLE core_reader LOGIN' WHERE NOT EXISTS (
    SELECT FROM pg_roles WHERE rolname = 'core_reader'
) \gexec
ALTER ROLE core_reader PASSWORD :'core_password';
GRANT CONNECT ON DATABASE :"database_name" TO core_reader;
GRANT USAGE ON SCHEMA public TO core_reader;
REVOKE SELECT ON public.posts FROM core_reader;
GRANT SELECT (post_id, type, title, description, category_id, area_id, occurred_at, published_at,
    status, visibility, author_display_name, author_account_id, share_url, custody)
    ON public.posts TO core_reader;

\getenv identity_password IDENTITY_DB_PASSWORD
\getenv worker_password IDENTITY_WORKER_DB_PASSWORD
SELECT 'CREATE ROLE core_identity LOGIN' WHERE NOT EXISTS (
    SELECT FROM pg_roles WHERE rolname = 'core_identity'
) \gexec
SELECT 'CREATE ROLE identity_worker LOGIN' WHERE NOT EXISTS (
    SELECT FROM pg_roles WHERE rolname = 'identity_worker'
) \gexec
ALTER ROLE core_identity PASSWORD :'identity_password';
ALTER ROLE identity_worker PASSWORD :'worker_password';
GRANT CONNECT ON DATABASE :"database_name" TO core_identity, identity_worker;
GRANT USAGE ON SCHEMA public TO core_identity, identity_worker;
GRANT SELECT, INSERT ON public.identity_accounts, public.identity_verification_tokens,
    public.identity_email_receipts, public.identity_resend_windows TO core_identity;
GRANT UPDATE (verified_at, password_hash) ON public.identity_accounts TO core_identity;
REVOKE INSERT ON public.identity_accounts FROM core_identity;
GRANT INSERT (account_id, email_normalized, password_hash, verified_at) ON public.identity_accounts TO core_identity;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.identity_login_windows TO core_identity;
GRANT SELECT, DELETE ON public.identity_sessions TO core_identity;
GRANT INSERT (token_digest, account_id, issued_at, expires_at), UPDATE (revoked_at)
    ON public.identity_sessions TO core_identity;
GRANT UPDATE (consumed_at) ON public.identity_verification_tokens TO core_identity;
GRANT UPDATE (accepted_at) ON public.identity_resend_windows TO core_identity;
GRANT INSERT ON public.identity_email_jobs TO core_identity;
GRANT SELECT (account_id, email_normalized, verified_at) ON public.identity_accounts TO identity_worker;
GRANT SELECT (token_digest, account_id, expires_at) ON public.identity_verification_tokens TO identity_worker;
GRANT SELECT, UPDATE ON public.identity_email_jobs TO identity_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.identity_password_reset_windows TO core_identity;
GRANT SELECT, INSERT, UPDATE (consumed_at, revoked_at) ON public.identity_password_reset_tokens TO core_identity;
GRANT INSERT ON public.identity_password_reset_jobs TO core_identity;
GRANT SELECT (moderation_until) ON public.identity_accounts TO identity_worker;
GRANT SELECT (token_digest, account_id, expires_at, consumed_at, revoked_at)
    ON public.identity_password_reset_tokens TO identity_worker;
GRANT SELECT, UPDATE (encrypted_token, state, attempts, next_attempt_at, lease_id, lease_until, terminal_reason)
    ON public.identity_password_reset_jobs TO identity_worker;

SELECT 'CREATE ROLE profile_audit_reader NOLOGIN' WHERE NOT EXISTS (
    SELECT FROM pg_roles WHERE rolname = 'profile_audit_reader'
) \gexec
GRANT USAGE ON SCHEMA public TO profile_audit_reader;
GRANT SELECT ON public.profile_audit TO profile_audit_reader;
GRANT SELECT ON public.public_profile_authors, public.attached_avatar_renditions TO core_reader;
REVOKE UPDATE ON public.personal_profiles FROM core_identity;
GRANT SELECT, INSERT, UPDATE (display_name, avatar_upload_id, avatar_public_id)
    ON public.personal_profiles TO core_identity;
REVOKE SELECT, INSERT ON public.profile_uploads FROM core_identity;
GRANT SELECT (upload_id, account_id, idempotency_key, content_type, size_bytes, sha256, form_fields,
    upload_expires_at, confirmation_expires_at, updated_at, status, failure_code),
    INSERT (upload_id, account_id, idempotency_key, content_type, size_bytes, sha256, form_fields,
    upload_expires_at, confirmation_expires_at, updated_at),
    UPDATE (source_version, status, updated_at, next_attempt_at)
    ON public.profile_uploads TO core_identity;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.password_change_windows TO core_identity;
GRANT INSERT ON public.profile_audit, public.password_change_mail_jobs TO core_identity;
GRANT SELECT, UPDATE (state, attempts, next_attempt_at, lease_id, lease_until)
    ON public.password_change_mail_jobs TO identity_worker;
GRANT SELECT (upload_id, content_type, size_bytes, sha256, source_version, rendition_key,
    status, updated_at, next_attempt_at, lease_id, lease_until, attempts, confirmation_expires_at, cleaned_at),
    UPDATE (rendition_key, status, failure_code, updated_at, next_attempt_at, lease_id, lease_until, attempts, cleaned_at)
    ON public.profile_uploads TO identity_worker;
GRANT SELECT ON public.attached_avatar_renditions TO identity_worker;

GRANT SELECT (post_id, type, title, description, category_id, area_id, occurred_at,
    published_at, status, visibility, custody, author_account_id, private_note)
    ON public.posts TO core_identity;
GRANT SELECT (interaction_kind, interaction_id, post_id, status, author_readable)
    ON public.post_interactions TO core_identity;
GRANT SELECT ON public.post_interaction_events TO core_identity;
GRANT SELECT (post_id, latitude, longitude, radius_m) ON public.published_post_locations TO core_identity;

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '009') AS apply_migration \gset
\if :apply_migration
    \ir migrations/009_found_publication.sql
    INSERT INTO public.schema_migrations VALUES ('009');
\endif

GRANT SELECT, INSERT, UPDATE ON public.post_drafts, public.draft_text_reviews, public.draft_photo_uploads TO core_identity;
GRANT SELECT, INSERT, DELETE ON public.draft_verification_questions TO core_identity;
GRANT INSERT ON public.posts, public.published_post_locations, public.published_verification_questions,
    public.published_post_photos, public.post_match_outbox TO core_identity;
GRANT SELECT ON public.public_post_renditions TO core_reader, core_identity;
GRANT SELECT (upload_id, content_type, size_bytes, sha256, source_version, status, next_attempt_at,
    attempts, lease_id, lease_until) ON public.draft_photo_uploads TO identity_worker;
GRANT UPDATE (status, rendition_key, failure_code, updated_at, next_attempt_at, attempts,
    lease_id, lease_until, public_clues) ON public.draft_photo_uploads TO identity_worker;

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '010') AS apply_migration \gset
\if :apply_migration
    \ir migrations/010_lost_post_privacy.sql
    INSERT INTO public.schema_migrations VALUES ('010');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '011') AS apply_migration \gset
\if :apply_migration
    \ir migrations/011_verification_claims.sql
    INSERT INTO public.schema_migrations VALUES ('011');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '012') AS apply_migration \gset
\if :apply_migration
    \ir migrations/012_public_search_areas.sql
    INSERT INTO public.schema_migrations VALUES ('012');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '013') AS apply_migration \gset
\if :apply_migration
    \ir migrations/013_lost_time_range.sql
    INSERT INTO public.schema_migrations VALUES ('013');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '014') AS apply_migration \gset
\if :apply_migration
    \ir migrations/014_public_location_label.sql
    INSERT INTO public.schema_migrations VALUES ('014');
\endif

GRANT SELECT (public_location_label) ON public.posts TO core_reader, core_identity;

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '015') AS apply_migration \gset
\if :apply_migration
    \ir migrations/015_short_text_content.sql
    INSERT INTO public.schema_migrations VALUES ('015');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '016') AS apply_migration \gset
\if :apply_migration
    \ir migrations/016_disable_manual_photo_redaction.sql
    INSERT INTO public.schema_migrations VALUES ('016');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '017') AS apply_migration \gset
\if :apply_migration
    \ir migrations/017_claim_conversations.sql
    INSERT INTO public.schema_migrations VALUES ('017');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '018') AS apply_migration \gset
\if :apply_migration
    \ir migrations/018_uc19_integrations.sql
    INSERT INTO public.schema_migrations VALUES ('018');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '019') AS apply_migration \gset
\if :apply_migration
    \ir migrations/019_draft_upload_cleanup.sql
    INSERT INTO public.schema_migrations VALUES ('019');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '020') AS apply_migration \gset
\if :apply_migration
    \ir migrations/020_post_returns.sql
    INSERT INTO public.schema_migrations VALUES ('020');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '021_cancel_conversation_match') AS apply_migration \gset
\if :apply_migration
    \ir migrations/021_cancel_conversation_match.sql
    INSERT INTO public.schema_migrations VALUES ('021_cancel_conversation_match');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '022_remove_admin_permissions') AS apply_migration \gset
\if :apply_migration
    \ir migrations/022_remove_admin_permissions.sql
    INSERT INTO public.schema_migrations VALUES ('022_remove_admin_permissions');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '024_handover_release') AS apply_migration \gset
\if :apply_migration
    \ir migrations/024_handover_release.sql
    INSERT INTO public.schema_migrations VALUES ('024_handover_release');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '025') AS apply_migration \gset
\if :apply_migration
    \ir migrations/025_identity_email_otp.sql
    INSERT INTO public.schema_migrations VALUES ('025');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '026') AS apply_migration \gset
\if :apply_migration
    \ir migrations/026_password_reset_grant.sql
    INSERT INTO public.schema_migrations VALUES ('026');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '027') AS apply_migration \gset
\if :apply_migration
    \ir migrations/027_google_identity.sql
    INSERT INTO public.schema_migrations VALUES ('027');
\endif
SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '028') AS apply_migration \gset
\if :apply_migration
    \ir migrations/028_independent_google_accounts.sql
    INSERT INTO public.schema_migrations VALUES ('028');
\endif


SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '029_document_processing_matching') AS apply_migration \gset
\if :apply_migration
    \ir migrations/029_document_processing_matching.sql
    INSERT INTO public.schema_migrations VALUES ('029_document_processing_matching');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '030_dismissed_found_posts') AS apply_migration \gset
\if :apply_migration
    \ir migrations/030_dismissed_found_posts.sql
    INSERT INTO public.schema_migrations VALUES ('030_dismissed_found_posts');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '031_unified_returns') AS apply_migration \gset
\if :apply_migration
    \ir migrations/031_unified_returns.sql
    INSERT INTO public.schema_migrations VALUES ('031_unified_returns');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '032_delivery') AS apply_migration \gset
\if :apply_migration
    \ir migrations/032_delivery.sql
    INSERT INTO public.schema_migrations VALUES ('032_delivery');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '033_compact_workflow') AS apply_migration \gset
\if :apply_migration
    -- Historical 033 grants require a role only during the upgrade.
    SELECT 'CREATE ROLE core_media NOLOGIN' WHERE NOT EXISTS (
        SELECT FROM pg_roles WHERE rolname='core_media'
    ) \gexec
    \ir migrations/033_compact_workflow.sql
    INSERT INTO public.schema_migrations VALUES ('033_compact_workflow');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '034_found_public_description') AS apply_migration \gset
\if :apply_migration
    \ir migrations/034_found_public_description.sql
    INSERT INTO public.schema_migrations VALUES ('034_found_public_description');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '035_cleanup_staging_schema') AS apply_migration \gset
\if :apply_migration
    \ir migrations/035_cleanup_staging_schema.sql
    INSERT INTO public.schema_migrations VALUES ('035_cleanup_staging_schema');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '036_remove_legacy_schemas') AS apply_migration \gset
\if :apply_migration
    \ir apply-036.sql
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '037_lost_expiry_match_notifications') AS apply_migration \gset
\if :apply_migration
    \ir migrations/037_lost_expiry_match_notifications.sql
    INSERT INTO public.schema_migrations VALUES ('037_lost_expiry_match_notifications');
\endif

SELECT NOT EXISTS (SELECT FROM public.schema_migrations WHERE version = '038_conversation_handover') AS apply_migration \gset
\if :apply_migration
    \ir migrations/038_conversation_handover.sql
    INSERT INTO public.schema_migrations VALUES ('038_conversation_handover');
\endif

GRANT SELECT (public_subarea_id) ON public.posts TO core_reader, core_identity;
COMMIT;
