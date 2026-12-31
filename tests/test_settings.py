from concurrent.futures import ThreadPoolExecutor

import pytest
from conftest import auth, call, resolve
from pydantic import ValidationError

import gateway
from settings import CONFIG, Policy


@pytest.mark.parametrize(
    "section,key,value",
    [
        ("operator", "case.escalate", "allow"),
        ("operator", "review.approve", "allow"),
        ("reader", "note.preview", "allow"),
        ("reviewer", "resolve", "yes"),
    ],
)
def test_unsafe_policy(section, key, value):
    data = CONFIG.model_dump(by_alias=True)
    data["roles"][section][key] = value
    with pytest.raises(ValidationError):
        Policy.model_validate(data)


def test_missing_grants(api, monkeypatch):
    data = CONFIG.model_dump(by_alias=True)
    data["roles"] = {"reader": {}, "operator": {}, "reviewer": {}}
    config = Policy.model_validate(data)
    assert not any(config.permissions().values())
    monkeypatch.setattr(gateway, "CONFIG", config)
    assert resolve(api, call(api)["request_id"]).status_code == 403


def test_shared_per_actor_limit_and_reset(api, monkeypatch):
    monkeypatch.setattr(CONFIG, "requests_per_minute", 3)

    def request(_):
        return api.get("/api/console", headers=auth("nova")).status_code

    with ThreadPoolExecutor(6) as pool:
        assert sorted(pool.map(request, range(6))) == [200] * 3 + [429] * 3
    blocked = api.post(
        "/api/calls",
        headers=auth("nova"),
        json={"tool": "case.read", "case_id": "AG-104"},
    )
    assert blocked.status_code == 429
    assert 1 <= int(blocked.headers["Retry-After"]) <= 60
    assert api.get("/api/console", headers=auth("atlas")).status_code == 200
    with gateway.db() as db:
        db.execute("UPDATE quotas SET started=now()-interval '61 seconds'")
    assert request(None) == 200
