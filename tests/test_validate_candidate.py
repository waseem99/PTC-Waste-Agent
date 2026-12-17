"""Paired review bundles use invented bytes, not real tenant artifacts."""
import hashlib
import json

import pytest

from release.private_bundle import REQUIRED, build
from release.validate_candidate import validate

SHA = "a" * 40
IMAGE = "sha256:" + "b" * 64


def put(root, name, value):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value))


def fixture(tmp_path, *, bad_audit=False, wrong_source=False):
    s, p = tmp_path / "synthetic", tmp_path / "private"
    s.mkdir()
    p.mkdir()
    for root, names in ((s, {"application-image.tar.gz", "requirements.lock",
                             "requirements-sql.lock", "package-lock.json", "source.tar.gz",
                             "rollback.json", "arm.json", "functions.zip", "python-audit.json",
                             "node-audit.json"}), (p, REQUIRED)):
        for name in names:
            put(root, name, "fixture")
        put(root, "python-audit.json", {"dependencies": [{"name": "fixture", "vulns": []}]})
        put(root, "node-audit.json", {"metadata": {"vulnerabilities": {
            "high": int(bad_audit and root == p), "critical": 0}}})
    before, after = {"schema": "0006"}, {"schema": "0008"}
    put(s, "rollback.json", {"status": "passed", "mode": "synthetic_local_sqlite",
        "before": before, "upgraded": after, "restored": before, "reupgraded": after,
        "production_restore_validated": False})
    put(p, "smoke.json", dict.fromkeys(("api_odbc", "api_disabled_startup", "functions_odbc",
        "functions_binding_index", "poll_disabled", "locks_verified"), True)
        | {"live_host_validated": False, "production_authorized": False})
    if wrong_source:
        put(p, "source.tar.gz", "other source")
    files = {x.relative_to(s).as_posix(): hashlib.sha256(x.read_bytes()).hexdigest()
             for x in s.rglob("*") if x.is_file()}
    put(s, "manifest.json", {"commit": SHA, "schema": "0008", "image_id": IMAGE,
                             "mode": "synthetic_only", "production_authorized": False, "files": files})
    build(p, SHA, IMAGE, IMAGE)
    return s, p


def test_pair_checks_bytes_but_not_authorization(tmp_path):
    s, p = fixture(tmp_path)
    result = validate(s, p, SHA)
    assert result["artifact_checksums_verified"]
    assert not result["production_authorized"]
    assert not result["human_review_complete"]
    with pytest.raises(ValueError, match="commit mismatch"):
        validate(s, p, "c" * 40)
    (p / "api-image.tar.gz").write_text("tampered")
    with pytest.raises(ValueError, match="checksum"):
        validate(s, p, SHA)


def test_pair_rejects_security_findings(tmp_path):
    with pytest.raises(ValueError, match="Node audit"):
        validate(*fixture(tmp_path, bad_audit=True), SHA)


def test_pair_rejects_different_source(tmp_path):
    with pytest.raises(ValueError, match="source mismatch"):
        validate(*fixture(tmp_path, wrong_source=True), SHA)
