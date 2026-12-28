import { useState, useEffect } from "react";
import { request } from "./auth";
import { date } from "./presentation";
import type { Case, Page } from "./main";
import type { Row } from "./factory";
import type { useBook } from "./operatorModel";
import { Index } from "./BookReview";

const zones = ["Intake", "Transfer", "Inspection", "Output"];
function Diagram({ focus, select }: { focus: string; select: (name: string) => void }) {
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
          col = on ? "#ffc66e" : "#82c7cb";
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
  row: Row;
  library: ReturnType<typeof useBook>;
  role: string;
  enabled: boolean;
  open: (id: string) => void;
  initial?: string;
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
  if (!result) return <p>{failure || "Reading procedure history…"}</p>;
  const c = detail?.case.id === cid && cases.some((a) => a.id === cid) ? detail.case : undefined,
    saved = result.runs[cid],
    restart = saved && c?.status === "investigating" && c.row_version !== saved.case_version;
  const session = restart ? undefined : saved;
  const book = session ? session.pinned : result.book;
  const mappings = Object.values(book?.mappings || {});
  const selected = mappings.find((m) => m.channel + "-" + m.tag === tag);
  const q = session?.queue[session.index],
    key = q?.id || selected?.actions[0],
    path = key && book?.actions[key],
    phase = session?.phase;
  const writable =
    p.enabled &&
    c?.status === "investigating" &&
    (p.role === "manager" || (p.role === "operator" && c.owner === "demo-operator"));
  const report = detail?.verification_candidates[0];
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
      note("");
      reportEvent(undefined);
      show("");
      reload();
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
    phase === "physical"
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
                : "Select a measured investigation or preview a mapped path.";
  return (
    <div className="studio-split">
      <div>
        <h3>{p.row.machine.name} · Station map</h3>
        <Diagram focus={inspect || (path ? path.component : "No selection")} select={show} />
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
              {session.trail.map((s, i) => (
                <p key={i}>
                  {s.actor} · {s.operation} · {s.action} {s.event} {s.evidence}
                </p>
              ))}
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
        {!book ? (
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
            {writable && session && (
              <div className="st-actions">
                {phase === "physical" && button("physical", "Physical defect confirmed")}
                {phase === "review" && (
                  <>
                    <label>
                      Evidence reference
                      <input
                        value={evidence}
                        maxLength={160}
                        onChange={(e) => note(e.target.value)}
                        placeholder="Training reference"
                      />
                    </label>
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
                      observed === undefined || observed === session.event || !evidence.trim(),
                    )}
                    {button(
                      "support",
                      "Record supporting evidence",
                      !evidence.trim() || (observed !== undefined && observed !== session.event),
                    )}
                    {button(
                      "exclude",
                      "Rule out and continue",
                      observed !== undefined && observed !== session.event,
                    )}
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
                  {button("attest", "Verify two follow-up intervals", !ok || !same || !report?.passed)}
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
