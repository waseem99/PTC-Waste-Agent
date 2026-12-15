#!/usr/bin/env bash
# Local-only Azure Functions host smoke. No real Azure account, token or tenant config.
set -euo pipefail
image="${1:?verified local Functions image ID required}"
report="${2:?output report path required}"
test ! -e "$report"
[[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]]
test "$(docker image inspect "$image" --format '{{.Id}}')" = "$image"
suffix="$(openssl rand -hex 5)"
network="rehearsal-$suffix"
storage="azurite-$suffix"
host="functions-$suffix"
key="$(openssl rand -base64 64 | tr -d '\n')"
master="$(openssl rand -hex 32)"
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  echo "::add-mask::$key"
  echo "::add-mask::$master"
fi
root="$(mktemp -d)"
cleanup() {
  docker rm -f "$host" "$storage" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  rm -rf "$root"
}
trap cleanup EXIT
mkdir "$root/secrets"
chmod 700 "$root" "$root/secrets"
# Explicit local-only host key, never passed to Azure.
printf '{"masterKey":{"name":"master","value":"%s","encrypted":false},"functionKeys":[],"systemKeys":[]}' "$master" > "$root/secrets/host.json"
chmod 600 "$root/secrets/host.json"
docker network create "$network" >/dev/null
docker run -d --name "$storage" --network "$network" \
  -e "AZURITE_ACCOUNTS=rehearsal:$key" \
  mcr.microsoft.com/azure-storage/azurite:3.33.0 azurite \
  --blobHost 0.0.0.0 --queueHost 0.0.0.0 --tableHost 0.0.0.0 --skipApiVersionCheck >/dev/null
connection="DefaultEndpointsProtocol=http;AccountName=rehearsal;AccountKey=$key;BlobEndpoint=http://$storage:10000/rehearsal;QueueEndpoint=http://$storage:10001/rehearsal;TableEndpoint=http://$storage:10002/rehearsal;"
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then echo "::add-mask::$connection"; fi
boot() {
  docker run -d --name "$host" --network "$network" -p 127.0.0.1::80 \
    -e "AzureWebJobsStorage=$connection" -e AzureWebJobsSecretStorageType=files \
    -e AzureWebJobsSecretStoragePath=/azure-functions-host/Secrets \
    -v "$root/secrets:/azure-functions-host/Secrets" \
    -e APP_MODE=disabled -e CONNECTOR_MODE=disabled -e AzureWebJobs.poll.Disabled=true \
    "$image" >/dev/null
  local port code
  port="$(docker port "$host" 80/tcp | head -1)"
  for _ in $(seq 1 90); do
    code="$(curl -sS --max-time 3 -o "$root/health.json" -w '%{http_code}' \
      -H "x-functions-key: $master" "http://$port/api/foundation-health" 2>/dev/null || true)"
    if [[ "$code" == 503 ]] && python -c 'import json,sys; assert json.load(open(sys.argv[1]))=={"status":"disabled","mode":"not_live"}' "$root/health.json" 2>/dev/null; then
      # Verify function authorization still denies unauthenticated invocation.
      code="$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "http://$port/api/foundation-health")"
      [[ "$code" == 401 || "$code" == 403 ]]
      return 0
    fi
    sleep 2
  done
  echo "Disabled host readiness did not pass; inspect redacted local host diagnostics privately."
  return 1
}
boot
docker rm -f "$host" >/dev/null
boot
printf '%s\n' '{"mode":"local_azurite_disabled_host","first_boot":true,"restart":true,"authorized_health_disabled":true,"anonymous_denied":true,"production_authorized":false,"live_azure_validated":false}' > "$report"
