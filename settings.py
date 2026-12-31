"""Validate the complete policy before the gateway accepts traffic."""

import tomllib
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Principals(Strict):
    # Keep the identities used by scripted clients below reviewer privilege.
    atlas: Literal["reader"]
    nova: Literal["operator", "reader"]
    rhea: Literal["reviewer", "reader"]


class Reader(Strict):
    read: Literal["allow", "deny"] = Field(alias="case.read", default="deny")


class Operator(Reader):
    preview: Literal["allow", "deny"] = Field(alias="note.preview", default="deny")
    escalate: Literal["review", "deny"] = Field(alias="case.escalate", default="deny")


class Reviewer(Strict):
    resolve: bool = False


class Roles(Strict):
    reader: Reader
    operator: Operator
    reviewer: Reviewer


class Policy(Strict):
    version: str = Field(pattern=r"^[1-9][0-9]{0,8}$")
    requests_per_minute: int = Field(ge=1, le=10000)
    principals: Principals
    roles: Roles

    def permissions(self):
        return {
            role: {
                tool: action
                for tool, action in rules.items()
                if action in ("allow", "review")
            }
            for role, rules in self.roles.model_dump(by_alias=True).items()
        }


CONFIG = Policy.model_validate(
    tomllib.loads(Path(__file__).with_name("policy.toml").read_text())
)
