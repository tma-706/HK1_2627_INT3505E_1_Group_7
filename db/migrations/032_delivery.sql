-- Inbox delivery is a local write in the claim transaction. Preserve historical
-- decisions in the old outbox without replaying them as new unread messages.
LOCK TABLE public.activity_notification_outbox IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE public.claim_notifications ADD COLUMN event text NOT NULL DEFAULT 'newClaim'
    CHECK (event IN ('newClaim','claimDecision'));
GRANT INSERT ON public.claim_notifications TO core_identity;
INSERT INTO public.claim_notifications(notification_id, claim_id, recipient_account_id, created_at)
SELECT gen_random_uuid()::text, o.resource_id, o.recipient_account_id, o.created_at
FROM public.activity_notification_outbox o JOIN public.claim_submissions c ON c.claim_id=o.resource_id
JOIN public.posts p ON p.post_id=c.post_id AND p.author_account_id=o.recipient_account_id
WHERE o.event='newClaim'
ON CONFLICT (claim_id,recipient_account_id) DO NOTHING;

DELETE FROM public.activity_notification_outbox o USING public.claim_notifications n
WHERE o.event='newClaim' AND n.claim_id=o.resource_id AND n.recipient_account_id=o.recipient_account_id;
REVOKE INSERT ON public.activity_notification_outbox FROM core_identity;

-- Retain the event for audit but take non-document jobs out of the due index.
ALTER TABLE public.post_match_outbox DROP CONSTRAINT post_match_outbox_delivery_status_check;
ALTER TABLE public.post_match_outbox ADD CONSTRAINT post_match_outbox_delivery_status_check
    CHECK (delivery_status IN ('queued','processing','completed','failed','skipped'));
UPDATE public.post_match_outbox o SET delivery_status='skipped'
FROM public.posts p WHERE p.post_id=o.post_id AND o.delivery_status='queued'
    AND p.category_id NOT IN ('student_card','identity_document','driving_license','passport',
        'bank_card','membership_card','document_other');
