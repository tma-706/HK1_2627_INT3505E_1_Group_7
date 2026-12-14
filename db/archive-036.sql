-- Run on the restored backup to get the value of archive_036_sha256.
-- Stable across COPY order. Include column names, values and table identities.
CREATE OR REPLACE FUNCTION pg_temp.archive_036_sha256() RETURNS text
LANGUAGE plpgsql SET search_path = pg_catalog SET timezone = 'UTC'
SET datestyle = 'ISO, MDY' SET bytea_output = 'hex' SET extra_float_digits = 3 AS $$
DECLARE
    t record;
    part text;
    manifest text := '';
BEGIN
    FOR t IN SELECT schemaname, tablename FROM pg_tables
             WHERE schemaname IN ('lf_archive','media_fixture')
             ORDER BY schemaname COLLATE "C", tablename COLLATE "C"
    LOOP
        EXECUTE format(
            'SELECT string_agg(h, '''' ORDER BY h COLLATE "C")
             FROM (SELECT encode(sha256(convert_to(to_jsonb(r)::text,''UTF8'')),''hex'') h
                   FROM %I.%I r) rows_to_check', t.schemaname, t.tablename)
        INTO part;
        IF part IS NOT NULL THEN
            manifest := manifest || t.schemaname || '.' || t.tablename || ':' || part || ';';
        END IF;
    END LOOP;
    IF manifest = '' THEN RETURN NULL; END IF;
    RETURN encode(sha256(convert_to(manifest,'UTF8')),'hex');
END $$;
