from concurrent.futures import ThreadPoolExecutor

import pytest
from conftest import call, state

import gateway
from audit import verify


@pytest.mark.parametrize(
    "change",
    [
        "UPDATE events SET reason='changed' WHERE chain_pos=2",
        "DELETE FROM events WHERE chain_pos=2",
        "DELETE FROM events WHERE chain_pos=3",
        "DELETE FROM events",
        "DELETE FROM audit_head",
    ],
)
def test_chain_detects_tampering(api, change):
    with gateway.db() as db:
        assert verify(db) == (True, 0)
        for _ in range(3):
            call(api, tool="case.read")
        assert verify(db) == (True, 3)
        db.execute(change)
        assert not verify(db)[0]


def test_parallel_appends_and_expiration(api):
    with ThreadPoolExecutor(6) as pool:
        results = list(pool.map(lambda _: call(api, tool="case.read"), range(18)))
    assert all(r["outcome"] == "allow" for r in results)
    call(api)
    with gateway.db() as db:
        db.execute("UPDATE reviews SET expires=now()")
    assert not state(api)["pending"]
    with gateway.db() as db:
        assert verify(db) == (True, 20)
        db.execute((gateway.ROOT / "schema.sql").read_text())
        assert verify(db) == (True, 20)


def test_legacy_upgrade(api):
    call(api, tool="case.read")
    with gateway.db() as db:
        db.execute("DROP TRIGGER audit_append ON events; DROP TABLE audit_head")
        db.execute(
            "ALTER TABLE events DROP COLUMN chain_pos, DROP COLUMN previous_hash, DROP COLUMN event_hash"
        )
        db.execute((gateway.ROOT / "schema.sql").read_text())
        assert verify(db) == (True, 1)
