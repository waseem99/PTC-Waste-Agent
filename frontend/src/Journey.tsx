/// <reference types="vite/client" />
import { practiceRoutes } from "./practice";
import { useEffect, useState } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import { aggregate } from "./cycle";
import { request } from "./auth";
import { Cycle, pc } from "./CommandCenter";
import { training } from "./coordination";
import type { Profile } from "./floor";
import type { State } from "./ReferenceReview";
import { suggest, type Route } from "./incidents";

export const identities = {
  Waste: "Vanguard",
  Quality: "Sentinel",
  Technical: "Forge",
};
type Tag = {
  tag: string;
  quantity: number;
  rate: number;
  share: number | null;
  limit: number | null;
  version: string | number | null;
  status: "above" | "within" | "unknown";
  gap: number | null;
};
type Snapshot = {
  machine: string;
  start: string;
  end: string;
  reports: [string, string][];
  production: number;
  waste: number;
  mode: string;
  basis: string;
  hold?: string;
  practice?: boolean;
  revision: string;
  leader: string | null;
  rows: Tag[];
};
export type Choice = { key: string; tag: string; route?: Route };
export type Applied = { key: string; tag: string; route: Route };
type Source = { key: string; data?: Snapshot; error?: string };
function windowFor(p: Profile, day: boolean) {
  if (!day) return p.line;
  const total = aggregate(p.dayRows);
  if (!p.line || !total) return;
  return {
    ...p.line,
    ...total,
    start: p.dayRows[0].starts_at,
    reports: p.dayRows.map((r) => ({ id: r.report_id, source: r.source_id })),
  };
}
export function aligned(s: Snapshot, p: Profile, day = false) {
  const l = windowFor(p, day);
  return (
    !!l &&
    s.machine === p.machine.id &&
    s.mode === "synthetic" &&
    s.basis === "rejects_per_production" &&
    Date.parse(s.start) === Date.parse(l.start) &&
    Date.parse(s.end) === Date.parse(l.end) &&
    s.production === l.production &&
    s.waste === l.waste &&
    l.reports.length === s.reports.length &&
    new Set(s.reports.map(([id]) => id)).size === l.reports.length &&
    l.reports.every((r) =>
      s.reports.some(([id, source]) => r.id === id && r.source === source),
    )
  );
}

