from concurrent.futures import ThreadPoolExecutor

import pytest
from conftest import auth, call, resolve, state

import gateway
from policy import redact


def test_boundary(api):
    assert api.get("/api/console").status_code == 401
    assert (
        api.post(
            "/api/calls",
            headers={"Authorization": "Bearer invalid"},
            json={"tool": "case.read", "case_id": "AG-205"},
        ).status_code
        == 401
    )
    r = api.post(
        "/api/calls",
        headers=auth("atlas"),
        json={"tool": "case.read", "case_id": "AG-205", "role": "private-string"},
    )
    assert r.status_code == 422 and "private-string" not in r.text
    assert call(api, "nova", "made.up")["outcome"] == "deny"
    assert state(api)["events"][0]["tool"] == "unknown"
    assert call(api, note="should not be here")["reason"] == "invalid_arguments"


@pytest.mark.parametrize(
    "name,expected",
    [
        ("atlas", ["allow", "deny", "deny"]),
        ("nova", ["allow", "allow", "review"]),
        ("rhea", ["deny", "deny", "deny"]),
    ],
)
def test_matrix(api, name, expected):
    assert [
        call(api, name, "case.read")["outcome"],
        call(api, name, "note.preview", note="hello")["outcome"],
        call(api, name)["outcome"],
    ] == expected


def test_privacy(api):
    note = "contact alex@example.test at +919123456780 and card 4242 4242 4242 4242 or Bearer example_fake_key"
    r = call(api, "nova", "note.preview", note=note)
    assert (
        r["result"]["preview"]
        == "contact [EMAIL] at [PHONE] and card [CARD] or [TOKEN]"
    )
    assert "alex" not in str(state(api))
    assert not state(api, "atlas")["events"]
    assert not redact("status open")[1]
    assert not state(api)["pending"]


def test_concurrent_approve(api):
    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(lambda _: call(api), range(2)))
    assert sorted(r["outcome"] for r in replies) == ["deny", "review"]
    rid = next(r["request_id"] for r in replies if r["outcome"] == "review")
    assert resolve(api, rid, name="nova").status_code == 403
    assert not state(api)["escalated"]
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(lambda _: resolve(api, rid).status_code, range(2))) == [
            200,
            409,
        ]
    assert state(api)["escalated"] == ["AG-104"]
    assert call(api)["reason"] == "already_escalated"
    assert call(api, tool="case.read")["result"]["status"] == "escalated"


@pytest.mark.parametrize("condition", ["expired", "rejected", "policy_changed"])
def test_no_effect(api, condition):
    rid = call(api)["request_id"]
    with gateway.db() as c:
        if condition == "expired":
            c.execute("UPDATE reviews SET expires=now()-interval '1 minute'")
        if condition == "policy_changed":
            c.execute("UPDATE reviews SET version='old'")
    r = resolve(api, rid, "reject" if condition == "rejected" else "approve")
    if condition == "expired":
        assert r.status_code == 409
    else:
        assert r.json()["outcome"] == "rejected"
    assert not state(api)["escalated"] and not state(api)["pending"]
    assert resolve(api, rid).status_code == 409


def test_rollback(api):
    rid = call(api)["request_id"]
    with gateway.db() as c:
        c.execute("ALTER TABLE events ADD CHECK(outcome<>'approved')")
    assert resolve(api, rid).status_code == 503
    assert state(api)["pending"] and not state(api)["escalated"]
