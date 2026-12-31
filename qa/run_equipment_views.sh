#!/usr/bin/env bash
set -eu
root=$(mktemp -d)
export REFERENCE_FIXTURE=1 TEMP_DB="$root/review.db" DEMO_MACHINE_PREFIX=LINE APP_MODE=synthetic AUTH_MODE=demo DEMO_HISTORY_ENABLED=0 DEMO_WRITE_ENABLED=1 DATABASE_URL="sqlite:///$root/interactive.db"
if [[ "${LOCAL_VIEW_REVIEW:-}" != 1 ]];then export EQUIPMENT_REVIEW_ZIP="$root/views.zip"; python -m qa.equipment_fixture "$EQUIPMENT_REVIEW_ZIP";fi
python -m alembic upgrade head
python -m backend.seed
PYTHONPATH=qa:tests:. python -m uvicorn reference_fixture:gateway --host 127.0.0.1 --port 8000 >"$root/site.log" 2>&1 &
pid=$!
trap 'kill "$pid" || true;wait "$pid" || true; rm -rf -- "$root"' EXIT
for i in {1..50};do if curl -sf http://127.0.0.1:8000/api/v1/health; then break;fi;sleep 1; done
cd frontend
npx --no-install playwright test --config playwright.views.config.ts
