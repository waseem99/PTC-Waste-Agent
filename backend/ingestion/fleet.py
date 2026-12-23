"""Entirely invented increments. Never resolve external aliases or load source files."""
from datetime import datetime, timedelta, timezone

START = datetime(2020, 1, 1, tzinfo=timezone.utc)
# Base hourly production, extra production hours, base waste, extra waste hours.
PROFILES = {
    "DEMO-01": (93, 12, 4, 6),
    "DEMO-02": (112, 8, 3, 6),
    "DEMO-03": (125, 0, 6, 14),
    "DEMO-04": (150, 0, 3, 12),
}


def records(equipment):
    base, extra, rejects, peak = PROFILES[equipment]
    index = int(equipment[-1])
    waste, quality, states = [], [], []
    for hour in range(16):
        start = START + timedelta(hours=hour)
        production = base + int(hour < extra)
        count = rejects + int(hour < peak)
        second = 1 + int(hour < 4)
        waste.append(dict(id=f"{equipment}-w-{hour}", equipment=equipment,
                          start=start.isoformat(), end=(start + timedelta(hours=1)).isoformat(),
                          production=production, waste=count, reported_rate=round(100 * count / production, 6),
                          tags={"D-A": count - second, "D-B": second}))
        for slot in range(4):
            quality.append(dict(id=f"{equipment}-q-{hour}-{slot}", equipment=equipment,
                                timestamp=(start + timedelta(minutes=15 * slot)).isoformat(),
                                defect="D-A" if slot % 2 == 0 else "D-B",
                                quantity=(hour + slot) % 3 + index))
    stop = 120 * index
    resume = stop + 15 * index
    if equipment == "DEMO-01":
        stop, resume = 655, 665  # 10:55–11:05 UTC, a single stop spanning two hours.
    for left, right, state in [(0, stop, "RUN"), (stop, resume, "FAIL"), (resume, 960, "RUN")]:
        states.append(dict(id=f"{equipment}-m-{left}", equipment=equipment, state=state,
                           start=(START + timedelta(minutes=left)).isoformat(),
                           end=(START + timedelta(minutes=right)).isoformat()))
    return {"waste": waste, "quality": quality, "states": states}
