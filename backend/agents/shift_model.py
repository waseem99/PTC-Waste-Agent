"""Optional synthetic chat-completions adapter. The model may choose one read, never prose."""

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
    host = os.getenv("AZURE_OPENAI_ENDPOINT", "").rstrip("/")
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


def choose(allowed, signals, transport=None):
    settings = config()
    azure = azure_settings()
    if (
        not allowed
        or not set(allowed) <= TOOLS.keys()
        or len(set(allowed)) != len(allowed)
    ):
        return None
    headers = {"Accept-Encoding": "identity"}
    if azure:
        model, host, auth = azure
        url = host + "/openai/v1/chat/completions"
        if auth == "identity":
            try:
                headers["Authorization"] = "Bearer " + identity_token()
            except Exception:
                # Identity libraries may include endpoint details. Never expose the error.
                return None
        else:
            headers["api-key"] = os.environ["AZURE_OPENAI_API_KEY"]
    elif settings:
        model, port = settings
        url = f"http://127.0.0.1:{port}/v1/chat/completions"
    else:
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
    payload = {
        "model": model,
        "temperature": 0,
        "max_tokens": 96,
        "messages": [
            {
                "role": "system",
                "content": f"Select one next evidence check for a synthetic investigation. Prioritize missing evidence, then recurrence, then coincident stops, then quality signals. Use focus hints to resolve competing eligible checks. If otherwise undecided, use this rule. {fallback} Call exactly one tool. Never answer in text.",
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
    if azure:
        del payload["temperature"]
        del payload["max_tokens"]
        payload.update(
            max_completion_tokens=256, parallel_tool_calls=False, store=False
        )
    try:
        deadline = time.monotonic() + 5
        with httpx.Client(
            timeout=4, follow_redirects=False, trust_env=False, transport=transport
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
