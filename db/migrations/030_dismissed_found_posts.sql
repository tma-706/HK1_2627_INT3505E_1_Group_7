CREATE TABLE public.dismissed_found_posts (
    account_id uuid NOT NULL REFERENCES public.identity_accounts(account_id) ON DELETE CASCADE,
    found_post_id text COLLATE "C" NOT NULL,
    post_type text NOT NULL DEFAULT 'found' CHECK (post_type = 'found'),
    PRIMARY KEY (account_id, found_post_id),
    FOREIGN KEY (found_post_id, post_type) REFERENCES public.posts(post_id, type) ON DELETE CASCADE
);

ALTER TABLE public.dismissed_found_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY dismissed_found_posts_owner ON public.dismissed_found_posts TO core_identity
    USING (account_id = NULLIF(current_setting('app.found_post_viewer', true), '')::uuid)
    WITH CHECK (account_id = NULLIF(current_setting('app.found_post_viewer', true), '')::uuid);
GRANT SELECT, INSERT, DELETE ON public.dismissed_found_posts TO core_identity;

GRANT SELECT ON public.public_profile_authors TO core_identity;
GRANT SELECT (author_display_name) ON public.posts TO core_identity;
GRANT SELECT (post_id, subarea_id) ON public.published_post_search_areas TO core_identity;
