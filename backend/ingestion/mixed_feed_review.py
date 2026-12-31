"""Checksum-bound canonical feed review; no live ingestion or active actions.

Waste intervals and quality delivery windows are independent. Explicit full
snapshot revision chains reconcile corrections; absent delivery is not zero.
"""
from collections import Counter
from datetime import timedelta, timezone
from decimal import Decimal

from backend.ingestion.interval_review import canonical_row, iso, label, require, review_feed, stamp, MAX_SLOTS
from backend.ingestion.partial_scope import exact_count, interval_time
from backend.ingestion.source_cadence import SourceCadences, aligned, freshness
from backend.intelligence.common import digest


def revisions(entries,validate):
    require(isinstance(entries,list) and len(entries)<=MAX_SLOTS,"invalid_revision_batch")
    groups={}
    duplicates=0
    for entry in entries:
        require(isinstance(entry,dict) and set(entry)=={"revision","previous_revision","record"},
                "invalid_revision_envelope")
        ver,prev=entry["revision"],entry["previous_revision"]
        require(type(ver) is int and 1<=ver<=MAX_SLOTS
                and (prev is None if ver==1 else type(prev) is int and prev==ver-1),
                "invalid_revision_predecessor")
        key,record=validate(entry["record"])
        version_map=groups.setdefault(key,{})
        if ver in version_map:
            require(version_map[ver]==record,"conflicting_revision")
            duplicates+=1
        version_map[ver]=record
    current=[]
    receipts=[]
    for key,versions in sorted(groups.items()):
        latest=max(versions)
        require(set(versions)==set(range(1,latest+1)),"revision_history_gap")
        current.append(versions[latest])
        receipts.append({"revision":latest,"history":[digest(versions[n]) for n in range(1,latest+1)]})
    return current,{"duplicates":duplicates,"corrections":sum(len(g)-1 for g in groups.values()),
                    "chains":receipts}


def waste_review(spec,scope):
    require(isinstance(spec,dict) and set(spec)=={"rows","count_mode","timestamp_position","start","end","unit"},
            "invalid_waste_contract")
    minutes=scope.cadences.waste
    count_mode,position=spec["count_mode"],spec["timestamp_position"]
    require(count_mode in ("incremental","cumulative"),"count_mode_confirmation_required")
    require(position in (("snapshot",) if count_mode=="cumulative" else ("start","end","range")),
            "timestamp_position_confirmation_required")
    if position=="range":
        require(scope.cadences==SourceCadences(),"invalid_range_cadence")
    def validate(record):
        at,canonical=canonical_row(record,scope,count_mode=="cumulative",position,minutes)
        if position=="range":
            return (canonical["equipment_id"],at),canonical
        # Keep source timestamp semantics, normalize the actual timestamp offset.
        item={**record,"timestamp":iso(interval_time(record["timestamp"])),"tags":canonical["tags"]}
        return (canonical["equipment_id"],at),item
    rows,audit=revisions(spec["rows"],validate)
    result=review_feed(rows,scope,count_mode=count_mode,timestamp_position=position,
                       start=spec["start"],end=spec["end"],unit=spec["unit"],interval_minutes=minutes)
    return {**result,"revision_review":audit}


