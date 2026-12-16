ALTER TABLE public.posts
    DROP CONSTRAINT posts_description_check,
    ADD CONSTRAINT posts_description_check
        CHECK (length(description) BETWEEN (CASE WHEN type = 'found' THEN 0 ELSE 1 END) AND 2000);

ALTER TABLE public.post_drafts
    DROP CONSTRAINT post_drafts_description_check,
    ADD CONSTRAINT post_drafts_description_check
        CHECK (length(description) BETWEEN (CASE WHEN type = 'found' THEN 0 ELSE 1 END) AND 2000);

UPDATE public.posts
SET description = ''
WHERE type = 'found' AND btrim(description) = 'Bài báo nhặt đồ trong khuôn viên.';

UPDATE public.post_drafts
SET description = ''
WHERE type = 'found' AND btrim(description) = 'Bài báo nhặt đồ trong khuôn viên.';

UPDATE public.draft_text_reviews review
SET description_preview = ''
FROM public.post_drafts draft
WHERE draft.draft_id = review.draft_id AND draft.type = 'found'
  AND btrim(review.description_preview) = 'Bài báo nhặt đồ trong khuôn viên.';
