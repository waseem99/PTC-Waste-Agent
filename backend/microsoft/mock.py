"""Local-only fixture reader implementing the same sync contract as GraphReader."""
import json
from hashlib import sha256
from pathlib import Path
from backend.microsoft.graph import Source,GraphError

class FixtureReader:
    def __init__(self,directory,*,alias=None):
        self.root=Path(directory).resolve()
        manifest=json.loads((self.root/"manifest.json").read_text())
        self.source=Source(alias or "fixture","synthetic-fixture-drive"+(":"+alias if alias else ""),manifest["items"])
        self.revisions=manifest["revisions"]

    def delta(self,checkpoint=None):
        rows=[{"id":key,"eTag":self.revisions[key],"file":{}} for key in self.source.items]
        marker="fixture:"+sha256(json.dumps(self.revisions,sort_keys=True).encode()).hexdigest()
        return ([] if checkpoint==marker else rows),marker

    def download(self,row):
        spec=self.source.items[row["id"]]
        name=spec["file"]
        if Path(name).name!=name:
            raise GraphError("invalid_fixture_path")
        path=(self.root/name).resolve()
        if path.parent!=self.root or path.stat().st_size>5_000_000:
            raise GraphError("invalid_fixture_path")
        return sha256(row["eTag"].encode()).hexdigest(),path.read_bytes()
