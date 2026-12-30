"""Exercise actual download handling with an intercepted test portal and mock Graph."""

from pathlib import Path
from tempfile import TemporaryDirectory
from contextlib import closing
import base64
import hashlib
import json
import sqlite3
import subprocess
from backend.intake.fixtures import export, jobs, source
from backend.intake.ledger import ingest, init, mapping, require
from backend.intake.replay import report


def main():
    plan = jobs()
    with TemporaryDirectory() as folder:
        root = Path(folder)
        manifest = []
        for j in plan:
            data = export(j)
            manifest.append(
                {
                    "id": j.key,
                    "feed": j.feed,
                    "from": j.start.isoformat(),
                    "to": j.end.isoformat(),
                    "digest": hashlib.sha256(data).hexdigest(),
                    "payload": base64.b64encode(data).decode(),
                }
            )
        profile = dict(
            mode="synthetic",
            controls={
                "feed": "Export",
                "from": "Start",
                "to": "End",
                "button": "Download",
            },
            jobs=manifest,
        )
        (root / "plan.json").write_text(json.dumps(profile))
        subprocess.run(
            ["node", "frontend/qa/export-driver.mjs", folder], check=True, timeout=120
        )
        require(not list(root.glob("*.part")), "partial_delivery")
        payloads = {j.key: (root / (j.key + ".xlsx")).read_bytes() for j in plan}
        require(
            all(
                hashlib.sha256(payloads[row["id"]]).hexdigest() == row["digest"]
                for row in manifest
            ),
            "transfer_mismatch",
        )
        path = root / "journal.db"
        for expected in ("accepted", "duplicate"):
            client, download = source(payloads)
            with client, closing(sqlite3.connect(path)) as db:
                init(db)
                for j in plan:
                    require(
                        ingest(db, j, download, mapping(), lambda _: None) == expected,
                        "bad_replay",
                    )
                outcome = report(db, plan)
                require(
                    not outcome["alerts"] and len(outcome["lines"]) == 4, "coverage"
                )
                require(
                    all(
                        x["decision"] == "Independent review required"
                        and x["forecast"]
                        and x["stops"]["overall"]["stops"] == 1
                        for x in outcome["lines"].values()
                    ),
                    "review",
                )
        print(
            json.dumps(
                dict(
                    accepted=len(plan),
                    duplicates=len(plan),
                    machines=len(outcome["lines"]),
                    events=len(outcome["audit"]),
                    live=False,
                )
            )
        )


if __name__ == "__main__":
    main()
