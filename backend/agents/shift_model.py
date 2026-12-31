"""Optional read-only providers. Azure uses Responses v1 and local models use Chat."""

import json
import os
import re
import time
from threading import Lock

import httpx

TOOLS = {
    "tags": "Check exact recorded tag counts and mapping coverage.",
    "stops": "Compare above-baseline hourly rates with hours containing downtime.",
    "quality": "Check independent quality coverage and co-observations.",
    "history": "Check linked recurrences and outstanding work.",
    "coverage": "Identify gaps before offering an investigation.",
    "trend": "Compare complete windows and projection assumptions.",
}


HINTS = {
    "paused",
    "losses",
    "repeat",
    "inspection",
    "trend",
    "missing",
    "quality",
    "downtime",
    "next",
}


def azure_settings():
    host = (
        os.getenv("AZURE_OPENAI_ENDPOINT", "")
        .removesuffix("/")
        .removesuffix("/openai/v1")
    )
    name = os.getenv("AZURE_OPENAI_DEPLOYMENT", "")
    auth = os.getenv("AZURE_OPENAI_AUTH", "identity")
    if (
        os.getenv("DEMO_PROVIDER") != "azure"
        or os.getenv("APP_MODE") != "synthetic"
        or os.getenv("AUTH_MODE", "demo") != "demo"
        or os.getenv("DEMO_WRITE_ENABLED") != "1"
        or not re.fullmatch(
            r"https://[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.(?:openai\.azure\.com|services\.ai\.azure\.com)",
            host,
        )
        or not re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", name)
        or auth not in {"identity", "key"}
        or (
            auth == "key"
            and not re.fullmatch(r"[!-~]{1,512}", os.getenv("AZURE_OPENAI_API_KEY", ""))
        )
    ):
        return None
    return name, host, auth


def identity_token():
    from azure.identity import ManagedIdentityCredential

    with ManagedIdentityCredential(
        connection_timeout=2, read_timeout=3, retry_total=0
    ) as identity:
        return identity.get_token("https://cognitiveservices.azure.com/.default").token


def provider():
    if azure_settings():
        return "azure"
    return "local" if config() else None


def config():
    if os.getenv("DEMO_PROVIDER", "local") != "local":
        return None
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


_requests: list[float] = []
_lock = Lock()


def reserve():
    """Single-process rolling guard, not a currency or subscription limit."""
    raw = os.getenv("AZURE_OPENAI_CALL_LIMIT", "24")
    if not re.fullmatch(r"(?:[1-9][0-9]?|100)", raw):
        return False
    with _lock:
        now = time.monotonic()
        _requests[:] = [t for t in _requests if t > now - 86400]
        if len(_requests) >= int(raw):
            return False
        _requests.append(now)
        return True


def post(url, payload, headers, transport, timeout):
    try:
        deadline = time.monotonic() + timeout
        with httpx.Client(
            timeout=timeout,
            follow_redirects=False,
            trust_env=False,
            transport=transport,
        ) as client:
            with client.stream(
                "POST",
                url,
                json=payload,
                headers=headers,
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
        return json.loads(raw, object_pairs_hook=unique)
    except (httpx.HTTPError, UnicodeError, ValueError, RecursionError):
        return None


def function(name, description, properties):
    return dict(
        type="function",
        name=name,
        description=description,
        strict=True,
        parameters=dict(
            type="object",
            properties=properties,
            required=list(properties),
            additionalProperties=False,
        ),
    )


def responses(instructions, context, tools, transport=None):
    """One bounded call. Never resubmit previous responses or return untrusted text."""
    azure = azure_settings()
    if not azure or not tools:
        return None, "unavailable"
    if not reserve():
        return None, "limit"
    model, host, auth = azure
    headers = {"Accept-Encoding": "identity"}
    if auth == "identity":
        try:
            headers["Authorization"] = "Bearer " + identity_token()
        except Exception:
            return None, "identity"
    else:
        headers["api-key"] = os.environ["AZURE_OPENAI_API_KEY"]
    payload = dict(
        model=model,
        store=False,
        parallel_tool_calls=False,
        tool_choice="required",
        max_output_tokens=640,
        instructions=instructions,
        input=json.dumps(context, sort_keys=True),
        tools=tools,
    )
    data = post(host + "/openai/v1/responses", payload, headers, transport, 12)
    if data is None:
        return None, "unavailable"
    try:
        if (
            data.get("status") != "completed"
            or data.get("error")
            or data.get("incomplete_details")
            or not isinstance(data["output"], list)
        ):
            return None, "invalid"
        output = [item for item in data["output"] if item.get("type") != "reasoning"]
        (call,) = output
        if (
            call["type"] != "function_call"
            or call.get("status", "completed") != "completed"
            or not call.get("call_id")
            or call.get("refusal")
            or call.get("content")
            or not isinstance(call["arguments"], str)
        ):
            return None, "invalid"
        tool = next(t for t in tools if t["name"] == call["name"])
        args = json.loads(call["arguments"], object_pairs_hook=unique)
        props = tool["parameters"]["properties"]
        if (
            not isinstance(args, dict)
            or args.keys() != props.keys()
            or any(
                not isinstance(v, str) or v not in props[k]["enum"]
                for k, v in args.items()
            )
        ):
            return None, "invalid"
        return (tool["name"], args), "accepted"
    except (
        ValueError,
        KeyError,
        TypeError,
        AttributeError,
        RecursionError,
        StopIteration,
    ):
        return None, "invalid"


def choose(allowed, signals, transport=None):
    settings = config()
    azure = azure_settings()
    if (
        not allowed
        or not set(allowed) <= TOOLS.keys()
        or len(set(allowed)) != len(allowed)
        or not (azure or settings)
    ):
        return None
    # Only fixed hints and derived booleans go to the provider. No submitted text, identifiers, or counts.
    flags = {
        k: signals.get(k) is True
        for k in ("rising", "coincident", "recurring", "incomplete", "quality_signal")
    }
    hints = signals.get("hints")
    if (
        isinstance(hints, (list, tuple))
        and hints
        and all(isinstance(h, str) and h in HINTS for h in hints)
    ):
        flags["focus"] = sorted(set(hints))
    fallback = (
        "Prefer tags when available, then trend."
        if azure
        else "Prefer trend when available."
    )
    instructions = f"Select one next evidence check for a synthetic investigation. Prioritize missing evidence, then recurrence, then coincident stops, then quality signals. Use focus hints to resolve competing eligible checks. If otherwise undecided, use this rule. {fallback} Call exactly one tool. Never answer in text."
    if azure:
        call, _ = responses(
            instructions,
            flags,
            [function(name, TOOLS[name], {}) for name in allowed],
            transport,
        )
        return call[0] if call else None
    model, port = settings
    payload = {
        "model": model,
        "temperature": 0,
        "max_tokens": 96,
        "messages": [
            {
                "role": "system",
                "content": instructions,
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
        data = post(
            f"http://127.0.0.1:{port}/v1/chat/completions",
            payload,
            {"Accept-Encoding": "identity"},
            transport,
            4,
        )
        (choice,) = data["choices"]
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
        UnicodeError,
        ValueError,
        KeyError,
        TypeError,
        AttributeError,
        RecursionError,
        IndexError,
    ):
        pass
    return None
