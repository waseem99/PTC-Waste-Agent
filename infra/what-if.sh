#!/usr/bin/env bash
set -euo pipefail
# No create/apply command. Parameter file must stay outside repository.
if [[ $# != 2 ]]; then echo "Usage: bash infra/what-if.sh RESOURCE_GROUP /private/parameters.json" >&2; exit 2; fi
rg="$1"
params="$2"
[[ -f "$params" ]] || { echo "Approved private parameter file required" >&2; exit 2; }
az deployment group what-if --resource-group "$rg" --template-file "$(dirname "$0")/main.bicep" --parameters "@$params" --only-show-errors
