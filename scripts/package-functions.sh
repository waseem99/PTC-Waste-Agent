#!/usr/bin/env bash
set -euo pipefail
# Package offline for review; no deployment. Existing destination refused.
root="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:?Supply a new destination directory outside the repository}"
[[ ! -e "$out" ]] || { echo "Destination already exists" >&2; exit 2; }
mkdir -p "$out"
cp "$root/functions/function_app.py" "$root/functions/host.json" "$out/"
cp "$root/requirements.txt" "$root/alembic.ini" "$out/"
cp -R "$root/backend" "$root/fixtures" "$out/"
find "$out" -type d -name __pycache__ -prune -exec rm -rf {} +
