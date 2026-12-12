ALTER TABLE public.post_drafts ADD COLUMN occurred_until timestamptz
    CHECK (occurred_until IS NULL OR (type = 'lost' AND occurred_until >= occurred_at));
ALTER TABLE public.posts ADD COLUMN occurred_until timestamptz
    CHECK (occurred_until IS NULL OR (type = 'lost' AND occurred_until >= occurred_at));
GRANT SELECT (occurred_until) ON public.posts TO core_identity;
