"""Exercise the grader's harmless offline counterexample against the locked contract."""

from copy import deepcopy
import json
import sys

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
result = {
    "valid_fixture": not contract.problems(public_view, "PublicPost"),
    "missing_required_rejected": bool(contract.problems(missing, "PublicPost")),
    "undeclared_property_rejected": bool(contract.problems(extra, "PublicPost")),
    "nested_property_rejected": bool(contract.problems({"items": [nested], "nextCursor": None}, "PublicPostPage")),
}
print(json.dumps(result))
sys.exit(0 if all(result.values()) else 1)
