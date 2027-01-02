"""Loopback-only fixture for the synthetic browser suite. Never run in deployment."""

import os
import sqlite3

from backend.main import app as public
from backend.reference.service import create, initial
from test_scoped_reference import sample

if (
    os.getenv("REFERENCE_FIXTURE") != "1"
    or os.getenv("DEMO_MACHINE_PREFIX") != "LINE"
    or os.getenv("APP_MODE") != "synthetic"
):
    raise RuntimeError("Local fixture only")
prefix = "LINE"
policy = dict(
    machines=[prefix + str(i) for i in range(1, 5)], aliases={"indicatorr": "Indicator"}
)
path = os.environ["TEMP_DB"]
isolated = create(
    path,
    policy,
    "only-local",
    "http://127.0.0.1:8000",
    {"one": "Reviewer 1", "two": "Reviewer 2"},
)


def change(s):
    for j in range(2, 6):
        s.cell(j, 2).value = "/".join(policy["machines"])
    s.append(
        [
            5,
            "LINE4",
            "Channel 1 Paired sample",
            "Indicator",
            "Sample drift",
            "Record inner and outer values",
            "3 - 5 bar",
            "Training record only",
        ]
    )


with sqlite3.connect(path) as db:
    initial(db, policy, sample(change))


async def gateway(scope, receive, send):
    if scope["type"] == "lifespan":
        async with isolated.router.lifespan_context(isolated):
            return await public(scope, receive, send)
    if scope["type"] == "http" and scope["path"].startswith("/api/v1/reference/"):
        request_headers = dict(scope["headers"])
        request_headers[b"x-review-identity"] = request_headers.get(
            b"x-test-principal", b"one"
        )
        request_headers[b"x-review-gate"] = b"only-local"
        return await isolated(
            dict(scope, headers=list(request_headers.items())), receive, send
        )
    return await public(scope, receive, send)
