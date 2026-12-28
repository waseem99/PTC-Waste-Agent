import { useState, useEffect } from "react";
import { request } from "./auth";
import { date } from "./presentation";
import type { Case, Page } from "./main";
import type { Row } from "./factory";
import type { useBook } from "./operatorModel";
import { Progress } from "./FollowUp";
import { nextDecision, type Packet, type Draft } from "./continuity";
import { explain, history } from "./advice";
import { GuidedCheck, Rehearsal } from "./GuidedCheck";
import { BranchTree } from "./Activity";
import { Index } from "./BookReview";

const zones = ["Intake", "Transfer", "Inspection", "Output"];
function Diagram({
  focus,
  select,
  alternatives,
}: {
  focus: string;
  select: (name: string) => void;
  alternatives: string[];
}) {
  return (
    <svg viewBox="0 0 640 250" role="group" aria-label="Explore training stations">
      <g role="img" aria-label={"Training schematic · " + focus}>
        <title>{focus}</title>
      </g>
      <defs>
        <pattern id="sg" width="16" height="16" patternUnits="userSpaceOnUse">
          <path d="M0 16V0H16" stroke="#213e4a" strokeWidth="1" fill="none" />
        </pattern>
      </defs>
      <rect width="640" height="250" fill="url(#sg)" />
      <g stroke="#517683" strokeWidth="2" fill="#15333e">
        <rect x="30" y="158" width="580" height="28" rx="14" />
        {[56, 221, 405, 566].map((x) => (
          <path key={x} d={"M" + x + " 186v35h12v-35"} />
        ))}
        {Array.from({ length: 23 }, (_, i) => (
          <circle key={i} cx={48 + 24.7 * i} cy="172" r="7" />
        ))}
      </g>
      {zones.map((zone, i) => {
        const on = focus === zone,
          col = on ? "#ffc66e" : alternatives.includes(zone) ? "#ed9ea6" : "#82c7cb";
        return (
          <g
            key={zone}
            className="st-zone"
            tabIndex={0}
            role="button"
            aria-label={"Explore " + zone}
            aria-pressed={on}
            onClick={() => select(zone)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                select(zone);
              }
            }}
            transform={"translate(" + (94 + i * 150) + ",0)"}
            stroke={col}
            strokeWidth="2"
            fill={on ? "#433629" : "#133443"}
          >
            {on && <rect x="-70" y="10" width="140" height="225" rx="9" opacity=".55" />}
            <text y="38" fontSize="16" fontWeight="600" textAnchor="middle" stroke="none" fill={col}>
              {zone}
            </text>
            <path d="M0 47v22" strokeDasharray="4 3" />
            {on && (
              <>
                <path
                  d="M-65 86V65h19M46 65h19v21M65 139v19H46M-46 158h-19v-19"
                  fill="none"
                  strokeWidth="3"
                />
                <text y="209" fontSize="12" fontWeight="700" textAnchor="middle" stroke="none" fill={col}>
                  SELECTED
                </text>
              </>
            )}
            {
              [
                <g>
                  <path d="M-51 74H51L16 114v20h-32v-20Z" />
                  <path d="M-40 85h80M-17 114h34M-47 81v77M47 81v77" />
                </g>,
                <g>
                  <rect x="-57" y="84" width="114" height="67" rx="6" />
                  {[-32, 0, 32].map((x) => (
                    <g key={x}>
                      <circle cx={x} cy="115" r="14" />
                      <circle cx={x} cy="115" r="5" />
                    </g>
                  ))}
                  <path d="M-47 140h94" />
                </g>,
                <g>
                  <path d="M-48 158V80h96v78M-29 80V69h58v11" />
                  <rect x="-19" y="84" width="38" height="27" rx="5" />
                  <circle cy="97" r="8" />
                  <path d="M-8 112l-24 40h64L8 112" opacity=".5" />
                </g>,
                <g>
                  {[-38, 0, 38].map((x) => (
                    <rect key={x} x={x - 16} y="118" width="32" height="39" rx="3" />
                  ))}
                  <path d="M-49 100h97l-13-12m13 12-13 12" fill="none" />
                </g>,
              ][i]
            }
          </g>
        );
      })}
    </svg>
  );
}
type Props = {
  onSaved: () => void;
  row: Row;
  library: ReturnType<typeof useBook>;
  role: string;
  enabled: boolean;
  open: (id: string) => void;
  initial?: string;
  packet?: Packet;
  obsolete?: boolean;
  draft?: Draft;
  onPick: (id: string) => void;
  onSpeak: (s: string) => void;
};
type Detail = {
  case: Case & { defect_id?: string };
  verification_candidates: { report_id: string; passed: boolean }[];
  evaluations: { report_ids: string[] }[];
};
export function Diagnosis(p: Props) {
  const { result, failure, reload } = p.library,
    id = p.row.machine.id;
  const [demo, preview] = useState(false);
  const [guided, guide] = useState(false);
  const [reading, enter] = useState(""),
    [comparison, contrast] = useState("");
  const [cases, list] = useState<Case[]>([]),
    [cid, pick] = useState(p.initial || ""),
    [detail, load] = useState<Detail>();
  const [inspect, show] = useState(""),
    [observed, reportEvent] = useState<string>();
  const [tag, choose] = useState(""),
    [sku, product] = useState("Sample A"),
    [event, mark] = useState(""),
    [evidence, note] = useState(""),
    [reason, refer] = useState("Unknown");
  const [same, match] = useState(false),
    [ok, quality] = useState(false),
    [busy, lock] = useState(false),
    [msg, tell] = useState("");
  useEffect(() => {
    let live = true;
    request<Page<Case>>("/cases?limit=100&equipment_id=" + encodeURIComponent(id))
      .then((r) => {
        if (live) list(r.items.filter((c) => c.origin === "automatic" && c.status !== "closed"));
      })
      .catch(() => {
        if (live) tell("Case list unavailable.");
      });
    return () => {
      live = false;
    };
  }, [id]);
  useEffect(() => {
    let live = true;
    preview(false);
    guide(false);
    load(undefined);
    show("");
    reportEvent(undefined);
    note("");
    product("Sample A");
    quality(false);
    match(false);
    refer("Unknown");
    mark("");
    choose("");
    if (cid)
      request<Detail>("/cases/" + encodeURIComponent(cid))
        .then((v) => {
          if (live) load(v);
        })
        .catch(() => {
          if (live) tell("Case unavailable.");
        });
    return () => {
      live = false;
    };
  }, [cid]);
  const version = result?.runs[cid]?.version;
  useEffect(() => {
    enter("");
    contrast("");
    note("");
    reportEvent(undefined);
  }, [cid, version]);
  useEffect(() => {
    const draft = p.draft;
    if (!draft || draft.id !== cid || draft.version !== version) return;
    if (draft.event === undefined && draft.value === undefined) {
      enter("");
      reportEvent(undefined);
      contrast("");
    }
    if (draft.event !== undefined) reportEvent(draft.event);
    if (draft.value !== undefined) enter(String(draft.value));
    note("");
  }, [p.draft, cid, version]);
  if (!result) return <p>{failure || "Reading procedure history…"}</p>;
  const c = detail?.case.id === cid && cases.some((a) => a.id === cid) ? detail.case : undefined,
    saved = result.runs[cid],
    restart = saved && c?.status === "investigating" && c.row_version !== saved.case_version;
  const session = restart ? undefined : saved;
  const book = session ? session.pinned : result.book;
  const mappings = Object.values(book?.mappings || {});
  const selected = mappings.find((m) => m.channel + "-" + m.tag === tag);
  const advisory = p.packet?.order
    ?.filter((a) => a.tag === selected?.tag && a.channel === selected?.channel)
    .map((a) => a.action);
  const previewOrder =
    selected &&
    advisory &&
    advisory.length === selected.actions.length &&
    selected.actions.every((key) => advisory.includes(key))
      ? advisory
      : selected?.actions;
  const stale = p.obsolete || (p.packet?.snapshot && p.packet.edition !== result.edition);
  const q = session?.queue[session.index],
    key = q?.id || previewOrder?.[0],
    path = key && book?.actions[key],
    phase = session?.phase;
  const writable =
    p.enabled &&
    c?.status === "investigating" &&
    (p.role === "manager" || (p.role === "operator" && c.owner === "demo-operator"));
  const report = detail?.verification_candidates[0];
  const d = session?.decision,
    pulse = result.pulse[cid];
  const origin = p.packet?.reports.find((r) => c?.starts_at && Date.parse(r.at) === Date.parse(c.starts_at));
  const mismatch =
    p.packet &&
    !!c &&
    (!origin ||
      p.packet.edition !== (session?.scope.edition ?? result.edition) ||
      !!(session?.baseline && origin && !session.baseline.includes(origin.id)));
  const held = d?.status === "deviation";
  const uncommitted = !!reading.trim() || (observed !== undefined && observed !== session?.event);
  const incomplete =
    held ||
    d?.status === "missing" ||
    uncommitted ||
    !!(d?.comparison && (!comparison.trim() || comparison.trim() === evidence.trim()));
  const badReading = !/^(?:0|[1-9]\d?|100)$/.test(reading);
  const candidates = session?.queue.slice(session.index) ?? [];
  async function step(operation: string) {
    if (!c || !result) return;
    lock(true);
    tell("");
    try {
      await request("/demo/studio/steps", {
        role: p.role,
        equipment_id: id,
        case_id: cid,
        case_version: c.row_version,
        operation,
        ...(operation === "begin" && origin ? { origin_report: origin.id } : {}),
        ...(operation === "measure" || operation === "correct"
          ? { component: d?.component, reading: Number(reading) }
          : {}),
        ...(["support", "exclude"].includes(operation) ? { comparison: comparison.trim() } : {}),
        version: saved?.version || 0,
        edition: result.edition,
        channel: selected?.channel,
        tag: selected?.tag,
        sku,
        event: operation === "observe" ? observed : event,
        evidence: evidence.trim(),
        reason,
        same_scope: same,
        quality_pass: ok,
        report_id: report?.report_id,
      });
      if (!["physical", "measure", "exclude"].includes(operation)) guide(false);
      note("");
      enter("");
      contrast("");
      reportEvent(undefined);
      show("");
      reload();
      p.onSaved();
    } catch (e) {
      tell((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const button = (op: string, title: string, off = false) => (
    <button disabled={busy || off} onClick={() => step(op)}>
      {title}
    </button>
  );
  const referred = phase === "refer";
  const line =
    nextDecision(d) ??
    (phase === "physical"
      ? "Is the physical observation confirmed?"
      : phase === "review" && path
        ? path.inspection
        : phase === "paused"
          ? "Review paused."
          : phase === "supported" && path
            ? path.action
            : phase === "attested"
              ? "Evidence attested. A separate case decision is required."
              : referred
                ? book?.rules[session!.reason!]?.[0]
                : "Select a measured investigation or preview a mapped path.");
  return (
    <div className="studio-split">
      <div>
        <h3>{p.row.machine.name} · Station map</h3>
        {stale && <p role="alert">Shift evidence changed. Reopen the briefing for a fresh handoff.</p>}
        {p.packet && !stale && (
          <section className="fp" aria-label="Shift handoff">
            <b>
              {p.packet.summary.startsWith("Three-agent")
                ? "Waste → Quality → Technical"
                : "Waste agent → Technical agent"}
            </b>
            <p>
              {p.packet.window} · {p.packet.summary}
            </p>
            <small>
              Leading tags · {p.packet.leads.join(", ") || "None"} · edition {p.packet.edition}
            </small>
            {p.packet.answers.map((a, i) => (
              <p key={i}>{a}</p>
            ))}
            <small>Exploratory only · verify the case, channel and sample before recording evidence.</small>
            {origin && (
              <small>
                Case report · {origin.id} · {origin.tags.join(", ")}
              </small>
            )}
            {mismatch && (
              <p className="st-caution">
                Scope changed. Return to Planner or reopen Diagnose without the draft.
              </p>
            )}
          </section>
        )}
        <Diagram
          alternatives={d?.competing ?? []}
          focus={inspect || (path ? path.component : "No selection")}
          select={show}
        />
        {path && (
          <div className="tm-diagram-label">
            <strong>
              {path.component} · {session ? "Current check" : "Preview"}
            </strong>
            <span>
              {d?.band
                ? "Standard " + d.band.join("–") + " · Observed " + (d.value ?? "Pending")
                : "Compare physical reference"}
            </span>
          </div>
        )}
        {inspect && (
          <div className="st-callout">
            <b>{inspect} · exploration only</b>
            <p>
              {Object.entries(book?.actions || {})
                .filter(
                  ([id, a]) =>
                    a.component === inspect &&
                    (session ? session.queue.map((t) => t.id) : selected?.actions || []).includes(id),
                )
                .map(([id, a]) => id + " · " + a.hypothesis)
                .join(", ") || "No applicable path selected."}
            </p>
            <button onClick={() => show("")}>Back to current check</button>
          </div>
        )}
        {session && (
          <>
            <progress
              aria-label="Checks reviewed"
              value={session.index + (["supported", "attested"].includes(session.phase) ? 1 : 0)}
              max={session.queue.length}
            />
            <small>
              {" "}
              {session.index} ruled out · {session.phase} · {session.queue.length} candidates
            </small>
          </>
        )}
        {d?.competing.length ? (
          <p className="st-caution">
            Competing observations · {d.competing.join(" / ")}. Amber marks the selected station and pink
            marks alternatives.
          </p>
        ) : null}
        {session && book && (
          <section className="fp" aria-label="Evidence comparison">
            {session.advice && pulse && (
              <aside className="ad-branch" aria-label="Decision path">
                <small>RECOMMENDED CHECK</small>
                <p>{explain(session, pulse)}</p>
                <details>
                  <summary>Comparable cases</summary>
                  <p>{history(session)}</p>
                  <small>
                    Same line, defect, channel, SKU and edition · other visible cases across all dates
                  </small>
                  {Object.entries(session.advice.comparisons).map(([id, m]) => (
                    <div key={id}>
                      {m.examples.map((cid) => (
                        <small key={cid}>
                          {id} · {date(result.pulse[cid].starts_at + "Z")} · {result.pulse[cid].status} ·{" "}
                          {cid}
                        </small>
                      ))}
                    </div>
                  ))}
                </details>
              </aside>
            )}
            <b>Investigation order</b>
            {candidates.map((candidate, i) => {
              const a = book.actions[candidate.id];
              return (
                <div key={candidate.id} className="fp-path">
                  <b>
                    {i + 1} · {a.component} · {candidate.id}
                  </b>
                  <span>{candidate.reasons.join(" / ") || "Checklist order"}</span>
                  <small>
                    {candidate.prior} comparable improvements · {a.hypothesis}
                  </small>
                </div>
              );
            })}
            <small>Matched signals first, then prior reviewed outcomes. Ties retain checklist order.</small>
          </section>
        )}
        <p>Illustrative layout · no sensor connection</p>
        {session && (
          <>
            <p>
              {session.scope.tag} · Channel {session.scope.channel} · {session.scope.sku} ·{" "}
              {session.event || "No event"} · Edition {session.scope.edition}
            </p>
            {session.recurrence && (
              <p className="st-caution">Linked recurrence · request a structured root cause review.</p>
            )}
            <details>
              <summary>Evidence trail ({session.trail.length})</summary>
              <ol className="ad-timeline" aria-label="Investigation timeline">
                {session.trail.map((s, i) => (
                  <li key={i}>
                    <small>
                      {s.time} · {s.actor}
                    </small>
                    <strong>{s.operation}</strong>
                    {s.action} {s.event} {s.evidence} {s.component} {s.reading} {s.comparison}
                  </li>
                ))}
              </ol>
            </details>
          </>
        )}
        {q && path && (
          <>
            <h3>
              {path.component} · hypothesis {session!.index + 1} of {session!.queue.length}
            </h3>
            <p>{path.hypothesis}</p>
            <p>
              {q.reasons.join(" / ") || "Published checklist order"} · {q.prior} comparable reviewed
              improvements. Association only.
            </p>
          </>
        )}
        {book && (
          <details>
            <summary>Review training library</summary>
            <Index book={book} />
          </details>
        )}
      </div>
      <div>
        <h3>Technical review</h3>
        <label>
          Measured case
          <select
            value={cid}
            disabled={busy}
            onChange={(e) => {
              pick(e.target.value);
              p.onPick(e.target.value);
              tell("");
            }}
          >
            <option value="">Preview only</option>
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                {date(c.starts_at)} · {c.status.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        {c && (
          <p>
            {date(c.starts_at)} – {date(c.ends_at)} · {c.status.replaceAll("_", " ")} ·{" "}
            {c.owner || "Unassigned"}
          </p>
        )}
        {pulse && <Progress p={pulse} />}
        {pulse && session && <BranchTree s={session} p={pulse} />}
        {stale ? (
          <p>Previous guidance suspended. Review the latest reports.</p>
        ) : pulse?.status === "changed" ? (
          <p role="alert">Evidence changed. Return to the case for independent review.</p>
        ) : mismatch ? (
          <p>Choose a case inside the transferred window and edition.</p>
        ) : !book ? (
          <p role="alert">Guidance withdrawn. Escalate for review.</p>
        ) : (
          <>
            {!session && (
              <>
                <label>
                  Observed tag and channel
                  <select value={tag} onChange={(e) => choose(e.target.value)}>
                    <option value="">Select observed mapping</option>
                    {mappings.map((m) => (
                      <option key={m.channel + m.tag} value={m.channel + "-" + m.tag}>
                        {m.tag} · Channel {m.channel} · {m.priority}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="st-pair">
                  <label>
                    Observed SKU
                    <select value={sku} onChange={(e) => product(e.target.value)}>
                      <option>Sample A</option>
                      <option>Sample B</option>
                    </select>
                  </label>
                  <label>
                    Reported event
                    <select value={event} onChange={(e) => mark(e.target.value)}>
                      <option value="">None reported</option>
                      {Object.keys(book.events).map((e) => (
                        <option key={e}>{e}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {selected && (
                  <p>
                    {selected.actions.length} possible causes · {path && path.component} is first in the
                    library. Confirm the tag, channel and SKU from sample evidence.
                  </p>
                )}
                {selected && selected.actions.length > 0 && (
                  <>
                    <button className="tm-launch" onClick={() => preview(true)}>
                      Preview guided checks
                    </button>
                    {demo && (
                      <Rehearsal
                        paths={(previewOrder ?? selected.actions).map((key) => book.actions[key])}
                        speak={p.onSpeak}
                        close={() => preview(false)}
                      />
                    )}
                  </>
                )}
                {writable ? (
                  button("begin", "Confirm and begin review", !tag)
                ) : (
                  <p>
                    {p.enabled
                      ? "Assign and start an automatic case as the owner or manager to save observations."
                      : "Read-only preview. A local write-enabled session is needed to record findings."}
                  </p>
                )}
              </>
            )}
            {session && (
              <>
                <p aria-live="polite" className="st-callout">
                  {line}
                </p>
                <button onClick={() => p.onSpeak(line || "Review evidence")}>Read prompt</button>
              </>
            )}
            {writable && session && path && (phase === "physical" || phase === "review") && (
              <>
                <button className="tm-launch" disabled={busy} onClick={() => guide(true)}>
                  Guided inspection
                </button>
                {guided && (
                  <GuidedCheck
                    key={session.version}
                    name={p.row.machine.name}
                    component={path}
                    position={session.index + 1}
                    total={session.queue.length}
                    phase={phase}
                    decision={d}
                    busy={busy}
                    error={msg}
                    blocked={
                      (observed !== undefined && observed !== session.event) ||
                      (!!reading.trim() && d?.status !== "missing")
                    }
                    reading={reading}
                    evidence={evidence}
                    comparison={comparison}
                    enter={enter}
                    note={note}
                    contrast={contrast}
                    close={() => guide(false)}
                    step={step}
                  />
                )}
              </>
            )}
            {writable && session && (
              <div className="st-actions">
                {phase === "physical" && button("physical", "Physical defect confirmed")}
                {phase === "review" && (
                  <>
                    {d?.band && (
                      <div className="fp">
                        <b>
                          {d.component} · sample index {d.band.join("–")}
                        </b>
                        <small>Training range only · last saved {d.value ?? "—"}</small>
                        <label>
                          Observed sample index
                          <input
                            value={reading}
                            inputMode="numeric"
                            maxLength={3}
                            onChange={(e) => enter(e.target.value)}
                            placeholder="0–100"
                          />
                        </label>
                        {held && (
                          <p className="st-caution">
                            Refer this deviation. Correct a transcription error only against a new reference.
                          </p>
                        )}
                      </div>
                    )}
                    {d?.comparison && (
                      <label>
                        Comparison reference
                        <input
                          value={comparison}
                          maxLength={160}
                          onChange={(e) => contrast(e.target.value)}
                        />
                      </label>
                    )}
                    <label>
                      Evidence reference
                      <input
                        value={evidence}
                        maxLength={160}
                        onChange={(e) => note(e.target.value)}
                        placeholder="Training reference"
                      />
                    </label>
                    {d?.band &&
                      button(
                        d.value === null ? "measure" : "correct",
                        d.value === null ? "Record reading" : "Confirm correction",
                        badReading ||
                          d.value === Number(reading) ||
                          !evidence.trim() ||
                          (observed !== undefined && observed !== session.event),
                      )}
                    <label>
                      Update reported event
                      <select value={observed ?? session.event} onChange={(e) => reportEvent(e.target.value)}>
                        <option value="">None reported</option>
                        {Object.keys(book.events).map((e) => (
                          <option key={e}>{e}</option>
                        ))}
                      </select>
                    </label>
                    {button(
                      "observe",
                      "Reassess evidence",
                      held ||
                        !!reading ||
                        observed === undefined ||
                        observed === session.event ||
                        !evidence.trim(),
                    )}
                    {button("support", "Record supporting evidence", incomplete || !evidence.trim())}
                    {button("exclude", "Rule out and continue", incomplete)}
                  </>
                )}
                {phase === "paused" && button("continue", "Resume review")}
                {(phase === "physical" || phase === "review") && (
                  <>
                    {button("pause", "Pause")}
                    <label>
                      Referral reason
                      <select value={reason} onChange={(e) => refer(e.target.value)}>
                        {[
                          "Unknown",
                          "Unconfirmed",
                          "Damage",
                          "Material",
                          "Deviation",
                          "Contamination",
                          "Recurrence",
                        ].map((r) => (
                          <option key={r}>{r}</option>
                        ))}
                      </select>
                    </label>
                    {button("refer", "Stop guidance and flag referral")}
                  </>
                )}
                {phase === "supported" && path && (
                  <p>{path.verification} Record the action and submit it from the case.</p>
                )}
              </div>
            )}
            {phase === "supported" &&
              c?.status === "awaiting_verification" &&
              p.role === "reviewer" &&
              p.enabled && (
                <>
                  <label>
                    <input type="checkbox" checked={same} onChange={(e) => match(e.target.checked)} /> Same
                    channel and SKU confirmed across both follow-up windows
                  </label>
                  <label>
                    <input type="checkbox" checked={ok} onChange={(e) => quality(e.target.checked)} /> Quality
                    accepted both windows
                  </label>
                  {d?.extra_review && (
                    <label>
                      Independent review reference
                      <input maxLength={160} value={evidence} onChange={(e) => note(e.target.value)} />
                    </label>
                  )}
                  {button(
                    "attest",
                    "Verify two follow-up intervals",
                    !ok ||
                      !same ||
                      !report?.passed ||
                      pulse?.status !== "review" ||
                      !!(d?.extra_review && !evidence.trim()),
                  )}
                  {(!report || !report.passed) && (
                    <p>First follow-up missing or above target. Return to case review.</p>
                  )}
                </>
              )}
          </>
        )}
        {cid && (
          <button onClick={() => p.open(cid)}>
            {referred ? "Review escalation in case" : "Open linked investigation"}
          </button>
        )}
        {msg && <p role="alert">{msg}</p>}
      </div>
    </div>
  );
}
