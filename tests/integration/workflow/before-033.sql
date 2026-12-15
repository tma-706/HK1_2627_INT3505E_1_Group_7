INSERT INTO published_post_search_areas(post_id,subarea_id) VALUES ('legacy-pending','xuan-thuy-library');
INSERT INTO published_verification_questions(post_id,position,question_id,text)
VALUES ('legacy-pending',1,'00000000-0000-0000-0000-000000000010','Legacy question');
INSERT INTO claim_verification_answers VALUES
 ('legacy-pending','legacy-pending','00000000-0000-0000-0000-000000000010','Legacy answer');
INSERT INTO return_reminders(notification_id,request_id,post_id,recipient_id,hours,created_at)
SELECT 'prior-reminder',request_id,post_id,counterpart_id,24,now() FROM post_returns WHERE post_id='legacy-pending';
INSERT INTO media_members VALUES ('00000000-0000-0000-0000-000000000001',true,false);
INSERT INTO media_sessions VALUES ('fixture-token','00000000-0000-0000-0000-000000000001',now(),NULL);
INSERT INTO message_reports VALUES ('history','old-message','00000000-0000-0000-0000-000000000001','other',NULL,now());
UPDATE claim_submissions SET created_at='2026-01-01 12:00:00.123456+00' WHERE claim_id='legacy-pending';
