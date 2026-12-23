"""Offline interval validation and counter-format rehearsal.

No connector, database writes, polling, source-format autodetection or publication.
The raw export layout and timezone still require sample validation.
"""
from collections import Counter, defaultdict
from datetime import timedelta
from decimal import Decimal

from backend.ingestion.stop_windows import STOP_RULE
from backend.ingestion.partial_scope import (
    POLL_MINUTES, PartialScope, candidate_mtbf, exact_count, interval_time,
    mtbf_hours, normalize_incremental,
)
from backend.intelligence.common import RuleError, digest

from backend.ingestion.source_cadence import aligned, checked_minutes
MAX_SLOTS=10_000
MAX_TAG_ENTRIES=100_000


def require(condition, code):
    if not condition:
        raise RuleError(code)


def label(value, limit=128):
    require(isinstance(value,str) and bool(value.strip()) and len(value)<=limit
            and value==value.strip() and value.isprintable(),"invalid_feed_label")
    return value


def stamp(value,minutes=POLL_MINUTES):
    value=interval_time(value)
    require(aligned(value,minutes),"invalid_interval_window")
    return value


def iso(value):
    return value.isoformat()+"Z"


def canonical_row(row, scope, cumulative, position, minutes):
    step=timedelta(minutes=minutes)
    keys={"equipment_id","good","partial","tags","source_id"}
    keys.update(("start","end") if position=="range" else ("timestamp",))
    if cumulative:
        keys.add("counter_epoch")
    require(isinstance(row,dict) and set(row)==keys,"invalid_feed_fields")
    eq=label(row["equipment_id"],64)
    require(eq in scope.equipment_ids,"forbidden")
    source=label(row["source_id"])
    good,partial=exact_count(row["good"]),exact_count(row["partial"])
    tags=row["tags"]
    require(isinstance(tags,dict) and len(tags)<=1000,"invalid_feed_tags")
    tags={label(k,255):exact_count(v) for k,v in tags.items()}
    require(sum(tags.values())==partial,"partial_tag_total_mismatch")
    if cumulative:
        at=stamp(row["timestamp"],minutes)
        return at,{"equipment_id":eq,"timestamp":iso(at),"good":good,"partial":partial,
                   "tags":tags,"source_id":source,"counter_epoch":label(row["counter_epoch"])}
    if position=="range":
        # Distinct aligned, one-slot half-open ranges cannot overlap. Resolve
        # collisions at the same equipment/start through the revision chain.
        start=stamp(row["start"],minutes)
        end=stamp(row["end"],minutes)
        require(end-start==step,"invalid_interval_window")
        exact_count(good+partial)
        require(good or not partial,"invalid_interval_denominator")
    else:
        at=stamp(row["timestamp"],minutes)
        start=at if position=="start" else at-step
        end=start+step
    return start,{"equipment_id":eq,"start":iso(start),"end":iso(end),"good":good,
                  "partial":partial,"tags":tags,"source_id":source}


def lineage(row):
    return {"source_id":row["source_id"],"canonical_sha256":digest(row)}


