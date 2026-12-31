"""Recompute same-run Jobs + API engineering evidence, independent of the managed code option."""
import json
from pathlib import Path
import sys

from release import final_gate, validate_candidate
from release.managed_release_gate import read, verify_custom_inventory, verify_image
from release.worker_pair import selection
from release.worker_review import require, review

REQUIRED = {"worker-review", "frontend", "browser", "container", "performance", "release-candidate", "private-image"}


def prerequisites(jobs, custom_passed):
    require(set(jobs) == REQUIRED | {"image-security"})
    require(all(jobs[name]["result"] == "success" for name in REQUIRED))
    require(jobs["image-security"]["result"] == ("success" if custom_passed else "failure"))


def gate(root, jobs, commit, run_id):
    synthetic, private = root / "synthetic-release-candidate", root / "private-dev-deployment-review"
    worker = root / "standalone-worker-review"
    receipt = review(worker, commit, run_id)
    require(receipt == read(worker, "review.json"))
    bundle = validate_candidate.validate(synthetic, private, commit)
    performance = final_gate.check(bundle, read(root / "synthetic-performance-evidence", "load.json"), commit)
    api = {}
    for role, directory, image in [
        ("synthetic-api", synthetic, read(synthetic, "manifest.json")["image_id"]),
        ("private-api", private, read(private, "manifest.json")["images"]["api"]),
    ]:
        api[role] = verify_image(root / ("candidate-security-" + role), image, role, commit,
                                 (directory / "api-os-names.txt").read_text())
    # The excluded host can explain a failed legacy matrix only with a complete,
    # independently recalculated receipt. Missing or aborted scans cannot pass.
    legacy = root / "candidate-security-private-functions"
    old = verify_image(legacy, read(private, "manifest.json")["images"]["functions"],
                       "private-functions", commit)
    verify_custom_inventory(read(legacy, "findings.json"), read(legacy, "sbom.cdx.json"),
                            (private / "functions-os.txt").read_text())
    require(read(legacy, "host.json") == dict(mode="local_azurite_disabled_host", first_boot=True,
            restart=True, authorized_health_disabled=True, anonymous_denied=True,
            production_authorized=False, live_azure_validated=False))
    prerequisites(jobs, old["policy_passed"])
    worker_scan = read(worker, "gate.json")
    archives = selection(commit, read(private, "manifest.json"), receipt, {**api, "private-worker": worker_scan})
    return dict(status="worker_engineering_review_passed", commit=commit, run_id=run_id,
                worker=receipt, worker_scan=worker_scan, review_archives=archives, api_scans=api,
                api_performance=performance, legacy_matches=old["severity_matches"],
                functions_selected=False, human_review_complete=False, private_integration_validated=False,
                deployment_authorized=False, production_authorized=False)


if __name__ == "__main__":
    directory, needs, commit, run = sys.argv[1:]
    print(json.dumps(gate(Path(directory), json.loads(Path(needs).read_text()), commit, run), indent=2))
