"""Field-aware ranking; similarity is not an identity probability."""
from rapidfuzz.fuzz import ratio
from .profiles import compact, normalize

VERSION = "document-fuzzy-v2"
WEIGHTS = {"holderName": 5, "schoolName": 3, "classCode": 3, "dateOfBirth": 5,
           "birthYear": 2, "academicYear": 2, "documentNumber": 8, "issuer": 2}
DOCUMENT_CATEGORIES = {"student_card", "identity_document", "driving_license", "passport", "bank_card", "membership_card", "document_other"}
STRENGTH = {"weak": 0, "moderate": 1, "strong": 2}


def compatible(a, b):
    return a in DOCUMENT_CATEGORIES and b in DOCUMENT_CATEGORIES and (a == b or "document_other" in (a, b))


def reliability(profile):
    fields = set(profile["fields"])
    scoped = profile.get("uncertainFields")
    has_scope = isinstance(scoped, list) and all(isinstance(key, str) and key in WEIGHTS for key in scoped)
    # inputConflicts already identifies its fields, including in persisted v2 profiles.
    conflicts = profile.get("inputConflicts") or []
    uncertain = set(scoped) if has_scope else set()
    uncertain |= {key for key in conflicts if isinstance(key, str) and key in fields}
    if "dateOfBirth" in uncertain and "birthYear" in fields:
        uncertain.add("birthYear")
    # Unknown OCR quality can cap evidence, but cannot be assigned to every
    # field or used to excuse a definite contradiction on an unrelated field.
    unknown = profile.get("uncertaintyUnknown") is True or (bool(profile.get("uncertain")) and not has_scope)
    return uncertain & fields, unknown


def compare(lost, found):
    left, right = lost["fields"], found["fields"]
    left_uncertain, left_unknown = reliability(lost)
    right_uncertain, right_unknown = reliability(found)
    uncertain = left_uncertain | right_uncertain
    unknown = left_unknown or right_unknown
    matched, conflicting, comparable = [], [], []
    weighted, total = 0.0, 0
    for key, weight in WEIGHTS.items():
        if not left.get(key) or not right.get(key):
            continue
        if key == "birthYear" and left.get("dateOfBirth") and right.get("dateOfBirth"):
            continue
        a, b = compact(left[key]), compact(right[key])
        fuzzy = key in ("holderName", "schoolName", "issuer")
        similarity = ratio(normalize(left[key]), normalize(right[key])) / 100 if fuzzy else float(a == b)
        comparable.append(key)
        weighted += weight * similarity
        total += weight
        if a == b or (fuzzy and key != "holderName" and similarity >= .9):
            matched.append(key)
        elif not fuzzy or similarity < .85:
            conflicting.append(key)
    if not total:
        return None
    exact_id = ("documentNumber" in matched and "documentNumber" not in uncertain and not unknown
                and len(compact(left["documentNumber"])) >= 6)
    name_similarity = ratio(normalize(left.get("holderName", "")), normalize(right.get("holderName", "")))
    if not exact_id and (not left.get("holderName") or not right.get("holderName") or name_similarity < 85):
        return None
    strong_conflicts = set(conflicting) & {"holderName", "documentNumber", "dateOfBirth", "classCode", "birthYear"}
    if strong_conflicts - uncertain:
        return None
    score = weighted / total * 100
    reliable_matches = set(matched) - uncertain
    support = reliable_matches - {"holderName"}
    level = "strong" if exact_id and not conflicting else "moderate" if "holderName" in reliable_matches and support else "weak"
    if uncertain.intersection(comparable):
        level, score = "weak", max(0, score - 15)
    if unknown or (name_similarity < 100 and not exact_id):
        level = "weak"
    if conflicting:
        score = max(0, score - 25)
    return {"score": round(score, 2), "evidenceLevel": level, "matchedFields": matched,
            "conflictingFields": conflicting, "comparableFields": comparable, "matcherVersion": VERSION}


def rank(query, candidates, limit=100):
    results = []
    for candidate in candidates:
        if query["type"] == candidate["type"] or query['categoryId'] not in DOCUMENT_CATEGORIES or candidate['categoryId'] not in DOCUMENT_CATEGORIES:
            continue
        best = None
        for source in query.get("profiles", []):
            for target in candidate.get("profiles", []):
                if not compatible(source.get('categoryId', query['categoryId']), target.get('categoryId', candidate['categoryId'])):
                    continue
                result = compare(source, target) if query["type"] == "lost" else compare(target, source)
                if result and (best is None or (STRENGTH[result["evidenceLevel"]], result["score"]) >
                               (STRENGTH[best["evidenceLevel"]], best["score"])):
                    best = result
        if best:
            results.append({"otherPostId": candidate["postId"], **best})
    return sorted(results, key=lambda item: (-STRENGTH[item["evidenceLevel"]], -item["score"], item["otherPostId"]))[:limit]
