#!/bin/sh
# Generate review SQL only; no connection, no credentials, no application startup.
set -eu
out="${1:?output directory required}"
mkdir -p "$out"
test ! -e "$out/initial.sql"
test ! -e "$out/upgrade-0006-0008.sql"
test ! -e "$out/upgrade-0007-0008.sql"
export DATABASE_URL='mssql+pyodbc://fixture.invalid/waste_review?driver=ODBC+Driver+18+for+SQL+Server'
python -m alembic upgrade head --sql > "$out/initial.sql"
python -m alembic upgrade 0006:0008 --sql > "$out/upgrade-0006-0008.sql"
python -m alembic upgrade 0007:0008 --sql > "$out/upgrade-0007-0008.sql"
grep -q 'library_imports' "$out/initial.sql"
grep -q 'THROW 50001' "$out/initial.sql"
grep -q '0008' "$out/upgrade-0006-0008.sql"
grep -q 'native_source_versions' "$out/upgrade-0007-0008.sql"
