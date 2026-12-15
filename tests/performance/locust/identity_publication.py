"""Account lifecycle and photo publication through the Core HTTPS API."""

import json
import re
from base64 import b64decode
from datetime import datetime, timezone
from hashlib import sha256
from time import perf_counter
from urllib.parse import quote
from uuid import uuid4

from gevent import sleep
from urllib3.filepost import encode_multipart_formdata

from common import NEXT_PASSWORD, PASSWORD, measure, pace, require


PHOTO = b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJElEQVR4nGNYpeFBU8Qw"
    "asGoBaMWjFowasGoBaMWjFowNCwAALiQTi7SCvWqAAAAAElFTkSuQmCC"
)
PHOTO_TYPE = "image/png"
PHOTO_DESCRIPTOR = {
    "contentType": PHOTO_TYPE, "sizeBytes": len(PHOTO), "sha256": sha256(PHOTO).hexdigest(),
}
POINT = {"latitude": 21.037, "longitude": 105.782}
QUESTION = "Có ký hiệu nào ở mặt dưới của vật?"
PRIVATE_NOTE = "fixture-private-note"
OCCURRED_AT = "2025-06-05T05:00:00Z"
POLL_INTERVAL = 0.25
OUTCOME_TIMEOUT = 15
OTP_PATTERN = re.compile(r"\b([0-9]{6})\b")


def _receipt(data, headers):
    require(data.get("requestId") and data.get("status") == "received" and data.get("receivedAt")
            and headers.get("Location") == f"/api/v1/email-request-status/{data['requestId']}",
            "invalid_email_receipt")


def _mail_message(actor, email, subject, deadline):
    while perf_counter() < deadline:
        inbox = actor.request("mailbox.search", "api/v1/search", target="mail",
                              params={"query": f"to:{email}", "limit": 25})
        for message in inbox.get("messages") or []:
            if message.get("Subject") == subject and any(
                address.get("Address") == email for address in message.get("To", [])
            ):
                require(message.get("ID") and perf_counter() < deadline, "email_visibility_timeout")
                return message["ID"]
        sleep(POLL_INTERVAL)
    require(False, "email_visibility_timeout")


def _email_code(actor, email, purpose, send):
    operation, subject = {
        "verification": ("UC01.verificationEmailVisible", "Xác thực email Campus Lost & Found"),
        "reset": ("UC03.resetEmailVisible", "Đặt lại mật khẩu Campus Lost & Found"),
    }[purpose]
    with measure(actor, operation, "EMAIL"):
        deadline = perf_counter() + OUTCOME_TIMEOUT
        send()
        message_id = _mail_message(actor, email, subject, deadline)

    def check_code(data, _headers):
        require(OTP_PATTERN.search(data.get("Text") or ""), "email_code_missing")

    message = actor.request("mailbox.getMessage", f"api/v1/message/{quote(message_id, safe='')}",
                            target="mail", validate=check_code)
    return OTP_PATTERN.search(message["Text"])[1]


def _login(actor, email, password, account_id=None):
    def check_session(data, _headers):
        require(data.get("accessToken") and data.get("accountId") and data.get("role") == "member"
                and data.get("tokenType") == "Bearer"
                and datetime.fromisoformat(data["expiresAt"].replace("Z", "+00:00")) > datetime.now(timezone.utc)
                and (account_id is None or data["accountId"] == account_id),
                "invalid_member_session")

    session = actor.request("UC02.createPasswordSession", "auth/sessions", method="POST", anonymous=True,
                            body={"email": email, "password": password}, validate=check_session)
    actor.token = session["accessToken"]


def publisher_login(actor, fixture):
    _login(actor, fixture["email"], fixture["password"], fixture["id"])


