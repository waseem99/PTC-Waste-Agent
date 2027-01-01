# 0057. Resume the selected investigation and finish the spoken handoff

Status — proposed for synthetic review. Refs #24, #26. Extends ADR 0056.

## Decision

Remember the last explicit Quality selection, unconfirmed Technical proposal
or saved case for each machine in the current page. Keep the report window,
revision, tag and selected route together. Refresh the library and report on
resume. A change of evidence requires review before continuing. Resume never
starts a new case or writes a reading.

For saved work, require the same owned, open case, revision, channel and
family. After a reload, offer a choice when multiple saved cases qualify.
Keep drafts and unconfirmed selections in memory only. Preserve independent
review and all server checks.

Only announce Speaking after a local engine signals start or a word boundary.
Wait for its matching end event before handing over. A timeout, cancellation
or silent end leaves the text and manual controls available. Ignore events
from interrupted turns. Device output volume remains outside browser control.

## Verification and reversal

The operator journey tests cover channel switches, stale evidence, multiple
saved cases, cancelled speech and silent engines. Test real audio separately
with a local voice and a recording sink. No new storage, API, report worker
or database change. Restore the previous web build to reverse this change.
