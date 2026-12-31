"""Count continuous unplanned stops independently in each half-open window."""
from datetime import timedelta, timezone
from decimal import Decimal

STOP_RULE = "distinct_unplanned_episodes_overlapping_window_v2"


def summarize(spans, start, end):
    """One machine, sorted by time. Require exact state coverage inside the window."""
    cursor = start
    elapsed = dict.fromkeys(("RUN", "PLANNED", "UNPLANNED"), timedelta())
    stops = 0
    episode = longest = timedelta()
    previous = None
    left_unplanned = False
    valid = start < end
    for a, b, kind in spans:
        if b <= start or a >= end:
            continue
        left, right = max(start, a), min(end, b)
        if left != cursor or right <= left or kind not in elapsed:
            valid = False
            break
        elapsed[kind] += right - left
        episode = episode + (right - left) if kind == "UNPLANNED" else timedelta()
        longest = max(episode, longest)
        if kind == "UNPLANNED" and previous != kind:
            stops += 1
            left_unplanned |= left == start
        previous, cursor = kind, right
    covered = valid and cursor == end
    running = elapsed["RUN"].total_seconds()
    mtbf = None
    if covered and stops and running:
        mtbf = (Decimal(str(running)) / (3600 * stops)).quantize(Decimal("0.000001"))
    return dict(coverage_complete=covered, stops=stops if covered else None,
                longest_stop_seconds=longest.total_seconds() if covered and stops else None,
                running_seconds=running if covered else None,
                planned_stop_seconds=elapsed["PLANNED"].total_seconds() if covered else None,
                unplanned_stop_seconds=elapsed["UNPLANNED"].total_seconds() if covered else None,
                left_unplanned=left_unplanned if covered else None, mtbf_hours=mtbf)


def stop_windows(spans, start, end):
    """Inputs are UTC. Bound hourly detail to a single day of selected time."""
    spans = list(spans)
    overall = summarize(spans, start, end)
    hours = []
    cursor = start
    if end - start <= timedelta(days=1):
        while cursor < end:
            right = min(end, cursor.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1))
            hours.append(dict(start=cursor.replace(tzinfo=timezone.utc), end=right.replace(tzinfo=timezone.utc),
                              **summarize(spans, cursor, right)))
            cursor = right
    return dict(rule=STOP_RULE, overall=overall, hours=hours)
