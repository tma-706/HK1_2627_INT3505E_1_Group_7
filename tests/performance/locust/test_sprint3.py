"""Regression checks for Sprint 3 HTTP journeys, independent of the stack."""

import unittest
from unittest.mock import Mock, patch

from gevent import sleep
from claim_return import Attempt
from common import FlowError, NEXT_PASSWORD
from identity_publication import OTP_PATTERN, _review_document, account_lifecycle, google_account


class Sprint3Test(unittest.TestCase):
    def test_email_code(self):
        self.assertEqual(OTP_PATTERN.search("Mã xác thực email của bạn là 004503.")[1], "004503")
        self.assertIsNone(OTP_PATTERN.search("1234567"))
        self.assertIsNone(OTP_PATTERN.search("#token=legacy"))

    @patch("identity_publication._email_code", side_effect=["012345", "001234"])
    def test_reset_uses_grant(self, _):
        actor = Mock()
        actor.request.side_effect = [None, {"token": "grant"}, None, {"accessToken": "session"}]
        account_lifecycle(actor, smoke=True)
        verify, confirm, reset, login = actor.request.call_args_list
        self.assertEqual(verify.kwargs["body"]["code"], "012345")
        self.assertEqual(confirm.args[1], "password-reset-verifications")
        self.assertEqual(confirm.kwargs["body"]["code"], "001234")
        self.assertEqual(reset.kwargs["body"], {"token": "grant", "newPassword": NEXT_PASSWORD})
        self.assertEqual(login.kwargs["body"]["password"], NEXT_PASSWORD)

    def test_document_blocked(self):
        actor = Mock()
        actor.request.return_value = {"status": "blocked"}
        with self.assertRaises(FlowError):
            _review_document(actor, "photo")
        self.assertEqual(actor.request.call_count, 1)

    @patch("identity_publication.sleep")
    def test_document_approval(self, _):
        actor = Mock()
        job = {"status": "needsReview", "previewUrl": "local", "jobId": "job"}
        actor.request.side_effect = [{"status": "queued"}, {"documentProcessing": job}, {}]
        _review_document(actor, "photo")
        self.assertEqual(actor.request.call_args.args[1], "uploads/photo/redaction-approvals")
        self.assertEqual(actor.request.call_args.kwargs["body"], {"jobId": "job"})

    def test_google_same_account(self):
        actor = Mock()
        challenge = {"challenge": "c", "nonce": "n"}
        session = {"accountId": "a", "accessToken": "token"}
        actor.request.side_effect = [challenge, {"idToken": "id"},
                                     {"status": "confirmationRequired", "confirmation": "yes"},
                                     session, challenge, {"idToken": "id2"},
                                     {"status": "signedIn", "session": session}]
        google_account(actor)
        self.assertEqual(actor.request.call_args.kwargs["body"]["idToken"], "id2")

    def test_polling_failure_aborts_pair(self):
        actor = Mock()
        actor.request.side_effect = FlowError("poll_failed")
        attempt = Attempt({"postId": "post", "questionId": "q"})
        with patch("claim_return.sleep") as delay:
            attempt.monitor(actor, "conversations/c")
            sleep(0)
            delay.assert_called_once_with(4)
        with self.assertRaisesRegex(FlowError, "poll_failed"):
            attempt.receive(attempt.first_agreement, "agreement")
