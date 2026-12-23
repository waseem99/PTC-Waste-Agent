#!/usr/bin/env bash
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${APP_MODE:-synthetic}" = synthetic
if [[ "$#" == 2 && "$1" == --worker ]]; then
  candidates=("$2")
else
  api="${1:?review API image ID required}"
  fn="${2:?review Functions image ID required}"
  candidates=("$api" "$fn")
fi
for image in "${candidates[@]}"; do
  [[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]]
  test "$(docker image inspect "$image" --format '{{.Id}}')" = "$image"
done
suffix="$(openssl rand -hex 5)"
network="odbc-review-$suffix"
db="odbc-db-$suffix"
password="CiOnly-$(openssl rand -hex 16)-Aa1!"
echo "::add-mask::$password" >&2
cleanup() {
  docker rm -f "$db" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT
# Pull before creating isolated network. No host ports or outbound routes.
docker pull mcr.microsoft.com/mssql/server:2022-latest >&2
docker network create --internal "$network" >/dev/null
MSSQL_SA_PASSWORD="$password" docker run -d --name "$db" --network "$network" --network-alias sql-fixture \
  -e ACCEPT_EULA=Y -e MSSQL_PID=Developer -e MSSQL_SA_PASSWORD mcr.microsoft.com/mssql/server:2022-latest >/dev/null
ready=false
for _ in $(seq 1 60); do
  if docker exec "$db" /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P "$password" -C -b -Q 'SELECT 1' >/dev/null 2>&1; then
    ready=true; break
  fi
  sleep 2
done
test "$ready" = true
for image in "${candidates[@]}"; do
  echo "Testing ODBC SQL connectivity for exact image $image" >&2
  # Disabled production app settings are left unchanged. Only ephemeral driver
  # connection and a constant read query; self-signed local test certificate.
  ODBC_TEST_PASSWORD="$password" docker run --rm -i --network "$network" --entrypoint python \
    -e ODBC_TEST_PASSWORD "$image" - <<'PY'
import os
import pyodbc
assert os.environ["APP_MODE"] == "disabled"
assert "ODBC Driver 18 for SQL Server" in pyodbc.drivers()
password = os.environ["ODBC_TEST_PASSWORD"]
conn = pyodbc.connect("DRIVER={ODBC Driver 18 for SQL Server};SERVER=sql-fixture,1433;DATABASE=master;UID=sa;PWD="+password+";Encrypt=yes;TrustServerCertificate=yes;Connection Timeout=10;", timeout=10)
try:
    assert conn.cursor().execute("SELECT CAST(1 AS int)").fetchone()[0] == 1
finally:
    conn.close()
PY
  echo "ODBC SQL connectivity passed for exact image $image" >&2
done
if [[ "$1" == --worker ]]; then
  printf '{"mode":"isolated_disposable_sql_server","worker_image_id":"%s","worker_connection_passed":true,"azure_validated":false,"production_authorized":false}\n' "$2"
  exit 0
fi
printf '{"mode":"isolated_disposable_sql_server","api_image_id":"%s","functions_image_id":"%s","api_connection_passed":true,"functions_connection_passed":true,"azure_validated":false,"production_authorized":false}\n' "$api" "$fn"
