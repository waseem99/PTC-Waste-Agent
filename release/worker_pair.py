"""Select and verify only the two reviewed archives. No upload, execution or promotion."""
import json
from pathlib import Path
import re
import sys

from release.worker_review import checksum, require

ARCHIVES = {"private-api": "api-image.tar.gz", "private-worker": "worker.tar.gz"}


def selection(commit, private, worker, scans):
    require(private["commit"] == worker["commit"] == commit)
    require(worker["runtime"] == "jobs-synthetic" and worker["production_authorized"] is False)
    require(private["deployment_authorized"] is False and private["production_authorized"] is False)
    images = {**private["images"], "worker": worker["image_id"]}
    require(set(images) == {"api", "functions", "worker"} and len(set(images.values())) == 3)
    result = {}
    for role, filename in ARCHIVES.items():
        image = images[role.removeprefix("private-")]
        report = scans[role]
        require(report["image_id"] == image and report["role"] == role and report["commit"] == commit)
        require(report["policy_passed"] is True and report["production_authorized"] is False)
        require(report["unknown_severity_review_required"] is False)
        require(all(report["severity_matches"][s] == 0 for s in ("high", "critical", "unknown")))
        digest = (private if role == "private-api" else worker)["files"][filename]
        require(re.fullmatch(r"[0-9a-f]{64}", digest))
        result[filename] = dict(role=role, image_id=image, sha256=digest)
    require(len({x["sha256"] for x in result.values()}) == 2)
    require(private["files"]["functions-image.tar.gz"] not in {x["sha256"] for x in result.values()})
    return result


def verify(directory, receipt, commit, run_id):
    """Compare a review directory with the independently obtained CI receipt."""
    require(receipt["status"] == "worker_engineering_review_passed")
    require(receipt["commit"] == commit and receipt["run_id"] == run_id)
    require(all(receipt[k] is False for k in ("deployment_authorized", "production_authorized", "functions_selected")))
    expected = receipt["review_archives"]
    require(not directory.is_symlink() and set(expected) == set(ARCHIVES.values()))
    require({f.name for f in directory.iterdir()} == set(expected))
    for role, filename in ARCHIVES.items():
        path = directory / filename
        require(not path.is_symlink() and path.is_file())
        require(expected[filename]["role"] == role)
        require(checksum(path) == expected[filename]["sha256"])


if __name__ == "__main__":
    folder, evidence, revision, run = sys.argv[1:]
    verify(Path(folder), json.loads(Path(evidence).read_text()), revision, run)
    print("Matched two engineering archives. No deployment authorization.")
