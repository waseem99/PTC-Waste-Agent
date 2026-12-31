"""Paired review bundles use invented bytes, not real tenant artifacts."""
import hashlib
import json
from pathlib import Path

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
    for root, names in ((s, {"application-image.tar.gz", "api-os-names.txt", "requirements.lock",
                             "requirements-sql.lock", "package-lock.json", "source.tar.gz",
                             "rollback.json", "arm.json", "functions.zip", "python-audit.json",
                             "node-audit.json"}), (p, REQUIRED)):
        for name in names:
            put(root, name, "fixture")
        put(root, "arm.json", json.loads(Path(__file__).with_name("managed-arm.fixture.json").read_text()))
        put(root, "python-audit.json", {"dependencies": [{"name": "fixture", "vulns": []}]})
        put(root, "node-audit.json", {"metadata": {"vulnerabilities": {
            "high": int(bad_audit and root == p), "critical": 0}}})
    before, after = {"schema": "0006"}, {"schema": "0008"}
    put(s, "rollback.json", {"status": "passed", "mode": "synthetic_local_sqlite",
        "before": before, "upgraded": after, "restored": before, "reupgraded": after,
        "production_restore_validated": False})
    put(p, "smoke.json", dict.fromkeys(("api_odbc", "api_disabled_startup", "functions_odbc",
        "functions_binding_index", "poll_disabled", "custom_activation_blocked", "locks_verified"), True)
        | {"live_host_validated": False, "production_authorized": False})
    put(p, "odbc-connection-smoke.json", {"mode":"isolated_disposable_sql_server",
        "api_image_id":IMAGE,"functions_image_id":IMAGE,"api_connection_passed":True,
        "functions_connection_passed":True,"azure_validated":False,"production_authorized":False})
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


@pytest.mark.parametrize("patch", [
    {"api_connection_passed": False},
    {"functions_connection_passed": False},
    {"api_image_id": "sha256:" + "c" * 64},
    {"azure_validated": True},
    {"production_authorized": True},
])
def test_pair_rejects_invalid_exact_image_odbc_receipt(tmp_path, patch):
    s, p = fixture(tmp_path)
    path = p / "odbc-connection-smoke.json"
    value = json.loads(path.read_text())
    value.update(patch)
    put(p, "odbc-connection-smoke.json", value)
    (p / "manifest.json").unlink()
    build(p, SHA, IMAGE, IMAGE)
    with pytest.raises(ValueError, match="ODBC connection evidence"):
        validate(s, p, SHA)


def test_private_bundle_requires_exact_odbc_receipt(tmp_path):
    _, p = fixture(tmp_path)
    (p / "manifest.json").unlink()
    (p / "odbc-connection-smoke.json").unlink()
    with pytest.raises(ValueError, match="incomplete_private_bundle"):
        build(p, SHA, IMAGE, IMAGE)


def test_private_bundle_requires_rpm_coverage_inventory(tmp_path):
    _, p = fixture(tmp_path)
    (p / "manifest.json").unlink()
    (p / "api-os-names.txt").unlink()
    with pytest.raises(ValueError, match="incomplete_private_bundle"):
        build(p, SHA, IMAGE, IMAGE)


def test_private_bundle_requires_custom_activation_hold(tmp_path):
    s, p = fixture(tmp_path)
    report = json.loads((p/"smoke.json").read_text())
    report.pop("custom_activation_blocked")
    put(p, "smoke.json", report)
    (p/"manifest.json").unlink()
    build(p, SHA, IMAGE, IMAGE)
    with pytest.raises(ValueError, match="Private image check missing"):
        validate(s, p, SHA)
