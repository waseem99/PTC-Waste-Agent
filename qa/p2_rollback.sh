#!/usr/bin/env bash
set -euo pipefail
# Run only on an isolated ephemeral CI runner. No ports, PTC data, cloud credentials or network.
root="${1:?bundle root required}"
evidence="${2:?evidence directory required}"
volume="p2-recovery-${GITHUB_RUN_ID:-$$}"
container="${volume}-api"
cleanup() {
  docker rm -f "$container" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
}
trap cleanup EXIT
mkdir -p "$evidence"
python -m qa.p2_verify_images "$root" > "$evidence/verified-images.json"
prior=$(python -c 'import json,sys; print(json.load(open(sys.argv[1]))["prior"]["image_id"])' "$evidence/verified-images.json")
candidate=$(python -c 'import json,sys; print(json.load(open(sys.argv[1]))["candidate"]["image_id"])' "$evidence/verified-images.json")
for label in prior candidate; do docker load -i "$root/$label/bundle/application-image.tar.gz"; done
docker volume create "$volume" >/dev/null
start() {
  local image="$1" db="$2"
  test "$(docker image inspect "$image" --format '{{.Id}}')" = "$image"
  docker run -d --name "$container" --network none \
    --mount "type=volume,source=$volume,target=/data" \
    --mount "type=bind,source=$PWD/qa/p2_recovery.py,target=/tmp/p2_recovery.py,readonly" \
    -e APP_MODE=synthetic -e PYTHONPATH=/app -e "DATABASE_URL=sqlite:////data/$db.db" "$image" >/dev/null
  test "$(docker inspect "$container" --format '{{.Image}}')" = "$image"
  test "$(docker inspect "$container" --format '{{.HostConfig.NetworkMode}}')" = none
  for _ in $(seq 1 60); do
    if docker exec "$container" python -c 'import json,urllib.request; d=json.load(urllib.request.urlopen("http://127.0.0.1:8000/api/v1/health",timeout=2)); assert d=={"status":"ok","mode":"synthetic"}' 2>/dev/null; then
      return 0
    fi
    sleep 2
  done
  docker logs "$container"
  return 1
}
stage() {
  docker exec "$container" python /tmp/p2_recovery.py "$1" /data > "$evidence/$1.json"
  docker rm -f "$container" >/dev/null
}
start "$prior" baseline
stage prepare
start "$candidate" candidate
stage mutate
start "$prior" restored
stage verify
printf '%s\n' '{"status":"passed","prior_candidate_prior":true,"health_verified_each_stage":true,"network":"none","production_authorized":false}' > "$evidence/rollback.json"
