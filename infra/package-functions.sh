#!/bin/sh
set -eu
# Generic build artifact only; never deploy from this script.
out="${1:?output directory required}"
mkdir -p "$out"
cp functions/function_app.py functions/host.json "$out/"
cp requirements.txt "$out/requirements.txt"
cp -R backend "$out/backend"
cp alembic.ini "$out/"
