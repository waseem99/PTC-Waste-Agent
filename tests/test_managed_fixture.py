"""Pure synthetic tests for the managed study provenance and lock boundary."""
import io
import tarfile
import tempfile
import unittest
from pathlib import Path

from release.managed_fixture import check_inputs, validate_receipt


CANDIDATE = "a" * 40
FIXTURE = "b" * 40
IMAGE = "sha256:" + "c" * 64
LOCK = "e" * 64


def receipt():
    return {
        "mode": "local_fixture_only", "candidate_commit": CANDIDATE,
        "fixture_commit": FIXTURE, "fixture_image_id": IMAGE,
        "dependency_inputs_match": True, "lock_sha256": LOCK,
        "fixture_policy_passed": True, "coverage_verified": True,
        "managed_host_security_verified": False, "custom_functions_image_cleared": False,
        "deployment_authorized": False, "production_authorized": False,
        "fixture_gate": {"role": "private-api", "commit": FIXTURE, "image_id": IMAGE,
                         "policy_passed": True, "unknown_severity_review_required": False,
                         "production_authorized": False},
    }


class ManagedFixtureTests(unittest.TestCase):
    def test_exact_inputs_and_drift(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            archive = root / "source.tar.gz"
            with tarfile.open(archive, "w:gz") as tar:
                for name, raw in (("requirements.txt", b"synthetic==1\n"), ("requirements-sql.txt", b"test==1\n")):
                    (root / name).write_bytes(raw)
                    entry = tarfile.TarInfo(name)
                    entry.size = len(raw)
                    tar.addfile(entry, io.BytesIO(raw))
            check_inputs(archive, root)
            (root / "requirements-sql.txt").write_text("test==2\n")
            with self.assertRaisesRegex(ValueError, "differ"):
                check_inputs(archive, root)

    def test_same_package_receipt_only(self):
        validate_receipt(receipt(), CANDIDATE, LOCK)
        for key, bad in (("candidate_commit", FIXTURE), ("lock_sha256", "f" * 64),
                         ("fixture_policy_passed", False), ("coverage_verified", False),
                         ("managed_host_security_verified", True), ("custom_functions_image_cleared", True),
                         ("deployment_authorized", True), ("production_authorized", True)):
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate_receipt(dict(receipt(), **{key: bad}), CANDIDATE, LOCK)

    def test_wrong_identity_or_unknown_severity_rejected(self):
        for key, bad in (("role", "private-functions"), ("image_id", "sha256:" + "d" * 64),
                         ("commit", CANDIDATE), ("unknown_severity_review_required", True),
                         ("policy_passed", False)):
            r = receipt()
            r["fixture_gate"][key] = bad
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, "scan receipt"):
                validate_receipt(r, CANDIDATE, LOCK)