export function useBreakdown(
  enabled: boolean,
  p: Profile,
  state: State | undefined,
  held: boolean,
  day: boolean,
  onSelect: (match: Choice) => void,
) {
  const [source, set] = useState<Source>();
  const [choice, choose] = useState<Choice>();
  const [retry, again] = useState(0);
  const l = windowFor(p, day);
  const scope = JSON.stringify([
    p.machine.id,
    l?.start,
    l?.end,
    l?.edition,
    l?.reports,
    day,
  ]);
  // A retry invalidates cached results, not the identity of the evidence.
  const requestKey = JSON.stringify([scope, retry]);
  useEffect(() => {
    if (!enabled || !l || held) {
      set(undefined);
      return;
    }
    let live = true;
    request<Snapshot>(
      "/studio/diagnosis?" +
        new URLSearchParams({
          equipment_id: p.machine.id,
          start: l.start,
          end: l.end,
        }),
    )
      .then((data) => {
        if (!live) return;
        if (data.hold || !aligned(data, p, day) || !data.revision)
          set({
            key: requestKey,
            error: data.hold || "The selected report window changed.",
          });
        else set({ key: requestKey, data });
      })
      .catch(() => {
        if (live)
          set({ key: requestKey, error: "The defect report is unavailable." });
      });
    return () => {
      live = false;
    };
  }, [enabled, requestKey, held, p.line]);
  const snap = source?.key === requestKey ? source : undefined;
  const error =
    held || !l ? "The reports are incomplete or out of date." : snap?.error;
  const data = error ? undefined : snap?.data;
  const key = JSON.stringify([scope, data?.revision, state?.book.rev]);
  const active = choice?.key === key ? choice : undefined;
  const flags = data?.rows.filter((r) => r.status === "above") || [];
  const selected = flags.find((r) => r.tag === (active?.tag || data?.leader));
  const library =
    state?.book.rows.filter((r) => r.machines.includes(p.machine.name)) || [];
  const routes = Array.from(
    new Map(
      library.map((r) => [
        JSON.stringify([r.channel, r.family]),
        { channel: r.channel, family: r.family },
      ]),
    ).values(),
  );

  const exercises = data?.practice
    ? practiceRoutes(
        import.meta.env.VITE_PRACTICE_PAIR,
        state?.book,
        p.machine.name,
      )
    : {};
  const preset = selected && exercises[selected.tag];
  function suggested(tag: string) {
    if (!l || l.decision.hold) return;
    const match = suggest(library, p.machine.name, tag, l.paths, false);
    return match?.channel ? match : exercises[tag];
  }
  const recommendation = selected && suggested(selected.tag);
  const route = selected && (active ? active.route : recommendation);
  const matched = !!(
    route &&
    recommendation &&
    route.channel === recommendation.channel &&
    route.family === recommendation.family
  );
  const demo = !!(
    route &&
    preset &&
    route.channel === preset.channel &&
    route.family === preset.family
  );
  const family = route
    ? "Channel " + route.channel + " · " + route.family
    : selected?.tag;
  const unknown = data?.rows.some((r) => r.status === "unknown");
  const voice = error
    ? error + " Please review the source before proceeding."
    : !data
      ? ""
      : !flags.length
        ? unknown
          ? "One or more targets are missing. I can’t rule out a breach."
          : "No reported tag is above its own target. Review the wider process before picking a cause."
        : !selected
          ? "Please select a flagged defect. The evidence does not identify a unique priority."
          : p.machine.name +
            (demo ? ", practice example. " : ". ") +
            flags.length +
            " " +
            (flags.length === 1 ? "tag is" : "tags are") +
            " above target. " +
            family +
            " contributes " +
            pc(selected.rate) +
            ", " +
            gap(selected) +
            " above target. " +
            (unknown
              ? "Some limits are missing. Please review this selection."
              : route
                ? "Forge can guide the next check."
                : "Confirm the matching channel and defect to inspect.");
  return {
    data,
    flags,
    key,
    error,
    voice,
    selected,
    route,
    routes,
    unknown,
    exercises,
    suggested,
    matched,
    demo,
    automatic: !!(
      selected &&
      selected.tag === data?.leader &&
      matched &&
      !unknown &&
      !active &&
      data?.leader &&
      !l?.decision.hold
    ),
    select: (tag: string, route?: Route) => {
      const match = { key, tag, route };
      choose(match);
      onSelect(match);
    },
    restore: (match: Choice) => {
      choose(match);
      again((x) => x + 1);
    },
    reload: () => again((x) => x + 1),
  };
}
function gap(r: Tag) {
  return r.gap != null && r.gap < 0.005
    ? "less than 0.005 percentage points"
    : r.gap?.toFixed(2) + " percentage points";
}
export function Breakdown({
  review,
  proceed,
  manual,
  paused,
  pause,
}: {
  review: ReturnType<typeof useBreakdown>;
  proceed: () => void;
  manual: () => void;
  paused: boolean;
  pause: () => void;
}) {
  const { data, selected, route, flags, voice, routes } = review;
  const [more, expand] = useState(false);
  return (
    <section aria-label="Defect diagnosis" className="defect-review">
      <small>Sentinel · Quality</small>
      <h2>
        {!data
          ? review.error
            ? "Review required"
            : "Checking report evidence…"
          : flags.length + " above target"}
      </h2>
      {review.error ? (
        <>
          <p>{review.error}</p>
          <button onClick={review.reload}>Retry reports</button>
        </>
      ) : (
        data && (
          <>
            <p className="basis">
              {data.practice ? "Practice targets" : "Published tag targets"} ·
              {data.production.toLocaleString("en")} produced · {data.waste}{" "}
              rejects
            </p>
            <div className="tag-list">
              {(more || !flags.length ? data.rows : flags).map((r) => (
                <button
                  key={r.tag}
                  disabled={r.status !== "above"}
                  className="defect-row"
                  aria-pressed={selected?.tag === r.tag}
                  onClick={() => {
                    pause();
                    review.select(r.tag, review.suggested(r.tag));
                  }}
                >
                  <span>
                    <b>
                      {r.tag}
                      {review.exercises[r.tag]
                        ? " · Channel " + review.exercises[r.tag].channel
                        : ""}
                    </b>
                    {review.exercises[r.tag] && (
                      <small className="example-family">
                        {review.exercises[r.tag].family}
                      </small>
                    )}
                    <small>
                      {r.quantity} rejects · {pc(r.share)} of rejects
                    </small>
                  </span>
                  <span>
                    <b>{pc(r.rate)}</b>
                    <small>
                      {r.limit == null
                        ? "Target unavailable"
                        : "Target " + pc(r.limit)}
                    </small>
                  </span>
                  <strong>
                    {r.status === "above"
                      ? r.gap! < 0.005
                        ? "+<0.005 pp"
                        : "+" + r.gap!.toFixed(2) + " pp"
                      : r.status === "within"
                        ? "On target"
                        : "—"}
                  </strong>
                </button>
              ))}
            </div>
            {review.unknown && (
              <p>
                Some tag targets are unavailable. Check the remaining rows
                manually.
              </p>
            )}
            {flags.length > 0 && data.rows.length > flags.length && (
              <button onClick={() => expand(!more)}>
                {more ? "Only breaches" : "All reported tags"}
              </button>
            )}
            {!selected && <p>{voice}</p>}
            {selected && (
              <>
                {review.matched && route ? (
                  <div className="route-match">
                    <span>
                      <small>
                        {review.demo ? "Practice match" : "Inspection"}
                      </small>
                      <b>
                        Channel {route.channel} · {route.family}
                      </b>
                    </span>
                    <button
                      onClick={() => {
                        pause();
                        review.select(selected.tag);
                      }}
                    >
                      Change match
                    </button>
                  </div>
                ) : (
                  <label className="match">
                    Confirm the observed channel and defect
                    <select
                      aria-label="Defect and channel"
                      value={route ? JSON.stringify(route) : ""}
                      onChange={(e) => {
                        pause();
                        review.select(
                          selected.tag,
                          routes.find(
                            (r) => JSON.stringify(r) === e.target.value,
                          ),
                        );
                      }}
                    >
                      <option value="">
                        Choose the observed channel and family
                      </option>
                      {routes.map((r) => (
                        <option
                          key={JSON.stringify(r)}
                          value={JSON.stringify(r)}
                        >
                          Channel {r.channel} · {r.family}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {!review.matched && !route && (
                  <small>Check the sample if the channel is unclear.</small>
                )}
              </>
            )}
            <details>
              <summary>How these rates were calculated</summary>
              <p>
                Percentage points compare each tag with its own production-based
                target. Reject share and inspection rates are separate. A
                contribution does not establish cause.
              </p>
              <small>{data.reports.length} reports in this period</small>
            </details>
          </>
        )
      )}
      <div className="flow-actions">
        {review.automatic && !paused && (
          <button onClick={pause}>Stay in Quality</button>
        )}
        {route ? (
          <button className="uc-primary" onClick={proceed}>
            Continue to Forge <ArrowRight size={16} />
          </button>
        ) : (
          <button onClick={manual}>
            Review manually <ChevronRight size={16} />
          </button>
        )}
      </div>
    </section>
  );
}
export function statusText(p: Profile, limit: number, day: boolean) {
  const curve = day ? p.daily : p.shift;
  const end = curve.unfixed.at(-1),
    now = curve.actual.at(-1),
    prior = curve.actual.at(-2);
  if (!p.line || now == null)
    return "Waiting for complete reports for " + p.machine.name + ".";
  const trend =
    prior == null
      ? ""
      : now > prior
        ? "rising"
        : now < prior
          ? "falling"
          : "steady";
  return (
    p.machine.name +
    " " +
    (day ? "day" : "shift") +
    " waste is " +
    pc(now) +
    (trend ? " and " + trend : "") +
    (now > limit
      ? ", above the " + pc(limit) + " target."
      : ", within the " + pc(limit) + " target.") +
    (end != null && curve.unfixed.length > 1
      ? " At this pace the projected close is " + pc(end) + "."
      : " No remaining forecast is available.") +
    " Shall I check the defects?"
  );
}
export function LineStatus({
  profile,
  day,
  changeDay,
  profiles,
  limit,
  cut,
  select,
  diagnose,
}: {
  profile: Profile;
  day: boolean;
  changeDay: (day: boolean) => void;
  profiles: Profile[];
  limit: number;
  cut: number;
  select: (id: string) => void;
  diagnose: () => void;
}) {
  const p = profile,
    values = day ? p.daily : p.shift;
  const close = values.unfixed.at(-1);
  const rate = values.actual.at(-1);
  const delta = rate != null ? rate - limit : null;
  const time = day ? "00:00" : p.line?.finish.slice(11, 16);
  return (
    <section className="line-status" aria-label="Selected line status">
      <div className="line-top">
        <h2>{p.machine.name}</h2>
        <b>
          {delta == null
            ? "Pending"
            : (delta > 0 ? "+" : "") + delta.toFixed(2) + " pp vs target"}
        </b>
        <div className="uc-row">
          {[false, true].map((d) => (
            <button
              key={String(d)}
              aria-pressed={day === d}
              onClick={() => changeDay(d)}
            >
              {d ? "24h day" : "Shift"}
            </button>
          ))}
        </div>
      </div>
      <div className="line-kpi">
        <div>
          <small>Line waste</small>
          <strong>{pc(rate)}</strong>
          <small>Target {pc(limit)}</small>
        </div>
        <div>
          <small>Closing</small>
          <strong>{pc(close)}</strong>
          <small>{time || "—"} UTC</small>
        </div>
        <div>
          <small>If fixed</small>
          <strong>{pc(values.fixed.at(-1))}</strong>
          <small>Scenario · −{cut}%</small>
        </div>
        <div>
          <small>Shift stops</small>
          <strong>
            {p.signals.stops ?? "—"} / {training.stops}
          </strong>
          <small>Count / target</small>
        </div>
      </div>
      <Cycle
        key={p.machine.id + day}
        day={day}
        profile={p}
        reduction={cut}
        limit={limit}
      />
      <div className="flow-actions">
        <div className="uc-row">
          {profiles.map((v) => (
            <button
              key={v.machine.id}
              aria-pressed={v.machine.id === p.machine.id}
              onClick={() => select(v.machine.id)}
            >
              {v.machine.name}
            </button>
          ))}
        </div>
        <button className="uc-primary" onClick={diagnose}>
          Diagnose {p.machine.name} <ArrowRight size={16} />
        </button>
      </div>
    </section>
  );
}
