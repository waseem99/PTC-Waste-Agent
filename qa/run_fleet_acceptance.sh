#!/usr/bin/env bash
# Disposable synthetic review only. No tenant, cloud, existing volume or public bind.
set -euo pipefail
cd "$(dirname "$0")/.."
export APP_MODE=synthetic AUTH_MODE=demo
unset DEMO_MACHINE_PREFIX VITE_AUTH_MODE
root=$(mktemp -d)
pid=""
stop_app(){
  if [ -n "$pid" ]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    pid=""
  fi
}
trap 'stop_app; rm -rf "$root"' EXIT
(cd frontend && npm run build)
profiles=(readonly interactive history)
# Foundation CI already tests history against the built application container.
case "${1:-}" in
  "") ;;
  --fleet-only) profiles=(readonly interactive) ;;
  *) echo "Usage: $0 [--fleet-only]" >&2; exit 2 ;;
esac
for profile in "${profiles[@]}"; do
  export DEMO_HISTORY_ENABLED=0 DEMO_WRITE_ENABLED=0 DATABASE_URL="sqlite:///$root/$profile.db"
  if [ "$profile" != readonly ]; then export DEMO_WRITE_ENABLED=1; fi
  if [ "$profile" = history ]; then export DEMO_HISTORY_ENABLED=1; fi
  python -m alembic upgrade head
  python -m backend.seed
  python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 >"$root/$profile.log" 2>&1 &
  pid=$!
  for i in $(seq 1 60); do
    kill -0 "$pid" 2>/dev/null || { cat "$root/$profile.log"; exit 1; }
    if grep -q 'Uvicorn running on http://127.0.0.1:8000' "$root/$profile.log"; then break; fi
    sleep 1
  done
  grep -q 'Uvicorn running on http://127.0.0.1:8000' "$root/$profile.log"
  if [ "$profile" = readonly ]; then python -m release.check_fleet; fi
  (
    cd frontend
    config=playwright.fleet.config.ts
    if [ "$profile" = history ]; then config=playwright.config.ts; fi
    npx --no-install playwright test --config "$config" --output="test-results/$profile"
  )
  stop_app
done
