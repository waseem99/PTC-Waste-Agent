"""Read-only scope and 15-minute data contract; no Azure or production writes."""
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path
import hashlib
import json

from backend.intelligence.common import RuleError, utc
from backend.ingestion.native_review import MAX_COUNT

POLL_MINUTES = 15
SCHEDULE = "0 */15 * * * *"
MTBF_DEFINITION = "uptime_hours_divided_by_updt_stops_v1"


@dataclass(frozen=True)
class PartialScope:
    equipment_ids: frozenset[str]
    catalogue_count: int = 0
    library_counts: dict = field(default_factory=dict)

    def __post_init__(self):
        if (not isinstance(self.equipment_ids, frozenset) or len(self.equipment_ids) != 4
                or any(not isinstance(x, str) or not x.strip() or len(x) > 64 for x in self.equipment_ids)):
            raise RuleError("four_equipment_scope_required")
        if (type(self.catalogue_count) is not int or self.catalogue_count<0
                or set(self.library_counts)-set(self.equipment_ids)):
            raise RuleError("invalid_scope_library_counts")


def load_profile(path, expected_sha):
    """Only a checksum-bound private profile; no automatic activation."""
    path = Path(path).resolve()
    if path.is_relative_to(Path.cwd().resolve()) or path.stat().st_size > 10000:
        raise RuleError("private_scope_file_required")
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected_sha:
        raise RuleError("scope_digest_mismatch")
    config = json.loads(raw)
    if (set(config) != {"version", "equipment_ids", "poll_minutes", "count_mode", "updt_policy", "library_sha256"}
            or config["version"] != "partial-scope-review-v1" or config["poll_minutes"] != POLL_MINUTES
            or config["count_mode"] != "pending" or config["updt_policy"] != "pending"
            or not isinstance(config["equipment_ids"], list) or len(config["equipment_ids"]) != 4):
        raise RuleError("invalid_review_scope")
    scope=PartialScope(frozenset(config["equipment_ids"]))
    library=path.parent/"master-review.json"
    if library.is_symlink() or not 0<library.stat().st_size<=10_000_000:
        raise RuleError("invalid_scope_library")
    library_raw=library.read_bytes()
    if hashlib.sha256(library_raw).hexdigest()!=config["library_sha256"]:
        raise RuleError("scope_library_digest_mismatch")
    package=json.loads(library_raw)
    if package.get("version")!="catalogue-action-review-v1":
        raise RuleError("invalid_scope_library")
    catalogue,actions,mappings=(package[k] for k in ("catalogue","draft_actions","mapping_queue"))
    if (not catalogue or any(r["active_mapping"] is not False for r in catalogue)
            or len({r["code"] for r in catalogue})!=len(catalogue)
            or len({r["action_id"] for r in actions})!=len(actions)
            or any(r["equipment_id"] not in scope.equipment_ids or r["executable"] is not False
                   or r["catalogue_codes"] or r["action_status"]!="draft_review_only" for r in actions)
            or any(r["equipment_id"] not in scope.equipment_ids or r["catalogue_codes"]
                   or r["status"]!="pending_ptc_mapping" for r in mappings)):
        raise RuleError("scope_library_not_review_only")
    counts={eq:{"draft_actions":sum(a["equipment_id"]==eq for a in actions),
                "matched_draft_tags":sum(a["equipment_id"]==eq and a["observed_exact_tag"] is True for a in actions),
                "mapping_pending":sum(r["equipment_id"]==eq for r in mappings)}
            for eq in scope.equipment_ids}
    return PartialScope(scope.equipment_ids,len(catalogue),counts)


def exact_count(value):
    if type(value) is not int or not 0 <= value <= MAX_COUNT:
        raise RuleError("invalid_interval_count")
    return value


def interval_time(value):
    try:
        return utc(datetime.fromisoformat(value))
    except (TypeError, ValueError):
        raise RuleError("invalid_interval_time") from None


