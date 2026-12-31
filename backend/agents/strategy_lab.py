"""Paired synthetic shifts. Only the generator and retrospective scorer see faults."""

from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
import json
from random import Random
from threading import Lock

from backend.agents import open_shift as sim
from backend.intelligence.common import RuleError

POLICIES = ("observe", "immediate", "sustained", "coordinated")
VERSION = "paired-v1"
FIRST, COUNT = 810001, 64
LOCK = Lock()


@dataclass(frozen=True)
class Episode:
    line: str
    tag: str
    start: int
    end: int
    severity: int
    reduction: int


def schedule(seed):
    rng = Random(f"{VERSION}:{seed}")
    a, b, c, d = rng.sample(sim.LINES, 4)
    x, y = rng.sample(sim.TAGS, 2)
    h = rng.randint(1, 3)
    events = []

    def add(line, tag, start, end):
        events.append(
            Episode(
                line, tag, start, end, rng.randint(6, 14), rng.choice((0, 40, 60, 80))
            )
        )

    # Two same-line causes, shared spikes, a returning fault and isolated pulses.
    add(a, x, h, h + 2)
    add(a, y, h + 1, h + 3)
    add(a, x, h + 4, 8)
    add(b, x, h, h + rng.randint(1, 3))
    add(b, y, h + 3, 8)
    for hour in range(h, 9, rng.choice((2, 3))):
        add(c, y, hour, hour)
    start = rng.randint(1, 6)
    add(d, rng.choice((x, y)), start, min(8, start + rng.randint(1, 4)))
    return events, rng.randint(2, 7)


