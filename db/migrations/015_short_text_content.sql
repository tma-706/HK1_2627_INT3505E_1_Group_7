ALTER TABLE public.posts
    DROP CONSTRAINT posts_title_check,
    DROP CONSTRAINT posts_description_check,
    ADD CONSTRAINT posts_title_check CHECK (length(title) BETWEEN 1 AND 100),
    ADD CONSTRAINT posts_description_check CHECK (length(description) BETWEEN 1 AND 2000);

ALTER TABLE public.post_drafts
    DROP CONSTRAINT post_drafts_title_check,
    DROP CONSTRAINT post_drafts_description_check,
    ADD CONSTRAINT post_drafts_title_check CHECK (length(title) BETWEEN 1 AND 100),
    ADD CONSTRAINT post_drafts_description_check CHECK (length(description) BETWEEN 1 AND 2000);

ALTER TABLE public.draft_verification_questions
    DROP CONSTRAINT draft_verification_questions_text_check,
    ADD CONSTRAINT draft_verification_questions_text_check CHECK (length(text) BETWEEN 1 AND 200);

ALTER TABLE public.published_verification_questions
    DROP CONSTRAINT published_verification_questions_text_check,
    ADD CONSTRAINT published_verification_questions_text_check CHECK (length(text) BETWEEN 1 AND 200);

ALTER TABLE public.personal_profiles
    DROP CONSTRAINT personal_profiles_display_name_check,
    ADD CONSTRAINT personal_profiles_display_name_check CHECK (char_length(display_name) BETWEEN 1 AND 50);
