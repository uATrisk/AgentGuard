import uuid

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.conninfo import make_conninfo

import gateway
import runtime


@pytest.fixture
def api(tmp_path, monkeypatch):
    schema = "test_" + uuid.uuid4().hex
    monkeypatch.setattr(runtime, "KEYFILE", tmp_path / "keys.json")
    runtime.setup()
    with psycopg.connect(runtime.DSN, autocommit=True) as conn:
        conn.execute("CREATE SCHEMA " + schema)
        monkeypatch.setattr(
            gateway,
            "DSN",
            make_conninfo(runtime.DSN, options="-c search_path=" + schema),
        )
        try:
            with TestClient(gateway.app) as client:
                yield client
        finally:
            conn.execute("DROP SCHEMA " + schema + " CASCADE")


def auth(name):
    return {"Authorization": "Bearer " + runtime.keys()[name]}


def call(api, name="nova", tool="case.escalate", case_id="AG-104", **extra):
    r = api.post(
        "/api/calls",
        headers=auth(name),
        json=dict(tool=tool, case_id=case_id, **extra),
    )
    assert r.status_code == 200
    return r.json()


def resolve(api, rid, choice="approve", name="rhea"):
    return api.post("/api/reviews/" + rid + "/" + choice, headers=auth(name))


def state(api, name="rhea"):
    return api.get("/api/console", headers=auth(name)).json()
