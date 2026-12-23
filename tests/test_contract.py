import json
import uuid

import pytest
from conftest import auth, call, resolve, state

import runtime


def test_unknown_review_uuid_returns_404(api):
    fresh_id = str(uuid.uuid4())
    assert resolve(api, fresh_id, "approve", "rhea").status_code == 404
    assert resolve(api, fresh_id, "reject", "rhea").status_code == 404


def test_unknown_case_and_long_note_return_422(api):
    bad_case = api.post(
        "/api/calls",
        headers=auth("nova"),
        json={"tool": "case.read", "case_id": "AG-999"},
    )
    assert bad_case.status_code == 422
    assert "AG-999" not in bad_case.text

    long_note = "x" * 501
    too_long = api.post(
        "/api/calls",
        headers=auth("nova"),
        json={"tool": "note.preview", "case_id": "AG-104", "note": long_note},
    )
    assert too_long.status_code == 422
    assert long_note not in too_long.text


def test_note_length_boundary_500_allowed(api):
    boundary_note = "a" * 500
    r = call(api, "nova", "note.preview", note=boundary_note)
    assert r["outcome"] == "allow"
    assert len(r["result"]["preview"]) == 500


@pytest.mark.parametrize("blank", ["", " ", "   \t\n  "])
def test_whitespace_only_preview_denied(api, blank):
    r = call(api, "nova", "note.preview", note=blank)
    assert r["outcome"] == "deny"
    assert r["reason"] == "invalid_arguments"


def test_second_pending_request_for_different_case(api):
    r1 = call(api, "nova", "case.escalate", case_id="AG-104")
    r2 = call(api, "nova", "case.escalate", case_id="AG-205")
    assert r1["outcome"] == "review"
    assert r2["outcome"] == "review"
    assert r1["request_id"] != r2["request_id"]
    pending_cases = sorted(p["case_id"] for p in state(api, "rhea")["pending"])
    assert pending_cases == ["AG-104", "AG-205"]


def test_review_visibility_across_identities(api):
    r_esc = call(api, "nova", "case.escalate", case_id="AG-307")
    assert r_esc["outcome"] == "review"
    call(api, "atlas", "case.read", case_id="AG-104")

    atlas_state = state(api, "atlas")
    nova_state = state(api, "nova")
    rhea_state = state(api, "rhea")

    assert atlas_state["pending"] == []
    assert [p["id"] for p in nova_state["pending"]] == [r_esc["request_id"]]
    assert [p["id"] for p in rhea_state["pending"]] == [r_esc["request_id"]]

    assert {e["actor"] for e in atlas_state["events"]} == {"atlas"}
    assert {e["actor"] for e in nova_state["events"]} == {"nova"}
    assert {e["actor"] for e in rhea_state["events"]} == {"atlas", "nova"}


def test_reject_then_resubmit_creates_new_uuid(api):
    first = call(api, "nova", "case.escalate", case_id="AG-205")
    assert first["outcome"] == "review"
    rej = resolve(api, first["request_id"], "reject", "rhea")
    assert rej.status_code == 200
    assert rej.json()["outcome"] == "rejected"
    assert rej.json()["request_id"] == first["request_id"]
    assert state(api, "rhea")["escalated"] == []

    second = call(api, "nova", "case.escalate", case_id="AG-205")
    assert second["outcome"] == "review"
    assert second["request_id"] != first["request_id"]
    pending = state(api, "rhea")["pending"]
    assert len(pending) == 1 and pending[0]["id"] == second["request_id"]


def test_exact_request_uuid_shared_by_pending_and_approved_events(api):
    req = call(api, "nova", "case.escalate", case_id="AG-104")
    rid = req["request_id"]
    app = resolve(api, rid, "approve", "rhea")
    assert app.status_code == 200
    assert app.json()["outcome"] == "approved"
    assert app.json()["request_id"] == rid

    events = state(api, "rhea")["events"]
    matching = [e for e in events if e["request_id"] == rid]
    assert len(matching) == 2
    assert {(e["actor"], e["outcome"], e["reason"]) for e in matching} == {
        ("nova", "review", "human_required"),
        ("rhea", "approved", "reviewer_approved"),
    }


def test_no_raw_note_or_auth_header_in_audit_fields(api):
    raw_secret_note = "SecretSyntheticNoteXYZ alex@example.test 4242 4242 4242 4242"
    nova_key = runtime.keys()["nova"]
    rhea_key = runtime.keys()["rhea"]
    atlas_key = runtime.keys()["atlas"]

    call(api, "nova", "note.preview", note=raw_secret_note)
    serialized = json.dumps(state(api, "rhea")["events"])
    assert "SecretSyntheticNoteXYZ" not in serialized
    assert "alex@example.test" not in serialized
    assert "4242" not in serialized
    assert "Bearer" not in serialized
    assert nova_key not in serialized
    assert rhea_key not in serialized
    assert atlas_key not in serialized


@pytest.mark.parametrize(
    "bad_url",
    [
        "https://127.0.0.1:8765",
        "http://example.com:8765",
        "http://127.0.0.1:8765@evil.example",
        "http://user:pass@127.0.0.1:8765",
        "http://127.0.0.1:8765/api/calls",
        "http://127.0.0.1:8765?next=https://evil.example",
        "http://127.0.0.1",
        "http://127.0.0.1:0",
        "http://127.0.0.1:99999",
    ],
)
def test_loopback_base_rejects_unsafe_urls(bad_url):
    with pytest.raises(ValueError):
        runtime.loopback_base(bad_url)


def test_loopback_base_accepts_explicit_loopback():
    assert runtime.loopback_base("http://127.0.0.1:8765") == "http://127.0.0.1:8765"
    assert runtime.loopback_base("http://localhost:9001/") == "http://localhost:9001"
