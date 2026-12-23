"""Pure decisions. No request text, credentials, or model output defines privileges."""

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

VERSION = "1"
CASES = {
    "AG-104": "Payment review",
    "AG-205": "Duplicate charge",
    "AG-307": "Delivery dispute",
}
ROLES = {
    "reader": {"case.read": "allow"},
    "operator": {
        "case.read": "allow",
        "note.preview": "allow",
        "case.escalate": "review",
    },
    "reviewer": {},
}
PATTERNS = [
    ("TOKEN", re.compile(r"(?i)\bBearer[ \t]+[a-z0-9._~+/=-]{8,}")),
    ("EMAIL", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")),
    ("CARD", re.compile(r"(?<!\d)(?:\d[ -]?){12,18}\d(?![ -]?\d)")),
    (
        "PHONE",
        re.compile(
            r"(?<!\d)(?:\(\d{3}\)[ -]?\d{3}[ -]?\d{4}|\+?\d(?:[ -]?\d){9,11})(?![ -]?\d)"
        ),
    ),
]


class Call(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    tool: str = Field(pattern=r"^[a-z][a-z.]{1,39}$")
    case_id: Literal["AG-104", "AG-205", "AG-307"]
    note: str = Field(default="", max_length=500)


def redact(value):
    found = []
    for tag, pattern in PATTERNS:
        value, n = pattern.subn("[" + tag + "]", value)
        if n:
            found.append(tag)
    return value, found


def decide(role, call):
    if call.tool not in {"case.read", "note.preview", "case.escalate"}:
        return "deny", "unknown_tool"
    if bool(call.note.strip()) != (call.tool == "note.preview") or (
        call.tool != "note.preview" and call.note
    ):
        return "deny", "invalid_arguments"
    action = ROLES.get(role, {}).get(call.tool, "deny")
    return action, {
        "deny": "role_blocked",
        "allow": "permitted",
        "review": "human_required",
    }[action]
