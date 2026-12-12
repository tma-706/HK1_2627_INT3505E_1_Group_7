-- Preserve each image's identity when a post contains several OCR document groups.
-- Existing v1 published OCR remains readable; new publication approvals require v2 in Core.
CREATE OR REPLACE VIEW public.document_published_ocr WITH (security_barrier = true) AS
SELECT p.post_id, j.ocr_private->'documents' AS documents, p.image_id
FROM public.document_processing_jobs j JOIN public.published_post_photos p ON p.image_id=j.upload_id
JOIN public.document_matching_sources s ON s.post_id=p.post_id
WHERE j.status='approved' AND j.policy_version IN ('document-redaction-v1','document-redaction-v2')
  AND j.rendition_key=p.rendition_key;

-- Rebuild active profiles after changing identity grouping/category matching rules.
INSERT INTO public.post_match_outbox (event_id,post_id,revision)
SELECT gen_random_uuid(),post_id,revision FROM public.document_matching_sources
ON CONFLICT (post_id,revision) DO UPDATE SET delivery_status='queued',attempts=0,
    next_attempt_at=now(),lease_id=NULL,lease_until=NULL;
