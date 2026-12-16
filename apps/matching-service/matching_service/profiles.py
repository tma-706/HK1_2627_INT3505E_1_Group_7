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
    if key == "academicYear" and not re.search(r"(?:19|20)\d{2}|\b[Kk]\d{2,3}\b", value):
        return None  # 'Khoa: Công nghệ thông tin' is a faculty, not a cohort.
    return value


def extract(text, with_conflicts=False):
    text = unicodedata.normalize("NFC", text or "")
    result, evidence, conflicts = {}, {}, set()
    def record(key, value, source):
        if value and key in result and compact(result[key]) != compact(value):
            conflicts.add(key)
        elif value and key not in result:
            result[key], evidence[key] = value, source
    for raw_line in text.splitlines():
        line = fold(raw_line)
        events = []
        for key, pattern in LABELS.items():
            for match in re.finditer(r"\b" + pattern + r"\s*[:：]?\s*", line):
                events.append([match.start(), match.end(), key])
        for match in re.finditer(r"\b(?:gioi\s*tinh|gender|quoc\s*tich|nationality|ngay\s*cap|date\s*of\s*issue|ngay\s*het\s*han|expiration\s*date)\s*[:：]?\s*", line):
            events.append([match.start(), match.end(), None])
        merged = []
        for event in sorted(events):
            if merged and event[2] == merged[-1][2] and not line[merged[-1][1]:event[0]].strip(' /:：-'):
                merged[-1][1] = event[1]  # Họ tên / Full name is one label.
            elif not merged or event[0] >= merged[-1][1]:
                merged.append(event)
        for index, (start, begin, key) in enumerate(merged):
            if key is None:
                continue
            end = merged[index + 1][0] if index + 1 < len(merged) else len(line)
            delimiter = re.search(r'[,;]', line[begin:end])
            if delimiter:
                end = begin + delimiter.start()
            record(key, clean_value(key, raw_line[begin:end].strip(' /;,')), raw_line[start:end])
    if "holderName" not in result:
        match = re.search(r"\b(?:cua|mang ten)\s+(.+?)(?=\s+(?:lop|truong|sinh|nam sinh|khoa)\b|[,;\n]|$)", fold(text))
        if match:
            value = clean_value("holderName", text[match.start(1):match.end(1)])
            if value and len(value.split()) >= 2:
                record("holderName", value, text[match.start():match.end()])
    if "dateOfBirth" in result:
        if result.get("birthYear") and result["birthYear"] != result["dateOfBirth"][:4]:
            conflicts.add("birthYear")
        result.setdefault("birthYear", result["dateOfBirth"][:4])
    return (result, evidence, sorted(conflicts)) if with_conflicts else (result, evidence)


def document_category(text, fallback):
    value = normalize(text)
    for category, words in (
        ('student_card', ('the sinh vien', 'the hoc sinh', 'student card', 'student id')),
        ('driving_license', ('giay phep lai xe', 'driver s license', 'driving licence', 'driving license')),
        ('identity_document', ('can cuoc cong dan', 'citizen identity', 'chung minh nhan dan')),
        ('passport', ('ho chieu', 'passport')),
        ('bank_card', ('cardholder', 'visa', 'mastercard', 'napas')),
    ):
        if any(word in value for word in words):
            return category
    return fallback


def uncertain_ocr_fields(document, observed, evidence, latin, latin_evidence):
    texts = document.get("uncertain_texts")
    if not isinstance(texts, list) or any(not isinstance(text, str) for text in texts):
        # A document-wide flag does not identify which field was read poorly.
        return set(), bool(document.get("uncertain"))
    if document.get("uncertain") and not any(text.strip() for text in texts):
        return set(), True
    affected = set()
    for text in texts:
        affected.update(extract(text)[0])
        normalized = normalize(text)
        if not normalized:
            continue
        for values, sources in ((observed, evidence), (latin, latin_evidence)):
            for key, value in values.items():
                # A row can contain multiple fields or omit a repeated label.
                if (f" {normalize(value)} " in f" {normalized} " or
                        f" {normalized} " in f" {normalize(sources.get(key, ''))} "):
                    affected.add(key)
    return affected, False


