"""Independent offline controls. All sources and counts here are invented."""
from copy import deepcopy
from hashlib import sha256
import json

import pytest

from qa.reconcile_feed import example, main, reconcile


def test_controls_and_replays():
    doc = example()
    for key, rows in (("waste","rows"), ("quality","batches")):
        entries = doc["feed"][key][rows]
        entries.append(deepcopy(entries[0]))
    receipt = reconcile(doc)
    assert receipt["matched"] and not receipt["production_eligible"]
    assert receipt["duplicates"] == {"waste":1, "quality":1}
    assert receipt["machines"][0]["waste"]["partial_rate"] == "4.000000"
    doc["feed"]["quality"]["batches"].pop(1)
    result = reconcile(doc)
    assert not result["matched"]
    assert result["machines"][0]["quality"]["count"] is None
    assert result["machines"][0]["waste"]["matched"]


def test_correction_changes_control_result_without_guessing():
    doc = example()
    rows = doc["feed"]["waste"]["rows"]
    corrected = deepcopy(rows[0])
    corrected.update(revision=2, previous_revision=1)
    corrected["record"]["good"] += 1
    rows.append(corrected)
    result = reconcile(doc)
    assert result["corrections"]["waste"] == 1 and not result["matched"]
    assert not result["machines"][0]["waste"]["matched"]
    assert result["machines"][0]["quality"]["matched"]


@pytest.mark.parametrize("variant",["checksum","duplicate","wrong-unit","bool","partial","cumulative","outside","empty"])
def test_cli_rejects_bad_input_without_exposing_source(tmp_path,capsys,variant):
    doc = example()
    waste = doc["feed"]["waste"]
    waste["rows"][0]["record"]["source_id"]="private-reference"
    if variant=="wrong-unit":
        waste["unit"]="different"
    if variant=="bool":
        doc["controls"][0]["good"]=True
    if variant=="partial":
        waste["rows"][0]["record"]["partial"]+=1
    if variant=="cumulative":
        waste["count_mode"]="cumulative"
    if variant=="outside":
        waste["rows"][0]["record"]["equipment_id"]="another"
    if variant=="empty":
        doc["feed"].update(waste=None,quality=None)
    payload=json.dumps(doc)
    if variant=="duplicate":
        payload='{"controls":[],'+payload[1:]
    path=tmp_path/"private.json"
    path.write_text(payload)
    digest=sha256(path.read_bytes()).hexdigest()
    assert main([str(path),"--sha256","0"*64 if variant=="checksum" else digest])==2
    out=capsys.readouterr()
    assert "private" not in out.out+out.err and not json.loads(out.out)["matched"]


def test_independent_sources_and_missing_machines():
    doc=example()
    doc["feed"]["waste"]=None
    doc["controls"][0].update(good=None,partial=None)
    doc["unit"]=None
    assert reconcile(doc)["matched"]
    doc["controls"].append(dict(doc["controls"][0],equipment_id="DEMO-02"))
    result=reconcile(doc)
    assert not result["matched"] and result["machines"][1]["quality"]["count"] is None
