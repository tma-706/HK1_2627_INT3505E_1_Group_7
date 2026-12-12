"""Conservative extraction: retain source evidence and leave unknown values empty."""
import re
import unicodedata
from datetime import date

FIELDS = ("holderName", "schoolName", "classCode", "birthYear", "dateOfBirth", "academicYear", "documentNumber", "issuer")
LABELS = {
    "holderName": r"(?:ho\s*(?:va\s*)?ten|full\s*name|ten\s*chu\s*the|cardholder(?:\s*name)?)",
    "classCode": r"(?:lop|class(?:\s*code)?)", "schoolName": r"(?:truong|school|university)",
    "birthYear": r"(?:nam\s*sinh|birth\s*year)", "dateOfBirth": r"(?:ngay\s*sinh|date\s*of\s*birth|dob)",
    "academicYear": r"(?:nien\s*khoa|nam\s*hoc|academic\s*year|khoa)",
    "documentNumber": r"(?:mssv|msv|student\s*id|so\s*(?:cccd|gplx|the|ho\s*chieu)|passport\s*(?:no|number))",
    "issuer": r"(?:co\s*quan\s*cap|issuing\s*authority|issuer)",
}
ALL_LABELS = "|".join(LABELS.values())


def fold(value):
    value = unicodedata.normalize("NFC", value).casefold().replace("đ", "d")
    return "".join(c for c in unicodedata.normalize("NFD", value) if not unicodedata.combining(c))


def normalize(value):
    return " ".join(re.sub(r"[^a-z0-9]+", " ", fold(value)).split())


def compact(value):
    return normalize(value).replace(" ", "")


def clean_value(key, value):
    value = unicodedata.normalize("NFC", value).strip(" \t:;,.\n")
    if not value or len(value) > 160:
        return None
    if key == "birthYear":
        return value if re.fullmatch(r"(?:19|20)\d{2}", value) else None
    if key == "dateOfBirth":
        match = re.fullmatch(r"(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})", value)
        try:
            return date(int(match[3]), int(match[2]), int(match[1])).isoformat() if match else date.fromisoformat(value).isoformat()
        except ValueError:
            return None
    if key == "classCode" and not re.fullmatch(r"[\w. /-]{1,40}", value):
        return None
    return value


def extract(text):
    text = unicodedata.normalize("NFC", text or "")
    result, evidence = {}, {}
    for raw_line in text.splitlines():
        line = fold(raw_line)
        for key, pattern in LABELS.items():
            for match in re.finditer(r"\b" + pattern + r"\s*[:：]?\s*", line):
                tail = line[match.end():]
                boundary = re.search(r"(?:[,;]|\s+(?:" + ALL_LABELS + r")\b)", tail)
                end = match.end() + (boundary.start() if boundary else len(tail))
                value = clean_value(key, raw_line[match.end():end])
                if value and key not in result:
                    result[key], evidence[key] = value, raw_line[match.start():end]
    if "holderName" not in result:
        match = re.search(r"\b(?:cua|mang ten)\s+(.+?)(?=\s+(?:lop|truong|sinh|nam sinh|khoa)\b|[,;\n]|$)", fold(text))
        if match:
            value = clean_value("holderName", text[match.start(1):match.end(1)])
            if value and len(value.split()) >= 2:
                result["holderName"], evidence["holderName"] = value, text[match.start():match.end()]
    if "dateOfBirth" in result:
        result.setdefault("birthYear", result["dateOfBirth"][:4])
    return result, evidence


def build_profiles(category_id, title="", description="", details=None, documents=None):
    details = details or {}
    manual, evidence = extract("\n".join((title, description, details.get("text", ""))))
    for key in FIELDS:
        if details.get(key) and (value := clean_value(key, details[key])):
            manual[key], evidence[key] = value, details[key]
    if manual.get("dateOfBirth"):
        manual.setdefault("birthYear", manual["dateOfBirth"][:4])
    profiles = []
    for document in documents or []:
        observed, observed_evidence = extract(document.get("full_text", ""))
        latin, latin_evidence = extract(document.get("latin_full_text", ""))
        for key, value in latin.items():
            if key not in observed:
                observed[key], observed_evidence[key] = value, latin_evidence[key]
        conflicts = [key for key in manual if key in observed and compact(manual[key]) != compact(observed[key])]
        # Never complete one physical card with identity fields from a different
        # card or an unrelated caption. Merge only with a shared identity anchor.
        same_identity = any(manual.get(key) and observed.get(key) and
                            compact(manual[key]) == compact(observed[key])
                            for key in ('holderName', 'documentNumber'))
        fields = {**manual, **observed} if same_identity and not conflicts else observed
        if fields:
            profiles.append({"documentId": document.get("id"), "fields": fields,
                             "evidence": {**evidence, **observed_evidence} if same_identity and not conflicts else observed_evidence,
                             "inputConflicts": conflicts, "uncertain": bool(document.get("uncertain", False)), "categoryId": category_id})
    if manual:
        profiles.append({"documentId": None, "fields": manual, "evidence": evidence,
                         "inputConflicts": [], "uncertain": bool(profiles), "categoryId": category_id})
    return profiles[:30]
