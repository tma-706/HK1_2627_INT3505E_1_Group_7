BEGIN READ ONLY;

WITH
owner_a AS (SELECT account_id FROM public.identity_accounts WHERE email_normalized = 'classroom-a@example.test'),
claimant_b AS (SELECT account_id FROM public.identity_accounts WHERE email_normalized = 'classroom-b@example.test'),
lost AS (SELECT d.draft_id, d.revision, d.published_post_id, d.title, d.location
         FROM public.post_drafts d JOIN owner_a USING (account_id) WHERE d.type = 'lost'),
owner_lost_posts AS (SELECT p.post_id, p.title, p.status
                     FROM public.posts p JOIN owner_a ON p.author_account_id = owner_a.account_id
                     WHERE p.type = 'lost'),
owner_found_drafts AS (SELECT d.* FROM public.post_drafts d JOIN owner_a USING (account_id)
                      WHERE d.type = 'found'),
owner_found_posts AS (SELECT p.* FROM public.posts p JOIN owner_a ON p.author_account_id = owner_a.account_id
                     WHERE p.type = 'found'),
found_uploads AS (SELECT u.* FROM public.draft_photo_uploads u JOIN owner_found_drafts d USING (draft_id)),
found AS (SELECT first_claim_at, verification_revision, private_note FROM public.posts WHERE post_id = 'fixture-found-keys')
SELECT json_build_object(
    'STATE-DIRECTORY', json_build_object(
        'member_grant_fixture', (SELECT count(*) FROM public.account_lookup_permissions g
                                 JOIN public.identity_accounts a USING (account_id)
                                 WHERE a.email_normalized = 'classroom-granted-member@example.test' AND a.role = 'member'),
        'permitted_reads', (SELECT count(*) FROM public.profile_audit WHERE action = 'admin_accounts_read'
                            AND actor_id = '8fe10000-1000-4000-8000-000000000001'),
        'all_reads', (SELECT count(*) FROM public.profile_audit WHERE action = 'admin_accounts_read')),
    'STATE-CREDENTIALS', json_build_object(
        'superseded_credential_failures', COALESCE((SELECT cardinality(w.failures)
            FROM public.identity_login_windows w
            JOIN public.identity_accounts a USING (email_normalized)
            JOIN owner_a USING (account_id)), 0),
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
    'STATE-FOUND-MEDIA', json_build_object(
        'found_drafts', (SELECT count(*) FROM owner_found_drafts),
        'found_posts', (SELECT count(*) FROM owner_found_posts),
        'owner_link_with_private_note', (
            SELECT count(*) FROM owner_found_drafts d JOIN owner_found_posts p ON p.post_id = d.published_post_id
            WHERE p.title = d.title AND p.private_note = 'classroom-found-owner-only-note'
              AND p.description LIKE '%[đã che]%' AND p.description NOT LIKE '%classroom-private@example.test%'
              AND p.status = 'open' AND p.visibility = 'visible'),
        'uploads', (SELECT count(*) FROM found_uploads),
        'worker_ready_upload', (SELECT count(*) FROM found_uploads
                                WHERE status = 'ready' AND failure_code IS NULL AND public_clues IS NOT NULL),
        'version_digest', (SELECT CASE WHEN count(*) = 1 THEN min(encode(sha256(convert_to(source_version, 'UTF8')), 'hex')) END
                           FROM found_uploads),
        'source_digest', (SELECT CASE WHEN count(*) = 1 THEN min(sha256) END FROM found_uploads),
        'protected_source_and_public_rendition', (
            SELECT count(*) FROM owner_found_posts p JOIN public.published_post_photos i USING (post_id)
            JOIN found_uploads u ON u.upload_id = i.image_id AND u.rendition_key = i.rendition_key
            WHERE u.rendition_key LIKE 'renditions/posts/%' AND u.source_version IS NOT NULL),
        'verification_questions', (
            SELECT count(*) FROM owner_found_posts p JOIN public.published_verification_questions q USING (post_id)
            WHERE q.text = 'What unusual engraving is under the key ring?'),
        'outbox_events', (SELECT count(*) FROM owner_found_posts p JOIN public.post_match_outbox e USING (post_id))),
    'STATE-CLAIM-QUOTA', json_build_object(
        'fixture_attempts', (
            SELECT count(*) FROM public.post_interactions i JOIN public.identity_accounts a ON a.account_id = i.sender_account_id
            WHERE i.post_id = 'fixture-found-bottle' AND i.interaction_kind = 'claim' AND i.status = 'rejected'
              AND a.email_normalized = 'classroom-granted-member@example.test'),
        'all_claims', (SELECT count(*) FROM public.post_interactions WHERE post_id = 'fixture-found-bottle'
                       AND interaction_kind = 'claim'),
        'all_answers', (SELECT count(*) FROM public.claim_verification_answers WHERE post_id = 'fixture-found-bottle'),
        'all_submission_events', (SELECT count(*) FROM public.post_interaction_events
                                   WHERE post_id = 'fixture-found-bottle' AND event_type = 'claimSubmitted')),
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
