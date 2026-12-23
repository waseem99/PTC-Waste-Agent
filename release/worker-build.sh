#!/usr/bin/env bash
# Build and exercise the exact candidate locally. No pushes, cloud credentials or start actions.
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
out="$PWD/worker-review"
mkdir "$out" "$root/context"
git archive HEAD backend worker infra/api-bootstrap.txt Dockerfile.worker alembic.ini | tar -x -C "$root/context"
base=mcr.microsoft.com/azurelinux/base/python:3.12
docker pull "$base"
pin=$(docker inspect --format '{{index .RepoDigests 0}}' "$base")
printf '%s\n' "$pin" > "$out/base.txt"
docker build --build-arg "WORKER_BASE=$pin" -t report-worker:review -f "$root/context/Dockerfile.worker" "$root/context"
image=$(docker inspect --format '{{.Id}}' report-worker:review)
printf '%s\n' "$image" > "$out/image.txt"
common=(--rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp:rw,nosuid,nodev,size=128m --memory 2g --cpus 1)
docker run "${common[@]}" --entrypoint python "$image" -c '
import importlib.util, os, pyodbc, sys
from worker.private import run
assert os.getuid()==10001 and sys.version_info[:2]==(3,12)
assert "ODBC Driver 18 for SQL Server" in pyodbc.drivers()
assert not importlib.util.find_spec("azure.functions")
assert os.path.isfile("/app/worker/REVIEW_ONLY")
assert os.environ["APP_MODE"]=="disabled"'
docker run "${common[@]}" --entrypoint rpm "$image" -qa --qf '%{NAME}\n' | sort -u > "$out/rpm.txt"
docker run "${common[@]}" --entrypoint python "$image" -m pip list --format json > "$out/installed.json"
docker run "${common[@]}" --entrypoint python "$image" -m pip check
if docker run "${common[@]}" "$image" > "$out/disabled.json"; then exit 1; fi
if docker run "${common[@]}" -e APP_MODE=private-dev -e CONNECTOR_MODE=private-dev -e WORKER_FEED=quality -e WORKER_MAPPING=canonical-v1 "$image" --feed quality --mode private-dev > "$out/blocked.json"; then exit 1; fi
for feed in waste quality; do
  for mode in validate synthetic; do
    docker run "${common[@]}" -e APP_MODE=synthetic "$image" --feed "$feed" --mode "$mode" > "$out/$feed-$mode.json"
  done
done
bash qa/rehearse_private_odbc.sh --worker "$image" > "$out/odbc.json"
docker save "$image" | gzip -n > "$out/worker.tar.gz"
cp worker/requirements.lock "$out/"
for template in main private-network jobs jobs-monitor; do
  az bicep build --file "infra/$template.bicep" --outfile "$out/$template.json"
done
