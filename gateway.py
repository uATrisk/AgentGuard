import secrets
import time
import uuid
from contextlib import asynccontextmanager
from contextvars import ContextVar
from typing import Literal

import psycopg
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from psycopg.rows import dict_row
from starlette.middleware.trustedhost import TrustedHostMiddleware

from audit import verify
from policy import CASES, ROLES, VERSION, Call, decide, redact
from runtime import DSN, PRINCIPALS, ROOT, keys
from settings import CONFIG

# Only the standalone synthetic demo binds a per-session database.
demo_database: ContextVar[str | None] = ContextVar("demo_database", default=None)


def db():
    return psycopg.connect(
        demo_database.get() or DSN, row_factory=dict_row, connect_timeout=4
    )


@asynccontextmanager
async def lifespan(app):
    app.state.keys = keys()
    with db() as c:
        c.execute((ROOT / "schema.sql").read_text())
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
)


@app.middleware("http")
async def headers(request, call_next):
    res = await call_next(request)
    res.headers["Cache-Control"] = "no-store"
    res.headers["X-Content-Type-Options"] = "nosniff"
    res.headers["X-Frame-Options"] = "DENY"
    res.headers["Referrer-Policy"] = "no-referrer"
    return res


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return JSONResponse({"detail": "Invalid input"}, 422)


@app.exception_handler(psycopg.Error)
async def offline(request, exc):
    return JSONResponse({"detail": "Database unavailable"}, 503)


def check_quota(actor):
    # Commit the authenticated attempt independently of the tool transaction.
    with db() as c:
        row = c.execute(
            """
            INSERT INTO quotas(actor,started,used) VALUES (%s,clock_timestamp(),1)
            ON CONFLICT (actor) DO UPDATE SET
              started=CASE WHEN excluded.started >= quotas.started + interval '60 seconds'
                           THEN excluded.started ELSE quotas.started END,
              used=CASE WHEN excluded.started >= quotas.started + interval '60 seconds'
                        THEN 1 ELSE quotas.used+1 END
            WHERE quotas.used < %s OR excluded.started >= quotas.started + interval '60 seconds'
            RETURNING used
        """,
            (actor, CONFIG.requests_per_minute),
        ).fetchone()
        if not row:
            wait = c.execute(
                """
                SELECT greatest(1,ceil(extract(epoch FROM started+interval '60 seconds'-clock_timestamp())))::int AS seconds
                FROM quotas WHERE actor=%s
            """,
                (actor,),
            ).fetchone()
            raise HTTPException(
                429, "Rate limit reached", headers={"Retry-After": str(wait["seconds"])}
            )


def identity(authorization: str = Header(default="")):
    for actor, key in app.state.keys.items():
        if secrets.compare_digest(authorization.encode(), ("Bearer " + key).encode()):
            check_quota(actor)
            return actor
    raise HTTPException(401, "Invalid access key")


def event(c, actor, call, outcome, reason, rid, start, tags=None, result=None):
    # Never log raw notes, unrecognized tool names, credentials, or responses.
    tool = (
        call.tool
        if call.tool in {"case.read", "case.escalate", "note.preview"}
        else "unknown"
    )
    c.execute(
        """INSERT INTO events(actor,tool,case_id,outcome,reason,tags,request_id,elapsed_us)
    VALUES (%s,%s,%s,%s,%s,%s,%s,%s)""",
        (
            actor,
            tool,
            call.case_id,
            outcome,
            reason,
            tags or [],
            rid,
            (time.perf_counter_ns() - start) // 1000,
        ),
    )
    return {
        "outcome": outcome,
        "reason": reason,
        "request_id": str(rid),
        "tags": tags or [],
        "result": result,
    }


def expire(c):
    # Expiring a batch can append events before locking other review rows.
    # Take the chain lock first on every review path to avoid lock inversion.
    c.execute("SELECT position FROM audit_head WHERE singleton FOR UPDATE")
    c.execute("""WITH expired AS (UPDATE reviews SET status='expired' WHERE status='pending'
    AND expires<=clock_timestamp() RETURNING *) INSERT INTO events(actor,tool,case_id,outcome,reason,tags,request_id,elapsed_us)
    SELECT 'system','case.escalate',case_id,'expired','timeout','{}',id,0 FROM expired""")


@app.get("/api/health")
def health():
    with db() as c:
        c.execute("SELECT 1")
    return {"ok": True}