def normalize_incremental(rows, scope, *, count_mode):
    """Validate a proposed incremental feed; never infer mode or derive from daily data.

    This is an offline intake contract, not an activated connector/ingestion writer.
    Gaps are preserved; replay is handled by equal canonical row fingerprints.
    """
    if count_mode != "incremental":
        raise RuleError("count_mode_confirmation_required")
    if not isinstance(rows, list) or not rows or len(rows) > 10000:
        raise RuleError("invalid_interval_batch")
    seen = {}
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"equipment_id", "start", "end", "good", "partial", "tags", "source_id"}:
            raise RuleError("invalid_interval_fields")
        eq = row["equipment_id"]
        if eq not in scope.equipment_ids:
            raise RuleError("forbidden")
        a, b = interval_time(row["start"]), interval_time(row["end"])
        if b-a != timedelta(minutes=POLL_MINUTES) or a.minute % POLL_MINUTES or a.second or a.microsecond:
            raise RuleError("invalid_15_minute_window")
        good, partial = exact_count(row["good"]), exact_count(row["partial"])
        exact_count(good+partial)
        if not good and partial:
            raise RuleError("invalid_interval_denominator")
        tags = row["tags"]
        if (not isinstance(tags, dict) or len(tags) > 1000
                or any(not isinstance(k, str) or not k.strip() or len(k) > 255 for k in tags)
                or sum(exact_count(v) for v in tags.values()) != partial):
            raise RuleError("partial_tag_total_mismatch")
        if not isinstance(row["source_id"], str) or not row["source_id"].strip() or len(row["source_id"]) > 128:
            raise RuleError("source_lineage_required")
        key = (eq, a, b)
        normalized = {**row, "start": a.isoformat()+"Z", "end": b.isoformat()+"Z",
                      "partial_rate": str((Decimal(100)*partial/(good+partial)).quantize(Decimal("0.000001"))) if good else None}
        if key in seen and seen[key] != normalized:
            raise RuleError("conflicting_interval_revision")
        seen[key] = normalized
    return [seen[key] for key in sorted(seen)]


def mtbf_hours(uptime_seconds, updt_stops):
    """The confirmed arithmetic; missing/zero stop denominator is unavailable."""
    if uptime_seconds is None or updt_stops is None:
        return None
    exact_count(uptime_seconds)
    exact_count(updt_stops)
    if not updt_stops:
        return None
    return str((Decimal(uptime_seconds)/Decimal(3600)/Decimal(updt_stops)).quantize(Decimal("0.000001")))


def candidate_mtbf(intervals, start, end):
    """Review only: group contiguous UNPLANNED intervals as observed stop episodes.

    Counts episodes intersecting the selected window, including a carry-in at its
    left boundary. PTC must confirm category/exclusion and carry-in policy.
    """
    cursor = start
    running = stops = 0
    was_unplanned = False
    carry_in = False
    for row in sorted(intervals, key=lambda r: r["starts_at"]):
        a, b = row["starts_at"], row["ends_at"]
        state = row["classification"]
        if a != cursor or not a < b <= end or state not in {"RUN", "PLANNED", "UNPLANNED"}:
            return {"candidate_updt_stops": None, "candidate_mtbf_hours": None,
                    "candidate_reason": "incomplete_state_coverage"}
        if state == "RUN":
            running += int((b-a).total_seconds())
        if state == "UNPLANNED" and not was_unplanned:
            stops += 1
            carry_in = carry_in or a == start
        was_unplanned = state == "UNPLANNED"
        cursor = b
    if cursor != end or not intervals:
        return {"candidate_updt_stops": None, "candidate_mtbf_hours": None,
                "candidate_reason": "incomplete_state_coverage"}
    return {"candidate_updt_stops": stops, "candidate_mtbf_hours": mtbf_hours(running, stops),
            "candidate_reason": "observed_episodes_policy_unconfirmed",
            "candidate_left_boundary_unplanned": carry_in}