def google_account(actor):
    subject = str(uuid4())

    def identify():
        challenge = actor.request("google.challenge", "auth/google/challenges", method="POST", anonymous=True)
        fixture = actor.request("fixture.identity", "test/identity", method="POST", target="mail",
                                params={"nonce": challenge["nonce"], "sub": subject})
        return actor.request("google.continue", "auth/google/continue", method="POST", anonymous=True,
                             body={"challenge": challenge["challenge"], "idToken": fixture["idToken"]})

    first = identify()
    require(first["status"] == "confirmationRequired", "google_confirmation_missing")
    created = actor.request("google.register", "accounts/google", 201, method="POST", anonymous=True,
                            body={"confirmation": first["confirmation"]})
    login = identify()
    require(login["status"] == "signedIn" and login["session"]["accountId"] == created["accountId"]
            and login["session"]["accessToken"], "google_login_failed")


def account_lifecycle(actor, smoke=False):
    email = f"perf-{uuid4()}@example.test"
    verification = _email_code(actor, email, "verification", lambda: actor.request(
        "UC01.registerAccount", "accounts", 202, method="POST", anonymous=True,
        body={"email": email, "password": PASSWORD}, validate=_receipt,
    ))
    if not smoke:
        pace()
    actor.request("UC01.verifyAccountEmail", "email-verifications", 204,
                  method="POST", body={"email": email, "code": verification}, anonymous=True)

    if not smoke:
        pace()
    reset = _email_code(actor, email, "reset", lambda: actor.request(
        "UC03.requestPasswordReset", "password-reset-requests", 202, method="POST", anonymous=True,
        body={"email": email}, validate=_receipt,
    ))
    if not smoke:
        pace()
    grant = actor.request("UC03.confirmPasswordReset", "password-reset-verifications",
                          method="POST", anonymous=True, body={"email": email, "code": reset},
                          validate=lambda data, _: require(data.get("token"), "missing_reset_grant"))
    actor.request("UC03.resetPassword", "password-resets", 204, method="POST", anonymous=True,
                  body={"token": grant["token"], "newPassword": NEXT_PASSWORD})
    _login(actor, email, NEXT_PASSWORD)


def _profile(actor, fixture, update_profile):
    def check_profile(data, _headers):
        require(data.get("accountId") == fixture["id"] and data.get("email") == fixture["email"]
                and data.get("displayName"), "invalid_publisher_profile")

    profile = actor.request("UC04.getMyProfile", "me/profile", validate=check_profile)
    if update_profile:
        name = "Thành viên thử tải " + uuid4().hex[:10]

        def check_update(data, headers):
            check_profile(data, headers)
            require(data["displayName"] == name and data.get("avatarUrl") == profile.get("avatarUrl"),
                    "profile_name_update_mismatch")

        actor.request("UC04.updateMyProfile", "me/profile", method="PATCH",
                      body={"displayName": name}, validate=check_update)


def _create_draft(actor, uc, post_type, title, document):
    found = post_type == "found"
    location = {"kind": "point", "point": POINT} if found else {"kind": "circle", "center": POINT, "radiusM": 60}
    fields = {
        "type": post_type, "title": title, "occurredAt": OCCURRED_AT, "location": location,
        "description": "Một chiếc ví vải ở khuôn viên trường.",
    }
    if document:
        fields["categoryId"] = "document_other"
    if found:
        fields.update(custody="heldByFinder", privateNote=PRIVATE_NOTE)

    def check_draft(data, headers):
        require(data.get("draftId") and data.get("type") == post_type and data.get("title") == title
                and headers.get("Location") == f"/api/v1/post-drafts/{data['draftId']}", "invalid_post_draft")

    return actor.request(f"{uc}.createPostDraft", "post-drafts", 201, method="POST", body=fields,
                         validate=check_draft)


