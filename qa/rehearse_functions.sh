#!/usr/bin/env bash
# Local-only Azure Functions host smoke. No real Azure account, token or tenant config.
set -euo pipefail
image="${1:?verified local Functions image ID required}"
[[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]]
test "$(docker image inspect "$image" --format '{{.Id}}')" = "$image"
suffix="$(openssl rand -hex 5)"
network="rehearsal-$suffix"
storage="azurite-$suffix"
host="functions-$suffix"
key="$(openssl rand -base64 64 | tr -d '\n')"
master="$(openssl rand -hex 32)"
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  echo "::add-mask::$key" >&2
  echo "::add-mask::$master" >&2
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
docker network create --internal "$network" >/dev/null
docker run -d --name "$storage" --network "$network" \
  -e "AZURITE_ACCOUNTS=rehearsal:$key" \
  mcr.microsoft.com/azure-storage/azurite:3.33.0 azurite \
  --blobHost 0.0.0.0 --queueHost 0.0.0.0 --tableHost 0.0.0.0 --skipApiVersionCheck >/dev/null
connection="DefaultEndpointsProtocol=http;AccountName=rehearsal;AccountKey=$key;BlobEndpoint=http://$storage:10000/rehearsal;QueueEndpoint=http://$storage:10001/rehearsal;TableEndpoint=http://$storage:10002/rehearsal;"
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then echo "::add-mask::$connection" >&2; fi
boot() {
  docker run -d --name "$host" --network "$network" \
    -e "AzureWebJobsStorage=$connection" -e AzureWebJobsSecretStorageType=files \
    -e AzureWebJobsSecretStoragePath=/azure-functions-host/Secrets \
    -v "$root/secrets:/azure-functions-host/Secrets" \
    -e APP_MODE=disabled -e CONNECTOR_MODE=disabled -e AzureWebJobs.poll.Disabled=true \
    "$image" >/dev/null
  # Probe inside the isolated container. No published ports or credentials in argv.
  for _ in $(seq 1 90); do
    if printf '%s' "$master" | docker exec -i "$host" python -c '
import http.client, json, sys
def get(headers):
    conn = http.client.HTTPConnection("127.0.0.1", 80, timeout=3)
    try:
        conn.request("GET", "/api/foundation-health", headers=headers)
        response = conn.getresponse()
        return response.status, response.read(4096)
    finally:
        conn.close()
status, body = get({"x-functions-key": sys.stdin.read()})
if status != 503 or json.loads(body) != {"status":"disabled","mode":"not_live"}:
    sys.exit(1)
if get({})[0] not in (401, 403):
    sys.exit(1)
' 2>/dev/null; then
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
printf '%s\n' '{"mode":"local_azurite_disabled_host","first_boot":true,"restart":true,"authorized_health_disabled":true,"anonymous_denied":true,"production_authorized":false,"live_azure_validated":false}'
