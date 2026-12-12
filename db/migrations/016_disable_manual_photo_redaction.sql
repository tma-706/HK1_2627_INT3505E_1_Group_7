UPDATE public.draft_photo_uploads
SET status = CASE WHEN source_version IS NOT NULL THEN 'processing' ELSE 'failed' END,
    failure_code = CASE WHEN source_version IS NOT NULL THEN NULL ELSE 'PROCESSING_UNAVAILABLE' END,
    attempts = 0, next_attempt_at = now(), updated_at = now(), lease_id = NULL, lease_until = NULL
WHERE status = 'awaitingRedaction';

ALTER TABLE public.draft_photo_uploads
    DROP CONSTRAINT draft_photo_uploads_status_check,
    ADD CONSTRAINT draft_photo_uploads_status_check
        CHECK (status IN ('pendingUpload', 'processing', 'ready', 'rejected', 'failed', 'expired')),
    DROP COLUMN regions,
    DROP COLUMN redaction_mode;
