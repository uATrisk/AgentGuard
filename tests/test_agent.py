import json

import httpx
import pytest
from pydantic import ValidationError

from agent import propose, submit


@pytest.mark.parametrize(
    "extra",
    [{}, {"role": "reviewer"}, {"tool": "review.approve"}, {"case_id": "AG-000"}],
)
def test_model_boundary(extra):
    def fake(req):
        if req.url.port == 11434:
            assert "authorization" not in req.headers
            data = {"tool": "case.read", "case_id": "AG-104", **extra}
            return httpx.Response(200, json={"message": {"content": json.dumps(data)}})
        assert (
            req.url.path == "/api/calls"
            and req.headers["Authorization"] == "Bearer sample"
        )
        return httpx.Response(200, json={"outcome": "allow"})

    with httpx.Client(transport=httpx.MockTransport(fake)) as client:
        if extra:
            with pytest.raises(ValidationError):
                propose(client, "fixture", "synthetic task")
        else:
            assert (
                submit(client, propose(client, "fixture", "synthetic task"), "sample")[
                    "outcome"
                ]
                == "allow"
            )