def review_feed(rows,scope,*,count_mode,timestamp_position,start,end,unit,interval_minutes=POLL_MINUTES):

    """Rehearse a canonical feed using an *explicit* proposed source contract.

    Cumulative records require independently identified epochs and adjacent
    endpoint snapshots. Never infer a reset, fill gaps, bridge epochs or
    derive fine-grained data from coarse-grained reports.
    """
    checked_minutes(interval_minutes)
    step=timedelta(minutes=interval_minutes)
    require(isinstance(scope,PartialScope),"invalid_review_scope")
    require(count_mode in ("incremental","cumulative"),"count_mode_confirmation_required")
    cumulative=count_mode=="cumulative"
    require(timestamp_position in (("snapshot",) if cumulative else ("start","end","range")),
            "timestamp_position_confirmation_required")
    label(unit)
    left,right=stamp(start,interval_minutes),stamp(end,interval_minutes)
    require(left<right and (right-left)//step*len(scope.equipment_ids)<=MAX_SLOTS,
            "invalid_or_oversize_review_window")
    require(isinstance(rows,list) and len(rows)<=MAX_SLOTS,"invalid_interval_batch")
    normalized={}
    duplicates=tag_entries=0
    for row in rows:
        at,record=canonical_row(row,scope,cumulative,timestamp_position,interval_minutes)
        require(left<=at<=right if cumulative else left<=at<right,"outside_review_window")
        tag_entries+=len(record["tags"])
        require(tag_entries<=MAX_TAG_ENTRIES,"oversize_feed_tags")
        key=record["equipment_id"],at
        if key in normalized:
            require(normalized[key]==record,"conflicting_interval_revision")
            duplicates+=1
        normalized[key]=record

    candidates=[]
    evidence={}
    withheld=Counter()
    if cumulative:
        for (eq,at),current in sorted(normalized.items()):
            if at==left:
                continue
            prior=normalized.get((eq,at-step))
            if prior is None:
                withheld["missing_adjacent_baseline"]+=1
                continue
            if current["counter_epoch"]!=prior["counter_epoch"]:
                withheld["counter_epoch_changed"]+=1
                continue
            require(set(current["tags"])==set(prior["tags"]),"cumulative_tag_schema_changed")
            good=current["good"]-prior["good"]
            partial=current["partial"]-prior["partial"]
            tags={k:v-prior["tags"][k] for k,v in current["tags"].items()}
            require(good>=0 and partial>=0 and all(v>=0 for v in tags.values()),
                    "cumulative_counter_decreased")
            inputs=[lineage(prior),lineage(current)]
            record={"equipment_id":eq,"start":iso(at-step),"end":iso(at),"good":good,
                    "partial":partial,"tags":tags,"source_id":"derived:"+digest(inputs)}
            candidates.append(record)
            evidence[(eq,record["start"])]=inputs
    else:
        for record in normalized.values():
            candidates.append(record)
            evidence[(record["equipment_id"],record["start"])]=[lineage(record)]
    intervals=normalize_incremental(candidates,scope,count_mode="incremental",interval_minutes=interval_minutes) if candidates else []
    grouped=defaultdict(list)
    for interval in intervals:
        interval["lineage"]=evidence[(interval["equipment_id"],interval["start"])]
        grouped[interval["equipment_id"]].append(interval)
    expected=(right-left)//step
    equipment={}
    for eq in sorted(scope.equipment_ids):
        accepted=grouped[eq]
        complete=len(accepted)==expected
        totals=None
        if complete:
            counts=Counter()
            for interval in accepted:
                counts.update(interval["tags"])
            good=sum(i["good"] for i in accepted)
            partial=sum(i["partial"] for i in accepted)
            # Same conservative denominator policy as the normalized interval.
            rate=str((Decimal(100)*partial/(good+partial)).quantize(Decimal("0.000001"))) if good else None
            totals={"good":good,"partial":partial,"partial_rate":rate,"tags":dict(counts)}
        equipment[eq]={"expected_intervals":expected,"accepted_intervals":len(accepted),
                       "missing_intervals":expected-len(accepted),"complete":complete,"totals":totals}
    return {"version":"interval-feed-review-v1","count_mode":count_mode,
            "timestamp_position":timestamp_position,"interval_minutes":interval_minutes,"unit":unit,"start":iso(left),"end":iso(right),
            "duplicate_rows":duplicates,"withheld":dict(withheld),"intervals":intervals,"equipment":equipment,
            "scope_complete":all(r["complete"] for r in equipment.values()),"production_eligible":False}


def review_mtbf_policy(intervals,start,end,*,left_state):
    """Report the confirmed overlap count and retain start-only counts for auditing.

    Input must be fully covered, pre-clipped state intervals using the existing
    provisional RUN/PLANNED/UNPLANNED classification. Prior state is supplied
    explicitly by the reviewer; unknown boundary state withholds start counts.
    """
    require(left_state in (None,"RUN","PLANNED","UNPLANNED"),"invalid_prior_state")
    require(start<end,"invalid_mtbf_window")
    candidate=candidate_mtbf(intervals,start,end)
    count=candidate["candidate_updt_stops"]
    starts=count
    if count is not None and candidate["candidate_left_boundary_unplanned"]:
        starts=None if left_state is None else count-int(left_state=="UNPLANNED")
    seconds=sum(int((r["ends_at"]-r["starts_at"]).total_seconds())
                for r in intervals if r["classification"]=="RUN") if count is not None else None
    selected = {"stops":count,"mtbf_hours":candidate["candidate_mtbf_hours"]}
    return {"selected":selected,"stop_count_rule":STOP_RULE,"touching":selected,
            "starting":{"stops":starts,"mtbf_hours":mtbf_hours(seconds,starts)},
            "uptime_seconds":seconds,"official_mtbf_hours":None,"policy_approved":False}


def review_stop_variants(intervals, start, end):
    """Offline only. Compare both category options, preserving downtime in either case.

    Pass one machine's normalized state history, including the preceding interval
    if known. An excluded default stop remains downtime and breaks an episode.
    """
    require(start < end and not start.microsecond and not end.microsecond, "invalid_mtbf_window")
    rows = sorted(intervals, key=lambda r: r["starts_at"])
    result = {}
    for label, include in (("include_default", True), ("exclude_default", False)):
        clipped = []
        prior = None
        previous_end = None
        for row in rows:
            a, b = row["starts_at"], row["ends_at"]
            require(a < b and not a.microsecond and not b.microsecond, "invalid_state_range")
            require(previous_end is None or previous_end <= a, "overlapping_states")
            previous_end = b
            state = row["classification"]
            default = row.get("default_stop")
            require(type(default) is bool and (not default or state == "UNPLANNED"), "invalid_default_stop")
            if default and not include:
                # Non-operating and not eligible for the denominator. No source reclassification.
                state = "PLANNED"
            if b == start or a < start < b:
                prior = state if state in {"RUN", "PLANNED", "UNPLANNED"} else None
            if a < end and b > start:
                clipped.append(dict(starts_at=max(start, a), ends_at=min(end, b), classification=state))
        result[label] = review_mtbf_policy(clipped, start, end, left_state=prior)
    return result
