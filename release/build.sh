#!/bin/bash
# CI-only packaging: all dependencies resolved once and immutable image preserved.
set -euo pipefail
test "${APP_MODE:-synthetic}" = synthetic
test "${GITHUB_ACTIONS:-}" = true
commit="$(git rev-parse HEAD)"
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
out="$PWD/release-bundle"
test ! -e "$out"
mkdir "$out"
python -m venv "$root/runtime"
"$root/runtime/bin/pip" install -r requirements.txt
"$root/runtime/bin/pip" check
"$root/runtime/bin/pip" freeze > "$out/requirements.lock"
python -m venv "$root/sql"
"$root/sql/bin/pip" install -r requirements-sql.txt -c "$out/requirements.lock" -r "$out/requirements.lock"
"$root/sql/bin/pip" check
"$root/sql/bin/pip" freeze > "$out/requirements-sql.lock"
# Generate npm integrity lock and use npm ci for the image.
(cd frontend; npm install --package-lock-only --ignore-scripts --no-audit --no-fund)
cp frontend/package-lock.json "$out/package-lock.json"
(cd frontend; npm audit --package-lock-only --audit-level=high --json > "$out/node-audit.json")
python -m venv "$root/audit"
"$root/audit/bin/pip" install pip-audit==2.9.0
"$root/audit/bin/pip-audit" -r "$out/requirements-sql.lock" --no-deps --disable-pip --format json --output "$out/python-audit.json"
# Lock input versions for repeatable package resolution. Base image digest identity recorded.
docker pull node:22-bookworm-slim
docker pull python:3.12-slim
node_base="$(docker image inspect node:22-bookworm-slim --format '{{index .RepoDigests 0}}')"
python_base="$(docker image inspect python:3.12-slim --format '{{index .RepoDigests 0}}')"
printf '%s\n%s\n' "$node_base" "$python_base" > "$out/base-images.txt"
# Use a separate build context; the release bundle never enters a Docker layer.
mkdir "$root/context"
git archive HEAD | tar -x -C "$root/context"
cp "$out/package-lock.json" "$root/context/frontend/package-lock.json"
cp "$out/requirements.lock" "$root/context/requirements.lock"
sed -e "s|FROM node:22-bookworm-slim|FROM $node_base|" \
    -e "s|FROM python:3.12-slim|FROM $python_base|" \
    -e 's|COPY frontend/package.json ./|COPY frontend/package.json frontend/package-lock.json ./|' \
    -e 's|npm install --no-audit --no-fund|npm ci --no-audit --no-fund|' \
    -e 's|COPY requirements.txt .|COPY requirements.lock .|' \
    -e 's|pip install --no-cache-dir -r requirements.txt|pip install --no-cache-dir -r requirements.lock|' \
    Dockerfile > "$root/context/Dockerfile.locked"
cp "$root/context/Dockerfile.locked" "$out/Dockerfile.locked"
image="waste-release:rc-${commit:0:12}"
docker build -f "$root/context/Dockerfile.locked" -t "$image" "$root/context"
id="$(docker image inspect "$image" --format '{{.Id}}')"
docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges --entrypoint python "$image" -c 'import os; assert os.getuid()==10001; assert not os.access("/app/backend", os.W_OK); assert os.access("/data", os.W_OK)'
docker run --rm --entrypoint python "$image" -m pip check
docker run --rm --entrypoint python "$image" -m pip freeze | sort > "$root/image.lock"
sort "$out/requirements.lock" > "$root/expected.lock"
diff -u "$root/expected.lock" "$root/image.lock"
docker save "$image" | gzip -n > "$out/application-image.tar.gz"
# Capture source and contracts as reviewed; locks are separate immutable artifact contents.
git archive --format=tar HEAD | gzip -n > "$out/source.tar.gz"
az bicep build --file infra/main.bicep --outfile "$out/arm.json"
sh infra/package-functions.sh "$root/functions-bundle"
cp "$out/requirements.lock" "$root/functions-bundle/requirements.txt"
(cd "$root/functions-bundle"; zip -q -r "$out/functions.zip" .)
"$root/runtime/bin/python" -m release.rehearse > "$out/rollback.json"
# Smoke the exact release image, loopback only. No tenant access.
docker run -d --name release-candidate --cap-drop ALL --security-opt no-new-privileges -p 127.0.0.1:8000:8000 "$image"
trap 'docker rm -f release-candidate >/dev/null 2>&1 || true; rm -rf "$root"' EXIT
curl --fail --retry 20 --retry-all-errors --retry-delay 2 http://127.0.0.1:8000/api/v1/health > "$out/health.json"
curl --fail http://127.0.0.1:8000/api/v1/demo-summary > "$out/demo-summary.json"
curl --fail "http://127.0.0.1:8000/api/v1/kpis?equipment_id=DEMO-01&start=2020-01-01T00:00:00Z&end=2020-01-01T16:00:00Z" > "$out/kpi.json"
"$root/runtime/bin/python" -c 'import json; from pathlib import Path; r=json.loads(Path("release-bundle/kpi.json").read_text()); assert float(r["waste_percent"])==4.666667'
python -m release.manifest "$out" "$commit" "$id"
python -m release.verify "$out"
