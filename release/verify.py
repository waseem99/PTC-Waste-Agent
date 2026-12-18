"""Verify immutable release bundle content before local rehearsal."""
import hashlib
import json
import re
import sys
from pathlib import Path

def verify(root):
    root=Path(root).resolve()
    manifest=json.loads((root/"manifest.json").read_text())
    if manifest.get("mode")!="synthetic_only" or manifest.get("production_authorized") is not False:
        raise ValueError("Unapproved release mode")
    if not re.fullmatch(r"[0-9a-f]{40}",manifest.get("commit","")):
        raise ValueError("Invalid source commit")
    if any(p.is_symlink() for p in root.rglob("*")):
        raise ValueError("Unsafe release path")
    files=manifest["files"]
    required={"application-image.tar.gz","api-os-names.txt","requirements.lock","requirements-sql.lock","package-lock.json","source.tar.gz","rollback.json","arm.json","functions.zip","python-audit.json","node-audit.json"}
    if not required<=files.keys():
        raise ValueError("Incomplete bundle")
    actual={p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file() and p.name!="manifest.json"}
    if set(files)!=actual:
        raise ValueError("Release file inventory mismatch")
    for name,expected in files.items():
        path=root/name
        if path.is_symlink() or not path.resolve().is_relative_to(root) or not path.is_file():
            raise ValueError("Unsafe release path")
        with path.open("rb") as f:
            if hashlib.file_digest(f,"sha256").hexdigest()!=expected:
                raise ValueError("Checksum mismatch: "+name)
    return manifest

if __name__=="__main__":
    print(json.dumps(verify(sys.argv[1]),indent=2))
