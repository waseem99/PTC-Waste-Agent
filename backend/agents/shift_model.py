"""Optional loopback chat-completions adapter. The model may choose one read, never prose."""

import json
import os
import re
import time

import httpx

TOOLS = {
    "tags": "Check exact recorded tag counts and mapping coverage.",
    "stops": "Compare above-baseline hourly rates with hours containing downtime.",
    "quality": "Check independent quality coverage and co-observations.",
    "history": "Check linked recurrences and outstanding work.",
    "coverage": "Identify gaps before offering an investigation.",
    "trend": "Compare complete windows and projection assumptions.",
}


def config():
    name = os.getenv("DEMO_SHIFT_MODEL", "")
    port = os.getenv("DEMO_SHIFT_MODEL_PORT", "")
    if (
        os.getenv("APP_MODE", "synthetic") == "synthetic"
        and re.fullmatch(r"[a-zA-Z0-9_.:/-]{1,96}", name)
        and re.fullmatch("[0-9]{4,5}", port)
        and 1024 <= int(port) <= 65535
    ):
        return name, int(port)
    return None


def unique(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError
    return result


def choose(allowed, signals, transport=None):
    settings = config()
    if not settings or not allowed or not set(allowed) <= TOOLS.keys():
        return None
    model, port = settings
    # Only derived booleans go to the provider. No submitted text, identifiers, or counts.
    flags = {
        k: signals.get(k) is True
        for k in ("rising", "coincident", "recurring", "incomplete", "quality_signal")
    }
    payload = {
        "model": model,
        "temperature": 0,
        "max_tokens": 96,
        "messages": [
            {
                "role": "system",
                "content": "Select one next evidence check for a synthetic investigation. Prioritize missing evidence, then recurrence, then coincident stops, then quality signals. Otherwise prefer trend when available. Call exactly one tool. Never answer in text.",
            },
            {"role": "user", "content": json.dumps(flags)},
        ],
        "tool_choice": "required",
        "tools": [
            {
                "type": "function",
                "function": {
                    "name": name,
                    "description": TOOLS[name],
                    "parameters": {
                        "type": "object",
                        "properties": {},
                        "additionalProperties": False,
                    },
                },
            }
            for name in allowed
        ],
    }
    try:
        deadline = time.monotonic() + 5
        with httpx.Client(
            timeout=4, follow_redirects=False, trust_env=False, transport=transport
        ) as client:
            with client.stream(
                "POST",
                f"http://127.0.0.1:{port}/v1/chat/completions",
                json=payload,
                headers={"Accept-Encoding": "identity"},
            ) as res:
                if (
                    res.status_code != 200
                    or res.headers.get("content-encoding", "identity") != "identity"
                ):
                    return None
                raw = bytearray()
                for chunk in res.iter_bytes():
                    if time.monotonic() > deadline or len(raw) + len(chunk) > 16384:
                        return None
                    raw.extend(chunk)
        (choice,) = json.loads(raw, object_pairs_hook=unique)["choices"]
        msg = choice["message"]
        if (
            choice.get("finish_reason") != "tool_calls"
            or msg.get("role") != "assistant"
            or msg.get("content") not in ("", None)
            or msg.get("refusal")
        ):
            return None
        (tool,) = msg["tool_calls"]
        fn = tool["function"]
        if (
            tool["type"] == "function"
            and set(fn) == {"name", "arguments"}
            and fn["name"] in allowed
            and json.loads(fn["arguments"], object_pairs_hook=unique) == {}
        ):
            return fn["name"]
    except (
        httpx.HTTPError,
        ValueError,
        KeyError,
        TypeError,
        AttributeError,
        RecursionError,
        IndexError,
    ):
        pass
    return None
