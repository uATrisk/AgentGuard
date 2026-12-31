import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest

from llm_mcp import TOOLS, turn


@pytest.mark.parametrize(
    "tool",
    [*sorted(TOOLS), "decline", "approve", "extra", "offline", "bad_args", "failure"],
)
def test_turn(tool):
    session = AsyncMock()
    session.list_tools.return_value.tools = [
        SimpleNamespace(name=t, description=t) for t in TOOLS
    ]
    session.call_tool.return_value = SimpleNamespace(
        isError=tool == "failure", structuredContent={"outcome": "allow"}
    )

    def model(req):
        assert "authorization" not in req.headers
        assert b"review.approve" not in req.content
        if tool == "offline":
            return httpx.Response(503)
        data = {"tool": tool, "case_id": "AG-104"}
        if tool == "decline":
            data = {"tool": tool}
        if tool == "preview_note":
            data["note"] = "fixture"
        if tool == "extra":
            data.update(tool="read_case", role="reviewer")
        if tool == "bad_args":
            data.update(tool="read_case", note="unexpected")
        if tool == "failure":
            data.update(tool="read_case")
        return httpx.Response(200, json={"message": {"content": json.dumps(data)}})

    async def execute():
        async with httpx.AsyncClient(transport=httpx.MockTransport(model)) as client:
            return await turn(session, client, "mock", "fixture")

    if tool in TOOLS:
        assert asyncio.run(execute())["tool"] == tool
        session.call_tool.assert_awaited_once_with(
            tool,
            {
                "case_id": "AG-104",
                **({"note": "fixture"} if tool == "preview_note" else {}),
            },
        )
    elif tool == "decline":
        assert asyncio.run(execute())["outcome"] == "declined"
    else:
        with pytest.raises(RuntimeError):
            asyncio.run(execute())
    if tool not in TOOLS and tool != "failure":
        session.call_tool.assert_not_awaited()
