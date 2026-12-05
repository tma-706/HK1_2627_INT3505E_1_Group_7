BEGIN READ ONLY;

-- Keep credentials, token digests and identifying values out of the test artifacts.
WITH cases(id, account_id) AS (
    VALUES
        ('STATE-UNVERIFIED-LOGIN', '8fe10000-1000-4000-8000-000000000011'::uuid),
        ('STATE-BLOCKED-SESSIONS', '8fe10000-1000-4000-8000-000000000012'::uuid),
        ('STATE-WRONG-PASSWORD', '8fe10000-1000-4000-8000-000000000013'::uuid),
        ('STATE-SAME-PASSWORD', '8fe10000-1000-4000-8000-000000000014'::uuid),
        ('STATE-REVOKED-PASSWORD', '8fe10000-1000-4000-8000-000000000015'::uuid)
), reference AS (
    SELECT password_hash FROM public.identity_accounts
    WHERE account_id = '8fe10000-1000-4000-8000-000000000002'
)
SELECT json_object_agg(cases.id, json_build_object(
    'fixture_password_preserved', a.password_hash = reference.password_hash,
    'verified', a.verified_at IS NOT NULL,
    'moderation_active', COALESCE(a.moderation_until > now(), false),
    'sessions', (SELECT count(*) FROM public.identity_sessions s WHERE s.account_id = a.account_id),
    'revoked_sessions', (SELECT count(*) FROM public.identity_sessions s
                         WHERE s.account_id = a.account_id AND s.revoked_at IS NOT NULL),
    'login_failures', COALESCE((SELECT cardinality(w.failures) FROM public.identity_login_windows w
                                WHERE w.email_normalized = a.email_normalized), 0),
    'change_failures', COALESCE((SELECT cardinality(w.failures) FROM public.password_change_windows w
                                 WHERE w.account_id = a.account_id), 0),
    'change_locked', EXISTS (SELECT FROM public.password_change_windows w
                             WHERE w.account_id = a.account_id AND w.locked_until > now()),
    'change_audits', (SELECT count(*) FROM public.profile_audit x
                      WHERE x.actor_id = a.account_id AND x.action = 'password_changed'),
    'change_mail_jobs', (SELECT count(*) FROM public.password_change_mail_jobs j WHERE j.account_id = a.account_id)
))
FROM cases JOIN public.identity_accounts a USING (account_id) CROSS JOIN reference;

COMMIT;
