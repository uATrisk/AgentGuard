"""Verify the audit chain in one consistent PostgreSQL statement."""

import sys

import psycopg

import runtime


def verify(conn):
    row = conn.execute("""
    WITH links AS (
      SELECT chain_pos, event_hash,
             chain_pos = row_number() OVER w
             AND previous_hash = lag(event_hash,1,repeat('0',64)) OVER w
             AND event_hash = audit_digest(e) AS intact
      FROM events e WINDOW w AS (ORDER BY chain_pos)
    )
    SELECT count(*) AS total,
           COALESCE(bool_and(intact),true)
           AND count(*) IS NOT DISTINCT FROM (SELECT position FROM audit_head)
           AND COALESCE((SELECT event_hash FROM links ORDER BY chain_pos DESC LIMIT 1),
                        repeat('0',64)) IS NOT DISTINCT FROM (SELECT digest FROM audit_head)
           AS valid
    FROM links
    """).fetchone()
    return row["valid"], row["total"]


if __name__ == "__main__":
    try:
        with psycopg.connect(runtime.DSN, row_factory=psycopg.rows.dict_row) as db:
            valid, count = verify(db)
    except psycopg.Error:
        sys.exit(
            "Verification unavailable. Check the database and start the gateway to migrate."
        )
    print(f"Audit chain {'valid' if valid else 'INVALID'} ({count} events)")
    sys.exit(0 if valid else 1)
