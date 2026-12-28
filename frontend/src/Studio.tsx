import { useEffect, useState, useRef } from "react";
import { Activity, AudioLines, Expand, Minimize } from "lucide-react";
import { type Equipment, type Case } from "./main";
import { date, fmt, type WindowRange } from "./presentation";
import { readRows, type Row, value } from "./factory";
import { reconciled, spikeLabel, spikes, spikeRule } from "./briefing";
import { answer, type Reply } from "./tools";
import { phrasing } from "./phrasing";
import { Voice, useVoice } from "./Voice";
import { useBook, opening, routeCommand, horizon } from "./operatorModel";
import { Diagnosis } from "./Diagnose";
import { Log, Outlook } from "./Outlook";
import "./studio.css";
const tabs = ["Briefing", "Status", "Diagnose", "Categories", "Forecast", "Log"] as const;
type View = (typeof tabs)[number];
type Props = {
  items: Equipment[];
  range: WindowRange;
  current: Equipment;
  role: string;
  enabled: boolean;
  active?: Case;
  open: (eq: string, id: string) => void;
};
export function Studio(p: Props) {
  const [rows, set] = useState<Row[]>([]),
    [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    readRows(p.items, p.range, ["rate", "stops", "downtime"])
      .then((data) => {
        if (live) set(data);
      })
      .catch(() => {
        if (live) fail("Unable to reconcile the selected window.");
      });
    return () => {
      live = false;
    };
  }, [p.items, p.range]);
  return rows.length ? <Console {...p} rows={rows} /> : <p>{error || "Reconciling line evidence…"}</p>;
}
function Console({ items, current, range, role, enabled, active, open, rows }: Props & { rows: Row[] }) {
  const intro = opening(rows, range);
  const [row, focus] = useState(
    active ? rows.find((r) => r.machine.id === current.id) || intro.row : intro.row,
  );
  const [picks, savePick] = useState<Record<string, string>>(() =>
    active ? { [current.id]: active.id } : {},
  );
  const [view, scene] = useState<View>(active ? "Diagnose" : "Briefing");
  const [speech, say] = useState(
    active ? "Review the selected case and confirm the observed channel." : intro.text,
  );
  const [last, remember] = useState<Reply>(),
    [busy, wait] = useState(false),
    [full, expand] = useState(false);
  const [questions, save] = useState<string[]>([]);
  const voice = useVoice(),
    technical = view === "Diagnose",
    lib = useBook(row.machine.id, role);
  const board = useRef<HTMLDivElement>(null);
  const usable = (r: Row) => reconciled([r], range);
  const name = row.machine.name;
  const description = (r: Row) =>
    r.machine.name +
    " · " +
    (usable(r)
      ? fmt(value(r, "units")) +
        " waste units across " +
        fmt(value(r, "production")) +
        " produced · " +
        fmt(value(r, "rate"), true)
      : "Incomplete window. Check data health.");
  const tagList = (r: Row) => (usable(r) ? r.k?.pareto || [] : []);
  const handoff = (id: string) => open(row.machine.id, id);
  function change(next: View, r = row) {
    voice.stop();
    scene(next);
    if (next === "Briefing") r = intro.row;
    if (r !== row) {
      remember(undefined);
      focus(r);
    }
    const projection = next === "Forecast" ? horizon([r], range, 0) : null;
    say(
      {
        Briefing: intro.text,
        Status: description(r),
        Diagnose:
          r.machine.name +
          " · Check the measured case, tag and channel. A signal alone cannot prove a cause.",
        Categories:
          r.machine.name + " · Compare observed tag counts with published review paths. Tags can overlap.",
        Forecast:
          r.machine.name +
          (projection
            ? " · Projected rate at eight hours is " + fmt(projection.forecasts[7].rate, true) + "."
            : " · Insufficient aligned hourly history."),
        Log:
          r.machine.name + " · Check the original report and independent review before comparing outcomes.",
      }[next],
    );
  }
  async function ask(s: string) {
    const question = s.trim();
    save((prev) => [question, ...prev].slice(0, 5));
    const normalized = phrasing(question, items);
    const route = routeCommand(normalized);
    if (route === "hold") {
      say("No changes made. Use the case controls for a reviewed action.");
      return;
    }
    if (route) {
      change(route, route === "Status" && /top losses/i.test(s) ? intro.row : row);
      return;
    }
    const match = items.find((m) =>
      [m.name, m.code].some((n) =>
        ["", "show ", "inspect ", "diagnose ", "status of ", "investigate "].some(
          (prefix) => normalized.replace(/[?.!]$/, "") === prefix + n.toLowerCase(),
        ),
      ),
    );
    if (match) {
      change(
        /^(inspect|diagnose|investigate)/.test(normalized) ? "Diagnose" : "Status",
        rows.find((r) => r.machine.id === match.id),
      );
      return;
    }
    wait(true);
    try {
      const reply = await answer(question, { current: row.machine, items, range, canDraft: false }, last);
      remember(reply);
      say(reply.text);
      const target = rows.find((r) => r.machine.id === reply.machine.id);
      if (target) focus(target);
      scene(reply.intent === "guidance" ? "Diagnose" : reply.intent === "tags" ? "Categories" : "Status");
    } catch {
      say("Evidence unavailable. Choose the line and time again.");
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!full) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") expand(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [full]);
  return (
    <div
      ref={board}
      className={"studio" + (technical ? " tech" : "") + (full ? " st-wide" : "")}
      aria-label="Operator console"
      role="region"
    >
      <div className="st-top">
        <strong>
          <Activity size={17} /> Operator mode
        </strong>
        <small>
          Synthetic · {date(range.start)} – {date(range.end)}
        </small>
        <button aria-label={full ? "Exit focus mode" : "Focus mode"} onClick={() => expand(!full)}>
          {full ? <Minimize size={16} /> : <Expand size={16} />}
        </button>
      </div>
      <div className="st-tabs">
        {tabs.map((t) => (
          <button disabled={busy} aria-pressed={view === t} key={t} onClick={() => change(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className={"st-hero " + (view === "Briefing" ? "st-lead" : "")}>
        <div
          className={"st-orb " + (voice.listening || voice.playing || busy ? "pulse" : "")}
          aria-hidden="true"
        >
          <AudioLines />
        </div>
        <div>
          <span>
            {technical ? "TECHNICAL AGENT" : "WASTE AGENT"} ·{" "}
            {busy ? "REVIEWING" : voice.listening ? "LISTENING" : name}
          </span>
          <p aria-live="polite">{speech}</p>
        </div>
      </div>
      <Voice voice={voice} ask={ask} busy={busy} text={speech} technical={technical} />
      <div className="st-lines">
        {rows.map((r) => (
          <button
            key={r.machine.id}
            disabled={busy}
            aria-pressed={row === r}
            onClick={() => change(view === "Briefing" ? "Status" : view, r)}
          >
            <b>{r.machine.name}</b>
            <strong>{usable(r) ? fmt(value(r, "rate"), true) : "N/A"}</strong>
            <small>
              {usable(r)
                ? fmt(value(r, "units")) +
                  " waste · " +
                  (value(r, "stops") === null
                    ? "Stop data unavailable"
                    : fmt(value(r, "stops")) + (value(r, "stops") === 1 ? " stop" : " stops"))
                : "Check coverage"}
            </small>
            {spikes(r, range).items.length > 0 && (
              <small className="st-caution">{spikes(r, range).items.length} hourly spikes for review</small>
            )}
          </button>
        ))}
      </div>
      {view === "Briefing" && (
        <div className="st-actions">
          {["What are my top losses?", "Bring in technical agent", "8-hour forecast", "Waste categories"].map(
            (q) => (
              <button key={q} disabled={busy} onClick={() => ask(q)}>
                {q}
              </button>
            ),
          )}
        </div>
      )}
      {view === "Status" && (
        <div className="studio-split">
          <div>
            <h3>{name} · Recorded evidence</h3>
            <p>{description(row)}</p>
            <p>
              {fmt(value(row, "stops"))} unplanned stops · {fmt(value(row, "downtime"))} min downtime
            </p>
            <details>
              <summary>Hourly review signals</summary>
              <p>{spikeLabel(row, range)}</p>
              <small>{spikeRule}</small>
            </details>
            <details>
              <summary>Source reports ({row.k?.reports.length || 0})</summary>
              {row.k?.reports.map((r) => (
                <p key={r.report_id}>
                  {date(r.starts_at)} · {r.waste}/{r.production} · {r.report_id}
                </p>
              ))}
            </details>
          </div>
          <div>
            <h3>Tagged losses</h3>
            {!tagList(row).length && <p>Tag coverage unavailable.</p>}
            {tagList(row).map((t) => (
              <p key={t.defect_id}>
                {t.defect_id} · {fmt(t.quantity)} tags · {fmt(t.share_of_tag_counts, true)} of tags
              </p>
            ))}
            <button onClick={() => change("Diagnose")}>Bring in Technical Agent</button>
          </div>
        </div>
      )}
      {view === "Categories" && (
        <div className="studio-split">
          <div>
            <h3>Tag frequency</h3>
            {!tagList(row).length && <p>Tag evidence unavailable.</p>}
            {tagList(row).map((t) => (
              <p key={t.defect_id}>
                {t.defect_id} · {fmt(t.quantity)} observations · {fmt(t.share_of_tag_counts, true)} of tags
              </p>
            ))}
          </div>
          <div>
            <h3>Library routing</h3>
            {!lib.result?.book && <p>{lib.failure || "No active paths available."}</p>}
            {Object.values(lib.result?.book?.mappings || {}).map((m) => (
              <p key={m.tag + m.channel}>
                {m.tag} · Channel {m.channel} · {m.priority} · {m.actions.length} possible causes
              </p>
            ))}
            <small>Reference priority only. Report tags do not identify a channel here.</small>
          </div>
        </div>
      )}
      {view === "Diagnose" && (
        <Diagnosis
          key={row.machine.id}
          initial={picks[row.machine.id]}
          onPick={(id) => savePick({ ...picks, [row.machine.id]: id })}
          row={row}
          library={lib}
          role={role}
          enabled={enabled}
          open={handoff}
          onSpeak={(s) => voice.speak(s, true)}
        />
      )}
      {view === "Forecast" && <Outlook rows={rows} focus={row} range={range} />}
      {view === "Log" && <Log key={row.machine.id} focus={row} open={handoff} />}
      {questions.length > 0 && (
        <details className="st-recent">
          <summary>Recent questions</summary>
          {questions.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
        </details>
      )}
    </div>
  );
}
