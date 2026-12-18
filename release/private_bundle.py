"""Commit-bound private-dev review artifact, not deployment authorization."""
import hashlib
import json
import re
import sys
from pathlib import Path

REQUIRED={"api-image.tar.gz","functions-image.tar.gz","requirements-sql.lock","package-lock.json","base-images.txt",
          "Dockerfile.api.locked","Dockerfile.functions.locked","api-os.txt","api-os-names.txt","functions-os.txt","arm.json","network.json","monitor.json",
          "migrations/initial.sql","migrations/upgrade-0006-0008.sql","migrations/upgrade-0007-0008.sql","source.tar.gz","smoke.json","odbc-connection-smoke.json","python-audit.json","node-audit.json"}

def inventory(root):
    root=Path(root).resolve()
    result={}
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError("unsafe_bundle_path")
        if path.is_file() and path!=root/"manifest.json":
            with path.open("rb") as handle:
                result[path.relative_to(root).as_posix()]=hashlib.file_digest(handle,"sha256").hexdigest()
    if not REQUIRED<=result.keys():
        raise ValueError("incomplete_private_bundle")
    return result

def identifiers(manifest):
    if manifest.get("mode")!="private_dev_review_only" or manifest.get("production_authorized") is not False or manifest.get("deployment_authorized") is not False:
        raise ValueError("invalid_bundle_mode")
    if not re.fullmatch(r"[0-9a-f]{40}",manifest.get("commit","")):
        raise ValueError("invalid_commit")
    if set(manifest.get("images",{}))!={"api","functions"} or not all(re.fullmatch(r"sha256:[0-9a-f]{64}",v) for v in manifest["images"].values()):
        raise ValueError("invalid_image_ids")
    if manifest.get("schema")!="0008":
        raise ValueError("invalid_schema")

def build(root,commit,api,functions):
    root=Path(root).resolve()
    data={"mode":"private_dev_review_only","production_authorized":False,"deployment_authorized":False,
          "commit":commit,"schema":"0008","images":{"api":api,"functions":functions},"files":inventory(root)}
    identifiers(data)
    with (root/"manifest.json").open("x") as out:
        json.dump(data,out,indent=2)
    return data

def verify(root):
    root=Path(root).resolve()
    if (root/"manifest.json").is_symlink():
        raise ValueError("unsafe_bundle_path")
    data=json.loads((root/"manifest.json").read_text())
    identifiers(data)
    if inventory(root)!=data["files"]:
        raise ValueError("bundle_inventory_or_checksum_mismatch")
    return data

if __name__=="__main__":
    if sys.argv[1]=="build":
        result=build(*sys.argv[2:])
    elif sys.argv[1]=="verify":
        result=verify(sys.argv[2])
    else:
        raise SystemExit("Unknown operation")
    print(json.dumps({"status":"verified" if sys.argv[1]=="verify" else "built","commit":result["commit"],"mode":result["mode"]}))
