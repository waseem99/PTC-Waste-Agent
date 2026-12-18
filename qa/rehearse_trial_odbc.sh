#!/usr/bin/env bash
# Single trial image, not the paired release receipt. CI fixtures only.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${APP_MODE:-synthetic}" = synthetic
image="${1:?exact trial API image ID required}"
[[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]]
test "$(docker image inspect "$image" --format '{{.Id}}')" = "$image"
suffix="$(openssl rand -hex 5)"
network="trial-odbc-$suffix"
db="trial-db-$suffix"
password="CiOnly-$(openssl rand -hex 16)-Aa1!"
echo "::add-mask::$password" >&2
cleanup() {
  docker rm -f "$db" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT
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
ODBC_TEST_PASSWORD="$password" docker run --rm -i --network "$network" --entrypoint python \
  -e ODBC_TEST_PASSWORD "$image" - <<'PY'
import os
import pyodbc
assert os.environ["APP_MODE"] == "disabled"
assert "ODBC Driver 18 for SQL Server" in pyodbc.drivers()
conn = pyodbc.connect("DRIVER={ODBC Driver 18 for SQL Server};SERVER=sql-fixture,1433;DATABASE=master;UID=sa;PWD="+os.environ["ODBC_TEST_PASSWORD"]+";Encrypt=yes;TrustServerCertificate=yes;Connection Timeout=10;", timeout=10)
try:
    assert conn.cursor().execute("SELECT CAST(1 AS int)").fetchone()[0] == 1
finally:
    conn.close()
PY
printf '{"mode":"azurelinux_trial_only","image_id":"%s","odbc_connection_passed":true,"azure_validated":false,"production_authorized":false}\n' "$image"
