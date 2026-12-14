-- Include within an existing transaction using psql -v ON_ERROR_STOP=1.
\ir archive-036.sql
\if :{?archive_036_sha256}
    SET LOCAL app.archive_036_sha256 = :'archive_036_sha256';
\endif
\ir migrations/036_remove_legacy_schemas.sql
INSERT INTO public.schema_migrations VALUES ('036_remove_legacy_schemas');
