"""Local-only bootstrap. Never use the generated demonstration keys in a deployment."""

import json
import os
import secrets
from pathlib import Path
from urllib.parse import quote, urlsplit

ROOT = Path(__file__).resolve().parent
DATA = Path(os.getenv("AG_DATA", ROOT / ".local")).resolve()
KEYFILE = DATA / "keys.json"
DSN = (
    os.getenv("AG_DATABASE_URL")
    or f"postgresql:///{'postgres'}?host={quote(str(DATA), safe='')}"
)
BASE = os.getenv("AG_URL", "http://127.0.0.1:8765")
PRINCIPALS = {"atlas": "reader", "nova": "operator", "rhea": "reviewer"}


def loopback_base(value: str | None = None) -> str:
    raw = (os.getenv("AG_URL", "http://127.0.0.1:8765") if value is None else value).rstrip("/")
    parsed = urlsplit(raw)
    if (
        parsed.scheme != "http"
        or parsed.hostname not in {"127.0.0.1", "localhost"}
        or parsed.username is not None
        or parsed.password is not None
        or parsed.path not in {"", "/"}
        or parsed.query
        or parsed.fragment
        or parsed.port is None
        or not (1 <= parsed.port <= 65535)
    ):
        raise ValueError("AG_URL must be an explicit http://127.0.0.1:<port> or http://localhost:<port> origin")
    return f"http://{parsed.hostname}:{parsed.port}"


def keys():
    record = json.loads(KEYFILE.read_text())
    if (
        set(record) != set(PRINCIPALS)
        or len(set(record.values())) != 3
        or any(len(k) != 43 or not k.isascii() for k in record.values())
    ):
        raise RuntimeError("Invalid local identities")
    return record


def setup():
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not KEYFILE.exists():
        with os.fdopen(
            os.open(KEYFILE, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w"
        ) as f:
            json.dump({p: secrets.token_urlsafe(32) for p in PRINCIPALS}, f)
    keys()


if __name__ == "__main__":
    setup()
