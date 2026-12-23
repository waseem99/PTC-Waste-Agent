#!/bin/bash
# Review-only package: no Azure login, no deployment, no live settings.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${APP_MODE:-synthetic}" = synthetic
commit="$(git rev-parse HEAD)"
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
out="$PWD/private-dev-bundle"
test ! -e "$out"
mkdir "$out" "$root/context"
git archive HEAD | tar -x -C "$root/context"
python -m venv "$root/lock"
"$root/lock/bin/pip" install -r requirements.txt -r requirements-sql.txt
"$root/lock/bin/pip" check
"$root/lock/bin/pip" freeze > "$out/requirements-sql.lock"
cp "$out/requirements-sql.lock" "$root/context/requirements-sql.lock"
(cd "$root/context/frontend"; npm install --package-lock-only --ignore-scripts --no-audit --no-fund; npm audit --package-lock-only --audit-level=high --json > "$out/node-audit.json")
cp "$root/context/frontend/package-lock.json" "$out/package-lock.json"
python -m venv "$root/audit"
"$root/audit/bin/pip" install pip-audit==2.9.0
"$root/audit/bin/pip-audit" -r "$out/requirements-sql.lock" --no-deps --disable-pip --format json --output "$out/python-audit.json"
node=node:22-bookworm-slim
api=mcr.microsoft.com/azurelinux/base/python:3.12
fn=mcr.microsoft.com/azure-functions/python:4-python3.12
for image in "$node" "$api" "$fn"; do docker pull "$image"; done
node_base="$(docker image inspect "$node" --format '{{index .RepoDigests 0}}')"
api_base="$(docker image inspect "$api" --format '{{index .RepoDigests 0}}')"
fn_base="$(docker image inspect "$fn" --format '{{index .RepoDigests 0}}')"
printf '%s\n%s\n%s\n' "$node_base" "$api_base" "$fn_base" > "$out/base-images.txt"
sed -e "s|FROM node:22-bookworm-slim|FROM $node_base|" \
    -e "s|FROM mcr.microsoft.com/azurelinux/base/python:3.12|FROM $api_base|" \
    -e 's|COPY frontend/package.json ./|COPY frontend/package.json frontend/package-lock.json ./|' \
    -e 's|npm install --no-audit --no-fund|npm ci --no-audit --no-fund|' \
    -e 's|COPY requirements.txt requirements-sql.txt ./|COPY requirements-sql.lock ./|' \
    -e 's|pip install --no-cache-dir -r requirements.txt -r requirements-sql.txt|pip install --no-cache-dir -r requirements-sql.lock|' \
    Dockerfile.private-dev > "$root/context/Dockerfile.api.locked"
sed "s|ARG FUNCTIONS_BASE=mcr.microsoft.com/azure-functions/python:4-python3.12|ARG FUNCTIONS_BASE=$fn_base|" Dockerfile.functions-private-dev > "$root/context/Dockerfile.functions.locked"
cp "$root/context/Dockerfile.api.locked" "$root/context/Dockerfile.functions.locked" "$out/"
api_image="waste-private-api:rc-${commit:0:12}"
fn_image="waste-private-functions:rc-${commit:0:12}"
docker build -f "$root/context/Dockerfile.api.locked" -t "$api_image" "$root/context"
docker build -f "$root/context/Dockerfile.functions.locked" -t "$fn_image" "$root/context"
# Run only isolated inspection: never start an Azure host or connect to external services.
docker run --rm --network none --entrypoint sh "$api_image" -c '. /etc/os-release; test "$ID" = azurelinux && test "$VERSION_ID" = 3.0'
docker run --rm --network none --entrypoint python "$api_image" -c 'import os,pyodbc,sys; assert os.getuid()==10001; assert sys.version_info[:2]==(3,12); assert "ODBC Driver 18 for SQL Server" in pyodbc.drivers(); assert not os.path.exists("/app/fixtures"); assert os.environ["APP_MODE"]=="disabled"'
docker run --rm --network none --entrypoint python "$api_image" -m pip check
docker run --rm --network none --entrypoint python "$api_image" -m pip freeze | sort > "$root/api.lock"
sort "$out/requirements-sql.lock" > "$root/expected.lock"
diff -u "$root/expected.lock" "$root/api.lock"
if docker run --rm --network none "$api_image"; then echo "Unexpected activation"; exit 1; fi
docker run --rm --network none --entrypoint python "$fn_image" -c 'import os,pyodbc,function_app; assert "ODBC Driver 18 for SQL Server" in pyodbc.drivers(); assert not os.path.exists("fixtures"); assert os.environ["APP_MODE"]=="disabled"; assert os.environ["AzureWebJobs.poll.Disabled"]=="true"; assert function_app.run_poll()["status"]=="disabled"; assert len(function_app.app.get_functions())==2'
# Challenge the packaged guard without any network, identity or real configuration.
for mode in private-dev mock; do
  docker run --rm --network none --entrypoint python -e APP_MODE=private-dev -e CONNECTOR_MODE="$mode" -e AzureWebJobs.poll.Disabled=false "$fn_image" -c '
import function_app as app
if (app.CUSTOM_REVIEW_ONLY is not True or app.run_poll() != {"status":"disabled","mode":"not_live"}
    or app.foundation_health(None).status_code != 503 or app.poll(None) is not None):
    raise SystemExit("Custom image activation guard failed")'
done
docker run --rm --network none --entrypoint python "$fn_image" -m pip list --path /home/site/wwwroot/.python_packages/lib/site-packages --format freeze | tr '[:upper:]' '[:lower:]' | sort > "$root/fn.lock"
tr '[:upper:]' '[:lower:]' < "$out/requirements-sql.lock" | sort > "$root/expected-fn.lock"
diff -u "$root/expected-fn.lock" "$root/fn.lock"
api_id="$(docker image inspect "$api_image" --format '{{.Id}}')"
fn_id="$(docker image inspect "$fn_image" --format '{{.Id}}')"
bash qa/rehearse_private_odbc.sh "$api_id" "$fn_id" > "$out/odbc-connection-smoke.json"
docker run --rm --network none --entrypoint rpm "$api_image" -qa > "$out/api-os.txt"
docker run --rm --network none --entrypoint rpm "$api_image" -qa --qf '%{NAME}\n' | sort -u > "$out/api-os-names.txt"
docker run --rm --network none --entrypoint dpkg-query "$fn_image" -W -f='${Package}\t${Version}\t${db:Status-Status}\n' | awk -F '\t' '$3=="installed"{print $1 "\t" $2}' > "$out/functions-os.txt"
docker save "$api_image" | gzip -n > "$out/api-image.tar.gz"
docker save "$fn_image" | gzip -n > "$out/functions-image.tar.gz"
git archive --format=tar HEAD | gzip -n > "$out/source.tar.gz"
az bicep build --file infra/main.bicep --outfile "$out/arm.json"
az bicep build --file infra/private-network.bicep --outfile "$out/network.json"
az bicep build --file infra/monitor.bicep --outfile "$out/monitor.json"
"$root/lock/bin/python" -m backend.microsoft.preflight validate --config infra/private-dev.example.json
PATH="$root/lock/bin:$PATH" sh infra/migration-plan.sh "$out/migrations"
printf '%s\n' '{"api_odbc":true,"api_disabled_startup":true,"functions_odbc":true,"functions_binding_index":true,"poll_disabled":true,"custom_activation_blocked":true,"locks_verified":true,"live_host_validated":false,"production_authorized":false}' > "$out/smoke.json"
python -m release.private_bundle build "$out" "$commit" "$api_id" "$fn_id"
python -m release.private_bundle verify "$out"
