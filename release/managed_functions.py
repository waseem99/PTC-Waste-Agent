"""Immutable disabled code-only Azure Functions review package; never authorizes deployment."""
import argparse
import hashlib
import importlib.metadata
import json
import re
import zipfile
from collections import Counter
from pathlib import Path, PurePosixPath

from release.managed_fixture import validate_receipt

ROOT_FILES = {"function_app.py", "host.json", "alembic.ini", "requirements.txt", "managed-review.json"}
VENDOR = ".python_packages/lib/site-packages/"
MAX_BYTES = 256 * 1024 * 1024


def digest(data):
    return hashlib.sha256(data).hexdigest()


def normalize(name):
    return re.sub(r"[-_.]+", "-", name).lower()


def parse_lock(raw):
    result = {}
    for line in raw.splitlines():
        if not line.strip():
            continue
        match = re.fullmatch(r"([a-zA-Z0-9_.-]+)==([a-zA-Z0-9_.+!-]+)", line.strip())
        if not match or normalize(match[1]) in result:
            raise ValueError("Invalid exact Python lock")
        result[normalize(match[1])] = match[2]
    if not {"azure-functions", "pyodbc"} <= result.keys():
        raise ValueError("Incomplete Python lock")
    return result


def allowed(name):
    path = PurePosixPath(name)
    if path.is_absolute() or "\\" in name or str(path) != name or ".." in path.parts or "__pycache__" in path.parts:
        return False
    return name in ROOT_FILES or (name.startswith("backend/") and (name.endswith(".py") or name=="backend/migrations/script.py.mako")) or name.startswith(VENDOR)


def files(root, *, marker_required=True):
    result = {}
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError("Unsafe package path")
        if path.is_file():
            name = path.relative_to(root).as_posix()
            if not allowed(name):
                raise ValueError("Unexpected package path: " + name)
            result[name] = digest(path.read_bytes())
    required = ROOT_FILES if marker_required else ROOT_FILES - {"managed-review.json"}
    if not required <= result.keys() or not any(name.startswith("backend/") for name in result):
        raise ValueError("Incomplete managed package inventory")
    return result


def installed(root):
    result = {}
    for d in importlib.metadata.distributions(path=[str(root / VENDOR)]):
        name = normalize(d.metadata["Name"])
        if name in result:
            raise ValueError("Duplicate package in Python lock")
        result[name] = d.version
    return result


def marker(commit, lock, inventory):
    return {"mode":"managed_code_review_only","commit":commit,"lock":lock,"files":inventory,
            "deployment_authorized":False,"production_authorized":False,"managed_host_security_verified":False}


