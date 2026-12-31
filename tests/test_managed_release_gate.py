import json
import tempfile
import unittest
from pathlib import Path

from qa.azurelinux_scan_coverage import verify_coverage
from release import image_security, managed_fixture, managed_functions
from release.managed_release_gate import REQUIRED_JOBS, validate_jobs, verify_image

COMMIT = "a" * 40
IMAGE = "sha256:" + "b" * 64


def write(root, name, value):
    (root / name).write_text(json.dumps(value))


class TestManagedReleaseGate(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def jobs(self):
        return {name: {"result": "success"} for name in REQUIRED_JOBS | {"image-security"}}

    def image(self, role, severities=(), ignored=False, valid=True):
        scan = {"source": {"type": "image", "target": {"imageID": IMAGE}},
                "descriptor": {"version": "test", "db": {"status": {"valid": True},
                                                        "providers": {"mariner": {"captured": "test"}}}},
                "distro": {"name": "azurelinux", "version": "3.0"},
                "matches": [{"vulnerability": {"severity": sev}} for sev in severities],
                "ignoredMatches": []}
        sbom = {"bomFormat": "CycloneDX", "components": [{"name": "rpm", "purl": "pkg:rpm/rpm"}]}
        write(self.root, "findings.json", scan)
        write(self.root, "sbom.cdx.json", sbom)
        gate = image_security.evaluate(scan, sbom, COMMIT, IMAGE, role)
        if ignored or not valid:
            scan["ignoredMatches"] = [{}] if ignored else []
            scan["descriptor"]["db"]["status"]["valid"] = valid
            write(self.root, "findings.json", scan)
        gate["sha256"] = {n: managed_fixture.checksum(self.root / n) for n in ("findings.json", "sbom.cdx.json")}
        write(self.root, "gate.json", gate)
        if valid:
            write(self.root, "azurelinux-coverage.json", verify_coverage(scan, sbom, "rpm"))
        return gate

    def test_only_completed_image_matrix_may_be_failed(self):
        jobs = self.jobs()
        jobs["image-security"]["result"] = "failure"
        validate_jobs(jobs)
        for name in REQUIRED_JOBS:
            failed = {**jobs, name: {"result": "failure"}}
            with self.subTest(name=name), self.assertRaises(ValueError):
                validate_jobs(failed)
        for state in ("skipped", "cancelled"):
            with self.assertRaises(ValueError):
                validate_jobs({**jobs, "image-security": {"result": state}})
        jobs.pop("frontend")
        with self.assertRaises(ValueError):
            validate_jobs(jobs)

    def test_custom_held_scan_is_evidence_not_approval(self):
        gate = self.image("private-functions", ["High", "Unknown"])
        self.assertEqual(verify_image(self.root, IMAGE, "private-functions", COMMIT), gate)
        self.assertFalse(gate["policy_passed"])
        self.assertFalse(gate["production_authorized"])

    def test_api_policy_is_fail_closed(self):
        for severity in ("High", "Critical", "Unknown"):
            self.image("synthetic-api", [severity])
            with self.assertRaisesRegex(ValueError, "API image security hold"):
                verify_image(self.root, IMAGE, "synthetic-api", COMMIT, "rpm")
        self.image("synthetic-api")
        self.assertTrue(verify_image(self.root, IMAGE, "synthetic-api", COMMIT, "rpm")["policy_passed"])
        with self.assertRaises(ValueError):
            verify_image(self.root, IMAGE, "synthetic-api", COMMIT, "rpm\nmissing")

    def test_scan_tamper_wrong_identity_invalid_db_and_ignored(self):
        self.image("private-functions")
        with self.assertRaises(ValueError):
            verify_image(self.root, "sha256:" + "c" * 64, "private-functions", COMMIT)
        (self.root / "findings.json").write_text((self.root / "findings.json").read_text() + " ")
        with self.assertRaisesRegex(ValueError, "receipt mismatch"):
            verify_image(self.root, IMAGE, "private-functions", COMMIT)
        for ignored, valid in ((True, True), (False, False)):
            self.image("private-functions", ignored=ignored, valid=valid)
            with self.assertRaisesRegex(ValueError, "suppressed"):
                verify_image(self.root, IMAGE, "private-functions", COMMIT)

    def test_package_rejects_skipped_audit(self):
        result = {"commit": COMMIT, "lock": {"pyodbc": "5.2.0"}}
        lock = "c" * 64
        receipt = {
            "mode": "local_fixture_only", "candidate_commit": COMMIT,
            "fixture_commit": COMMIT, "fixture_image_id": IMAGE, "lock_sha256": lock,
            "dependency_inputs_match": True, "fixture_policy_passed": True, "coverage_verified": True,
            "managed_host_security_verified": False, "custom_functions_image_cleared": False,
            "deployment_authorized": False, "production_authorized": False,
            "fixture_gate": {"role": "private-api", "commit": COMMIT, "image_id": IMAGE,
                             "policy_passed": True, "unknown_severity_review_required": False,
                             "production_authorized": False},
        }
        write(self.root, "verified-fixture-image.json", receipt)
        write(self.root, "sbom.cdx.json", {"bomFormat": "CycloneDX", "components": [
            {"name": "pyodbc", "version": "5.2.0", "purl": "pkg:pypi/pyodbc"}]})
        write(self.root, "findings.json", {"source": {"type": "directory", "target": "managed-stage"},
                                         "descriptor": {"version": "test", "db": {"status": {"valid": True}}},
                                         "matches": []})
        write(self.root, "wheels.json", {"test.whl": "e" * 64})
        smoke = {k: True for k in ("bindings_indexed", "polling_blocked", "disabled_health",
                                   "exact_dependencies", "driver18_discovered", "sql_odbc_smoke")}
        smoke.update(mode="local_azurelinux_python_and_disposable_sql_fixture",
                     managed_host_validated=False, production_authorized=False)
        write(self.root, "package-smoke.json", smoke)
        deps = [{"name": "pyodbc", "version": "5.2.0", "vulns": []}]
        write(self.root, "python-audit.json", {"dependencies": deps})
        self.assertTrue(managed_functions.review_evidence(result.copy(), self.root, lock)["package_policy_passed"])
        for invalid in ([{**deps[0], "skip_reason": "not audited"}], deps * 2,
                        [{"name": "pyodbc", "version": "5.2.0"}]):
            write(self.root, "python-audit.json", {"dependencies": invalid})
            with self.assertRaisesRegex(ValueError, "audit failed"):
                managed_functions.review_evidence(result.copy(), self.root, lock)


if __name__ == "__main__":
    unittest.main()
