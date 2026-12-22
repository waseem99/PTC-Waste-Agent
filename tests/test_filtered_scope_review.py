"""Synthetic-only regression coverage of client-selected action scope."""
from copy import deepcopy
from hashlib import sha256
import json

import pytest
from openpyxl import Workbook
from openpyxl.worksheet.table import Table
from openpyxl.worksheet.filters import CustomFilter, CustomFilters, FilterColumn

from backend.ingestion.action_review import (
    CAT_FIELDS, ACTION_FIELDS, stage_filtered_catalogue, stage_actions,
    review_package, review_mapping_candidate, save_private,
)
from backend.ingestion.native_review import ReviewError
from backend.ingestion.partial_scope import PartialScope, load_profile, normalize_incremental, mtbf_hours
from backend.intelligence.common import RuleError
from test_partial_scope_review import SCOPE, sample_catalogue, sample_action, write_book, interval
from test_microsoft import EQ


def make_filter(path, *, mode="valid"):
    w=Workbook()
    s=w.active
    s.title="Review"
    s.append(["Synthetic catalogue"])
    s.append(list(CAT_FIELDS))
    s.append(sample_catalogue())
    row=sample_catalogue()
    row[0],row[5],row[6]="P101A-01","Excluded category","01"
    s.append(row)
    table=Table(displayName="InventedCatalogue",ref="A2:J4")
    table._initialise_columns()
    for col, field in zip(table.tableColumns,CAT_FIELDS):
        col.name=field
    if mode=="custom":
        table.autoFilter.filterColumn.append(FilterColumn(colId=5,customFilters=CustomFilters(customFilter=[CustomFilter(operator="equal",val="Sample category")])))
    elif mode!="none":
        table.autoFilter.add_filter_column(5,["Sample category"])
    s.add_table(table)
    if mode!="stale":
        s.row_dimensions[4].hidden=True
    w.save(path)