@app.post("/api/calls")
def execute(call: Call, actor: str = Depends(identity)):
    start = time.perf_counter_ns()
    rid = uuid.uuid4()
    action, reason = decide(PRINCIPALS[actor], call)
    with db() as c:

        def record(outcome, why, tags=None, result=None):
            return event(c, actor, call, outcome, why, rid, start, tags, result)

        if action == "deny":
            return record(action, reason)
        if action == "review":
            expire(c)
            # Serialize all state changes to this case in the same lock order.
            c.execute("SELECT pg_advisory_xact_lock(%s)", (int(call.case_id[3:]),))
            if c.execute(
                "SELECT 1 FROM escalations WHERE case_id=%s", (call.case_id,)
            ).fetchone():
                return record("deny", "already_escalated")
            if not c.execute(
                "INSERT INTO reviews(id,actor,case_id,version) VALUES(%s,%s,%s,%s) ON CONFLICT DO NOTHING RETURNING id",
                (rid, actor, call.case_id, VERSION),
            ).fetchone():
                return record("deny", "already_pending")
            return record(action, reason)
        if call.tool == "note.preview":
            preview, tags = redact(call.note)
            return record(action, reason, tags, {"preview": preview})
        if call.tool == "case.read":
            row = c.execute(
                "SELECT at FROM escalations WHERE case_id=%s", (call.case_id,)
            ).fetchone()
            return record(
                action,
                reason,
                result={
                    "subject": CASES[call.case_id],
                    "status": "escalated" if row else "open",
                },
            )
        return record("deny", "unknown_tool")


@app.post("/api/reviews/{rid}/{choice}")
def resolve(
    rid: uuid.UUID, choice: Literal["approve", "reject"], actor: str = Depends(identity)
):
    start = time.perf_counter_ns()
    if PRINCIPALS[actor] != "reviewer" or not CONFIG.roles.reviewer.resolve:
        raise HTTPException(403, "Reviewer required")
    with db() as c:
        expire(c)
        r = c.execute("SELECT * FROM reviews WHERE id=%s FOR UPDATE", (rid,)).fetchone()
        if not r:
            raise HTTPException(404, "Unknown request")
        if r["actor"] == actor:
            raise HTTPException(403, "Separate reviewer required")
        if r["status"] != "pending":
            return JSONResponse({"detail": "Request already resolved or expired"}, 409)
        call = Call(tool="case.escalate", case_id=r["case_id"])
        if (
            r["version"] != VERSION
            or decide(PRINCIPALS.get(r["actor"]), call)[0] != "review"
        ):
            status, reason = "rejected", "policy_changed"
        elif choice == "approve":
            status, reason = "approved", "reviewer_approved"
        else:
            status, reason = "rejected", "reviewer_rejected"
        status = c.execute(
            """UPDATE reviews SET status=CASE WHEN expires<=clock_timestamp() THEN 'expired'
        ELSE %s END WHERE id=%s RETURNING status""",
            (status, rid),
        ).fetchone()["status"]
        if status == "expired":
            reason = "timeout"
        if status == "approved":
            c.execute(
                "INSERT INTO escalations(case_id,request_id,reviewer) VALUES (%s,%s,%s)",
                (r["case_id"], rid, actor),
            )
        return event(c, actor, call, status, reason, rid, start)


@app.get("/api/audit/verify")
def verify_audit(actor: str = Depends(identity)):
    # Only reviewers already have visibility across identities.
    if PRINCIPALS[actor] != "reviewer":
        raise HTTPException(403, "Reviewer required")
    with db() as c:
        c.execute("SET TRANSACTION READ ONLY")
        valid, count = verify(c)
        checked_at = c.execute("SELECT now() AS at").fetchone()["at"]
    return {"valid": valid, "count": count, "checked_at": checked_at}


@app.get("/api/console")
def console(actor: str = Depends(identity)):
    role = PRINCIPALS[actor]
    scope = () if role == "reviewer" else (actor,)
    condition = "" if not scope else " WHERE actor=%s"
    history_params = scope
    if role == "operator":
        # Resolution events belong to the reviewer or system. Match the
        # exact request, since different operators can reuse the same case.
        condition += """ OR (
            tool='case.escalate' AND outcome IN ('approved','rejected','expired')
            AND EXISTS (SELECT 1 FROM reviews r
                        WHERE r.id=events.request_id AND r.actor=%s)
        )"""
        history_params = (actor, actor)
    with db() as c:
        expire(c)
        history = c.execute(
            "SELECT seq,at,actor,tool,case_id,outcome,reason,tags,request_id,elapsed_us FROM events"
            + condition
            + " ORDER BY chain_pos DESC LIMIT 100",
            history_params,
        ).fetchall()
        pending = c.execute(
            "SELECT * FROM reviews WHERE status='pending'"
            + (" AND actor=%s" if scope else "")
            + " ORDER BY expires",
            scope,
        ).fetchall()
        escalated = [r["case_id"] for r in c.execute("SELECT case_id FROM escalations")]
    return {
        "actor": actor,
        "role": role,
        "version": VERSION,
        "permissions": ROLES[role],
        "grants": ROLES,
        "reviewer_can_resolve": CONFIG.roles.reviewer.resolve,
        "events": history,
        "pending": pending,
        "cases": CASES,
        "escalated": escalated,
    }


if (ROOT / "web/out/index.html").exists():
    app.mount("/", StaticFiles(directory=ROOT / "web/out", html=True), name="console")