def build_profiles(category_id, title="", description="", details=None, documents=None):
    details = details or {}
    documents = documents or []
    if len(documents) > 150:
        raise ValueError('At most 150 document regions per post')
    manual, evidence, manual_conflicts = extract("\n".join((title, description, details.get("text", ""))), True)
    if len(documents) > 1 or set(manual_conflicts) & {'holderName', 'documentNumber'}:
        # A caption for a batch of cards is not a single physical-card identity.
        manual, evidence = {}, {}
    for key in FIELDS:
        if details.get(key) and (value := clean_value(key, details[key])):
            manual[key], evidence[key] = value, details[key]
    if manual.get("dateOfBirth"):
        manual.setdefault("birthYear", manual["dateOfBirth"][:4])
    observations = []
    for document in documents:
        observed, observed_evidence, ocr_conflicts = extract(document.get("full_text", ""), True)
        latin, latin_evidence, latin_conflicts = extract(document.get("latin_full_text", ""), True)
        if (set(ocr_conflicts) | set(latin_conflicts)) & {'holderName', 'documentNumber'}:
            continue  # One unresolved region still contains multiple identities.
        variant_conflicts = [key for key in observed if key in latin and compact(observed[key]) != compact(latin[key])]
        for key, value in latin.items():
            if key not in observed and not set(variant_conflicts) & {'holderName', 'documentNumber'}:
                observed[key], observed_evidence[key] = value, latin_evidence[key]
        uncertain_fields, unknown_scope = uncertain_ocr_fields(document, observed, observed_evidence, latin, latin_evidence)
        observations.append((document, observed, observed_evidence,
                             sorted(set(ocr_conflicts + latin_conflicts + variant_conflicts)), uncertain_fields, unknown_scope))
    profiles = []
    for document, observed, observed_evidence, ocr_conflicts, ocr_uncertain, unknown_scope in observations:
        conflicts = [key for key in manual if key in observed and compact(manual[key]) != compact(observed[key])]
        # Never complete one physical card with identity fields from a different
        # card or an unrelated caption. Merge only with a shared identity anchor.
        exact_id = manual.get('documentNumber') and compact(manual['documentNumber']) == compact(observed.get('documentNumber', ''))
        unique_name = manual.get('holderName') and observed.get('holderName') and compact(manual['holderName']) == compact(observed['holderName']) and sum(
            compact(values.get('holderName', '')) == compact(manual['holderName']) for _, values, _, _, _, _ in observations) == 1
        same_identity = exact_id or unique_name
        fields = {**manual, **observed} if same_identity and not conflicts else observed
        relevant_conflicts = conflicts if same_identity or len(documents) == 1 else []
        if fields:
            uncertain_fields = (ocr_uncertain | set(relevant_conflicts) | set(ocr_conflicts)) & set(fields)
            if 'dateOfBirth' in uncertain_fields and 'birthYear' in fields:
                uncertain_fields.add('birthYear')
            profiles.append({"documentId": document.get("id"), "imageId": document.get("imageId"), "fields": fields,
                             "evidence": {**evidence, **observed_evidence} if same_identity and not conflicts else observed_evidence,
                             "inputConflicts": sorted(set(relevant_conflicts + ocr_conflicts)), "uncertain": bool(document.get("uncertain", False) or ocr_conflicts),
                             "uncertainFields": sorted(uncertain_fields), "uncertaintyUnknown": unknown_scope,
                             "categoryId": document_category(document.get('full_text', '') + '\n' + document.get('latin_full_text', ''), category_id)})
    if manual:
        # A separate caption profile for photographed cards is not corroborated
        # by the OCR unless it was safely merged with a shared identity above.
        uncertain_fields = set(manual_conflicts) & set(manual)
        if 'dateOfBirth' in uncertain_fields and 'birthYear' in manual:
            uncertain_fields.add('birthYear')
        profiles.append({"documentId": None, "fields": manual, "evidence": evidence,
                         "inputConflicts": manual_conflicts, "uncertain": bool(profiles or manual_conflicts),
                         "uncertainFields": sorted(uncertain_fields), "uncertaintyUnknown": bool(profiles),
                         "categoryId": category_id})
    return profiles
