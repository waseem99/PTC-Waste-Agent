"""Independent, review-only worker package. Never authorizes promotion."""
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
import tarfile

from release.managed_infrastructure import check_template
from release.managed_release_gate import verify_image

FILES = {
    "base.txt", "image.txt", "worker.tar.gz", "requirements.lock", "installed.json", "rpm.txt",
    "main.json", "private-network.json", "jobs.json", "jobs-monitor.json", "blocked.json",
    "disabled.json", "sbom.cdx.json", "findings.json", "azurelinux-coverage.json", "gate.json",
    "python-audit.json", "odbc.json",
} | {f"{feed}-{mode}.json" for feed in ("quality", "waste") for mode in ("validate", "synthetic")}


def require(ok):
    if not ok:
        raise ValueError("Invalid worker review evidence")


def checksum(path):
    with path.open("rb") as stream:
        h = sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
        return h.hexdigest()


def infrastructure(main, jobs, monitor, network):
    check_template(main)
    guard = "[parameters('includeFunctions')]"
    guarded = [r for r in main["resources"] if r.get("condition") == guard]
    require(len(guarded) == 6 and all("-fn" in r["name"] or "-ingest" in r["name"] for r in guarded))
    require("functionsResourceId" in network["variables"]["services"])
    require(jobs["parameters"]["scheduledRehearsal"]["defaultValue"] is False)
    require([f["cron"] for f in jobs["variables"]["feeds"]] == ["*/15 * * * *", "0 * * * *"])
    require([f["name"] for f in jobs["variables"]["feeds"]] == ["quality", "waste"])
    resources = jobs["resources"]
    require([r["type"] for r in resources] == ["Microsoft.App/managedEnvironments",
            "Microsoft.Insights/diagnosticSettings", "Microsoft.App/jobs"])
    env = resources[0]["properties"]
    require(env["publicNetworkAccess"] == "Disabled" and env["vnetConfiguration"]["internal"] is True)
    job = resources[-1]
    require(job["identity"]["type"] == "UserAssigned" and len(job["identity"]["userAssignedIdentities"]) == 2)
    props = job["properties"]
    config = props["configuration"]
    require(props["workloadProfileName"] == "Consumption" and config["replicaTimeout"] == 600
            and config["replicaRetryLimit"] == 0 and not config.get("secrets"))
    require(config["triggerType"] == "[if(parameters('scheduledRehearsal'), 'Schedule', 'Manual')]")
    require(len(config["identitySettings"]) == 2 and all(
        setting["lifecycle"] == "None" for setting in config["identitySettings"]))
    require(set(props["template"]) == {"containers"})
    container, = props["template"]["containers"]
    require(set(container) == {"name", "image", "args", "env", "resources"})
    require("/report-worker@sha256:" in container["image"] and "parameters('manifestSha256')" in container["image"])
    require(container["args"] == ["--feed", "[variables('feeds')[copyIndex()].name]", "--mode", "synthetic"])
    require(container["env"] == [{"name": "APP_MODE", "value": "synthetic"},
                                 {"name": "CONNECTOR_MODE", "value": "disabled"}])
    rule, = monitor["resources"]
    require(rule["type"] == "Microsoft.Insights/scheduledQueryRules" and rule["properties"]["enabled"] is False)


def smoke(read):
    for name in ("disabled", "blocked"):
        r = read(name + ".json")
        require(r["status"] == "failed" and r["production_authorized"] is False)
    for feed in ("quality", "waste"):
        for mode in ("validate", "synthetic"):
            r = read(f"{feed}-{mode}.json")
            require(r["status"] == "success" and r["machines"] == 4 and r["production_authorized"] is False)
            require(r["feed"] == feed and r["mode"] == mode and r["event"] == "report_worker")
            if mode == "synthetic":
                require(r["accepted"] == 1 and r["fresh"] is True and not r["failed"] and not r["rejected"])


def dependencies(lock, installed, audit):
    def normal(name):
        return re.sub("[-_.]+", "-", name.lower())

    def inventory(packages):
        return {normal(p["name"]): p["version"] for p in packages}

    expected = dict((normal(name), version) for name, version in re.findall(
        r"^([\w.-]+)==([^ ]+) --hash=sha256:[a-f0-9]{64}$", lock, re.M))
    require(expected and "azure-functions" not in expected and "pyodbc" in expected)
    require(inventory(audit["dependencies"]) == expected and all(
        d.get("vulns") == [] and "skip_reason" not in d for d in audit["dependencies"]))
    actual = inventory(installed)
    require(actual.pop("pip") == Path("infra/api-bootstrap.txt").read_text().split()[0].split("==")[1])
    require(expected == actual)


def review(root, commit, run_id):
    require(re.fullmatch("[0-9a-f]{40}", commit) and run_id.isdecimal())
    require({p.name for p in root.iterdir()} - {"review.json"} == FILES)
    require(all((root / name).is_file() and not (root / name).is_symlink() for name in FILES))
    def read(name):
        return json.loads((root / name).read_text())
    image = (root / "image.txt").read_text().strip()
    base = (root / "base.txt").read_text().strip()
    require(re.fullmatch(r"mcr\.microsoft\.com/azurelinux/base/python@sha256:[a-f0-9]{64}", base))
    require(checksum(root / "requirements.lock") == checksum(Path("worker/requirements.lock")))
    dependencies((root / "requirements.lock").read_text(), read("installed.json"), read("python-audit.json"))
    infrastructure(*(read(name + ".json") for name in ("main", "jobs", "jobs-monitor", "private-network")))
    smoke(read)
    require(read("odbc.json") == dict(mode="isolated_disposable_sql_server", worker_image_id=image,
            worker_connection_passed=True, azure_validated=False, production_authorized=False))
    verify_image(root, image, "private-worker", commit, (root / "rpm.txt").read_text())
    with tarfile.open(root / "worker.tar.gz", "r:gz") as archive:
        entry, = json.load(archive.extractfile("manifest.json"))
        config = archive.extractfile(entry["Config"]).read()
        require("sha256:" + sha256(config).hexdigest() == image)
        settings = json.loads(config)["config"]
        require(settings["User"] == "10001" and settings["Entrypoint"] == ["/opt/venv/bin/python", "-m", "worker"])
    return dict(commit=commit, run_id=run_id, image_id=image, base=base, runtime="jobs-synthetic",
                production_authorized=False, live_azure_validated=False, human_review_required=True,
                files={name: checksum(root / name) for name in sorted(FILES)})


if __name__ == "__main__":
    action, directory, commit, run = sys.argv[1:]
    root = Path(directory)
    receipt = review(root, commit, run)
    path = root / "review.json"
    if action == "build":
        path.write_text(json.dumps(receipt, indent=2) + "\n")
    else:
        require(action == "verify" and receipt == json.loads(path.read_text()))
    print("Verified synthetic worker review only. Private use and deployment disabled.")