def quality_review(spec,scope):
    require(isinstance(spec,dict) and set(spec)=={"batches","start","end"},"invalid_quality_contract")
    minutes=scope.cadences.quality
    step=timedelta(minutes=minutes)
    left,right=stamp(spec["start"],minutes),stamp(spec["end"],minutes)
    require(left<right and (right-left)//step*len(scope.equipment_ids)<=MAX_SLOTS,"invalid_quality_window")
    event_total=0
    def validate(record):
        nonlocal event_total
        require(isinstance(record,dict) and set(record)=={"equipment_id","start","end","source_id","events"},
                "invalid_quality_batch")
        eq=label(record["equipment_id"],64)
        require(eq in scope.equipment_ids,"forbidden")
        a,b=stamp(record["start"],minutes),stamp(record["end"],minutes)
        require(left<=a<b<=right and b-a==step,"invalid_quality_delivery_window")
        source=label(record["source_id"])
        events=record["events"]
        require(isinstance(events,list) and len(events)<=10_000,"invalid_quality_events")
        event_total+=len(events)
        require(event_total<=100_000,"oversize_quality_events")
        seen={}
        for event in events:
            require(isinstance(event,dict) and set(event)=={"event_id","observed_at","defect_code","count"},
                    "invalid_quality_event")
            ident=label(event["event_id"])
            when=interval_time(event["observed_at"])
            require(a<=when<b,"quality_event_outside_window")
            code=label(event["defect_code"])
            count=exact_count(event["count"])
            require(count>0,"invalid_defect_count")
            normalized={"event_id":ident,"observed_at":iso(when),"defect_code":code,"count":count}
            require(ident not in seen or seen[ident]==normalized,"conflicting_quality_event")
            seen[ident]=normalized
        return (eq,a),{"equipment_id":eq,"start":iso(a),"end":iso(b),"source_id":source,
                       "events":[seen[k] for k in sorted(seen)]}
    batches,audit=revisions(spec["batches"],validate)
    seen=set()
    output=[]
    for batch in batches:
        counts=Counter()
        for event in batch["events"]:
            key=(batch["equipment_id"],event["event_id"])
            require(key not in seen,"quality_event_repeated_across_windows")
            seen.add(key)
            counts[event["defect_code"]]+=event["count"]
        total=exact_count(sum(counts.values()))
        eligible=exact_count(sum(n for code,n in counts.items() if code in scope.eligible_action_codes))
        output.append({"equipment_id":batch["equipment_id"],"start":batch["start"],"end":batch["end"],
                       "defect_count":total,"eligible_defect_count":eligible,
                       "defect_counts":[{"code":code,"count":count,"action_eligible":code in scope.eligible_action_codes}
                                        for code,count in sorted(counts.items())],
                       "source_id":batch["source_id"],"canonical_sha256":digest(batch)})
    return {"version":"quality-feed-review-v1","start":iso(left),"end":iso(right),"interval_minutes":minutes,
            "intervals":output,"revision_review":audit,"production_eligible":False}


def build_review(document,scope,*,confirmed_waste=False):
    require(isinstance(document,dict) and set(document)=={"version","waste","quality"}
            and document["version"]=="mixed-source-review-v1","invalid_feed_review")
    waste=document["waste"]
    if confirmed_waste and waste is not None:
        require(isinstance(waste,dict) and waste.get("count_mode")=="incremental"
                and waste.get("timestamp_position")=="range","incremental_range_required")
    return {"waste":waste_review(waste,scope) if waste is not None else None,
            "quality":quality_review(document["quality"],scope) if document["quality"] is not None else None}


def source_rows(review,eq,start,end,*,kind,model=False):
    if review is None:
        return None
    minutes=review["interval_minutes"]
    step=timedelta(minutes=minutes)
    rows=[r for r in review["intervals"] if r["equipment_id"]==eq
          and start<=interval_time(r["start"])<interval_time(r["end"])<=end]
    expected=(end-start)//step if start<end and aligned(start,minutes) and aligned(end,minutes) else None
    # A repeated slot must never stand in for a missing slot, even when a
    # previously validated snapshot is projected from a cache.
    rows.sort(key=lambda row: interval_time(row["start"]))
    complete = expected is not None and expected == len(rows) and all(
        interval_time(row["start"]) == start + i * step
        and interval_time(row["end"]) == start + (i + 1) * step
        for i, row in enumerate(rows)
    )
    if kind=="waste":
        selected=[{k:r[k] for k in ("start","end","good","partial","partial_rate")} for r in rows]
        totals=None
        if complete:
            good=sum(r["good"] for r in rows)
            partial=sum(r["partial"] for r in rows)
            totals={"good":good,"partial":partial,
                    "partial_rate":str((Decimal(100)*partial/(good+partial)).quantize(Decimal("0.000001"))) if good else None}
    else:
        selected=[{k:r[k] for k in ("start","end","defect_count","eligible_defect_count")} for r in rows]
        if not model:
            for target,row in zip(selected,rows):
                target["defect_counts"]=row["defect_counts"]
        totals={"defect_count":sum(r["defect_count"] for r in rows),
                "eligible_defect_count":sum(r["eligible_defect_count"] for r in rows)} if complete else None
    return {"interval_minutes":minutes,"expected_intervals":expected,"available_intervals":len(rows),
            "complete":complete,"totals":totals,"intervals":selected,"review_only":True}


def evidence_projection(scope,eq,start,end,days,now,*,model=False):
    """Project only authorized equipment and requested range. Never merge feed denominators."""
    review=scope.feed_review or {"waste":None,"quality":None}
    streams={kind:source_rows(review[kind],eq,start,end,kind=kind,model=model) for kind in ("waste","quality")}
    status={}
    for kind in ("waste","quality","states"):
        if kind!="states" and streams[kind] is not None and streams[kind]["intervals"]:
            last=max(interval_time(r["end"]) for r in streams[kind]["intervals"])
            grain="canonical_review"
        else:
            field={"waste":"waste","quality":None,"states":"machine"}[kind]
            values=[interval_time(r["end"]) for r in days if field and r[field] is not None]
            last=max(values,default=None)
            grain="historical_daily" if last is not None else "unavailable"
        item=freshness(scope.cadences.minutes(kind),last.replace(tzinfo=timezone.utc) if last is not None else None,
                       now,historical=grain=="historical_daily")
        item["grain"]=grain
        status[kind]=item
    return {"source_freshness":status,"source_review":streams}