def test_filter_selection_and_action_gate(tmp_path):
    c,a=tmp_path/"c.xlsx",tmp_path/"a.xlsx"
    make_filter(c)
    write_book(a,ACTION_FIELDS,[sample_action()])
    cat,selection=stage_filtered_catalogue(c,"Review")
    assert len(cat)==2 and selection["eligible_codes"]==["P100A-01"]
    observed={(EQ,"Example defect"),("DEMO-02","Unclassified")}
    actions=stage_actions(a,"Review",{"Demo asset":EQ},SCOPE,observed)
    pkg=review_package(cat,actions,SCOPE,observed,selection=selection)
    assert pkg["summary"]["eligible_defect_codes"]==1
    assert pkg["summary"]["unclassified_machine_tags"]==2
    assert all(r["action_required"] is None for r in pkg["mapping_queue"])
    assert pkg["draft_actions"][0]["action_status"]=="demo_sample_only"
    candidate=review_mapping_candidate(pkg,EQ,"Example defect",["P100A-01"])
    assert candidate["status"]=="pending_sme_approval" and not candidate["executable"]
    for codes in ([],["P101A-01"],["P100A-01","P101A-01"],["P100A-01","P100A-01"]):
        with pytest.raises(ReviewError):
            review_mapping_candidate(pkg,EQ,"Example defect",codes)
    with pytest.raises(ReviewError):
        review_mapping_candidate(pkg,"OUT","Example defect",["P100A-01"])
    invalid=deepcopy(selection)
    invalid["eligible_codes"].append("P101A-01")
    with pytest.raises(ReviewError):
        review_package(cat,actions,SCOPE,observed,selection=invalid)
    target=tmp_path/"master-review.json"
    save_private(pkg,target)
    profile=tmp_path/"scope.json"
    profile.write_text(json.dumps({"version":"partial-scope-review-v2","equipment_ids":sorted(SCOPE.equipment_ids),
        "poll_minutes":15,"count_mode":"pending","updt_policy":"pending","library_sha256":sha256(target.read_bytes()).hexdigest(),
        "scope_mode":"demo","expansion_candidates":["Future A","Future B"]}))
    p=load_profile(profile,sha256(profile.read_bytes()).hexdigest())
    assert p.eligible_action_codes==frozenset(["P100A-01"])
    assert len(p.expansion_candidates)==2 and "Future A" not in p.equipment_ids
    assert p.library_counts[EQ]["draft_actions"]==1
    from test_mixed_feed_review import synthetic_document
    document=synthetic_document()
    document["quality"]["batches"][0]["record"]["events"][0]["defect_code"]="P100A-01"
    sidecar=tmp_path/"feed-review.json"
    sidecar.write_text(json.dumps(document))
    v3=json.loads(profile.read_text())
    v3.update(version="partial-scope-review-v3",source_cadences={"waste":60,"quality":15,"states":None},
              feed_review_sha256=sha256(sidecar.read_bytes()).hexdigest())
    profile.write_text(json.dumps(v3))
    p3=load_profile(profile,sha256(profile.read_bytes()).hexdigest())
    assert p3.cadences.waste==60 and p3.cadences.quality==15
    assert p3.feed_review["quality"]["intervals"][0]["eligible_defect_count"]==3
    from test_mixed_feed_review import hourly_document

    def confirmed(doc):
        sidecar.write_text(json.dumps(doc))
        config = dict(v3, count_mode="incremental", feed_review_sha256=sha256(sidecar.read_bytes()).hexdigest())
        profile.write_text(json.dumps(config))
        return load_profile(profile, sha256(profile.read_bytes()).hexdigest())

    with pytest.raises(RuleError, match="incremental_range_required"):
        confirmed(document)
    hourly = hourly_document()
    reviewed = confirmed(hourly)
    assert reviewed.feed_review["waste"]["equipment"][EQ]["totals"]["partial"] == 25
    hourly["waste"].update(count_mode="cumulative", timestamp_position="snapshot", rows=[])
    with pytest.raises(RuleError, match="incremental_range_required"):
        confirmed(hourly)
    for kind, minutes in (("waste", 15), ("quality", 60)):
        v3["source_cadences"][kind] = minutes
        with pytest.raises(RuleError, match="invalid_range_cadence"):
            confirmed(hourly_document())
        v3["source_cadences"][kind] = p3.cadences.minutes(kind)
    profile.write_text(json.dumps(v3))
    sidecar.write_text("{}")
    with pytest.raises(RuleError,match="feed_review_digest"):
        load_profile(profile,sha256(profile.read_bytes()).hexdigest())
    v3["feed_review_sha256"]=None
    profile.write_text(json.dumps(v3))
    assert load_profile(profile,sha256(profile.read_bytes()).hexdigest()).feed_review is None
    pkg["mapping_queue"][0]["action_required"]=True
    target.write_text(json.dumps(pkg))
    config=json.loads(profile.read_text())
    config["library_sha256"]=sha256(target.read_bytes()).hexdigest()
    profile.write_text(json.dumps(config))
    with pytest.raises(RuleError):
        load_profile(profile,sha256(profile.read_bytes()).hexdigest())


@pytest.mark.parametrize("mode",["none","stale","custom"])
def test_missing_unsupported_or_stale_filter_fails_closed(tmp_path,mode):
    path=tmp_path/"catalogue.xlsx"
    make_filter(path,mode=mode)
    with pytest.raises(ReviewError):
        stage_filtered_catalogue(path,"Review")


def test_configured_scale_uses_same_interval_and_mtbf_logic():
    ids=SCOPE.equipment_ids|frozenset("FUTURE-"+str(n) for n in range(4))
    with pytest.raises(RuleError):
        PartialScope(ids)
    scope=PartialScope(ids,scope_mode="scale-review")
    data=normalize_incremental([dict(interval(),equipment_id=eq) for eq in ids],scope,count_mode="incremental")
    assert len(data)==8 and {r["partial_rate"] for r in data}=={"4.761905"}
    assert mtbf_hours(7200,4)=="0.500000"
    with pytest.raises(RuleError):
        normalize_incremental([dict(interval(),equipment_id="OUT")],scope,count_mode="incremental")
