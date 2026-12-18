#!/usr/bin/env bash
# Isolated comparison; no cloud, registry push, tenant access or promotion.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${APP_MODE:-synthetic}" = synthetic
role="${1:?synthetic-api or private-api required}"
case "$role" in synthetic-api) target=synthetic; lock=requirements.lock;; private-api) target=private-api; lock=requirements-sql.lock;; *) exit 1;; esac
root="$(mktemp -d)"
out="$PWD/trial-evidence"
test ! -e "$out"
mkdir "$out" "$root/context"
trap 'docker rm -f azurelinux-trial-synthetic >/dev/null 2>&1 || true; rm -rf "$root"' EXIT
git archive HEAD | tar -x -C "$root/context"
python -m venv "$root/locks"
"$root/locks/bin/pip" install -r requirements.txt
"$root/locks/bin/pip" freeze > "$out/requirements.lock"
"$root/locks/bin/pip" install -r requirements-sql.txt -c "$out/requirements.lock"
"$root/locks/bin/pip" check
"$root/locks/bin/pip" freeze > "$out/requirements-sql.lock"
cp "$out"/requirements*.lock "$root/context/"
(cd "$root/context/frontend"; npm install --package-lock-only --ignore-scripts --no-audit --no-fund; npm audit --package-lock-only --audit-level=high --json > "$out/node-audit.json")
cp "$root/context/frontend/package-lock.json" "$out/package-lock.json"
python -m venv "$root/audit"
"$root/audit/bin/pip" install pip-audit==2.9.0
"$root/audit/bin/pip-audit" -r "$out/requirements-sql.lock" --no-deps --disable-pip --format json --output "$out/python-audit.json"
node=node:22-bookworm-slim
python_base=mcr.microsoft.com/azurelinux/base/python:3.12
for base in "$node" "$python_base"; do docker pull "$base"; done
node_digest="$(docker image inspect "$node" --format '{{index .RepoDigests 0}}')"
python_digest="$(docker image inspect "$python_base" --format '{{index .RepoDigests 0}}')"
printf '%s\n%s\n' "$node_digest" "$python_digest" > "$out/base-images.txt"
image="azurelinux-trial:local"
docker build --build-arg NODE_BASE="$node_digest" --build-arg PYTHON_BASE="$python_digest" --target "$target" -f "$root/context/qa/Dockerfile.azurelinux-trial" -t "$image" "$root/context"
id="$(docker image inspect "$image" --format '{{.Id}}')"
printf '%s\n' "$id" > "$out/image-id.txt"
git rev-parse HEAD > "$out/commit.txt"
docker run --rm --network none --entrypoint python "$id" -c 'import os,sys; assert os.getuid()==10001; assert sys.version_info[:2]==(3,12)'
docker run --rm --network none --entrypoint python "$id" -m pip check
docker run --rm --network none --entrypoint python "$id" -m pip freeze | sort -f > "$root/image.lock"
sort -f "$out/$lock" > "$root/expected.lock"
diff -u "$root/expected.lock" "$root/image.lock"
docker run --rm --network none --entrypoint rpm "$id" -qa > "$out/os-packages.txt"
if test "$role" = synthetic-api; then
  docker run --rm --network none --entrypoint python "$id" -c 'import os; assert os.environ["APP_MODE"]=="synthetic"; assert os.path.isdir("/app/fixtures")'
  docker run -d --name azurelinux-trial-synthetic -p 127.0.0.1:8000:8000 "$id"
  curl --fail --retry 20 --retry-all-errors --retry-delay 2 http://127.0.0.1:8000/api/v1/health > "$out/health.json"
  curl --fail http://127.0.0.1:8000/api/v1/demo-summary > "$out/demo-summary.json"
  curl --fail http://127.0.0.1:8000/ > "$out/index.html"
  curl --fail "http://127.0.0.1:8000/api/v1/kpis?equipment_id=DEMO-01&start=2020-01-01T00:00:00Z&end=2020-01-01T16:00:00Z" > "$out/kpi.json"
  python -c 'import json; assert float(json.load(open("trial-evidence/kpi.json"))["waste_percent"])==4.666667'
else
  docker run --rm --network none --entrypoint python "$id" -c 'import os,pyodbc; assert os.environ["APP_MODE"]=="disabled"; assert not os.path.exists("/app/fixtures"); assert "ODBC Driver 18 for SQL Server" in pyodbc.drivers()'
  if docker run --rm --network none "$id"; then echo "Unexpected activation"; exit 1; fi
  bash qa/rehearse_trial_odbc.sh "$id" > "$out/odbc-connection-smoke.json"
fi
printf '{"mode":"azurelinux_trial_only","role":"%s","image_id":"%s","local_smoke_passed":true,"production_authorized":false,"azure_validated":false}\n' "$role" "$id" > "$out/trial.json"
