#!/bin/bash
# Only disposable CI fixture. No Azure Functions host/managed runtime claim.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${APP_MODE:-synthetic}" = synthetic
image="${1:?verified private-api image ID}"
stage="$(realpath "${2:?managed stage}")"
[[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]]
test "$(docker image inspect "$image" --format '{{.Id}}')" = "$image"
suffix="$(openssl rand -hex 5)"
network="managed-review-$suffix"
db="managed-sql-$suffix"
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
  --mount "type=bind,source=$stage,target=/review,readonly" --workdir /review \
  -e PYTHONDONTWRITEBYTECODE=1 -e PYTHONPATH=/review/.python_packages/lib/site-packages:/review \
  -e APP_MODE=disabled -e CONNECTOR_MODE=disabled -e AzureWebJobs.poll.Disabled=true \
  -e ODBC_TEST_PASSWORD "$image" - <<'PY'
import json, os
from pathlib import Path
import function_app as f
import pyodbc
assert Path(pyodbc.__file__).is_relative_to(Path("/review/.python_packages/lib/site-packages"))
assert f.REVIEW_MARKER.is_file()
assert len(f.app.get_functions())==2
assert f.run_poll()=={"status":"disabled","mode":"managed_code_review_only"}
response=f.foundation_health(None)
data=json.loads(response.get_body())
assert response.status_code==503 and data["status"]=="review_only"
assert data["checks"]=={"driver18":True,"runtime_compatible":True,"exact_python_dependencies":True}
for mode in ("private-dev","mock","production"):
    os.environ["APP_MODE"]=mode
    os.environ["CONNECTOR_MODE"]=mode
    try:
        f.run_poll()
    except RuntimeError as exc:
        assert str(exc)=="Managed review package cannot activate polling"
    else:
        raise AssertionError("Polling unexpectedly enabled")
    denied=f.foundation_health(None)
    assert denied.status_code==503 and json.loads(denied.get_body())["status"]=="blocked"
os.environ["APP_MODE"]="disabled"
os.environ["CONNECTOR_MODE"]="disabled"
# This is only a constant SQL query on an ephemeral isolated SQL Server.
conn=pyodbc.connect("DRIVER={ODBC Driver 18 for SQL Server};SERVER=sql-fixture,1433;DATABASE=master;UID=sa;PWD="+os.environ["ODBC_TEST_PASSWORD"]+";Encrypt=yes;TrustServerCertificate=yes;Connection Timeout=10;",timeout=10)
try:
    assert conn.cursor().execute("SELECT CAST(1 AS int)").fetchone()[0]==1
finally:
    conn.close()
print(json.dumps({"bindings_indexed":True,"polling_blocked":True,"disabled_health":True,"exact_dependencies":True,"driver18_discovered":True,"sql_odbc_smoke":True,"mode":"local_azurelinux_python_and_disposable_sql_fixture","managed_host_validated":False,"production_authorized":False}))
PY
