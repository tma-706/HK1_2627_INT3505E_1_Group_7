BEGIN;

-- Preverified users isolate directory policy from account provisioning.
INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at, role) VALUES
    ('8fe10000-1000-4000-8000-000000000001', 'classroom-author@example.test', :'fixture_hash', now(), 'admin'),
    ('8fe10000-1000-4000-8000-000000000002', 'classroom-admin-view@example.test', :'fixture_hash', now(), 'admin'),
    ('8fe10000-1000-4000-8000-000000000004', 'classroom-granted-member@example.test', :'fixture_hash', now(), 'member');
INSERT INTO public.account_lookup_permissions (account_id) VALUES
    ('8fe10000-1000-4000-8000-000000000001'), ('8fe10000-1000-4000-8000-000000000004');

-- Reuse the product's public fixture and distinguish its private persisted data.
UPDATE public.posts
SET author_account_id = '8fe10000-1000-4000-8000-000000000001', private_note = 'classroom-private-note-sentinel'
WHERE post_id = 'fixture-found-keys';
INSERT INTO public.published_verification_questions (post_id, position, question_id, text) VALUES
    ('fixture-found-keys', 1, '8fe10000-1000-4000-8000-000000000003', 'What marking is on the key ring?');

COMMIT;
