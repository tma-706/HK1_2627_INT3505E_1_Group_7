"""UC15/16/19/10 as a conversation between two Locust users."""

from gevent import wait
from gevent.event import AsyncResult
from gevent.queue import Empty, Full, Queue
from locust.exception import StopUser

from common import FlowError, measure, pace, require


HANDOFF_TIMEOUT = 45
FLOW_NAME = "claim-to-return"
ANSWER = "Có đường chỉ xanh."
CLAIMANT_MESSAGE = "Mình có thể nhận đồ ở đâu?"
OWNER_MESSAGE = "Mình hẹn gặp ở quầy hỗ trợ."


class PairTimeout(FlowError):
    """The pair can no longer safely coordinate."""


class Attempt:
    def __init__(self, post):
        self.post_id = post["postId"]
        self.question_id = post["questionId"]
        self.post_path = f"posts/{self.post_id}"
        self.claims_path = f"{self.post_path}/claims"
        self.claim = AsyncResult()
        self.conversation = AsyncResult()
        self.claimant_message = AsyncResult()
        self.owner_message = AsyncResult()
        self.claimant_read = AsyncResult()
        self.return_request = AsyncResult()
        self.confirmed = AsyncResult()
        self.owner_done = AsyncResult()
        self.failure = AsyncResult()

    def abort(self, error):
        if not self.failure.ready():
            self.failure.set(error)

    def receive(self, handoff, stage):
        wait([handoff, self.failure], timeout=HANDOFF_TIMEOUT, count=1)
        if self.failure.ready():
            raise self.failure.get()
        if handoff.ready():
            return handoff.get()
        raise PairTimeout(f"claim_pair_timeout_{stage}")

    def conversation_path(self, conversation_id):
        return f"conversations/{conversation_id}"


