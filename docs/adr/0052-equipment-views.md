# ADR 0052 — Optional equipment illustrations for synthetic review

WA-027 and WA-026. Extend the inspection and reference workflows in ADRs 0046 and 0049. A diagram can help an operator locate a visible feature. It cannot establish a station position, operating limit or successful repair.

## Boundary

On the protected synthetic SQLite gateway only, mount a trusted ZIP read-only outside the web root and set EQUIPMENT_REVIEW_ZIP to its container path before startup. Everyone with access to the demo gateway can view these illustrations. Keep the archive, artwork, coordinates and review exports outside Git and model requests. No upload endpoint is provided. Missing or invalid packs leave the training schematic available.

The startup reader accepts a bounded archive with anchors.json and seven square WebP files. The manifest lists a key, title and four labelled points per view. See qa/equipment_fixture.py for the example. GET /api/v1/studio/equipment-views lists normalized points and GET /api/v1/studio/equipment-views/{key} returns only a registered image. Neither route extracts files.

## Interaction and verification

Repair, agent navigation and reference review use the same viewer. Exact feature or view requests are handled locally. Station markers are temporary drafts for human review. They cannot change readings, approve procedures, assign cases or release equipment. An illustration alone never selects a defect, channel or action.

Run pytest tests/test_equipment_views.py and bash qa/run_equipment_views.sh with the frontend built. The latter uses a disposable loopback fixture. Review all angles, zoom, draft placement, handoff and the failed-reading path. Keep private screenshots local.

Schema remains 0008. Disable the pack by removing the mount and variable and restarting the demo. For full rollback restore the previous demo container with its existing volume. No migration or worker changes.
