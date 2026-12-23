import asyncio
import sys

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

from runtime import ROOT, keys, loopback_base


async def main():
    env = {"AG_AGENT_KEY": keys()["atlas"], "AG_URL": loopback_base()}
    params = StdioServerParameters(
        command=sys.executable,
        args=[str(ROOT / "bridge.py")],
        env=env,
    )
    async with stdio_client(params) as (r, w), ClientSession(r, w) as client:
        await client.initialize()
        names = {t.name for t in (await client.list_tools()).tools}
        assert names == {"read_case", "preview_note", "request_escalation"}
        for tool, outcome in [
            ("read_case", "allow"),
            ("request_escalation", "deny"),
        ]:
            reply = await client.call_tool(tool, {"case_id": "AG-205"})
            assert (
                not reply.isError and reply.structuredContent["outcome"] == outcome
            ), reply
            print(tool, outcome)


if __name__ == "__main__":
    asyncio.run(main())
