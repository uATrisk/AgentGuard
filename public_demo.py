"""Single-worker, synthetic-only Space. Never mount the private gateway app."""

import asyncio
import secrets
import threading
import time
import uuid
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Literal

import psycopg
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from psycopg.conninfo import make_conninfo
from starlette.middleware.trustedhost import TrustedHostMiddleware

import gateway
import runtime
from audit import verify
from policy import Call

TTL = 600
CAPACITY = 24
lock = threading.Lock()


@dataclass
class Workspace:
    schema: str
    deadline: float


sessions: dict[str, Workspace] = {}


def cleanup(all_sessions=False):
    with lock:
        for token, item in list(sessions.items()):
            if all_sessions or item.deadline <= time.monotonic():
                with psycopg.connect(runtime.DSN) as db:
                    db.execute("DROP SCHEMA IF EXISTS " + item.schema + " CASCADE")
                del sessions[token]


@asynccontextmanager
async def lifespan(app):
    async def reap():
        while True:
            await asyncio.sleep(15)
            try:
                await asyncio.to_thread(cleanup)
            except psycopg.Error:
                # Expired tokens stay unusable. Retry cleanup on the next tick.
                continue

    task = asyncio.create_task(reap())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        await asyncio.to_thread(cleanup, True)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=["*.hf.space", "localhost", "127.0.0.1", "testserver"],
)


@app.middleware("http")
async def public_headers(request: Request, call_next):
    if request.method == "POST" and (
        request.headers.get("x-demo") != "1"
        or request.headers.get("content-length", "0") != "0"
        or "transfer-encoding" in request.headers
        or request.url.query
    ):
        return JSONResponse({"detail": "Only preset actions are accepted"}, 400)
    res = await call_next(request)
    res.headers["Cache-Control"] = "no-store"
    res.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self' https://huggingface.co; base-uri 'none'; object-src 'none'"
    )
    res.headers["Referrer-Policy"] = "no-referrer"
    res.headers["X-Content-Type-Options"] = "nosniff"
    return res


app.mount("/assets", StaticFiles(directory=runtime.ROOT / "space/assets"), name="assets")


@app.get("/")
def index():
    return FileResponse(runtime.ROOT / "space/index.html")


@app.get("/demo.js")
def javascript():
    folder = runtime.ROOT / "space"
    return Response(
        (folder / "server.js").read_text() + "\n" + (folder / "demo.js").read_text(),
        media_type="text/javascript",
    )


@app.post("/session")
def login():
    with lock:
        if len(sessions) >= CAPACITY:
            raise HTTPException(429, "Demo full. Please retry later.")
        token = secrets.token_urlsafe(32)
        schema = "guest_" + uuid.uuid4().hex
        with psycopg.connect(runtime.DSN) as db:
            db.execute("CREATE SCHEMA " + schema)
            db.execute("SET LOCAL search_path TO " + schema)
            db.execute((runtime.ROOT / "schema.sql").read_text())
        sessions[token] = Workspace(schema, time.monotonic() + TTL)
        return {"token": token, "ttl": TTL}


Action = Literal["read", "deny", "preview", "request", "approve", "reject", "audit"]


@app.post("/try/{action}")
def play(action: Action, authorization: str = Header(default="")):
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Start a session")
    with lock:
        item = sessions.get(authorization[7:])
        if not item or item.deadline <= time.monotonic():
            raise HTTPException(401, "Session expired")
        binding = gateway.demo_database.set(
            make_conninfo(runtime.DSN, options="-c search_path=" + item.schema)
        )
        try:
            return perform(action)
        finally:
            gateway.demo_database.reset(binding)


def perform(action):
    actor = {"read": "atlas", "deny": "atlas", "approve": "rhea", "reject": "rhea"}.get(
        action, "nova"
    )
    gateway.check_quota(actor)
    if action in ("approve", "reject"):
        pending = gateway.console(actor)["pending"]
        if not pending:
            raise HTTPException(409, "Request a review first")
        result = gateway.resolve(pending[0]["id"], action, actor)
    elif action == "audit":
        with gateway.db() as db:
            valid, count = verify(db)
        result = {"outcome": "intact" if valid else "invalid", "count": count}
    else:
        tool = {"read": "case.read", "preview": "note.preview"}.get(
            action, "case.escalate"
        )
        note = (
            "Contact alex@example.test about order AG-205"
            if action == "preview"
            else ""
        )
        result = gateway.execute(Call(tool=tool, case_id="AG-205", note=note), actor)
    events = gateway.console("rhea")["events"]
    return {"result": result, "events": events}
