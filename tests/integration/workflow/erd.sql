SELECT 'column', n.nspname, c.relname, a.attname, t.typname::text
FROM pg_namespace n
JOIN pg_class c ON c.relnamespace=n.oid
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
JOIN pg_type t ON t.oid=a.atttypid
WHERE n.nspname='public' AND c.relkind IN ('r','p')
UNION ALL
SELECT 'fk', n.nspname, c.relname, f.relname, pg_get_constraintdef(k.oid)
FROM pg_constraint k
JOIN pg_namespace n ON n.oid=k.connamespace
JOIN pg_class c ON c.oid=k.conrelid
JOIN pg_class f ON f.oid=k.confrelid
WHERE k.contype='f' AND n.nspname='public';
