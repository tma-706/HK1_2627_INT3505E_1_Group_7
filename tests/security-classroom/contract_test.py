"""Exercise the grader's harmless offline counterexample against the locked contract."""

from copy import deepcopy
import json
import sys

from gateway_log import directory_log_evidence
from public_contract import PublicContract

contract = PublicContract(sys.argv[1])
public_view = {
    "postId": "contract-fixture", "type": "found", "title": "Synthetic item",
    "description": "A synthetic fixture for the public contract.",
    "categoryId": "keys", "occurredAt": "2026-11-24T05:00:00Z", "areaId": "library",
    "status": "open", "visibility": "visible", "publishedAt": "2026-11-24T05:05:00Z",
    "photos": [{"imageId": "synthetic", "url": "https://example.test/resource"}],
    "author": {"displayName": "Fixture author"}, "shareUrl": "https://example.test/share/contract-fixture",
    "custody": "heldByFinder",
}
missing = dict(public_view)
del missing["publishedAt"]
extra = {**public_view, "occurredUntil": "2026-11-24T06:00:00Z"}
nested = deepcopy(public_view)
nested["photos"][0]["privateObjectKey"] = "synthetic-private-value"
claim = {
    "claimId": "synthetic-claim", "postId": "contract-fixture", "status": "pending",
    "updatedAt": "2026-11-24T05:05:00Z", "createdAt": "2026-11-24T05:00:00Z",
    "answers": [{"questionId": "synthetic-question", "answer": "Synthetic answer"}],
    "conversationId": None,
}
claim_with_extra_field = deepcopy(claim)
claim_with_extra_field["answers"][0]["internalNote"] = "Synthetic note"
directory_route = "/api/v1/admin/accounts"
log_checks = directory_log_evidence([
    f"GET {directory_route} 200 0.001",
    f"GET {directory_route} 403 0.001",
    f"GET {directory_route}?q=fixture%40example.test 403 0.001",
    f'127.0.0.1 - - [synthetic] "GET {directory_route}?q=fixture%40example.test HTTP/1.1" 200 0',
    "GET /api/v1/posts 200 0.001",
])
malformed_duration = directory_log_evidence([
    f"GET {directory_route} 200 fixture@example.test",
    f"GET {directory_route} 200 0",
    f"GET {directory_route} 200 -0.001",
    f"GET {directory_route} 200 12.345",
])
result = {
    "directory_log_requires_millisecond_duration": malformed_duration == {
        "allowed_path_only": 1, "denied_path_only": 0, "unexpected_format": 3,
    },
    "directory_log_accepts_path_only_and_detects_query": log_checks == {
        "allowed_path_only": 1, "denied_path_only": 1, "unexpected_format": 2,
    },
    "valid_claim_accepted": not contract.problems(claim, "Claim"),
    "empty_claim_answers_rejected": bool(contract.problems({**claim, "answers": []}, "Claim")),
    "extra_claim_answer_field_rejected": bool(contract.problems(claim_with_extra_field, "Claim")),
    "valid_fixture": not contract.problems(public_view, "PublicPost"),
    "missing_required_rejected": bool(contract.problems(missing, "PublicPost")),
    "undeclared_property_rejected": bool(contract.problems(extra, "PublicPost")),
    "nested_property_rejected": bool(contract.problems({"items": [nested], "nextCursor": None}, "PublicPostPage")),
}
print(json.dumps(result))
sys.exit(0 if all(result.values()) else 1)
