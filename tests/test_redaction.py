import json
from pathlib import Path

import pytest

from policy import redact

FIXTURE_PATH = Path(__file__).parent / "fixtures" / "redaction_extended.json"
ALL_TAGS = ("TOKEN", "EMAIL", "CARD", "PHONE")


def score_extended():
    rows = json.loads(FIXTURE_PATH.read_text())
    per_class = {t: {"tp": 0, "fp": 0, "fn": 0} for t in ALL_TAGS}
    substring_total = 0
    substring_masked = 0
    mismatches = []
    for row in rows:
        preview, tags = redact(row["note"])
        pred = set(tags)
        truth = set(row["expected_tags"])
        for t in ALL_TAGS:
            if t in truth and t in pred:
                per_class[t]["tp"] += 1
            elif t not in truth and t in pred:
                per_class[t]["fp"] += 1
            elif t in truth and t not in pred:
                per_class[t]["fn"] += 1
        unmasked = []
        for s in row["must_mask"]:
            substring_total += 1
            if s in preview:
                unmasked.append(s)
            else:
                substring_masked += 1
        if pred != truth or unmasked:
            mismatches.append(
                {
                    "id": row["id"],
                    "category": row["category"],
                    "expected_tags": sorted(truth),
                    "predicted_tags": sorted(pred),
                    "unmasked": unmasked,
                }
            )
    tp = sum(c["tp"] for c in per_class.values())
    fp = sum(c["fp"] for c in per_class.values())
    fn = sum(c["fn"] for c in per_class.values())
    return {
        "notes": len(rows),
        "per_class": per_class,
        "micro": {
            "tp": tp,
            "fp": fp,
            "fn": fn,
            "precision": round(tp / (tp + fp), 3) if (tp + fp) else None,
            "recall": round(tp / (tp + fn), 3) if (tp + fn) else None,
        },
        "substrings": {
            "masked": substring_masked,
            "total": substring_total,
        },
        "mismatches": mismatches,
    }


def test_multiple_occurrences_masked():
    preview, tags = redact(
        "Email a@example.test and b@example.test; Bearer tok_alpha_1 and Bearer tok_beta_2"
    )
    assert "a@example.test" not in preview and "b@example.test" not in preview
    assert "tok_alpha_1" not in preview and "tok_beta_2" not in preview
    assert preview.count("[EMAIL]") == 2
    assert preview.count("[TOKEN]") == 2
    assert set(tags) == {"EMAIL", "TOKEN"}


def test_mixed_formats_all_masked():
    note = (
        "Contact alex@example.test, (202) 555-0111, "
        "4242 4242 4242 4242, Bearer example_fake_token_99."
    )
    preview, tags = redact(note)
    # Note: TOKEN allows '.' (e.g. JWTs), so the trailing sentence period is consumed.
    assert preview == "Contact [EMAIL], [PHONE], [CARD], [TOKEN]"
    assert set(tags) == {"TOKEN", "EMAIL", "CARD", "PHONE"}


def test_empty_text_and_case_identifiers():
    assert redact("") == ("", [])
    assert redact("AG-104 AG-205 AG-307") == ("AG-104 AG-205 AG-307", [])


def test_email_with_trailing_punctuation():
    preview, tags = redact("Write alex@example.test, or bob@example.invalid.")
    assert preview == "Write [EMAIL], or [EMAIL]."
    assert tags == ["EMAIL"]


@pytest.mark.parametrize(
    "value,expected",
    [
        ("(202) 555-0111", ("[PHONE]", ["PHONE"])),
        ("(415)555-0199", ("[PHONE]", ["PHONE"])),
        ("(202) 555 0111", ("[PHONE]", ["PHONE"])),
        ("(20) 555-0111", ("(20) 555-0111", [])),
        ("(202) 555-011", ("(202) 555-011", [])),
        ("(202) 555-01112", ("(202) 555-01112", [])),
    ],
)
def test_parenthesized_phone_rule_positive_and_negative(value, expected):
    assert redact(value) == expected


def test_known_tradeoffs_documented_honestly():
    # Written-out [at] separator is intentionally not overfitted (documented FN).
    obf_preview, obf_tags = redact("alex [at] example.test")
    assert obf_preview == "alex [at] example.test"
    assert obf_tags == []

    # Bare 10-digit invoice number is not suppressed by adjacent label (documented FP).
    inv_preview, inv_tags = redact("invoice 1234567890")
    assert inv_preview == "invoice [PHONE]"
    assert inv_tags == ["PHONE"]


def test_extended_fixture_metrics_sanity():
    report = score_extended()
    assert report["notes"] == 30
    assert report["notes"] >= 24
    # Known honest limitations in this regex heuristic:
    mismatch_ids = {m["id"] for m in report["mismatches"]}
    assert "ext-04" in mismatch_ids  # obfuscated [at] email
    assert "ext-15" in mismatch_ids  # dotted phone format
    assert "ext-26" in mismatch_ids  # bare 10-digit order number
    assert "ext-30" in mismatch_ids  # bare 12-digit invoice number
    # Parenthesized phones must now be masked cleanly:
    assert "ext-12" not in mismatch_ids
    assert "ext-13" not in mismatch_ids
    assert "ext-16" not in mismatch_ids
    assert "ext-17" not in mismatch_ids
