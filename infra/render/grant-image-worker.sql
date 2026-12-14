\set ON_ERROR_STOP on
\getenv image_worker_password LF_IMAGE_WORKER_DB_PASSWORD
SELECT current_database() AS database_name \gset

-- Run as the migration owner in staging, after migration 019.
BEGIN;
SELECT 'CREATE ROLE core_image_worker LOGIN NOINHERIT'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'core_image_worker') \gexec
ALTER ROLE core_image_worker PASSWORD :'image_worker_password';
GRANT CONNECT ON DATABASE :"database_name" TO core_image_worker;
GRANT USAGE ON SCHEMA public TO core_image_worker;
GRANT SELECT (upload_id, content_type, size_bytes, sha256, source_version, rendition_key,
    status, updated_at, next_attempt_at, lease_id, lease_until, attempts, confirmation_expires_at, cleaned_at),
    UPDATE (rendition_key, status, failure_code, updated_at, next_attempt_at, lease_id, lease_until, attempts, cleaned_at)
    ON public.profile_uploads TO core_image_worker;
GRANT SELECT (upload_id, content_type, size_bytes, sha256, source_version, status, next_attempt_at, updated_at,
    attempts, lease_id, lease_until, confirmation_expires_at, upload_expires_at, cleaned_at),
    UPDATE (status, rendition_key, failure_code, updated_at, next_attempt_at, attempts,
    lease_id, lease_until, public_clues, cleaned_at)
    ON public.draft_photo_uploads TO core_image_worker;
GRANT SELECT ON public.attached_avatar_renditions, public.draft_photo_processing_policy TO core_image_worker;
-- The image worker also runs document jobs when the Python services are configured.
SELECT to_regclass('public.document_processing_jobs') IS NOT NULL AS document_processing_installed \gset
\if :document_processing_installed
    GRANT SELECT ON public.document_processing_sources, public.document_matching_sources,
        public.document_published_ocr TO core_image_worker;
    GRANT SELECT, UPDATE ON public.document_processing_jobs, public.post_match_outbox TO core_image_worker;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_post_profiles, public.document_match_suggestions TO core_image_worker;
    ALTER POLICY document_jobs_background ON public.document_processing_jobs TO identity_worker, core_image_worker;
    ALTER POLICY document_profiles_background ON public.document_post_profiles TO identity_worker, core_image_worker;
    ALTER POLICY document_suggestions_background ON public.document_match_suggestions TO identity_worker, core_image_worker;
\endif
SELECT to_regprocedure('public.notify_match_suggestion(text,text)') IS NOT NULL AS match_notifications_installed \gset
\if :match_notifications_installed
    GRANT EXECUTE ON FUNCTION public.notify_match_suggestion(text,text) TO core_image_worker;
\endif
COMMIT;
