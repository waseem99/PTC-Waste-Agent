# WA-024 · Scope the inspection drawing to the current check

## Decision

Keep the four legacy exploration features on each illustration. Load an
optional versioned overlay alongside the existing files in the read-only
[illustration archive](0052-equipment-views.md). No extra endpoint, environment
variable, write, database table or worker is required.

The optional `component-map.json` binds a set of labels to one view. This
example uses invented labels and a placeholder digest. Use the SHA-256 of the
actual WebP member in the archive.

```json
{
  "version": 1,
  "view": "front",
  "imageSha256": "<64 lowercase hex digits>",
  "machines": ["LINE1", "LINE2", "LINE3", "LINE4"],
  "components": [
    {"name": "Panel indicator", "aliases": ["Indicator"], "status": "area", "box": [120, 110, 40, 70]},
    {"name": "Left arm", "status": "shared", "box": [240, 110, 120, 90]},
    {"name": "Right arm", "status": "shared", "box": [240, 110, 120, 90]},
    {"name": "Lower dial", "status": "provisional", "box": [480, 210, 70, 70]},
    {"name": "Inner dial", "status": "unmarked"}
  ]
}
```

Boxes use integer left, top, width and height on the original 1254 square
canvas. A shared region can have multiple names, each with a separate
inspection. Provisional regions are plausible areas awaiting review.
Unmarked entries require an overview without a box. An alias resolves only
a drawing label. It cannot modify a workbook, order, unit or threshold.
Use at most 32 machines, 32 components and eight aliases per component.
The entry is limited to 32 KiB. Unknown fields, duplicate normalized names,
invalid coordinates, unexpected versions or a mismatched image invalidate
the archive. Protect the whole archive as private equipment material.

## Operator flow

The case supplies the machine, channel, defect, revision, row and standard.
The map supplies the view and an illustrative region. A map applies to
both channels of each listed machine. It never copies checks across channels.
A named region takes precedence over a conflicting exploration label.
Do not transfer the region to other views. Display one region during
inspection. Zoom after a short overview unless reduced motion is requested.
The operator can return to the full view.

Require location confirmation for any region, missing location or failed
drawing before accepting a guided reading or a resumed correction. A new
row or resumed session requires fresh confirmation. The operator can request
review instead. Dictation can populate the current reading only after
confirmation. For a pair, ask for the inner value first. Keep it local and
ask for the outer value in the same unit. Reject dictation for the wrong side
or unit. Editing the inner value clears the outer value. Only the explicit
final submission sends a pair. A correction requires a fresh pair. Local
narration and captions use the same check. The [recheck and review rules](0058-corrective-action-verification.md)
remain in force. No location, screenshot or workbook enters the language model.

## Test and rollback

Run `python -m pytest -q tests/test_equipment_views.py`, build the UI and run
`bash qa/run_equipment_views.sh`. Browser tests cover the original pack and a
synthetic map response, including a shared area, missing image, scope mismatch,
interruption, camera switch and phone layout. Only the synthetic suite
produces review screenshots for CI. Use `python -m qa.intake_drill` independently.

For rollback restore the previous complete archive with the preceding build.
Keep all reference history. No migration or ingestion change is involved.
