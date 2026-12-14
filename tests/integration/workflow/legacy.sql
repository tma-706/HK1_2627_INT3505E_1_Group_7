-- Synthetic upgrade fixture for a dedicated PostgreSQL container at version 030.
INSERT INTO identity_accounts(account_id,email_normalized,password_hash,verified_at)
SELECT ('00000000-0000-0000-0000-00000000000'||n)::uuid, 'legacy'||n||'@example.test','synthetic-no-login',now()
FROM generate_series(1,2) n;
INSERT INTO posts(post_id,type,title,description,category_id,area_id,occurred_at,published_at,
  status,visibility,author_display_name,share_url,custody,author_account_id)
SELECT id,'found','Legacy item','Synthetic item','other','vnu-xuan-thuy',now(),now(),
  state,'visible','Test','https://example.test/post','heldByFinder','00000000-0000-0000-0000-000000000001'
FROM (VALUES ('legacy-pending','open'),('legacy-done','returned')) AS old(id,state);
INSERT INTO post_interactions(interaction_kind,interaction_id,post_id,post_type,sender_account_id,status,author_readable)
SELECT 'claim',post_id,post_id,'found','00000000-0000-0000-0000-000000000002','approved',true
FROM posts WHERE post_id LIKE 'legacy-%';
INSERT INTO claim_submissions(claim_id,post_id,created_at)
SELECT post_id,post_id,now() FROM posts WHERE post_id LIKE 'legacy-%';
INSERT INTO claim_conversations(conversation_id,claim_id,post_id,updated_at,handover_first_agreed_by,handover_completed_at)
SELECT post_id,post_id,post_id,now()-interval '7 days','00000000-0000-0000-0000-000000000002',
  CASE WHEN status='returned' THEN now() END FROM posts WHERE post_id LIKE 'legacy-%';
INSERT INTO activity_notification_outbox VALUES
 ('newClaim','legacy-pending','00000000-0000-0000-0000-000000000001',now()),
 ('claimDecision','legacy-pending','00000000-0000-0000-0000-000000000002',now());
INSERT INTO post_match_outbox(event_id,post_id,revision) VALUES(gen_random_uuid(),'legacy-pending',1);
