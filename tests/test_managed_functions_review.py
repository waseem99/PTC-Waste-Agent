
import pytest

from functions import function_app as app
from release import managed_functions as mf


def test_review_marker_blocks_all_polling_modes(monkeypatch, tmp_path):
    marker = tmp_path / "managed-review.json"
    marker.write_text('{"mode":"managed_code_review_only"}')
    monkeypatch.setattr(app, "REVIEW_MARKER", marker)
    for mode in ("private-dev", "mock", "production", "disabled"):
        monkeypatch.setenv("APP_MODE", "private-dev")
        monkeypatch.setenv("CONNECTOR_MODE", mode)
        with pytest.raises(RuntimeError, match="review package"):
            app.run_poll()
    monkeypatch.setenv("APP_MODE", "disabled")
    monkeypatch.setenv("CONNECTOR_MODE", "disabled")
    monkeypatch.setenv("AzureWebJobs.poll.Disabled", "true")
    assert app.run_poll()["status"] == "disabled"


def test_review_health_never_calls_live_connector(monkeypatch, tmp_path):
    marker = tmp_path / "managed-review.json"
    marker.write_text("{}")
    monkeypatch.setattr(app, "REVIEW_MARKER", marker)
    monkeypatch.setenv("CONNECTOR_MODE", "private-dev")
    monkeypatch.setattr(app, "runtime_probe", lambda: {"driver18": False, "runtime_compatible": False})
    response = app.foundation_health(None)
    assert response.status_code == 503
    assert b'"status": "blocked"' in response.get_body()


def test_absent_review_marker_preserves_original_disabled_mode(monkeypatch, tmp_path):
    monkeypatch.setattr(app, "REVIEW_MARKER", tmp_path / "absent.json")
    monkeypatch.setenv("CONNECTOR_MODE", "disabled")
    assert app.run_poll() == {"status": "disabled", "mode": "not_live"}


def stage(tmp_path):
    root = tmp_path / "stage"
    for name in ("backend", ".python_packages/lib/site-packages"):
        (root / name).mkdir(parents=True)
    for name in ("function_app.py", "host.json", "alembic.ini", "backend/db.py"):
        (root / name).write_text("synthetic placeholder")
    (root / "requirements.txt").write_text("azure-functions==1.23.0\npyodbc==5.2.0\n")
    for name, version in (("azure_functions", "1.23.0"), ("pyodbc", "5.2.0")):
        d = root / ".python_packages/lib/site-packages" / f"{name}-{version}.dist-info"
        d.mkdir()
        (d / "METADATA").write_text(f"Name: {name}\nVersion: {version}\n")
    return root


def test_package_inventory_and_tamper(tmp_path):
    root = stage(tmp_path)
    z = tmp_path / "review.zip"
    mf.build(root, z, "a" * 40)
    assert mf.verify(z, root, "a" * 40)["deployment_authorized"] is False
    (root / "backend/db.py").write_text("modified")
    with pytest.raises(ValueError, match="inventory"):
        mf.verify(z, root, "a" * 40)


def test_package_rejects_unexpected_or_duplicate_path(tmp_path):
    import zipfile
    root = stage(tmp_path)
    (root / "client-data.csv").write_text("synthetic")
    with pytest.raises(ValueError, match="path"):
        mf.build(root, tmp_path / "a.zip", "a" * 40)
    (root / "client-data.csv").unlink()
    z = tmp_path / "b.zip"
    mf.build(root, z, "a" * 40)
    with zipfile.ZipFile(z, "a") as f:
        with pytest.warns(UserWarning):
            f.writestr("host.json", "altered")
    with pytest.raises(ValueError, match="duplicate"):
        mf.verify(z, None, "a" * 40)


def test_wrong_dependency_version_blocks_package(tmp_path):
    root = stage(tmp_path)
    (root / "requirements.txt").write_text("azure-functions==1.23.0\npyodbc==5.1.0\n")
    with pytest.raises(ValueError, match="lock"):
        mf.build(root, tmp_path / "review.zip", "a" * 40)


def test_package_scan_gate_requires_full_coverage_valid_db_and_zero_vulnerabilities():
    lock = {"azure-functions": "1.23.0", "pyodbc": "5.2.0"}
    sbom = {"bomFormat": "CycloneDX", "components": [
        {"purl": f"pkg:pypi/{name}@{version}", "name": name, "version": version} for name, version in lock.items()]}
    scan = {"source":{"type":"directory","target":{"path":"managed-stage"}}, "descriptor":{"version":"test","db":{"status":{"valid":True}}},
            "matches":[],"ignoredMatches":[]}
    assert mf.evaluate(lock, sbom, scan)["package_policy_passed"]
    incomplete = dict(sbom, components=sbom["components"][:1])
    with pytest.raises(ValueError, match="coverage"):
        mf.evaluate(lock, incomplete, scan)
    for severity in ("High", "Critical", "Unknown"):
        flagged=dict(scan,matches=[{"vulnerability":{"severity":severity}}])
        assert not mf.evaluate(lock,sbom,flagged)["package_policy_passed"]
    with pytest.raises(ValueError, match="scan"):
        mf.evaluate(lock,sbom,dict(scan,ignoredMatches=[{}]))