def _upload_ready_photo(actor, uc, draft_path):
    def check_grant(data, _headers):
        require(data.get("uploadId") and data.get("uploadUrl") and data.get("formFields"),
                "invalid_upload_grant")

    grant = actor.request(f"{uc}.createDraftPhotoUpload", f"{draft_path}/uploads", 201,
                          method="POST", headers={"Idempotency-Key": str(uuid4())},
                          body=PHOTO_DESCRIPTOR, validate=check_grant)
    multipart, content_type = encode_multipart_formdata([
        *grant["formFields"].items(), ("file", ("fixture.png", PHOTO, PHOTO_TYPE)),
    ])
    confirmation = {}

    def capture_version(_data, headers):
        if headers.get("x-amz-version-id"):
            confirmation["objectVersion"] = headers["x-amz-version-id"]

    actor.request(f"{uc}.uploadObject", grant["uploadUrl"], (200, 201, 204), method="POST", target="media",
                  data=multipart, headers={"Content-Type": content_type}, validate=capture_version)

    upload_id = grant["uploadId"]
    path = f"uploads/{upload_id}"

    def check_confirmation(data, _headers):
        require(data.get("uploadId") == upload_id, "invalid_upload_confirmation")

    def check_status(data, headers):
        check_confirmation(data, headers)
        require(data.get("status") in ("processing", "ready"), "unexpected_upload_state")

    with measure(actor, f"{uc}.uploadReady", "OUTCOME"):
        deadline = perf_counter() + OUTCOME_TIMEOUT
        actor.request(f"{uc}.confirmUpload", f"{path}/confirmations", 202, method="POST",
                      body=confirmation, validate=check_confirmation)
        while perf_counter() < deadline:
            status = actor.request(f"{uc}.getUploadStatus", path, validate=check_status)
            if status["status"] == "ready" and perf_counter() < deadline:
                return upload_id
            sleep(POLL_INTERVAL)
        require(False, "upload_readiness_timeout")


def _review_document(actor, upload_id):
    path = f"uploads/{upload_id}"
    with measure(actor, "document.reviewReady", "OUTCOME"):
        job = actor.request("document.start", f"{path}/redaction-jobs", 202, method="POST", body={})
        deadline = perf_counter() + OUTCOME_TIMEOUT
        while job["status"] in ("queued", "processing"):
            require(perf_counter() < deadline, "document_processing_timeout")
            sleep(POLL_INTERVAL)
            job = actor.request("document.poll", path)["documentProcessing"]
        require(job["status"] == "needsReview" and job.get("previewUrl"), "document_preview_unavailable")
    actor.request("document.approve", f"{path}/redaction-approvals", method="POST",
                  body={"jobId": job["jobId"]}, validate=lambda data, _: require(
                      data["jobId"] == job["jobId"] and data["status"] == "approved", "approval_failed"))


def _found_review(actor, draft, draft_path):
    def check_questions(data, _headers):
        questions = data.get("questions") or []
        require(len(questions) == 1 and questions[0].get("questionId") and questions[0].get("text") == QUESTION,
                "invalid_verification_questions")

    actor.request("UC07.setDraftVerificationQuestions", f"{draft_path}/verification-questions", method="PUT",
                  body={"questions": [QUESTION]}, validate=check_questions)
    review_path = f"{draft_path}/text-redaction-reviews"

    def check_created(data, _headers):
        require(data.get("reviewId"), "invalid_text_review")

    review = actor.request("UC06.createDraftTextRedactionReview", review_path, 201, method="POST",
                           body={"title": draft["title"], "description": draft["description"]},
                           validate=check_created)

    def check_review(data, _headers):
        require(data.get("reviewId") == review["reviewId"] and data.get("publishable") is True,
                "found_text_review_not_publishable")

    actor.request("UC06.getDraftTextRedactionReview", f"{review_path}/{review['reviewId']}", validate=check_review)
    return review["reviewId"]


def _check_public_found(data):
    require(data.get("type") == "found" and data.get("status") == "open" and data.get("visibility") == "visible"
            and not {"privateNote", "verificationQuestions", "location", "originalText"}.intersection(data)
            and PRIVATE_NOTE not in json.dumps(data), "invalid_public_found_projection")


