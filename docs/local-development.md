# Local synthetic development

Start in a clean checkout with Python 3.12, Node 22 and Bash. Leave cloud credentials, private files,
database overrides and deployment settings unset. Run from the repository root.

## Build and start the operator profile

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
(cd frontend && npm ci --no-audit --no-fund && npm run build)
(
  set -eu
  tmp=$(mktemp -d)
  trap 'rm -rf -- "$tmp"' EXIT
  export APP_MODE=synthetic AUTH_MODE=demo DEMO_MACHINE_PREFIX=LINE
  export DEMO_WRITE_ENABLED=1 DEMO_HISTORY_ENABLED=0 DATABASE_URL="sqlite:///$tmp/local.db"
  python -m alembic upgrade head
  python -m backend.seed
  python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
)
```

Open [Home](http://127.0.0.1:8000/#/studio). This command uses a temporary database. Stopping it removes only that sample.
A configured machine prefix selects the focused Home at the root. Without a prefix the default profile opens the dashboard.
The optional library and illustration fixtures are provided separately by the browser tests. For UI edits, run
`npm run dev` inside frontend with the local API running. The Compose profile uses a named demo volume and history.

## Check the build

Stop the server first. Run these commands in the activated environment with loopback ports 8000 and 8001 free.
Run fixture scripts one at a time. For a Linux environment missing browser dependencies use the Playwright prerequisites for that environment.

```sh
ruff check backend functions tests release worker
mypy --ignore-missing-imports backend/db.py backend/main.py worker
python -m pytest -q tests
python -m pytest -q qa/test_deployment_rehearsal.py
(cd frontend && npx playwright install chromium)
bash qa/run_equipment_views.sh
bash qa/run_reference.sh
bash qa/run_intake.sh
python -m qa.intake_drill
bash qa/run_native_browser.sh
PARTIAL_SCOPE_FIXTURE=1 bash qa/run_native_browser.sh
bash qa/run_fleet_acceptance.sh
```

The native script includes the signed-in operator check. The full fleet script runs read-only, interactive
and history profiles. CI uses `--fleet-only` for the first two and runs the history suite in the Docker browser job.
The SQL integration tests require the dedicated disposable SQL Server CI job. Never point them at a shared database.

Use [the report checklist](handover/report-setup.md) for onsite prerequisites. Test the [sealed worker](release/worker-review.md)
separately. Keep the [managed Functions review](release/managed-review-handoff.md) isolated from the demo.
The frontend lock is versioned. Change it only with a reviewed dependency update. Image builds resolve Python locks separately.
