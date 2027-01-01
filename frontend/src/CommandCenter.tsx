import { useState, useId, useEffect, memo } from "react";
import {
  ArrowRight,
  AlertTriangle,
  ScanEye,
  X,
  ChevronRight,
} from "lucide-react";
import { type Agent, hour } from "./cycle";
import type { Profile, Floor } from "./floor";
import { training } from "./coordination";

export const pc = (n?: number | null) => (n == null ? "—" : n.toFixed(2) + "%");
export const colors = {
  Waste: "#56dafa",
  Quality: "#bf95ff",
  Technical: "#fabb60",
};

export const Orb = memo(function Orb({ agent }: { agent: Agent }) {
  const id = useId().replaceAll(":", "");
  const nodes = agent === "Waste" ? 3 : agent === "Quality" ? 5 : 6;
  return (
    <svg className="pulse-core" aria-hidden viewBox="-110 -110 220 220">
      <defs>
        <radialGradient id={id + "body"} cx=".41" cy=".35" r=".67">
          <stop stopColor="#fff" stopOpacity=".64" />
          <stop offset=".16" stopColor="currentColor" stopOpacity=".73" />
          <stop offset=".58" stopColor="currentColor" stopOpacity=".06" />
          <stop offset=".77" stopColor="currentColor" stopOpacity=".24" />
          <stop offset=".93" stopColor="currentColor" stopOpacity=".8" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".05" />
        </radialGradient>
        <radialGradient id={id + "shine"}>
          <stop stopColor="white" />
          <stop offset=".25" stopColor="currentColor" stopOpacity=".9" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle fill={"url(#" + id + "body)"} r="73" />
      <g fill="none" stroke="currentColor">
        <circle r="103" strokeDasharray="1 5" opacity=".65" />
        <circle r="88" opacity=".28" />
        <g className="spin">
          <circle
            r="93"
            strokeDasharray="28 5 3 14 76 20 1 11"
            strokeWidth=".8"
          />
          <circle cx="88" r="3" fill="#fff" />
        </g>
        {[0, 1].map((k) => (
          <g key={k} className={k ? "spin inverse" : "spin"}>
            {Array.from({ length: 19 }, (_, i) => {
              const points = Array.from({ length: 121 }, (_, j) => {
                const a = (j * Math.PI) / 60,
                  r =
                    54 +
                    12 * Math.sin(nodes * a + i * 0.19) +
                    7 * Math.cos(a * 2 + i * 0.12) +
                    i * 0.4;
                return (
                  (j ? "L" : "M") +
                  (r * Math.cos(a)).toFixed(2) +
                  " " +
                  (r * Math.sin(a)).toFixed(2)
                );
              }).join("");
              return (
                <path
                  key={i}
                  d={points}
                  opacity={0.22 + i * 0.024}
                  stroke={i % 7 ? "currentColor" : "white"}
                  strokeWidth={0.62}
                />
              );
            })}
          </g>
        ))}
      </g>
      {[-34, 35].map((a) => (
        <g key={a} transform={"rotate(" + a + ")"}>
          <ellipse
            rx="108"
            ry="43"
            stroke="currentColor"
            opacity=".55"
            strokeWidth=".65"
            fill="none"
          />
          <circle r="2" cx="108" fill="#fff" />
        </g>
      ))}
      <path
        d="M0 -21L18 -10.5V10.5L0 21L-18 10.5V-10.5Z"
        stroke="currentColor"
        fill="none"
      />
      <circle r="38" fill={"url(#" + id + "shine)"} />
    </svg>
  );
});
export function Wave({ live }: { live: boolean }) {
  return (
    <span className={"wave" + (live ? " active" : "")} aria-hidden>
      {Array.from({ length: 19 }, (_, i) => (
        <i
          key={i}
          style={{
            height:
              3 +
              Math.abs(Math.sin(i * 2.2)) * Math.sin((i / 18) * Math.PI) * 14,
            animationDelay: -i * 0.15 + "s",
          }}
        />
      ))}
    </span>
  );
}
export function Stats({
  floor,
  limit,
  compare,
  predict,
  status,
}: {
  floor: Floor;
  limit: number;
  compare: () => void;
  predict: () => void;
  status: () => void;
}) {
  return (
    <div className="readouts">
      <button aria-label="Floor waste" onClick={compare}>
        <small>Floor waste</small>
        <b>{pc(floor.waste)}</b>
      </button>
      <button aria-label="24h closing forecast" onClick={predict}>
        <small>24h closing forecast</small>
        <b>{pc(floor.closing)}</b>
      </button>
      <div>
        <small>Recovery target</small>
        <b>{pc(limit)}</b>
      </div>
      <button aria-label="Stops vs target" onClick={status}>
        <small>Stops vs target</small>
        <b>
          {floor.stops ?? "—"}{" "}
          <span>/ {training.stops * floor.profiles.length}</span>
        </b>
      </button>
    </div>
  );
}
export function Cycle({
  profile,
  day,
  limit,
  compact = false,
  reduction,
  open,
}: {
  profile: Pick<Profile, "shift" | "daily"> & {
    machine: { name: string };
    line?: { end: string };
  };
  day: boolean;
  limit?: number;
  compact?: boolean;
  reduction: number;
  open?: () => void;
}) {
  const id = useId().replaceAll(":", "");
  const [cursor, mark] = useState<number | null>(null);
  const { actual, unfixed, fixed, length } = day
    ? profile.daily
    : profile.shift;
  const n = actual.length;
  const peak = Math.max(...actual, ...unfixed, limit ?? 1, 1),
    base = Math.min(...actual, ...fixed, limit ?? peak, peak - 1);
  const upper = Math.ceil((peak + 0.2) * 2) / 2,
    lower = Math.max(0, Math.floor((base - 0.25) * 2) / 2);
  const x = (i: number) => (i * 900) / length,
    y = (v: number) => 114 - (106 * (v - lower)) / (upper - lower);
  const path = (arr: number[], offset: number) =>
    arr.map((v, i) => (i ? "L" : "M") + x(i + offset) + " " + y(v)).join("");
  const now = actual.at(-1),
    closing = unfixed.at(-1),
    p = Math.min(length, cursor ?? n);
  const time = (i: number) =>
    new Date(Date.parse(profile.line!.end) + (i - n) * hour)
      .toISOString()
      .slice(11, 16);
  return (
    <section className="cycle" aria-label="Waste cycle chart">
      <div className="cycle-head">
        <b>
          {compact ? "Highest shift waste · " : ""}
          {profile.machine.name}{" "}
          <span> / {day ? "24h cycle" : "Shift"} · UTC</span>
        </b>
        <div className="cycle-key">
          <span>
            Actual <b>{pc(now)}</b>
          </span>
          <span>
            {compact ? "Closing" : "Unresolved"} <b>{pc(closing)}</b>
          </span>
          {!compact && (
            <span>
              Recovery <b>{pc(fixed.at(-1))}</b>
            </span>
          )}
        </div>
        {open && (
          <button aria-label="24h forecast" onClick={open}>
            <ChevronRight size={18} />
          </button>
        )}
      </div>
      {n > 0 ? (
        <>
          <div
            className="plot"
            onPointerLeave={() => mark(null)}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              mark(
                Math.min(
                  length,
                  Math.max(
                    1,
                    Math.round((length * (e.clientX - r.left)) / r.width),
                  ),
                ),
              );
            }}
            tabIndex={0}
            onBlur={() => mark(null)}
            onKeyDown={(e) => {
              if (e.key.startsWith("Arrow")) {
                e.preventDefault();
                mark(
                  Math.min(
                    length,
                    Math.max(1, p + (e.key === "ArrowLeft" ? -1 : 1)),
                  ),
                );
              }
            }}
          >
            {[upper, (upper + lower) / 2, lower].map((v, i) => (
              <span
                key={i}
                className="y-tick"
                style={{ top: 6 + i * 44 + "%" }}
              >
                {+v.toFixed(2)}%
              </span>
            ))}
            <svg viewBox="0 0 900 122" preserveAspectRatio="none" aria-hidden>
              <defs>
                <linearGradient id={id} x2="0" y2="1">
                  <stop stopColor="currentColor" stopOpacity=".36" />
                  <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
                </linearGradient>
              </defs>
              {[8, 61, 114].map((a) => (
                <path
                  key={a}
                  d={"M0 " + a + "H900"}
                  stroke="#ffffff21"
                  strokeDasharray="4 4"
                />
              ))}
              <path
                d={path(actual, 1) + " V122 H" + x(1) + "Z"}
                fill={"url(#" + id + ")"}
              />
              <g
                strokeWidth="2.5"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {limit !== undefined && (
                  <path
                    className="target-level"
                    d={"M0 " + y(limit) + "H900"}
                    stroke="#b5c6d8"
                    strokeWidth="1"
                    strokeDasharray="3 6"
                  />
                )}
                <path
                  className="observed"
                  d={path(actual, 1)}
                  stroke="currentColor"
                />
                <path
                  d={path(unfixed, n)}
                  stroke="#ffac52"
                  strokeDasharray="6 6"
                />
                {!compact && (
                  <path
                    d={path(fixed, n)}
                    stroke="#5de8bb"
                    strokeDasharray="3 5"
                  />
                )}
                <path
                  d={"M" + x(n) + " 2V120"}
                  stroke="currentColor"
                  strokeWidth="1"
                  strokeDasharray="2 4"
                />
              </g>
            </svg>
            {now != null && (
              <i
                style={{
                  left: (100 * n) / length + "%",
                  top: (100 * y(now)) / 122 + "%",
                }}
              />
            )}
            {cursor != null && (
              <output
                style={{
                  left: Math.min(86, Math.max(15, (p * 100) / length)) + "%",
                }}
              >
                {time(p)} · {pc(p <= n ? actual[p - 1] : unfixed[p - n])}
                {p > n && !compact ? " / " + pc(fixed[p - n]) : ""}
              </output>
            )}
          </div>
          <div className="time-axis">
            {Array.from({ length: 5 }, (_, i) => (
              <span key={i}>
                {day && i === 4 ? "24:00" : time((length * i) / 4)}
              </span>
            ))}
          </div>
          {!compact && (
            <small>
              {limit != null && "Target " + pc(limit) + " · "}
              {time(n)} actual cutoff · {reduction}% lower future waste at the
              same volume · Simulated
            </small>
          )}
          {!unfixed.length && (
            <small>Closing estimate needs three complete hours.</small>
          )}
        </>
      ) : (
        <small>Waiting for complete hourly reports</small>
      )}
    </section>
  );
}
export function Comparison({ floor, limit }: { floor: Floor; limit: number }) {
  const max =
    Math.max(limit, ...floor.profiles.map((v) => v.line?.rate || 0)) * 1.14;
  return (
    <>
      <h2>Current waste by line</h2>
      <ul aria-label="Line waste comparison" className="compare">
        {floor.profiles.map(({ line, machine }) => (
          <li key={machine.id}>
            <b>{machine.name}</b>
            <div>
              <i
                style={{
                  width: (100 * (line?.rate || 0)) / max + "%",
                  background: line && line.rate > limit ? "#ff636f" : "#63e5ee",
                }}
              />
              <em style={{ left: (100 * limit) / max + "%" }} />
            </div>
            <strong>{pc(line?.rate)}</strong>
            <small>Target {pc(limit)}</small>
          </li>
        ))}
      </ul>
    </>
  );
}
export function Notices({
  agent,
  floor,
  limit,
  act,
  countdown,
  defer,
  incident,
  dismissed,
}: {
  countdown?: number;
  incident?: import("./incidents").Incident;
  defer: () => void;
  dismissed: { current: string[] };
  agent: Agent;
  floor: Floor;
  limit: number;
  act: (p: Profile, quality: boolean) => void;
}) {
  const [hidden, hide] = useState<string[]>(dismissed.current);
  useEffect(() => {
    dismissed.current = hidden;
  }, [hidden]);
  const [opened, show] = useState(false);
  const losses = floor.losses,
    issues = floor.issues;
  const notices = [
    ...losses.map((p) => ({ p, quality: false })),
    ...issues.map((p) => ({ p, quality: true })),
  ].map((a) => ({
    ...a,
    key: JSON.stringify([
      a.p.machine.id,
      a.quality,
      a.p.line?.start,
      a.quality
        ? [a.p.defect, a.p.signals.quality, a.p.current]
        : [a.p.line?.rate, limit],
    ]),
  }));
  const available = notices.filter((a) => !hidden.includes(a.key));
  const active =
    (incident &&
      notices.find(
        (a) =>
          a.p.machine.id === incident.profile.machine.id &&
          a.quality === incident.quality,
      )) ||
    (opened ? notices : available).find(
      (a) => a.quality === (agent === "Quality"),
    ) ||
    (opened ? notices : available)[0];
  useEffect(() => {
    hide((h) => h.filter((k) => notices.some((n) => n.key === k)));
  }, [JSON.stringify(notices.map((n) => n.key))]);
  if (!notices.length) return null;
  if (!active)
    return (
      <button className="recall" onClick={() => show(true)}>
        Alerts · {notices.length}
      </button>
    );
  const { quality, p } = active;
  const other = (opened ? notices : available).find(
    (a) => a.quality !== quality,
  );
  const dismiss = () => {
    hide((h) => [
      ...new Set([
        ...h,
        ...notices
          .filter((a) => (!quality ? !a.quality : a.key === active.key))
          .map((a) => a.key),
      ]),
    ]);
    show(false);
  };
  return (
    <aside role="alert" className={"notice " + (quality ? "violet" : "")}>
      {quality ? <ScanEye size={18} /> : <AlertTriangle size={17} />}
      <div>
        <b>
          {quality
            ? "Quality · " +
              p.machine.name +
              " · " +
              (p.defect || "Review source")
            : "Waste · " +
              losses
                .map((x) => x.machine.name + " " + pc(x.line?.rate))
                .join(" / ")}
        </b>
        <small>
          {quality
            ? p.spike
              ? pc(p.previous) + " → " + pc(p.current) + " · latest hour"
              : pc(p.signals.quality) + " / " + pc(training.quality) + " target"
            : "Target " + pc(limit)}
        </small>
      </div>
      <button
        aria-label={
          quality ? "Investigate quality" : "Investigate " + p.machine.name
        }
        onClick={() => act(p, quality)}
      >
        Technical <ArrowRight size={14} />
      </button>
      <button aria-label="Dismiss alert" onClick={dismiss}>
        <X size={15} />
      </button>
      {countdown !== undefined && (
        <button className="defer" onClick={defer}>
          Technical in {countdown}s · Stay here
        </button>
      )}
      {other && (
        <button
          className="alternate"
          onClick={() => act(other.p, other.quality)}
        >
          {other.quality
            ? "Quality · " +
              other.p.machine.name +
              " · " +
              (other.p.defect || "Check data")
            : "Waste · " +
              other.p.machine.name +
              " · " +
              pc(other.p.line?.rate)}{" "}
          <ArrowRight size={13} />
        </button>
      )}
    </aside>
  );
}
