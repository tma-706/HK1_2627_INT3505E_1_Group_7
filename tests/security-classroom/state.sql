BEGIN READ ONLY;

WITH
owner_a AS (SELECT account_id FROM public.identity_accounts WHERE email_normalized = 'classroom-a@example.test'),
claimant_b AS (SELECT account_id FROM public.identity_accounts WHERE email_normalized = 'classroom-b@example.test'),
lost AS (SELECT d.draft_id, d.revision, d.published_post_id, d.title, d.location
         FROM public.post_drafts d JOIN owner_a USING (account_id) WHERE d.type = 'lost'),
owner_lost_posts AS (SELECT p.post_id, p.title, p.status
                     FROM public.posts p JOIN owner_a ON p.author_account_id = owner_a.account_id
                     WHERE p.type = 'lost'),
found AS (SELECT first_claim_at, verification_revision, private_note FROM public.posts WHERE post_id = 'fixture-found-keys')
SELECT json_build_object(
    'STATE-DIRECTORY', json_build_object(
        'permitted_reads', (SELECT count(*) FROM public.profile_audit WHERE action = 'admin_accounts_read'
                            AND actor_id = '8fe10000-1000-4000-8000-000000000001'),
        'all_reads', (SELECT count(*) FROM public.profile_audit WHERE action = 'admin_accounts_read')),
    'STATE-CREDENTIALS', json_build_object(
        'password_audits', (SELECT count(*) FROM public.profile_audit a JOIN owner_a o ON o.account_id = a.actor_id
                            WHERE a.action = 'password_changed' AND a.target_id = o.account_id),
        'password_notifications', (SELECT count(*) FROM public.password_change_mail_jobs JOIN owner_a USING (account_id)),
        'self_change_revocations', (SELECT count(*) FROM public.identity_sessions JOIN owner_a USING (account_id)
                                    WHERE revoked_at IS NOT NULL),
        'reset_consumptions', (SELECT count(*) FROM public.identity_password_reset_tokens JOIN claimant_b USING (account_id)
                               WHERE consumed_at IS NOT NULL),
        'reset_revocations', (SELECT count(*) FROM public.identity_sessions JOIN claimant_b USING (account_id)
                              WHERE revoked_at IS NOT NULL)),
    'STATE-PUBLICATION', json_build_object(
        'drafts', (SELECT count(*) FROM lost),
        'edited_drafts', (SELECT count(*) FROM lost WHERE revision = 2 AND title = 'Classroom lost notebook'),
        'all_owner_publications', (SELECT count(*) FROM owner_lost_posts),
        'linked_publications', (SELECT count(*) FROM lost d JOIN owner_lost_posts p ON p.post_id = d.published_post_id
                                WHERE p.title = d.title AND p.status = 'open'),
        'all_owner_locations', (SELECT count(*) FROM owner_lost_posts p JOIN public.published_post_locations l USING (post_id)),
        'linked_locations', (SELECT count(*) FROM lost d JOIN public.published_post_locations l ON l.post_id = d.published_post_id
                             WHERE l.post_type = 'lost' AND l.radius_m = 60),
        'all_owner_outbox_events', (SELECT count(*) FROM owner_lost_posts p JOIN public.post_match_outbox e USING (post_id)),
        'linked_outbox_events', (SELECT count(*) FROM lost d JOIN public.post_match_outbox e ON e.post_id = d.published_post_id
                                 WHERE e.revision = d.revision)),
    'STATE-CLAIM', json_build_object(
        'question_revision', (SELECT verification_revision FROM found),
        'private_note_seeded', (SELECT count(*) FROM found WHERE private_note = 'classroom-private-note-sentinel'),
        'questions', (SELECT count(*) FROM public.published_verification_questions WHERE post_id = 'fixture-found-keys'),
        'accepted_question', (SELECT count(*) FROM public.published_verification_questions
                              WHERE post_id = 'fixture-found-keys' AND text = 'What color is the label on the key ring?'),
        'claims', (SELECT count(*) FROM public.post_interactions WHERE post_id = 'fixture-found-keys' AND interaction_kind = 'claim'),
        'claimant_pending', (SELECT count(*) FROM public.post_interactions i JOIN claimant_b b ON b.account_id = i.sender_account_id
                             WHERE i.post_id = 'fixture-found-keys' AND i.interaction_kind = 'claim' AND i.status = 'pending'),
        'answers', (SELECT count(*) FROM public.claim_verification_answers a
                    JOIN public.published_verification_questions q USING (post_id, question_id)
                    WHERE a.post_id = 'fixture-found-keys' AND a.answer = 'The label is green.'),
        'events', (SELECT count(*) FROM public.post_interaction_events
                   WHERE post_id = 'fixture-found-keys' AND event_type = 'claimSubmitted'),
        'locked_post', (SELECT count(*) FROM found WHERE first_claim_at IS NOT NULL))
);

COMMIT;
