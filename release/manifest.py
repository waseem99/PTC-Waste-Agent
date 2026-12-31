"""Generate checksum inventory for a CI-produced synthetic candidate."""
import hashlib
import json
import re
import sys
from pathlib import Path

def main():
    root=Path(sys.argv[1]).resolve()
    sha=sys.argv[2]
    image=sys.argv[3]
    if not re.fullmatch(r"[0-9a-f]{40}",sha) or not re.fullmatch(r"sha256:[0-9a-f]{64}",image):
        raise ValueError("Invalid release identifiers")
    files={}
    for p in sorted(root.rglob("*")):
        if p.is_symlink():
            raise ValueError("Symlink in bundle")
        if p.is_file() and p.name!="manifest.json":
            with p.open("rb") as f:
                files[p.relative_to(root).as_posix()]=hashlib.file_digest(f,"sha256").hexdigest()
    required={"application-image.tar.gz","api-os-names.txt","requirements.lock","requirements-sql.lock","package-lock.json","source.tar.gz","rollback.json","arm.json","functions.zip"}
    if not required<=files.keys():
        raise ValueError("Incomplete bundle")
    manifest={"version":"0.1.0-rc."+sha[:12],"commit":sha,"image_id":image,"schema":"0008","mode":"synthetic_only","production_authorized":False,"files":files}
    (root/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")

if __name__=="__main__":
    main()
