ALTER TABLE public.draft_photo_uploads ADD COLUMN cleaned_at timestamptz;

CREATE INDEX draft_photo_upload_cleanup_idx
    ON public.draft_photo_uploads (confirmation_expires_at, upload_id)
    WHERE status IN ('pendingUpload', 'ready', 'rejected', 'failed', 'expired') AND cleaned_at IS NULL;
