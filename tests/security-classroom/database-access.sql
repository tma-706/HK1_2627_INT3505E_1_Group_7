BEGIN READ ONLY;

WITH checks(id, observed, expected) AS (
    VALUES
        ('READER-PUBLIC-POST-ID',
         has_column_privilege('core_reader', 'public.posts', 'post_id', 'SELECT'), true),
        ('READER-NO-PRIVATE-NOTE',
         has_column_privilege('core_reader', 'public.posts', 'private_note', 'SELECT'), false),
        ('READER-NO-POST-WRITES',
         has_table_privilege('core_reader', 'public.posts', 'INSERT,UPDATE,DELETE,TRUNCATE')
         OR has_any_column_privilege('core_reader', 'public.posts', 'INSERT,UPDATE'), false),
        ('READER-NO-IDENTITY-ACCOUNTS',
         has_any_column_privilege('core_reader', 'public.identity_accounts', 'SELECT'), false),
        ('IDENTITY-PROFILE-NAME-WRITE',
         has_column_privilege('core_identity', 'public.personal_profiles', 'display_name', 'UPDATE'), true),
        ('IDENTITY-NO-PROFILE-OWNER-WRITE',
         has_column_privilege('core_identity', 'public.personal_profiles', 'account_id', 'UPDATE'), false),
        ('IDENTITY-SESSION-REVOCATION',
         has_column_privilege('core_identity', 'public.identity_sessions', 'revoked_at', 'UPDATE'), true),
        ('IDENTITY-NO-SESSION-OWNER-WRITE',
         has_column_privilege('core_identity', 'public.identity_sessions', 'account_id', 'UPDATE'), false),
        ('WORKER-EMAIL-READ',
         has_column_privilege('identity_worker', 'public.identity_accounts', 'email_normalized', 'SELECT'), true),
        ('WORKER-NO-PASSWORD-HASH',
         has_column_privilege('identity_worker', 'public.identity_accounts', 'password_hash', 'SELECT'), false),
        ('WORKER-RENDITION-WRITE',
         has_column_privilege('identity_worker', 'public.draft_photo_uploads', 'rendition_key', 'UPDATE'), true),
        ('WORKER-NO-UPLOAD-OWNER-WRITE',
         has_column_privilege('identity_worker', 'public.draft_photo_uploads', 'draft_id', 'UPDATE'), false),
        ('AUDITOR-AUDIT-READ',
         has_table_privilege('profile_audit_reader', 'public.profile_audit', 'SELECT'), true),
        ('AUDITOR-NO-AUDIT-WRITE',
         has_table_privilege('profile_audit_reader', 'public.profile_audit', 'INSERT,UPDATE,DELETE,TRUNCATE')
         OR has_any_column_privilege('profile_audit_reader', 'public.profile_audit', 'INSERT,UPDATE'), false),
        ('APPLICATION-ROLES-UNPRIVILEGED', (
            SELECT count(*) = 5 AND bool_and(
                NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
                AND rolcanlogin = (rolname <> 'profile_audit_reader')
            )
            FROM pg_roles
            WHERE rolname IN ('core_reader', 'core_media', 'core_identity', 'identity_worker', 'profile_audit_reader')
        ), true)
)
SELECT json_agg(json_build_object('id', id, 'observed', observed, 'expected', expected) ORDER BY id)
FROM checks;

COMMIT;
