# ADR 0013 — Hourly incremental partial waste

Status: source semantics confirmed for offline review. Related to WA-008, WA-012 and WA-034.

A partial-waste report supplies both ends of its data range and the counts for that
range. Read each count once, even if the next report has lower counts. For complete
coverage calculate 100 × sum(partial) / (sum(good) + sum(partial)). Never add tag
denominators, average percentages or subtract reports. Keep the existing policy
for zero production. Quality defects retain their independent 15-minute windows.

The review uses the existing hourly UTC grid and half-open intervals. These are
validation assumptions to check against a real export, including local time zone
and endpoint precision. Reject short, long, reversed, off-grid and out-of-window
ranges. Adjacent hours share a boundary. Any overlap on this grid has the same
machine and start, so it must be an identical replay or an explicit correction.
Normalize offsets before comparing revisions. A changed machine or time range
cannot replace another key. Quarantine ambiguous corrections for owner review.
Missing hours keep the aggregate unavailable, including when a daily report exists.

The confirmed v3 profile rejects counter snapshots and single timestamps.
Retain older pending profiles for reproducible historical experiments only.
No schema changes, timer activation or production writes. Roll back the code and
restore the previous matching profile and sidecar together. Validate the native
layout, source identity, correction keys and independent totals privately before
any live integration.
