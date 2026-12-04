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

-- Model previously completed decisions through data, without repeating live submissions.
UPDATE public.posts
SET author_account_id = '8fe10000-1000-4000-8000-000000000001', first_claim_at = now() - interval '3 days'
WHERE post_id = 'fixture-found-bottle';
INSERT INTO public.published_verification_questions (post_id, position, question_id, text) VALUES
    ('fixture-found-bottle', 1, '8fe10000-1000-4000-8000-000000000005', 'Which letters are on the cap?');
INSERT INTO public.post_interactions
    (interaction_kind, interaction_id, post_id, post_type, sender_account_id, status, author_readable)
SELECT 'claim', 'classroom-quota-' || n, 'fixture-found-bottle', 'found',
       '8fe10000-1000-4000-8000-000000000004', 'rejected', true
FROM generate_series(1, 3) AS g(n);
INSERT INTO public.claim_submissions (claim_id, post_id, created_at)
SELECT 'classroom-quota-' || n, 'fixture-found-bottle', now() - n * interval '1 day'
FROM generate_series(1, 3) AS g(n);
INSERT INTO public.claim_verification_answers (claim_id, post_id, question_id, answer)
SELECT 'classroom-quota-' || n, 'fixture-found-bottle', '8fe10000-1000-4000-8000-000000000005',
       'Synthetic historical cap description'
FROM generate_series(1, 3) AS g(n);
INSERT INTO public.post_interaction_events (event_id, interaction_kind, interaction_id, post_id, event_type, occurred_at)
SELECT 'classroom-quota-event-' || n, 'claim', 'classroom-quota-' || n, 'fixture-found-bottle', 'claimSubmitted',
       now() - n * interval '1 day'
FROM generate_series(1, 3) AS g(n);

COMMIT;