def build(root, output, commit):
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Invalid commit")
    if output.exists() or (root / "managed-review.json").exists():
        raise ValueError("Refuse to overwrite review package")
    inventory = files(root, marker_required=False)
    lock = parse_lock((root / "requirements.txt").read_text())
    if installed(root) != lock:
        raise ValueError("Installed package lock mismatch")
    data = marker(commit, lock, inventory)
    (root / "managed-review.json").write_text(json.dumps(data,sort_keys=True,indent=2)+"\n")
    with zipfile.ZipFile(output, "x", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for name in sorted(files(root)):
            entry = zipfile.ZipInfo(name, (2020,1,1,0,0,0))
            entry.compress_type=zipfile.ZIP_DEFLATED
            entry.external_attr=0o100644<<16
            z.writestr(entry,(root/name).read_bytes())
    return verify(output, root, commit)


def verify(path, stage, commit):
    if not re.fullmatch(r"[0-9a-f]{40}",commit):
        raise ValueError("Invalid commit")
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        if len(names)!=len(set(names)):
            raise ValueError("Duplicate or duplicate-case package path".lower())
        if len({name.casefold() for name in names})!=len(names):
            raise ValueError("duplicate-case package path")
        if (not ROOT_FILES <= set(names) or not all(allowed(n) for n in names)
                or sum(i.file_size for i in z.infolist())>MAX_BYTES
                or any(i.is_dir() or (i.external_attr>>16)&0o170000!=0o100000 for i in z.infolist())):
            raise ValueError("Unsafe managed package inventory")
        data=json.loads(z.read("managed-review.json"))
        lock=parse_lock(z.read("requirements.txt").decode())
        actual={name:digest(z.read(name)) for name in names if name!="managed-review.json"}
        if data!=marker(commit,lock,actual):
            raise ValueError("Managed package inventory or commit mismatch")
        if stage is not None:
            if files(stage)!={name:digest(z.read(name)) for name in names}:
                raise ValueError("Stage and ZIP inventory mismatch")
            if installed(stage)!=lock:
                raise ValueError("Stage Python lock mismatch")
    return {"commit":commit,"package_sha256":digest(path.read_bytes()),"files":len(names),
            "lock":lock,"deployment_authorized":False,"production_authorized":False,
            "managed_host_security_verified":False}


def evaluate(lock, sbom, scan):
    if sbom.get("bomFormat")!="CycloneDX" or not isinstance(sbom.get("components"),list):
        raise ValueError("Invalid package SBOM")
    observed=set()
    for part in sbom["components"]:
        if str(part.get("purl","")).startswith("pkg:pypi/"):
            observed.add((normalize(part["name"]),part["version"]))
    if not set(lock.items())<=observed:
        raise ValueError("Incomplete Python SBOM coverage")
    descriptor=scan.get("descriptor",{})
    db=descriptor.get("db",{})
    if (scan.get("source",{}).get("type") not in {"directory","dir"} or not descriptor.get("version")
            or db.get("status",{}).get("valid") is not True or not isinstance(scan.get("matches"),list)
            or scan.get("ignoredMatches")):
        raise ValueError("Invalid or suppressed package scan")
    target=scan["source"].get("target")
    if "managed-stage" not in json.dumps(target):
        raise ValueError("Package scan source mismatch")
    counts=Counter()
    for item in scan["matches"]:
        sev=item["vulnerability"]["severity"].lower()
        if sev not in {"critical","high","medium","low","negligible","unknown"}:
            raise ValueError("Invalid scan severity")
        counts[sev]+=1
    return {"package_policy_passed":not any(counts[s] for s in ("critical","high","unknown")),
            "dependency_coverage":len(lock),"severity_matches":dict(sorted(counts.items())),
            "managed_host_security_verified":False,"deployment_authorized":False,"production_authorized":False}


def review_evidence(result, root, lock_digest):
    """Recompute the package evidence from its immutable inventory."""
    paths=[root/"sbom.cdx.json",root/"findings.json",root/"python-audit.json",root/"wheels.json",root/"package-smoke.json",root/"verified-fixture-image.json"]
    sbom, scan, audit, wheels, smoke, fixture=(json.loads(path.read_text()) for path in paths)
    validate_receipt(fixture,result["commit"],lock_digest)
    if (not isinstance(audit,dict) or not isinstance(audit.get("dependencies"),list)
            or {normalize(d["name"]):d["version"] for d in audit["dependencies"]}!=result["lock"]
            or len(audit["dependencies"]) != len(result["lock"])
            or any(d.get("skip_reason") or d.get("vulns") != [] for d in audit["dependencies"])):
        raise ValueError("Python audit failed or incomplete")
    if not wheels or not all(re.fullmatch(r"[0-9a-f]{64}",v) for v in wheels.values()):
        raise ValueError("Wheel checksum inventory missing")
    if (smoke.get("mode")!="local_azurelinux_python_and_disposable_sql_fixture"
            or smoke.get("managed_host_validated") is not False or smoke.get("production_authorized") is not False):
        raise ValueError("Smoke is not isolated review evidence")
    if not all(smoke.get(k) is True for k in ("bindings_indexed","polling_blocked","disabled_health","exact_dependencies","driver18_discovered","sql_odbc_smoke")):
        raise ValueError("Package smoke incomplete")
    result.update(evaluate(result["lock"],sbom,scan))
    result.update(fixture_commit=fixture["fixture_commit"],fixture_image_id=fixture["fixture_image_id"],
                  custom_functions_image_cleared=False,managed_host_security_verified=False)
    result["evidence_sha256"]={path.name:digest(path.read_bytes()) for path in paths}
    return result


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("operation",choices=["build","verify","gate"])
    p.add_argument("stage",type=Path)
    p.add_argument("package",type=Path)
    p.add_argument("commit")
    p.add_argument("--evidence",type=Path)
    args=p.parse_args()
    if args.operation=="build":
        result=build(args.stage,args.package,args.commit)
    else:
        result=verify(args.package,args.stage,args.commit)
    if args.operation=="gate":
        result=review_evidence(result,args.evidence,digest((args.stage/"requirements.txt").read_bytes()))
    print(json.dumps(result,indent=2))
    if args.operation=="gate" and not result["package_policy_passed"]:
        raise SystemExit("Managed package security gate failed")


if __name__=="__main__":
    main()