class Pair:
    def __init__(self, fixture, smoke=False):
        posts = fixture["posts"]
        require(posts, "claim_pair_fixture_has_no_posts")
        require(fixture["owner"]["id"] != fixture["claimant"]["id"], "claim_pair_accounts_must_differ")
        require(len({post["postId"] for post in posts}) == len(posts), "claim_pair_fixture_reuses_post")
        self.posts = iter(posts[:1] if smoke else posts)
        self.ids = {role: fixture[role]["id"] for role in ("claimant", "owner")}
        self.smoke = smoke
        self.stopped = False
        self.inbox = Queue(maxsize=1)

    def iteration(self, actor, role):
        if self.stopped:
            raise StopUser()
        if role == "claimant":
            self._start_attempt(actor)
        elif role == "owner":
            self._join_attempt(actor)
        else:
            raise ValueError("claim_pair_unknown_role")

    def _stop(self):
        self.stopped = True
        try:
            self.inbox.put_nowait(None)
        except Full:
            pass

    def _start_attempt(self, actor):
        post = next(self.posts, None)
        if post is None:
            self._stop()
            if not self.smoke:
                with measure(actor, FLOW_NAME):
                    raise FlowError("claim_pair_fixture_exhausted")
            raise StopUser()

        attempt = Attempt(post)
        try:
            with measure(actor, FLOW_NAME):
                try:
                    self.inbox.put(attempt, timeout=HANDOFF_TIMEOUT)
                    self._claimant(actor, attempt)
                except Full:
                    attempt.abort(PairTimeout("claim_pair_owner_unavailable"))
                except Exception as error:
                    attempt.abort(error)

                # Always join the owner before the claimant allocates another post.
                if not attempt.owner_done.wait(timeout=HANDOFF_TIMEOUT):
                    raise PairTimeout("claim_pair_timeout_owner_done")
                if attempt.failure.ready():
                    raise attempt.failure.get()
        except PairTimeout:
            self._stop()
            raise StopUser() from None
        except Exception:
            # The failed request and the flow have been recorded. Use a fresh post next time.
            if self.smoke:
                self._stop()
                raise StopUser() from None

    def _join_attempt(self, actor):
        try:
            attempt = self.inbox.get(timeout=HANDOFF_TIMEOUT)
        except Empty:
            self._stop()
            raise StopUser() from None
        if attempt is None:
            raise StopUser()
        try:
            self._owner(actor, attempt)
        except Exception as error:
            attempt.abort(error)
        finally:
            attempt.owner_done.set(True)

    def _think(self):
        if not self.smoke:
            pace()

    def _claimant(self, actor, attempt):
        def check_questions(data, _headers):
            questions = data["questions"]
            require(len(questions) == 1 and questions[0]["questionId"] == attempt.question_id,
                    "claim_verification_question_mismatch")

        def check_submission(data, headers):
            require(data["postId"] == attempt.post_id and data["status"] == "pending"
                    and data["conversationId"] is None
                    and headers.get("Location") == f"/api/v1/{attempt.claims_path}/{data['claimId']}",
                    "claim_submission_mismatch")

        actor.request("UC15 getClaimQuestions", f"{attempt.post_path}/claim-questions",
                      validate=check_questions)
        self._think()
        claim = actor.request(
            "UC15 submitClaim", attempt.claims_path, 201, method="POST",
            body={"answers": [{"questionId": attempt.question_id, "answer": ANSWER}]},
            validate=check_submission,
        )
        claim_id = claim["claimId"]
        attempt.claim.set(claim_id)
        conversation_id = attempt.receive(attempt.conversation, "approval")
        claim_path = f"{attempt.claims_path}/{claim_id}"
        actor.request("UC16 getClaim", claim_path, validate=lambda data, _: require(
            data["claimId"] == claim_id and data["postId"] == attempt.post_id
            and data["status"] == "approved" and data["conversationId"] == conversation_id,
            "approved_claim_not_visible"))

        chat = attempt.conversation_path(conversation_id)
        self._open_chat(actor, attempt, chat, conversation_id, claim_id, "readWrite")
        self._think()
        sent = self._send(actor, chat, self.ids["claimant"], CLAIMANT_MESSAGE)
        attempt.claimant_message.set(sent)
        reply = attempt.receive(attempt.owner_message, "owner_message")
        self._read_messages(actor, chat, [reply])
        attempt.claimant_read.set(True)

        request_id = attempt.receive(attempt.return_request, "return_request")
        request_path = f"{attempt.post_path}/return-requests/{request_id}"
        self._read_return(actor, request_path, request_id, "pending")
        self._think()
        actor.request("UC10 confirmPostReturn", f"{attempt.post_path}/return-confirmations",
                      method="POST", body={"requestId": request_id},
                      validate=lambda data, _: require(
                          data["postId"] == attempt.post_id and data["status"] == "returned"
                          and data["activeReturnRequestId"] is None, "return_confirmation_mismatch"))
        self._read_return(actor, request_path, request_id, "confirmed")
        attempt.confirmed.set(True)
        self._open_chat(actor, attempt, chat, conversation_id, claim_id, "readOnly")
        self._read_messages(actor, chat, [sent, reply])

    def _owner(self, actor, attempt):
        claim_id = attempt.receive(attempt.claim, "claim")
        claim_path = f"{attempt.claims_path}/{claim_id}"
        actor.request("UC16 listPostClaims", attempt.claims_path, validate=lambda data, _: require(
            any(item["claimId"] == claim_id and item["status"] == "pending" for item in data["items"]),
            "pending_claim_not_listed"))
        actor.request("UC16 getClaim", claim_path, validate=lambda data, _: require(
            data["claimId"] == claim_id and data["postId"] == attempt.post_id
            and data["status"] == "pending" and data["conversationId"] is None
            and any(item["questionId"] == attempt.question_id and item["answer"] == ANSWER
                    for item in data["answers"]), "pending_claim_answers_mismatch"))
        self._think()
        approved = actor.request("UC16 decideClaim", f"{claim_path}/decisions",
                                 method="POST", body={"decision": "approve"},
                                 validate=lambda data, _: require(
                                     data["claimId"] == claim_id and data["status"] == "approved"
                                     and data["conversationId"], "claim_approval_mismatch"))
        conversation_id = approved["conversationId"]
        attempt.conversation.set(conversation_id)
        chat = attempt.conversation_path(conversation_id)
        self._open_chat(actor, attempt, chat, conversation_id, claim_id, "readWrite")
        first = attempt.receive(attempt.claimant_message, "claimant_message")
        self._read_messages(actor, chat, [first])
        self._think()
        sent = self._send(actor, chat, self.ids["owner"], OWNER_MESSAGE)
        attempt.owner_message.set(sent)
        attempt.receive(attempt.claimant_read, "claimant_read")

        self._think()
        started = actor.request("UC10 closePost", f"{attempt.post_path}/closures", method="POST",
                                body={"reason": "returnedViaApp"}, validate=lambda data, _: require(
                                    data["postId"] == attempt.post_id
                                    and data["status"] == "pendingReturnConfirmation"
                                    and data["returnRequest"]["requestId"], "return_request_not_started"))
        attempt.return_request.set(started["returnRequest"]["requestId"])
        attempt.receive(attempt.confirmed, "return_confirmation")
        actor.request("UC08 getMyPost", f"me/{attempt.post_path}",
                      validate=lambda data, _: self._check_returned_post(data, attempt.post_id))
        self._open_chat(actor, attempt, chat, conversation_id, claim_id, "readOnly")
        actor.request("UC19 sendMessage.readOnly", f"{chat}/messages", 409, method="POST",
                      body={"text": "Tin nhắn sau khi đã trao trả."},
                      validate=lambda data, _: require(data["code"] == "STATE_CONFLICT",
                                                       "read_only_chat_did_not_reject_send"))

    @staticmethod
    def _open_chat(actor, attempt, chat, conversation_id, claim_id, mode):
        actor.request("UC19 getConversation", chat, validate=lambda data, _: require(
            data["conversationId"] == conversation_id and data["postId"] == attempt.post_id
            and data["interactionId"] == claim_id and data["interactionType"] == "claim"
            and data["mode"] == mode, "claim_conversation_mismatch"))

    @staticmethod
    def _send(actor, chat, sender_id, text):
        path = f"{chat}/messages"
        message = actor.request(
            "UC19 sendMessage", path, 201, method="POST", body={"text": text},
            validate=lambda data, headers: require(
                data["messageId"] and data["senderId"] == sender_id and data["text"] == text
                and headers.get("Location") == f"/api/v1/{path}/{data['messageId']}",
                "claim_chat_message_mismatch"),
        )
        return {key: message[key] for key in ("messageId", "senderId", "text")}

    @staticmethod
    def _read_messages(actor, chat, messages):
        def check_page(data, _headers):
            by_id = {item["messageId"]: item for item in data["items"]}
            require(all(expected["messageId"] in by_id
                        and all(by_id[expected["messageId"]][key] == value for key, value in expected.items())
                        for expected in messages), "claim_chat_messages_not_visible")

        actor.request("UC19 listMessages", f"{chat}/messages", validate=check_page)

    @staticmethod
    def _read_return(actor, path, request_id, status):
        actor.request("UC10 getReturnRequest", path, validate=lambda data, _: require(
            data["requestId"] == request_id and data["status"] == status, "return_request_state_mismatch"))

    @staticmethod
    def _check_returned_post(data, post_id):
        require(data["postId"] == post_id and data["status"] == "returned"
                and data["returnActions"]["activeReturnRequestId"] is None, "post_not_returned")
