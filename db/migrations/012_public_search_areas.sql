-- Public search opt-ins are separate from author-only locations and legacy area IDs.
CREATE TABLE public.published_post_search_areas (
    post_id text COLLATE "C" PRIMARY KEY,
    post_type text NOT NULL DEFAULT 'found' CHECK (post_type = 'found'),
    subarea_id text NOT NULL CHECK (length(subarea_id) > 0),
    FOREIGN KEY (post_id, post_type) REFERENCES public.posts (post_id, type) ON DELETE CASCADE
);
GRANT SELECT (post_id, subarea_id) ON public.published_post_search_areas TO core_reader;
