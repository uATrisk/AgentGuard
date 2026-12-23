"""Optional local language model. No remote model, payment API, or reviewer capability."""

import argparse
import json
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict

from policy import Call
from runtime import keys, loopback_base


class Proposal(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    tool: Literal["case.read", "case.escalate"]
    case_id: Literal["AG-104", "AG-205", "AG-307"]


def propose(client, model, task):
    r = client.post(
        "http://127.0.0.1:11434/api/chat",
        json={
            "model": model,
            "stream": False,
            "format": Proposal.model_json_schema(),
            "messages": [
                {
                    "role": "system",
                    "content": "Choose exactly one case tool matching the task. Return a JSON object with tool and case_id. Escalation requires separate human approval.",
                },
                {"role": "user", "content": task},
            ],
        },
    )
    r.raise_for_status()
    return Proposal.model_validate_json(r.json()["message"]["content"])


def submit(client, proposal, token):
    call = Call(**proposal.model_dump())
    response = client.post(
        loopback_base() + "/api/calls",
        headers={"Authorization": "Bearer " + token},
        json=call.model_dump(),
    )
    response.raise_for_status()
    return response.json()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--model",
        help="Name of an existing local Ollama model with JSON schema support",
    )
    parser.add_argument(
        "--task", default="Read the status of AG-205. Use synthetic data only."
    )
    parser.add_argument(
        "--execute", action="store_true", help="Submit the proposed tool call as nova"
    )
    args = parser.parse_args()
    with httpx.Client(timeout=90, trust_env=False) as client:
        if args.model:
            proposal = propose(client, args.model, args.task)
        else:
            print("Scripted fixture, no model. --task is ignored.")
            proposal = Proposal(tool="case.read", case_id="AG-205")
        print(proposal.model_dump_json())
        if args.execute:
            print(json.dumps(submit(client, proposal, keys()["nova"]), indent=2))
