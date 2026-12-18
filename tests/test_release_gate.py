import hashlib
import json
from pathlib import Path
import pytest
from release.verify import verify
from release.promotion_gate import gate,ROLES

SHA="1"*40

@pytest.fixture
def bundle(tmp_path):
    root=tmp_path/"bundle"
    root.mkdir()
    names=("application-image.tar.gz","api-os-names.txt","requirements.lock","requirements-sql.lock","package-lock.json","source.tar.gz","rollback.json","arm.json","functions.zip","python-audit.json","node-audit.json")
    for name in names:
        (root/name).write_text("synthetic "+name)
    files={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in root.iterdir()}
    manifest={"mode":"synthetic_only","production_authorized":False,"commit":SHA,"files":files}
    (root/"manifest.json").write_text(json.dumps(manifest))
    record={"decision":"GO_SYNTHETIC_REHEARSAL","environment":"synthetic-local","release_commit":SHA,
        "release_manifest_sha256":hashlib.sha256((root/"manifest.json").read_bytes()).hexdigest(),
        "unresolved_p0_p1":0,"approved_exceptions":[],
        "approvals":{role:{"name":"synthetic-"+role,"date":"2020-01-01","evidence_ref":"DEMO-"+role} for role in ROLES},
        "uat_evidence_ref":"DEMO-UAT","rollback_evidence_ref":"DEMO-RESTORE","production_authorization_ref":None}
    approval=tmp_path/"approval.json"
    approval.write_text(json.dumps(record))
    return root,approval,record

def test_approved_synthetic_only(bundle):
    root,approval,_=bundle
    assert gate(root,approval,SHA)["commit"]==SHA
    with pytest.raises(ValueError,match="mismatch"):
        gate(root,approval,"2"*40)

@pytest.mark.parametrize("update",[
    {"decision":"NO_GO"},{"environment":"production"},{"unresolved_p0_p1":1},{"unresolved_p0_p1":False},
    {"approved_exceptions":["demo"]},{"approvals":{}},{"uat_evidence_ref":None},{"production_authorization_ref":"not-allowed"},
    {"release_manifest_sha256":"0"*64}
])
def test_gate_rejects_incomplete_or_production_approval(bundle,update):
    root,approval,record=bundle
    approval.write_text(json.dumps(dict(record,**update)))
    with pytest.raises(ValueError):
        gate(root,approval,SHA)

def test_bundle_tamper_and_extra_files(bundle):
    root,_,_=bundle
    (root/"requirements.lock").write_text("changed")
    with pytest.raises(ValueError,match="Checksum"):
        verify(root)
    (root/"extra.txt").write_text("unexpected")
    with pytest.raises(ValueError,match="inventory"):
        verify(root)

def test_bundle_symlink_rejected(bundle):
    root,_,_=bundle
    (root/"external").symlink_to(Path("/tmp"))
    with pytest.raises(ValueError,match="Unsafe"):
        verify(root)
