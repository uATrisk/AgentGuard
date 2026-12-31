import pytest
from fastapi.testclient import TestClient

import public_demo as demo

HEADERS = {"X-Demo": "1"}


@pytest.fixture
def client():
    with TestClient(demo.app) as client:
        yield client


def login(client):
    response = client.post("/session", headers=HEADERS)
    assert response.status_code == 200
    return {**HEADERS, "Authorization": "Bearer " + response.json()["token"]}


def test_public_boundary(client):
    assert client.post("/session").status_code == 400
    assert client.get("/api/console").status_code == 404
    assert client.post("/try/approve", headers=HEADERS).status_code == 401
    a, b = login(client), login(client)

    def play(action, headers=a):
        return client.post("/try/" + action, headers=headers)

    assert (
        client.post("/try/preview", headers=a, json={"note": "other"}).status_code
        == 400
    )
    assert play("read").json()["result"]["outcome"] == "allow"
    assert play("deny").json()["result"]["outcome"] == "deny"
    assert "[EMAIL]" in play("preview").json()["result"]["result"]["preview"]
    assert play("request").json()["result"]["outcome"] == "review"
    assert play("approve", b).status_code == 409
    assert play("audit", b).json()["events"] == []
    assert play("reject").json()["result"]["outcome"] == "rejected"
    assert play("request").json()["result"]["outcome"] == "review"
    assert play("approve").json()["result"]["outcome"] == "approved"
    assert play("audit").json()["result"] == {"outcome": "intact", "count": 7}


def test_cleanup(client, monkeypatch):
    monkeypatch.setattr(demo, "CAPACITY", 1)
    headers = login(client)
    assert client.post("/session", headers=HEADERS).status_code == 429
    item = next(iter(demo.sessions.values()))
    item.deadline = 0
    assert client.post("/try/read", headers=headers).status_code == 401
    demo.cleanup()
    assert not demo.sessions
    with demo.psycopg.connect(demo.runtime.DSN) as conn:
        assert (
            conn.execute("SELECT to_regnamespace(%s)", (item.schema,)).fetchone()[0]
            is None
        )
    assert login(client) != headers


def test_export_is_static_and_labelled(tmp_path, client):
    from build_space import build

    out = tmp_path / "static"
    build(out)
    html = (out / "index.html").read_text()
    assert "Browser simulation" in html and "Verify browser chain" in html
    assert "fetch(" not in (out / "demo.js").read_text()
    assert client.get("/assets/demo.css").status_code == 200
    assert client.get("/assets/server.js").status_code == 404
    assert "Server simulation" in client.get("/").text