def report(seed, events, hour, prefix):
    """Independent streams keep noise paired even when a policy changes throughput."""
    branch = "".join(
        sim.choice(item[0], sim.TAGS.index(item[1])) if item else "0" for item in prefix
    )
    frame = {}
    for line in sim.LINES:
        rng = Random(f"{VERSION}:{seed}:{line}:{hour}")
        p = sim.PROFILES[line][0] + rng.randint(-5, 5)
        if prefix and prefix[-1] and prefix[-1][0] == line:
            p -= 4
        tags = {tag: rng.randint(1, 2) for tag in sim.TAGS}
        for e in events:
            if e.line != line or not e.start <= hour <= e.end:
                continue
            extra = e.severity + rng.randint(-1, 2)
            if (line, e.tag) in prefix[max(e.start - 1, hour - 3) :]:
                extra = round(extra * (100 - e.reduction) / 100)
            tags[e.tag] += extra
        # Shared label errors and independent inspection disagreement are distinct.
        a, b = sim.TAGS
        if rng.randrange(24) == 0:
            tags[a], tags[b] = tags[b], tags[a]
        quality = {
            tag: 2 * max(1, (n + rng.randint(-1, 1)) // 2) for tag, n in tags.items()
        }
        if rng.randrange(10) == 0:
            quality[a], quality[b] = quality[b], quality[a]
        w = sum(tags.values())
        key = f"{VERSION}-{seed}-{hour}-{line}-{branch}"
        frame[line] = dict(
            id=key, source=key, p=p, w=w, tags=tags, quality=quality, stops=int(w >= 13)
        )
    return frame


def signals(rows):
    """Evidence of a potential defect, not permission to intervene."""
    return [
        (line, tag)
        for line, row in rows.items()
        for tag in sim.TAGS
        if row["quality"] and row["tags"][tag] >= 5 and row["quality"][tag] >= 4
    ]


def decide(policy, visible, prefix, options):
    """Inputs end at the current report. No future frames, seed or fault labels."""
    now = visible[-1]
    seen = signals(now)
    prior = [signals(r) for r in visible[:-1]]
    previous = prior[-1] if prior else []
    shared = [tag for tag in sim.TAGS if sum(t == tag for _, t in seen) > 1]
    returning = [
        pair
        for pair in seen
        if pair not in previous and any(pair in past for past in prior[:-1])
    ]
    # A prior isolated spike warrants confirmation before trying a repeat response.
    intermittent = [
        pair
        for pair in returning
        if not any(
            pair in left and pair in right for left, right in zip(prior, prior[1:])
        )
    ]
    multiple = [line for line in sim.LINES if sum(eq == line for eq, _ in seen) > 1]
    eligible = [
        (line, tag)
        for line, tag in seen
        if sim.choice(line, sim.TAGS.index(tag)) in options
    ]

    def priority(pair):
        line, tag = pair
        return now[line]["tags"][tag]

    suspects = seen
    if policy == "sustained":
        suspects = [pair for pair in seen if pair in previous]
    if policy == "coordinated":
        suspects = [
            pair
            for pair in seen
            if pair in previous
            or pair in returning
            or pair[1] in shared
            or priority(pair) >= 10
        ]
    candidates = [pair for pair in eligible if pair in suspects]
    waiting = []
    if policy == "coordinated":
        waiting = [pair for pair in candidates if pair in intermittent]
        candidates = [pair for pair in candidates if pair not in waiting]
    action = None
    if any(row["quality"] is None for row in now.values()):
        reason = "Quality delayed. Hold all responses until the next report."
    elif len(visible) == 8:
        reason = "Shift ended. No future interval to assess a response."
    elif policy == "observe":
        reason = "Observation baseline. Record signals without intervening."
    elif waiting and not candidates:
        reason = "An isolated spike returned. Confirm persistence before a response."
    elif not candidates:
        reason = (
            "Wait for confirmation of a fresh signal."
            if eligible
            else "No signal with a matching waste, quality and procedure route."
        )
    else:
        ready = [
            p
            for p in candidates
            if policy == "immediate"
            or all(not past or past[0] != p[0] for past in prefix[-2:])
        ]
        if not ready:
            reason = "Wait for two follow-up reports on the treated line."
        else:
            if policy == "coordinated":
                action = max(
                    ready, key=lambda p: (p[1] in shared, p in returning, priority(p))
                )
                reason = (
                    "Shared signal across lines. Prioritize returns, then the highest count."
                    if action[1] in shared
                    else "Returning signal after a quiet report."
                    if action in returning
                    else "Repeated or high-volume signal with a matching route."
                )
            else:
                action = max(ready, key=priority)
                reason = (
                    "Current highest supported count among signals seen twice in a row."
                    if policy == "sustained"
                    else "Highest supported defect count this hour."
                )
    return dict(
        signals=seen,
        diagnoses=suspects,
        eligible=eligible,
        shared=shared,
        returning=returning,
        multiple=multiple,
        intermittent=intermittent,
        action=action,
        reason=reason,
    )


def evaluate(seed, events, frames):
    audit = []
    for e in events:
        found = next(
            (
                f["hour"]
                for f in frames
                if e.start <= f["hour"] <= e.end and (e.line, e.tag) in f["diagnoses"]
            ),
            None,
        )
        audit.append(
            dict(line=e.line, tag=e.tag, start=e.start, end=e.end, found=found)
        )
    for f in frames:
        if not f["action"]:
            continue
        h = f["hour"]
        # A response at the final report of an episode cannot affect that episode.
        active = next(
            (
                e
                for e in events
                if (e.line, e.tag) == f["action"] and e.start <= h < e.end
            ),
            None,
        )
        # Remove just this action. Keep noise, other actions and subsequent choices fixed.
        # Marginal effects can overlap, so total avoidance always uses the paired baseline.
        without = [frame["action"] for frame in frames]
        without[h - 1] = None
        line = f["action"][0]
        delta = sum(
            report(seed, events, n, without[: n - 1])[line]["w"]
            - frames[n - 1]["lines"][line]["w"]
            for n in range(h + 1, min(8, h + 2) + 1)
        )
        f["marginal"] = delta
        outcome = (
            "unnecessary" if not active else "effective" if delta > 0 else "ineffective"
        )
        f["outcome"] = outcome
    return audit


def summarize(frames, audit, baseline):
    rows = [r for f in frames for r in f["lines"].values()]
    totals = sim.totals(rows)
    latency = [e["found"] - e["start"] + 1 for e in audit if e["found"] is not None]
    counts = Counter(f.get("outcome") for f in frames)
    return dict(
        **totals,
        missed=len(audit) - len(latency),
        diagnosed=len(latency),
        false_signals=sum(
            not any(
                (e["line"], e["tag"]) == pair and e["start"] <= f["hour"] <= e["end"]
                for e in audit
            )
            for f in frames
            for pair in f["diagnoses"]
        ),
        hours=sum(latency),
        responses=sum(bool(f["action"]) for f in frames),
        unnecessary=counts["unnecessary"],
        ineffective=counts["unnecessary"] + counts["ineffective"],
        avoided=baseline["waste"] - totals["waste"],
        cost=baseline["production"] - totals["production"],
    )


def metrics(score):
    score["latency"] = (
        round(score["hours"] / score["diagnosed"], 3) if score["diagnosed"] else None
    )
    score["rate"] = round(100 * score["waste"] / score["production"], 4)
    return score


def compare(seed):
    if type(seed) is not int or not 1 <= seed <= 999999:
        raise RuleError("invalid_shift")
    events, delay = schedule(seed)
    runs = {}
    cache = {}
    for policy in POLICIES:
        frames, history, prefix = [], [], []
        for hour in range(1, 9):
            rows = report(seed, events, hour, prefix)
            history.append(rows)
            visible = history.copy()
            if hour == delay:
                visible[-1] = {
                    line: dict(row, quality=None) for line, row in rows.items()
                }
            key = tuple(prefix)
            if key not in cache:
                # Same action gate as manual Open shift. Its single-fault archive is inapplicable.
                cache[key] = (
                    sim.allowed(sim.assess(visible, [], archive=False))
                    if hour < 8
                    else []
                )
            decision = decide(policy, visible, prefix, cache[key])
            frames.append(
                dict(
                    hour=hour,
                    late=hour == delay,
                    recovered=hour == delay + 1,
                    recoveredQuality={
                        line: row["quality"] for line, row in history[-2].items()
                    }
                    if hour == delay + 1
                    else None,
                    end=(sim.BEGIN + hour * sim.H).isoformat(),
                    lines=visible[-1],
                    **decision,
                )
            )
            prefix.append(decision["action"])
        audit = evaluate(seed, events, frames)
        if policy == "observe":
            baseline = sim.totals([r for rset in history for r in rset.values()])
        runs[policy] = dict(
            frames=frames,
            audit=audit,
            score=metrics(summarize(frames, audit, baseline)),
        )
    return dict(version=VERSION, seed=seed, runs=runs)


@lru_cache(maxsize=1)
def _fixed():
    totals = {p: Counter() for p in POLICIES}
    examples = {}
    for seed in range(FIRST, FIRST + COUNT):
        runs = compare(seed)["runs"]
        for policy, run in runs.items():
            score = run["score"]
            totals[policy].update(
                {k: v for k, v in score.items() if k not in ("latency", "rate")}
            )
            if policy == "coordinated":
                for key in ("missed", "unnecessary", "avoided"):
                    if score[key] > examples.get(key, {}).get("value", 0):
                        examples[key] = dict(seed=seed, value=score[key])
    return dict(
        version=VERSION,
        first=FIRST,
        count=COUNT,
        examples=examples,
        scores={k: metrics(dict(v)) for k, v in totals.items()},
    )


def benchmark():
    with LOCK:
        return _fixed()


if __name__ == "__main__":
    print(json.dumps(benchmark(), indent=2))
