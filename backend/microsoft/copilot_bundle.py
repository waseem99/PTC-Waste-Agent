"""Offline, placeholder-only Copilot review artifacts. No tenant or network calls."""
import argparse
import hashlib
import json
from copy import deepcopy
from pathlib import Path

READ = {
    "ReadWasteEvidence": ("/kpis", "get"),
    "ListInvestigations": ("/copilot/cases", "get"),
    "ReadNativeWasteEvidence": ("/copilot/native-evidence", "get"),
}
FULL = {
    **READ,
    "ReadAgentContext": ("/copilot/cases/{case_id}/guidance", "get"),
    "AdvanceApprovedGuidance": ("/copilot/cases/{case_id}/guidance", "post"),
}
PROFILES = ("synthetic", "private-dev", "partial-scope")


def project_connector(document, *, read_only):
    """Reject any unexpected tool, method, or security override before projecting."""
    if document.get("swagger") != "2.0" or document.get("basePath") != "/api/v1/verified":
        raise ValueError("invalid_connector_base")
    if document.get("schemes") != ["https"]:
        raise ValueError("https_required")
    oauth = document.get("securityDefinitions", {}).get("entra", {})
    scope = "api://REPLACE-API/Waste.Access"
    if (
        set(document.get("securityDefinitions", {})) != {"entra"}
        or oauth.get("type") != "oauth2"
        or oauth.get("flow") != "accessCode"
        or set(oauth.get("scopes", {})) != {scope}
        or document.get("security") != [{"entra": [scope]}]
        or oauth.get("authorizationUrl") != "https://login.microsoftonline.com/REPLACE-TENANT/oauth2/v2.0/authorize"
        or oauth.get("tokenUrl") != "https://login.microsoftonline.com/REPLACE-TENANT/oauth2/v2.0/token"
    ):
        raise ValueError("delegated_oauth_required")
    operations = [
        (op.get("operationId"), (path, method))
        for path, methods in document["paths"].items()
        for method, op in methods.items()
        if isinstance(op, dict) and "security" not in op and "schemes" not in op
    ]
    count = sum(len(methods) for methods in document["paths"].values())
    if count != len(FULL) or len(operations) != count or dict(operations) != FULL:
        raise ValueError("unexpected_connector_operation")
    result = deepcopy(document)
    if read_only:
        del result["paths"]["/copilot/cases/{case_id}/guidance"]
    return result


def build_bundle(profile, swagger, topics):
    """Bundle the trusted source templates; private-dev has no handoff or guidance."""
    if profile not in PROFILES:
        raise ValueError("unknown_profile")
    if swagger.get("host") != "api.example.invalid":
        raise ValueError("placeholder_host_required")
    read_only = profile != "synthetic"
    connector = project_connector(swagger, read_only=read_only)
    result = deepcopy(topics)
    if result.get("mode") != "synthetic-review-only":
        raise ValueError("unexpected_topic_mode")
    entries = result["topics"]
    if [t["name"] for t in entries] != ["Waste Agent", "Technical Agent"]:
        raise ValueError("unexpected_topics")
    if (set(entries[0]["tools"]) != set(READ) or len(entries[0]["tools"]) != len(READ)
            or set(entries[1]["tools"]) != set(FULL) - set(READ) or len(entries[1]["tools"]) != 2):
        raise ValueError("unexpected_topic_tool")
    if read_only:
        result["mode"] = "private-dev-read-only-review-only"
        waste = entries[0]
        result["topics"] = [waste]
        waste.pop("handoff")
        waste["state"] += " Private-dev is read-only: no guidance, handoff, commands or mutations. Refer investigations requiring action to an authorized human."
        result["forbidden"] += ["guidance actions", "agent handoff", "all mutations"]
    allowed = READ if read_only else FULL
    if profile == "partial-scope":
        result["mode"] = "partial-scope-read-only-review-only"
        allowed = {"ReadNativeWasteEvidence": READ["ReadNativeWasteEvidence"]}
        connector["paths"] = {"/copilot/native-evidence": connector["paths"]["/copilot/native-evidence"]}
        result["topics"][0]["tools"] = list(allowed)
        result["topics"][0]["state"] = (
            "Read only the selected scoped equipment's partial rejection counts, rates, denominator, "
            "tag shares and source window. Partial waste updates hourly and quality defects every 15 minutes by default; use each returned source freshness and coverage independently. Historical daily evidence is not interval data. "
            "Use both UTC boundaries for each partial-waste interval. Counts are incremental. Never subtract consecutive reports. Use returned totals only for complete windows. "
            "MTBF uses uptime divided by distinct UPDT stops overlapping each window. Never sum hourly counts. Default classification is pending. Treat null as unavailable. "
            "Canonical source_review counts are offline review-only, not live/official quality events. Missing batches are unknown, never zero. Do not correlate quality defect occurrences with waste reject counts or infer synchronized windows. No whole-waste KPI, predictions, root causes, guidance, case queue or mutations. "
            "No raw defect descriptions or sample action text. Action review is restricted to explicitly selected defect codes; no inferred mappings or approved procedures. Route action requests to the authorized human."
        )
    files = {"connector.swagger.json": connector, "topics.json": result}
    manifest = {
        "profile": result["mode"],
        "operations": sorted(allowed),
        "actual_copilot_validated": False,
        "production_authorized": False,
        "topic_format": "maker-specification-not-importable",
        "sha256": {name: hashlib.sha256(encode(value)).hexdigest() for name, value in files.items()},
    }
    return {**files, "manifest.json": manifest}


def encode(value):
    return (json.dumps(value, indent=2, sort_keys=True) + "\n").encode("utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", choices=PROFILES, required=True)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    bundle = build_bundle(args.profile, *(json.loads((root / "copilot" / filename).read_text())
                                          for filename in ("connector.swagger.json", "topics.json")))
    # New directory only; no overwriting a separately approved package.
    args.output.mkdir(parents=True, exist_ok=False)
    for name, value in bundle.items():
        (args.output / name).write_bytes(encode(value))
    print(json.dumps(bundle["manifest.json"], sort_keys=True))


if __name__ == "__main__":
    main()
