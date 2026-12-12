ALTER TABLE public.post_drafts ADD COLUMN public_location_label text CHECK (public_location_label IS NULL OR (char_length(public_location_label) BETWEEN 1 AND 100 AND type = 'found'));
ALTER TABLE public.draft_text_reviews ADD COLUMN public_location_label_preview text CHECK (char_length(public_location_label_preview) BETWEEN 1 AND 100);
ALTER TABLE public.posts ADD COLUMN public_location_label text CHECK (public_location_label IS NULL OR (char_length(public_location_label) BETWEEN 1 AND 100 AND type = 'found'));
GRANT SELECT (public_location_label) ON public.posts TO core_reader, core_identity;
