"""Validate release review record structure. Never grants actual production authorization."""
import hashlib
import json
import sys
from pathlib import Path
from release.verify import verify

ROLES={"business_owner","data_sme","qa_lead","it_security","devops"}

def gate(bundle,approval,expected_commit):
    manifest=verify(bundle)
    record=json.loads(Path(approval).read_text())
    if record.get("decision")!="GO_SYNTHETIC_REHEARSAL" or record.get("environment")!="synthetic-local":
        raise ValueError("Only explicitly approved synthetic rehearsal is supported")
    if record.get("release_commit")!=expected_commit or manifest["commit"]!=expected_commit:
        raise ValueError("Approval/source mismatch")
    digest=hashlib.sha256((Path(bundle)/"manifest.json").read_bytes()).hexdigest()
    if record.get("release_manifest_sha256")!=digest:
        raise ValueError("Approval/manifest mismatch")
    if type(record.get("unresolved_p0_p1")) is not int or record.get("unresolved_p0_p1")!=0 or record.get("approved_exceptions")!=[]:
        raise ValueError("Unresolved critical defects or exceptions")
    # This is a structural check, not a signature or identity verification.
    approvals=record.get("approvals")
    if not isinstance(approvals,dict) or set(approvals)!=ROLES:
        raise ValueError("Required approvals missing")
    names=set()
    for item in approvals.values():
        if not isinstance(item,dict) or not all(isinstance(item.get(k),str) and item[k].strip() for k in ("name","date","evidence_ref")):
            raise ValueError("Named approval evidence required")
        names.add(item["name"].strip().casefold())
    if len(names)!=len(ROLES):
        raise ValueError("Distinct approvers required")
    if not record.get("uat_evidence_ref") or not record.get("rollback_evidence_ref"):
        raise ValueError("Acceptance and rollback evidence required")
    if record.get("production_authorization_ref"):
        raise ValueError("Production mode unavailable")
    return manifest

if __name__=="__main__":
    print(json.dumps(gate(sys.argv[1],sys.argv[2],sys.argv[3]),indent=2))
