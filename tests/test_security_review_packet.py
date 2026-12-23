from copy import deepcopy
import hashlib
import json
import zipfile

import pytest

from qa.security_review_packet import inspect_archive
from release.image_security import evaluate

COMMIT = "a" * 40
IMAGE = "sha256:" + "b" * 64
ROLE = "private-api"


def artifact(tmp_path, *, tamper=False, duplicated=False):
    matched = {"vulnerability": {"id": "TEST-FINDING", "namespace": "invented:distro", "severity": "High",
                               "fix": {"state": "not-fixed", "versions": []}},
               "artifact": {"name": "invented-package", "version": "1.0", "type": "deb",
                            "locations": [{"path": "/invented/one"}]}}
    second = deepcopy(matched)
    second["artifact"]["locations"] = [{"path": "/invented/two"}]
    scan = {"matches": [matched, second], "descriptor": {"version": "test", "db": {"status": {"valid": True}}},
            "source": {"type": "image", "target": {"imageID": IMAGE}}}
    sbom = {"bomFormat": "CycloneDX", "components": [{"name": "invented-package"}]}
    files = {"findings.json": json.dumps(scan).encode(), "sbom.cdx.json": json.dumps(sbom).encode()}
    gate = evaluate(scan, sbom, COMMIT, IMAGE, ROLE)
    gate["sha256"] = {k: hashlib.sha256(v).hexdigest() for k, v in files.items()}
    if tamper:
        files["findings.json"] += b" "
    files["gate.json"] = json.dumps(gate).encode()
    path = tmp_path / "artifact.zip"
    with zipfile.ZipFile(path, "w") as out:
        for k, v in files.items():
            out.writestr(k, v)
        if duplicated:
            with pytest.warns(UserWarning):
                out.writestr("gate.json", files["gate.json"])
    return path


def test_review_groups_identical_matches_without_waiving_them(tmp_path):
    tr = inspect_archive(artifact(tmp_path), COMMIT, IMAGE, ROLE)
    assert tr["high_critical_matches"] == 2
    assert tr["unique_review_rows"] == 1
    assert tr["findings"][0]["match_count"] == 2
    assert tr["findings"][0]["paths"] == ["/invented/one", "/invented/two"]
    assert tr["findings"][0]["review_status"] == "unresolved"
    assert not tr["production_authorized"]


@pytest.mark.parametrize("tamper,duplicated", [(True, False), (False, True)])
def test_review_rejects_tampered_or_ambiguous_archive(tmp_path, tamper, duplicated):
    with pytest.raises(ValueError):
        inspect_archive(artifact(tmp_path, tamper=tamper, duplicated=duplicated), COMMIT, IMAGE, ROLE)


def test_review_rejects_wrong_commit_or_image(tmp_path):
    p = artifact(tmp_path)
    with pytest.raises(ValueError):
        inspect_archive(p, "c" * 40, IMAGE, ROLE)
    with pytest.raises(ValueError):
        inspect_archive(p, COMMIT, "sha256:" + "c" * 64, ROLE)


@pytest.mark.parametrize("locations,expected", [
    (["/azure-functions-host/a"],"vendor_host"),
    (["/FuncExtensionBundles/a","/FuncExtensionBundles/b"],"vendor_extension"),
    (["/opt/python/3.12/lib/x"],"vendor_python"),
    (["/home/site/wwwroot/lib/x"],"application"),
    (["/azure-functions-host/a","/home/site/wwwroot/lib/x"],"manual_review"),
    (["/azure-functions-host/../other"],"manual_review"),
    ([], "manual_review"),
])
def test_functions_provenance_is_conservative(locations,expected):
    from qa.security_review_packet import component_origin
    assert component_origin("private-functions","python",locations)==expected
    assert component_origin("private-api","python",locations)=="manual_review"
    assert component_origin("private-functions","deb",locations)=="distribution"
