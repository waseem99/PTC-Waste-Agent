#!/bin/bash
# Synthetic data only; no tenant access. Every run uses fresh local DB and key.
set -euo pipefail
test "${APP_MODE:-synthetic}" = synthetic
test "${AUTH_MODE:-demo}" = demo
root="$(mktemp -d)"
chmod 700 "$root"
pid=""
cleanup(){ if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; rm -rf "$root"; }
trap cleanup EXIT
mkdir "$root/db"
(cd frontend && npx vite build --config vite.native-e2e.config.ts --outDir "$root/ui")
run_fixture() {
APP_MODE=synthetic NATIVE_BROWSER_FIXTURE=1 python -m qa.native_browser_fixture "$root/db" "$root/ui" > "$root/fixture.log" 2>&1 &
pid="$!"
for i in $(seq 1 60); do
  if [ -s "$root/db/fixture-token" ] && curl --fail --silent http://127.0.0.1:8001/api/v1/health >/dev/null; then break; fi
  if ! kill -0 "$pid" 2>/dev/null; then cat "$root/fixture.log"; exit 1; fi
  sleep 1
done
test -s "$root/db/fixture-token"
(cd frontend && NATIVE_E2E_TOKEN="$(cat "$root/db/fixture-token")" npx playwright test --config playwright.native.config.ts)
}

run_fixture
if [ "${PARTIAL_SCOPE_FIXTURE:-0}" = 0 ] && [ "${OPERATOR_BROWSER_FIXTURE:-0}" = 0 ]; then
  kill "$pid"
  wait "$pid" || true
  pid=""
  mv "$root/db" "$root/native"
  mkdir "$root/db"
  # Keep only the synthetic event trace in the browser evidence artifact.
  mkdir -p frontend/test-results
  python -m pytest -q -s tests/test_operator_acceptance.py::test_offline_case_cycle | tee "$root/trace.log"
  grep '^TRACE ' "$root/trace.log" | cut -c7- > frontend/test-results/operator-events.jsonl
  export OPERATOR_BROWSER_FIXTURE=1
  run_fixture
fi