def _verify_publication(actor, post_id, post_type, search_key, smoke):
    found = post_type == "found"

    def check_owner_list(data, _headers):
        items = data.get("items")
        require(isinstance(items, list) and all(item.get("type") == post_type for item in items)
                and any(item.get("postId") == post_id for item in items), "published_post_missing_in_owner_list")

    def check_owner_detail(data, _headers):
        require(data.get("postId") == post_id and data.get("type") == post_type and data.get("status") == "open"
                and len(data.get("photos") or []) == 1 and (not found or data.get("privateNote") == PRIVATE_NOTE),
                "invalid_owner_post")

    actor.request("UC08.listMyPosts", "me/posts", params={"type": post_type, "limit": 20}, validate=check_owner_list)
    if not smoke:
        pace()
    actor.request("UC08.getMyPost", f"me/posts/{post_id}", validate=check_owner_detail)

    def check_public_page(data, _headers):
        items = data.get("items")
        require(isinstance(items, list), "invalid_public_post_page")
        for item in items:
            _check_public_found(item)
        require(any(item.get("postId") == post_id for item in items) == found,
                "public_search_visibility_mismatch")

    def check_public_detail(data, _headers):
        if found:
            _check_public_found(data)
            require(data.get("postId") == post_id and len(data.get("photos") or []) == 1,
                    "invalid_public_found_detail")
        else:
            require(data and data.get("code") == "RESOURCE_NOT_FOUND", "lost_post_privacy_error")

    actor.request("UC12.listPublicPosts.publication", "posts", anonymous=True,
                  params={"type": "found", "q": search_key, "limit": 20}, validate=check_public_page)
    detail = actor.request(f"UC13.getPublicPost.{post_type}", f"posts/{post_id}", 200 if found else 404,
                  anonymous=True, validate=check_public_detail)
    if found:
        image_id = detail["photos"][0]["imageId"]
        actor.request("UC14.sharePhoto", f"posts/{post_id}/photos/{image_id}", anonymous=True, binary=True,
                      validate=lambda data, headers: require(
                          data and headers.get("Content-Type", "").startswith("image/webp"), "invalid_share_photo"))
        actor.request("UC14.openSharedPost", f"posts/{post_id}", anonymous=True, validate=check_public_detail)


def publication(actor, fixture, post_type, update_profile=False, smoke=False, document=False):
    require(post_type in ("lost", "found"), "unsupported_publication_type")
    uc = "UC06" if post_type == "found" else "UC05"
    _profile(actor, fixture, update_profile)
    if not smoke:
        pace()

    # An alphabetic key keeps concurrent searches distinct and avoids ID/phone-like text.
    search_key = uuid4().hex.translate(str.maketrans("0123456789", "ghijklmnop"))
    label = "Thẻ thử tải" if document else "Ví vải thử tải"
    draft = _create_draft(actor, uc, post_type, f"{label} {search_key}", document)
    draft_path = f"post-drafts/{draft['draftId']}"
    upload_id = _upload_ready_photo(actor, uc, draft_path)
    actor.request(f"{uc}.updatePostDraft", draft_path, method="PATCH", body={"photoUploadIds": [upload_id]})
    if document:
        _review_document(actor, upload_id)
    body = {"textReviewId": _found_review(actor, draft, draft_path)} if post_type == "found" else {}
    if not smoke:
        pace()

    def check_published(data, headers):
        require(data.get("postId") and data.get("type") == post_type and data.get("status") == "open"
                and len(data.get("photos") or []) == 1
                and headers.get("Location") == f"/api/v1/me/posts/{data['postId']}", "invalid_post_publication")

    published = actor.request(f"{uc}.publishPostDraft", f"{draft_path}/publications", 201,
                              method="POST", body=body, validate=check_published)
    _verify_publication(actor, published["postId"], post_type, search_key, smoke)
