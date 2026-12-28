import { useState, useImperativeHandle, type Ref } from "react";
import { MessagesSquare, ArrowRight } from "lucide-react";
import { date, fmt } from "./presentation";
import type { Line } from "./Team";
import "./shift-review.css";
import { projectionText } from "./Prediction";
import { decisionQuery } from "./shiftQuery";

type Crossing = { hours: number | null; at: string | null; limit: number };
type Lead = {
  tag: string;
  channel: string;
  lead: boolean;
  reasons: string[];
  reports: string[];
  component: string;
  hypothesis: string;
  inspection: string;
  action: string;
};
export type DecisionReview = {
  estimate?: import("./Prediction").Estimate | null;
  triggers: string[];
  outlook: {
    available: boolean;
    additional: number | null;
    warning: Crossing;
    critical: Crossing;
    alternatives: { tag: string; rate: number; saved: number }[];
    scenarios: { delay: number; rate: number; saved: number }[];
    samples: number;
    mae: number | null;
    flat_mae: number | null;
    caution: boolean;
  };
  waste_leaders: string[];
  quality_leaders: string[];
  hold: string | null;
  step: string;
  candidates: Lead[];
  previous_hour: number | null;
  latest_hour: number;
};

function crossing(name: string, c: Crossing, available: boolean) {
  const label = name + " (" + c.limit + "%)";
  if (c.hours === 0) return label + " already reached";
  if (c.hours !== null) return label + " projected at " + date(c.at);
  return label + (available ? " not projected this shift" : " not reached at cutoff");
}
function confidence(l: Line) {
  const o = l.decision.outlook;
  if (!o.available) return l.remaining ? "Three complete hours are required." : "This shift has ended.";
  const errors = o.samples
    ? o.samples +
      " one-hour checks. Mean absolute error in percentage points was " +
      o.mae +
      " versus " +
      o.flat_mae +
      " for a flat rate."
    : "No earlier one-hour check available.";
  return (
    projectionText(l) +
    " " +
    errors +
    (o.samples && o.caution ? " The flat rate performed better." : "") +
    " These checks compare recent pace with a flat rate."
  );
}
function lead(c: Lead) {
  return (
    c.tag +
    " · " +
    c.component +
    " · " +
    c.hypothesis +
    ". " +
    c.reports.length +
    " matching hours. " +
    (c.reasons.join(" / ") || "Published checklist order.")
  );
}
const list = (names: string[]) => names.join(", ") || "unconfirmed";
export function explainDecision(l: Line, topic: string) {
  const d = l.decision,
    o = d.outlook;
  if (topic === "risk")
    return (
      projectionText(l) +
      " At recent pace · " +
      crossing("Warning", o.warning, o.available) +
      ". " +
      crossing("Critical", o.critical, o.available) +
      ". " +
      (o.available
        ? "At the recent pace, expect about " +
          fmt(o.additional) +
          " more waste units by " +
          date(l.finish) +
          "."
        : confidence(l))
    );
  if (topic === "scenario")
    return !o.available
      ? confidence(l)
      : "Shift end at current pace " +
          fmt(l.forecast, true) +
          ". With 20% less future waste and unchanged production, " +
          o.scenarios
            .map(
              (s) =>
                (s.delay ? "after one hour" : "starting now") +
                " " +
                fmt(s.rate, true) +
                " (" +
                fmt(s.saved) +
                " units avoided)",
            )
            .join(", ") +
          ". " +
          (o.alternatives.length
            ? "Targeting one defect alone at 20% reduction gives " +
              o.alternatives.map((t) => t.tag + " " + fmt(t.rate, true)).join(", ") +
              ". Do not add overlapping tags. "
            : "") +
          "Illustrative only.";
  if (topic === "confidence") return confidence(l);
  if (topic === "evidence")
    return (
      "Waste leaders · " +
      list(d.waste_leaders) +
      ". Inspection leaders · " +
      list(d.quality_leaders) +
      ". " +
      d.step
    );
  return d.candidates.length ? lead(d.candidates[0]) + " " + d.step + " Cause unconfirmed." : d.step;
}
export type Discussion = {
  prompt: () => string | undefined;
  observe: (q: string) => string | undefined;
  answer: (topic: string) => string;
};
export function DecisionPanel({
  discussion,
  line,
  name,
  busy,
  ask,
  handoff,
}: {
  discussion: Ref<Discussion>;
  line: Line;
  name: string;
  busy: boolean;
  ask: (s: string) => void;
  handoff: (notes: string[]) => void;
}) {
  const [open, toggle] = useState(false),
    [tag, select] = useState(""),
    [channel, choose] = useState(""),
    [pause, hold] = useState(false);
  const d = line.decision,
    o = d.outlook;
  const tags = [...new Set(d.candidates.map((c) => c.tag))];
  const channels = [...new Set(d.candidates.filter((c) => c.tag === tag).map((c) => c.channel))];
  const ranked = d.candidates.filter((c) => (!tag || c.tag === tag) && (!channel || c.channel === channel));
  const first = ranked[0];
  const [follow, show] = useState("");
  function answer(topic: string) {
    if (topic !== "lead") return explainDecision(line, topic);
    if (pause) return "Check the sample with Quality before choosing a station.";
    if (!first) return d.step;
    return lead(first) + " " + first.inspection + " Confirm the physical observation. Cause unconfirmed.";
  }
  function observe(q: string) {
    const corrected = q.replace(/^(?:actually|correction|sorry|i meant|nahi|mera matlab)[, ]+/, "");
    const observed = corrected
      .match(/^(?:sample (?:shows |par )?|defect )?(d-[a-z])(?: hai)?$/i)?.[1]
      ?.toUpperCase();
    const ch = corrected.match(/^channel (\d+)(?: hai)?$/)?.[1];
    const uncertain = open && /^(?:not sure|unsure|pata nahi|yaqeen nahi)$/.test(q);
    if (!observed && !ch && !uncertain) return;
    if (busy) return "Refresh the evidence before continuing.";
    toggle(true);
    if (d.hold) return d.step;
    if (uncertain || (observed && !tags.includes(observed)) || (ch && !channels.includes(ch))) {
      select("");
      choose("");
      hold(true);
      return "Pause for a classified defect and matching channel. Confirm the sample with Quality.";
    }
    hold(false);
    if (observed) {
      select(observed);
      choose("");
      return observed + " · Which channel did you verify?";
    }
    if (ch) {
      choose(ch);
      const path = d.candidates.find((c) => c.tag === tag && c.channel === ch);
      return path
        ? path.component + " · " + path.inspection + " Confirm against the measured case. Cause unconfirmed."
        : d.step;
    }
  }
  function prompt() {
    if (!open) return;
    if (d.hold) return d.step;
    if (pause) return "Pause and obtain a classified sample with Quality.";
    if (!tag) return "Which defect did you observe on the sample?";
    if (!channel) return "Which channel did you verify for " + tag + "?";
    return first.component + " · " + first.inspection + " Confirm against the measured case.";
  }
  useImperativeHandle(discussion, () => ({ answer, observe, prompt }));
  const rise = d.triggers.includes("rise");
  const alert = d.triggers.length > 0;
  const trigger = rise
    ? "Hourly waste rose from " + fmt(d.previous_hour, true) + " to " + fmt(d.latest_hour, true) + "."
    : crossing(
        o.critical.hours !== null ? "Critical" : "Warning",
        o.critical.hours !== null ? o.critical : o.warning,
        o.available,
      ) + ".";
  const notes = [
    "Operator reported " + tag + " on channel " + channel + " in the briefing. Reconfirm against the case.",
    ...(first ? [lead(first)] : []),
  ];
  const reset = () => {
    select("");
    choose("");
    hold(false);
  };
  return (
    <section className="dr" aria-label="Shift decision">
      <div className="dr-bar">
        <div>
          <b>
            <MessagesSquare size={16} />
            {name} · {alert ? "Advisory investigation opened" : "Monitoring"}
          </b>
          <span>
            {alert ? trigger : "No automatic trigger."}{" "}
            {o.available ? "≈ " + fmt(o.additional) + " more waste units at this pace." : confidence(line)}{" "}
            {d.hold ? "Evidence needs review." : ""}
          </span>
        </div>
        <button aria-expanded={open} onClick={() => toggle(!open)}>
          {open ? "Hide discussion" : "Review with agents"}
        </button>
      </div>
      {open && (
        <div className="dr-work">
          <div className="dr-chat" aria-live="polite">
            <div>
              <b>Waste</b>
              <p>{explainDecision(line, "risk")}</p>
            </div>
            <div>
              <b>Quality</b>
              <p>
                Waste leaders · {list(d.waste_leaders)}. Inspection leaders · {list(d.quality_leaders)}.{" "}
                {d.hold
                  ? "I cannot confirm a shared path."
                  : "Same-hour evidence supports a check. A sample is still required."}
              </p>
            </div>
            {(tag || pause) && (
              <div className="dr-reply">
                <b>Operator</b>
                <p>
                  {tag}
                  {channel ? " · Channel " + channel : ""}
                  {pause ? " · Unsure" : ""}
                </p>
              </div>
            )}
            <div>
              <b>Technical</b>
              <p>
                {pause
                  ? "Pause here. Obtain a classified sample and confirm its channel with a reviewer."
                  : d.hold
                    ? d.step
                    : !tag
                      ? "Which defect did you observe on the sample?"
                      : !channel
                        ? "Which channel did you verify for " + tag + "?"
                        : first.inspection + " Record findings only against a measured case."}
              </p>
            </div>
            <div className="dr-options">
              {!pause &&
                !d.hold &&
                (!tag ? (
                  tags.map((t) => (
                    <button key={t} onClick={() => select(t)}>
                      {t}
                    </button>
                  ))
                ) : !channel ? (
                  channels.map((c) => (
                    <button key={c} onClick={() => choose(c)}>
                      Channel {c}
                    </button>
                  ))
                ) : (
                  <button disabled={busy} onClick={() => handoff(notes)}>
                    Review station <ArrowRight size={14} />
                  </button>
                ))}
              {!pause && !d.hold && <button onClick={() => hold(true)}>Unsure</button>}
              {(tag || pause) && <button onClick={reset}>Start again</button>}
            </div>
            {!pause && first && tag && channel && (
              <div className="cc-route" aria-label="Station sequence">
                <b>Inspection path · channel {channel}</b>
                <ol>
                  {ranked.map((c, i) => (
                    <li key={c.action} aria-current={i === 0 ? "step" : undefined}>
                      {c.component}
                    </li>
                  ))}
                </ol>
                <small>Highlighted station is a hypothesis. Confirm against the measured case.</small>
              </div>
            )}
            {!pause && first && (
              <details>
                <summary>Ranked hypotheses · {ranked.length}</summary>
                <small>
                  Shared leaders first, then matched hours, published pair signals and checklist order. Causes
                  remain unconfirmed.
                </small>
                <ol>
                  {ranked.map((c) => (
                    <li key={c.tag + c.channel + c.action}>
                      {lead(c)}
                      <small>
                        Channel {c.channel} ·{" "}
                        {line.reports
                          .filter((r) => c.reports.includes(r.id))
                          .map((r) => date(r.at).slice(11, 16))
                          .join(", ") + " UTC"}
                      </small>
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>
          <div className="dr-options-panel">
            <b>Shift end · {date(line.finish)}</b>
            {o.available && (
              <>
                <p>Recent pace scenario · if future waste falls 20% at unchanged production</p>
                <table>
                  <thead>
                    <tr>
                      <th>Response</th>
                      <th>Rate</th>
                      <th>Units saved</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Unchanged</td>
                      <td>{fmt(line.forecast, true)}</td>
                      <td>—</td>
                    </tr>
                    {o.scenarios.map((s) => (
                      <tr key={s.delay}>
                        <td>{s.delay ? "After 1 hour" : "Act now"}</td>
                        <td>{fmt(s.rate, true)}</td>
                        <td>{fmt(s.saved)}</td>
                      </tr>
                    ))}
                    {o.alternatives.map((s) => (
                      <tr key={s.tag}>
                        <td>{s.tag} only</td>
                        <td>{fmt(s.rate, true)}</td>
                        <td>{fmt(s.saved)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <small>
                  Each row is a separate assumption. Tag counts can overlap. No action effect is established.
                </small>
              </>
            )}
            <p>{confidence(line)}</p>
            <div className="dr-options">
              {["Do the agents agree?", "What if we wait?", "Why this station?"].map((q) => (
                <button
                  key={q}
                  disabled={busy}
                  onClick={() => {
                    show(decisionQuery(q)?.topic || "");
                    ask(q);
                  }}
                >
                  {q}
                </button>
              ))}
            </div>
            {follow && <p role="status">{answer(follow)}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
