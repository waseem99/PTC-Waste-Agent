#!/bin/sh
set -eu
# Generic build artifact only; never deploy from this script.
out="${1:?output directory required}"
mkdir -p "$out"
cp functions/function_app.py functions/host.json "$out/"
cp requirements.txt "$out/requirements.txt"
# Package source only, even after preflight imports or local test runs.
python3 - "$out/backend" <<'PYTHON'
import shutil
import sys
shutil.copytree("backend", sys.argv[1], ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo"))
PYTHON
cp alembic.ini "$out/"
