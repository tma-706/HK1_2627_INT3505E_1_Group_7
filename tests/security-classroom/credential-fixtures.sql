BEGIN;

INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at, moderation_until)
VALUES
    ('8fe10000-1000-4000-8000-000000000011', 'classroom-unverified@example.test', :'fixture_hash', NULL, NULL),
    ('8fe10000-1000-4000-8000-000000000012', 'classroom-blocked@example.test', :'fixture_hash', now(), now() + interval '2 hours'),
    ('8fe10000-1000-4000-8000-000000000013', 'classroom-wrong-password@example.test', :'fixture_hash', now(), NULL),
    ('8fe10000-1000-4000-8000-000000000014', 'classroom-same-password@example.test', :'fixture_hash', now(), NULL),
    ('8fe10000-1000-4000-8000-000000000015', 'classroom-revoked@example.test', :'fixture_hash', now(), NULL);

INSERT INTO public.identity_sessions (token_digest, account_id, issued_at, expires_at, revoked_at)
VALUES
    (decode(:'blocked_digest', 'hex'), '8fe10000-1000-4000-8000-000000000012',
     now() - interval '1 hour', now() + interval '7 hours', NULL),
    (decode(:'revoked_digest', 'hex'), '8fe10000-1000-4000-8000-000000000015',
     now() - interval '1 hour', now() + interval '7 hours', now());

COMMIT;
