ALTER POLICY posts_read ON public.posts
    USING (current_user <> 'core_reader' OR (type = 'found' AND status = 'open' AND visibility = 'visible'));

CREATE OR REPLACE VIEW public.public_post_renditions AS
SELECT photo.post_id, photo.image_id, photo.position, photo.rendition_key
FROM public.published_post_photos photo JOIN public.posts post USING (post_id)
WHERE post.type = 'found' AND post.status = 'open' AND post.visibility = 'visible';

CREATE VIEW public.draft_photo_processing_policy AS
SELECT upload.upload_id, draft.type AS post_type
FROM public.draft_photo_uploads upload JOIN public.post_drafts draft USING (draft_id);

GRANT SELECT (post_id, image_id, position, rendition_key) ON public.published_post_photos TO core_identity;
GRANT SELECT ON public.draft_photo_processing_policy TO identity_worker;

UPDATE public.draft_photo_uploads upload
SET status = 'processing', attempts = 0, next_attempt_at = now(), updated_at = now(),
    lease_id = NULL, lease_until = NULL, regions = NULL, redaction_mode = NULL, failure_code = NULL
FROM public.post_drafts draft
WHERE upload.draft_id = draft.draft_id AND draft.type = 'lost'
  AND upload.status = 'awaitingRedaction' AND upload.source_version IS NOT NULL;
