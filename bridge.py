"""Local MCP client hosts launch this file over stdio. Supply one scoped key."""

import os
from typing import Literal

import httpx
from mcp.server.fastmcp import FastMCP

from runtime import loopback_base

server = FastMCP("AgentGuard")
Case = Literal["AG-104", "AG-205", "AG-307"]


def invoke(tool, case_id, note=""):
    response = httpx.post(
        loopback_base() + "/api/calls",
        headers={"Authorization": "Bearer " + os.environ["AG_AGENT_KEY"]},
        json={"tool": tool, "case_id": case_id, "note": note},
        timeout=5,
        trust_env=False,
    )
    response.raise_for_status()
    return response.json()


@server.tool()
def read_case(case_id: Case) -> dict[str, object]:
    """Read the status and subject of a synthetic dispute."""
    return invoke("case.read", case_id)


@server.tool()
def preview_note(case_id: Case, note: str) -> dict[str, object]:
    """Preview a synthetic note with example identifier formats masked."""
    return invoke("note.preview", case_id, note)


@server.tool()
def request_escalation(case_id: Case) -> dict[str, object]:
    """Request human review for a local escalation. A review is not an approval."""
    return invoke("case.escalate", case_id)


if __name__ == "__main__":
    server.run(transport="stdio")
