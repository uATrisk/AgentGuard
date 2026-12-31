import secrets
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


@pytest.mark.parametrize("outcome", ["approved", "rejected", "expired"])
def test_operator_sees_only_own_review_results(api, monkeypatch, outcome):
    monkeypatch.setattr(gateway, "PRINCIPALS", {**gateway.PRINCIPALS, "other": "operator"})
    token = secrets.token_urlsafe(32)
    monkeypatch.setitem(gateway.app.state.keys, "other", token)
    # Same case, distinct requests. A case-level filter would leak the first.
    other = api.post(
        "/api/calls",
        headers={"Authorization": f"Bearer {token}"},
        json={"tool": "case.escalate", "case_id": "AG-104"},
    ).json()["request_id"]
    assert resolve(api, other, "reject").status_code == 200
    call(api, "atlas", "case.read")
    rid = call(api)["request_id"]
    if outcome == "expired":
        with gateway.db() as c:
            c.execute("UPDATE reviews SET expires=now() WHERE id=%s", (rid,))
    else:
        choice = "approve" if outcome == "approved" else "reject"
        assert resolve(api, rid, choice).status_code == 200

    console = state(api, "nova")
    assert not console["pending"]
    assert [(e["request_id"], e["outcome"]) for e in console["events"]] == [
        (rid, outcome), (rid, "review")
    ]
    assert console["events"][0]["actor"] == ("system" if outcome == "expired" else "rhea")
    assert [e["tool"] for e in state(api, "atlas")["events"]] == ["case.read"]
    assert len(state(api)["events"]) == 5
