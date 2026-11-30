CREATE TABLE public.geo_areas (
    area_id text PRIMARY KEY CHECK (length(area_id) > 0),
    label text NOT NULL CHECK (length(label) > 0),
    status text NOT NULL CHECK (status IN ('current', 'historical')),
    catalog_version text NOT NULL
);

INSERT INTO public.geo_areas (area_id, label, status, catalog_version) VALUES
    ('vnu-xuan-thuy', 'VNU Xuân Thủy', 'current', 'geo-v1'),
    ('library', 'Thư viện', 'historical', 'geo-v1'),
    ('gym', 'Nhà thi đấu', 'historical', 'geo-v1');

-- The current posts model holds one published projection per post. A missing
-- row means no confirmed location, including for all pre-GEO posts.
CREATE TABLE public.published_post_locations (
    post_id text COLLATE "C" PRIMARY KEY,
    post_type text NOT NULL,
    latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    radius_m double precision,
    campus_version text NOT NULL CHECK (length(campus_version) > 0),
    FOREIGN KEY (post_id, post_type) REFERENCES public.posts (post_id, type) ON DELETE CASCADE,
    CHECK (
        (post_type = 'found' AND radius_m IS NULL)
        OR (post_type = 'lost' AND radius_m IS NOT NULL
            AND radius_m > 0 AND radius_m < 'Infinity'::double precision)
    )
);

-- Keep pre-GEO queries compatible on the same table while limiting the
-- feed reader to the published rows it can expose.
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY posts_read ON public.posts FOR SELECT USING (
    current_user <> 'core_reader' OR (status = 'open' AND visibility = 'visible')
);
