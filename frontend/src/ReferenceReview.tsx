import { describe } from "./inspectionMap";
import { EquipmentViews, cleanName,type Atlas } from "./EquipmentViews";
import { useEffect, useState } from "react";
import { useVoice } from "./Voice";
import { ArrowRight, Mic, RefreshCw, LockKeyhole, Volume2 } from "lucide-react";
import "./reference.css";

type Row = {
  id: number;
  row: number;
  machines: string[];
  channel: number;
  family: string;
  part: string;
  paired: boolean;
  sourcePart: string;
  cause: string;
  inspection: string;
  reference: string;
  action: string;
  flags: string[];
  rule: { kind: string; unit?: string; event?: string };
};
type Book = { rev: string; rows: Row[] };
type Observation = { row: number; value: string; unit: string; result: string };
type Correction = {
  rev: string;
  part: string;
  action: string;
  reference: string;
  before: Observation;
  after: Observation;
};
export type Case = {
  focus?: string;
  missing?: boolean;
  journal?: {
    op: string;
    actor: string;
    stamp: string;
    row: number;
    status: string;
    value?: string;
    unit?: string;
    result?: string;
    point?: Case["points"][number];
    correction?: Correction;
  }[];
  id: string;
  machine: string;
  channel: number;
  family: string;
  row: number;
  rev: string;
  mine: boolean;
  choices: number[];
  status: string;
  current: Row;
  alternative?: number;
  recurring?: boolean;
  started: string;
  simulated?: boolean;
  history: Observation[];
  points: {
    hour: number; minute?: number;
    report: string;
    production: number;
    waste: number;
    defects: number;
    sample: number;
  }[];
};
function receipt(c: Case) {
  return c.journal?.find((e) => e.op === "complete" && e.row === c.row && e.correction?.rev === c.rev);
}
export const missingRecheck = (c: Case) => !!c.focus && c.points.length > 0 && !receipt(c);
export const caseStatus = (c: Case) => missingRecheck(c) ? "New check required" : c.status;
export function changeText(proof: Correction) {
  const show = (v: Observation) => [v.value, v.unit].filter(Boolean).join(" ");
  return show(proof.before) + " → " + show(proof.after);
}
export function SavedRecheck({ c }: { c: Case }) {
  const entry = receipt(c);
  const proof = entry?.correction;
  if (missingRecheck(c))
    return <p role="status">No saved recheck for this older action. Start a new investigation to verify it.</p>;
  if (!entry || !proof) return null;
  return (
    <div className="repeat" role="group" aria-label="Saved recheck">
      <strong>Recheck saved · {changeText(proof)}</strong>
      <small>{entry.actor} · {entry.stamp.slice(0, 19).replace("T", " ")} UTC</small>
      <details>
        <summary>Action and standard</summary>
        <p>{proof.part} · {proof.action}</p>
        <small>{proof.reference} · {proof.after.result} · {proof.rev.slice(0, 8)}</small>
      </details>
    </div>
  );
}
export type State = {
  version: number;
  book: Book;
  cases: Case[];
  score: { routes: number; checks: number; passed: number };
  draft?: { book: Book; rev: string; canReview: boolean; diff: Record<string, number[]> };
};
const api = "/api/v1/reference/";
export async function exchange<T>(path: string, body?: object): Promise<T> {
  const res = await fetch(api + path, {
    cache: "no-store",
    redirect: "error",
    credentials: "same-origin",
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Review-Intent": "review" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!res.ok)
    throw Error(
      res.status === 409
        ? "Evidence changed. Refresh to continue."
        : res.status === 422
          ? "Check the workbook, scope or reviewer. No changes saved."
          : "Review unavailable. Check your named sign-in.",
    );
  return res.json();
}
export function useReference() {
  const [on, set] = useState(false);
  useEffect(() => {
    let live = true;
    exchange<{ enabled: boolean }>("available")
      .then((r) => {
        if (live) set(r.enabled === true);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return on;
}
const uniq = (a: string[]) => [...new Set(a)];
const same = (t: Case, r: Row, rev: string) =>
  t.rev === rev && t.channel === r.channel && t.family === r.family && t.row === r.id;
const result = "Verified in rehearsal";
const modes = ["Investigate", "Cases", "Outcomes", "Versions"] as const;
type Mode = (typeof modes)[number];
function Icon({ part }: { part: string }) {
  const t = part.toLowerCase();
  return (
    <svg
      viewBox="0 0 64 44"
      width="58"
      height="40"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden
    >
      {/roll|belt|drive/.test(t) ? (
        <>
          <rect x="5" y="8" width="54" height="28" rx="14" />
          {[19, 45].map((x) => (
            <g key={x}>
              <circle cx={x} cy={22} r={9} />
              <circle cx={x} cy={22} r={3} />
            </g>
          ))}
        </>
      ) : /tube|pipe/.test(t) ? (
        <path d="M7 8h23v15h26v12H18V20H7ZM12 5v18m39-3v18M22 12v4m-4 11v2" />
      ) : /hopper|feed/.test(t) ? (
        <path d="M8 7h48L39 27v10H25V27ZM9 12h44M24 26h16M32 16v7" />
      ) : /cut|knife/.test(t) ? (
        <path d="M8 7h48v7L8 28ZM8 32h48v5H8Zm12-20h12" />
      ) : /seal|weld/.test(t) ? (
        <path d="M9 6h46v11H9ZM9 27h46v11H9ZM5 22h54M21 9v5m10-5v5m10-5v5" />
      ) : (
        <>
          <circle cx="32" cy="22" r="17" />
          <path d="M21 23a11 11 0 1 1 22 0M32 24l8-10m-16 15h16" />
        </>
      )}
    </svg>
  );
}
function Source({ r }: { r: Row }) {
  return (
    <div className="rf-source">
      <small>
        Action {r.id} · Source row {r.row} · {r.sourcePart}
      </small>
      <h3>{r.part}</h3>
      <b>Possible cause</b>
      <p>{r.cause}</p>
      <b>Inspection reference</b>
      <p>{r.inspection}</p>
      <b>Source standard · {r.rule.event || r.rule.kind}</b>
      <p>{r.reference}</p>
      <details>
        <summary>Proposed corrective action · review only</summary>
        <p>{r.action}</p>
      </details>
      {r.flags.length > 0 && (
        <p className="rf-warn">
          {uniq(r.flags.map((x) => x.split(" · ").at(-1)!)).join(" · ")} · Confirm before operational use
        </p>
      )}
    </div>
  );
}
function Samples({ send }: { send: (op: string, v?: object) => void }) {
  return (
    <details>
      <summary>Enter three simulated report windows</summary>
      <p>Use training counts only. Both waste and sampled defect rates must improve in both hours.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const readings = [0, 1, 2].map((i) =>
            Object.fromEntries(
              ["production", "waste", "sample", "defects"].map((k) => [k, Number(data.get(i + k))]),
            ),
          );
          send("observe", { value: "custom", readings });
        }}
      >
        {["Baseline", "Hour 1", "Hour 2"].map((name, i) => (
          <div key={name} className="rf-custom">
            <b>{name}</b>
            {["production", "waste", "sample", "defects"].map((k) => (
              <label key={k}>
                {k}
                <input
                  type="number"
                  name={i + k}
                  min={k === "production" || k === "sample" ? 1 : 0}
                  max={10000000}
                  required
                />
              </label>
            ))}
          </div>
        ))}
        <button>Compare training reports</button>
      </form>
    </details>
  );
}
function Flow({
  c,
  send,
  ask,
}: {
  c: Case;
  send: (op: string, v?: object) => void;
  ask: (q: string) => Promise<string>;
}) {
  const [value, input] = useState(""),
    [q, type] = useState(""),
    [reply, show] = useState("");
  const voice = useVoice(),
    r = c.current,
    u = r.rule.unit || "";
  const active = c.status === "Inspect",
    waiting = c.status === "Independent review required";
  const label = r.rule.kind === "interval" ? "Elapsed time" : "Observed reading";
  const [outer, setOuter] = useState("");
  const prompt =
    r.rule.kind === "interval"
      ? "How much time has elapsed since the last confirmed service?"
      : r.rule.kind === "check"
        ? "Does the observation meet the recorded standard?"
        : "What did the operator observe?";
  const check = (value: string) => send("check", { value, unit: u, outer: r.paired ? outer : "" });
  const query = async (text: string) => {
    voice.stop();
    type("");
    show(await ask(text));
  };
  return (
    <div className="rf-split">
      <article>
        <small>
          {c.machine} · Channel {c.channel} · Case {c.id.slice(-6)} · {c.rev.slice(0, 8)}
        </small>
        <h3>{c.family}</h3>
        <div className="rf-agents">
          <p>
            <b>Vanguard</b> ·{" "}
            {c.points.length
              ? "Compare the recorded rehearsal windows."
              : "Review the selected defect. No live trigger assumed."}
          </p>
          <p>
            <b>Sentinel</b> ·{" "}
            {missingRecheck(c) ? "Previous recheck unavailable." : waiting
              ? "Two improved samples. A second reviewer is required."
              : c.status === "Reinvestigate"
                ? "Improvement failed or the defect returned. Escalate."
                : active
                  ? "Check the observation against the source standard."
                  : c.status}
          </p>
          <p>
            <b>Forge</b> ·{" "}
            {active
              ? r.part + " · " + r.inspection
              : c.alternative
                ? "Review another possible cause under action " + c.alternative + "."
                : c.status === "Deviation"
                  ? c.focus?"Recheck the action in the conversation to start monitoring.":"Deviation recorded. Simulate the outcome below."
                  : "Check the evidence with a reviewer."}
          </p>
        </div>
        <h3 role="status">{caseStatus(c)}</h3>
        {c.mine && active && (
          <>
            <p>{prompt}</p>
            {r.rule.kind === "check" ? (
              <div className="ah-controls">
                <button onClick={() => check("standard")}>Standard</button>
                <button onClick={() => check("deviation")}>Non-standard</button>
              </div>
            ) : u ? (
              <form
                className="ah-controls"
                onSubmit={(e) => {
                  e.preventDefault();
                  check(value);
                }}
              >
                <input
                  aria-label={r.paired ? "Inner reading" : label}
                  required
                  inputMode="decimal"
                  pattern="[0-9]{1,7}([.][0-9]{1,6})?"
                  placeholder={r.paired ? "Inner reading" : label}
                  value={value}
                  onChange={(e) => input(e.target.value)}
                />
                {r.paired && (
                  <input
                    aria-label="Outer reading"
                    required
                    inputMode="decimal"
                    pattern="[0-9]{1,7}([.][0-9]{1,6})?"
                    placeholder="Outer reading"
                    value={outer}
                    onChange={(e) => setOuter(e.target.value)}
                  />
                )}
                <b>{u}</b>
                <button>Evaluate</button>
              </form>
            ) : (
              <p>Unresolved standard. Ask for technical review.</p>
            )}
            <button onClick={() => check("unknown")}>Unable to verify</button>
          </>
        )}
        {c.mine && !c.focus && ["Deviation", "Awaiting evidence"].includes(c.status) && (
          <>
            {c.status === "Deviation" && <Samples send={send} />}
            <p>Simulate an action and two follow-up hours using training data only.</p>
            <div className="ah-controls">
              {[
                ["improved", "Improvement"],
                ["failed", "No improvement"],
                ["missing", "Missing report"],
              ].map(([value, text]) => (
                <button key={value} onClick={() => send("observe", { value })}>
                  {text}
                </button>
              ))}
            </div>
          </>
        )}
        {c.points.length > 0 && (
          <div className="rf-points">
            {c.points.map((p) => (
              <div key={p.report}>
                <small>{p.hour ? "After " + (c.focus?p.minute+" min":p.hour+" h") : "Baseline"}</small>
                <strong>{((p.waste * 100) / p.production).toFixed(2)}%</strong>waste
                <br />
                {p.defects} / {p.sample} defects
              </div>
            ))}
          </div>
        )}
        <SavedRecheck c={c} />
        {waiting && !missingRecheck(c) &&
          (c.mine ? (
            <p>Another named reviewer must confirm this simulation.</p>
          ) : (
            <button onClick={() => send("verify")}>Verify rehearsal outcome</button>
          ))}
        {c.status === result && <button onClick={() => send("return")}>Simulate recurrence</button>}
        {c.mine &&
          ["Inspect", "Deviation", "Awaiting evidence", "Independent review required"].includes(c.status) && (
            <button onClick={() => send("escalate")}>Escalate for review</button>
          )}
        {c.history.map((h, i) => (
          <p key={i}>
            #{h.row} · {h.value} {h.unit} → {h.result}
          </p>
        ))}
      </article>
      <article>
        <Source r={r} />
        <hr />
        <h3>Ask the team</h3>
        <div className="ah-controls">
          {["Possible cause?", "Which standard?", "What next?", "Did it work?"].map((x) => (
            <button key={x} onClick={() => query(x)}>
              {x}
            </button>
          ))}
        </div>
        <form
          className="ah-controls"
          onSubmit={(e) => {
            e.preventDefault();
            query(q);
          }}
        >
          <input
            aria-label="Ask about this check"
            value={q}
            maxLength={320}
            placeholder="Ask about this check"
            onChange={(e) => type(e.target.value)}
          />
          <button
            type="button"
            aria-label="Dictate question"
            onClick={() => (voice.listening ? voice.stop() : voice.dictate(type))}
          >
            <Mic size={15} />
            {voice.listening ? "Stop" : ""}
          </button>
          <button disabled={!q.trim()}>Ask</button>
        </form>
        {voice.notice && <p>{voice.notice}</p>}
        {reply && (
          <div className="rf-answer" aria-live="polite">
            <p>{reply}</p>
            <button
              aria-label="Read answer"
              onClick={() => (voice.playing ? voice.stop() : voice.speak(reply, true))}
            >
              <Volume2 size={16} />
            </button>
          </div>
        )}
        <small>Private source lookup · No model upload · Use the selected case only.</small>
      </article>
    </div>
  );
}
function Versions({ s, send }: { s: State; send: (op: string, v?: object) => void }) {
  const [file, pick] = useState(""),
    [err, error] = useState("");
  const d = s.draft;
  return (
    <article>
      <h3>Workbook review · {s.book.rev.slice(0, 12)}</h3>
      <p>
        {s.book.rows.length} source rows · {s.book.rows.filter((r) => r.flags.length).length} with review
        notes · {s.score.routes} machine paths · {s.score.passed} / {s.score.checks} rule checks passed
      </p>
      <p>
        Acceptance changes future rehearsals only. Current cases retain their original version. Another
        account must review a staged workbook.
      </p>
      {!d ? (
        <>
          <input
            type="file"
            aria-label="New workbook"
            accept=".xlsx"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              pick("");
              error("");
              if (!f) return;
              if (f.size > 45000 || !f.name.toLowerCase().endsWith(".xlsx"))
                return error("Choose an XLSX file up to 45,000 bytes.");
              pick(btoa(String.fromCharCode(...new Uint8Array(await f.arrayBuffer()))));
            }}
          />
          <button disabled={!file} onClick={() => send("stage", { file })}>
            Stage for review
          </button>
          <p>{err}</p>
        </>
      ) : (
        <>
          <h3>Candidate · {d.rev.slice(0, 12)}</h3>
          {Object.entries(d.diff).map(([kind, ids]) => (
            <p key={kind}>
              {kind} · {ids.join(", ") || "none"}
            </p>
          ))}
          {uniq(Object.values(d.diff).flat().map(String)).map((id) => (
            <details key={id}>
              <summary>Compare action {id}</summary>
              <div className="rf-split">
                {[s.book, d.book].map((b, i) => {
                  const r = b.rows.find((x) => String(x.id) === id);
                  return (
                    <article key={b.rev}>
                      <b>{i ? "Candidate" : "Previous"}</b>
                      {r ? (
                        <>
                          <p>
                            {r.machines.join(", ")} · Ch {r.channel} · {r.family}
                          </p>
                          <Source r={r} />
                        </>
                      ) : (
                        <p>Absent</p>
                      )}
                    </article>
                  );
                })}
              </div>
            </details>
          ))}
          {d.canReview ? (
            <div className="ah-controls">
              <button onClick={() => send("accept", { revision: d.rev })}>Accept for rehearsal</button>
              <button onClick={() => send("reject", { revision: d.rev })}>Reject revision</button>
            </div>
          ) : (
            <p>Awaiting another reviewer.</p>
          )}
        </>
      )}
      <details>
        <summary>Review notes</summary>
        {s.book.rows
          .filter((r) => r.flags.length)
          .map((r) => (
            <p key={r.id}>
              #{r.id} · Ch {r.channel} · {r.family} ·{" "}
              {uniq(r.flags.map((f) => f.split(" · ").at(-1)!)).join(", ")}
            </p>
          ))}
      </details>
    </article>
  );
}

function LibraryView({atlas,machine,part,back}:{atlas:Atlas;machine:string;part?:string;back:()=>void}){
  const [open,toggle]=useState(false)
  const match=part ? atlas.map.target(part) : undefined
  return <article>
    <div className="ah-controls">
      <button type="button" aria-expanded={open} onClick={()=>{if(!open&&part){if(!atlas.locate(part,true))atlas.select("")}toggle(!open)}}>{open?"Hide machine views":"View machine schematic"}</button>
      <button type="button" onClick={back}>Return to Repair</button>
    </div>
    {part&&<p>{match?.point?"Matching illustration label · "+part:match?.area?describe[match.status]+" · "+match.name+" · Confirm on site":"No confirmed location for "+part+". Use the selected source row for the inspection."}</p>}
    {open&&<EquipmentViews atlas={atlas} machine={machine}/>}
  </article>
}
export function ReferenceReview({ machine,atlas,back }: { machine: string;atlas:Atlas;back:()=>void }) {
  const [s, set] = useState<State>(),
    [mode, go] = useState<Mode>("Investigate"),
    [channel, ch] = useState(1),
    [family, choose] = useState(""),
    [part, focus] = useState(""),
    [id, pick] = useState(""),
    [busy, wait] = useState(false),
    [err, error] = useState("");
  async function refresh() {
    wait(true);
    error("");
    try {
      set(await exchange<State>("state"));
    } catch {
      set(undefined);
      error("Check your named access and refresh.");
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  const cases = s?.cases.filter((c) => c.machine === machine) || [],
    c = cases.find((x) => x.id === id);
  const rows = s?.book.rows.filter((r) => r.machines.includes(machine)) || [],
    lines = uniq(rows.map((r) => r.family));
  const parts = uniq(rows.map((r) => r.part)),
    scope = rows.filter((r) => r.channel === channel && r.family === family);
  const featureParts=uniq(scope.filter(r=>cleanName(atlas.map.canonical(r.part))===cleanName(atlas.focus)).map(r=>r.part));
  const filtered = scope.filter((r) => !part || r.part === part);
  async function send(op: string, extra: object = {}) {
    if (!s || busy) return;
    wait(true);
    error("");
    try {
      const n = await exchange<State>("change", {
        op,
        token: crypto.randomUUID(),
        version: s.version,
        ...(c ? { row: c.row, case: c.id, revision: c.rev } : {}),
        ...extra,
      });
      set(n);
      if (op === "begin") {
        pick(n.cases[0].id);
        go("Cases");
      }
    } catch (e) {
      error((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function ask(question: string) {
    wait(true);
    error("");
    try {
      const a = await exchange<{ text: string; row: number; rev: string }>("question", {
        case: id,
        version: s?.version,
        question,
      });
      return a.rev === c?.rev && a.row === c?.row ? a.text : "Refresh this case.";
    } catch (e) {
      error((e as Error).message);
      return "";
    } finally {
      wait(false);
    }
  }
  const begin = (row = 0) => send("begin", { machine, channel, family, revision: s?.book.rev, row });
  return (
    <section className="rf" aria-label="Private action library">
      <div className="co-pair">
        <h2>
          <LockKeyhole size={18} /> Action library · {machine}
        </h2>
        <button onClick={refresh} disabled={busy}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>
      <p className="rf-warn">
        Private review · Simulated observations only. These references are unapproved for plant use. No live
        machine or report connection.
      </p>
      {err && <p role="alert">{err}</p>}
      {!s && busy && <p>Loading references…</p>}
      {s && (
        <fieldset disabled={busy}>
          <div className="ah-controls">
            {modes.map((m) => (
              <button
                key={m}
                aria-pressed={mode === m}
                onClick={() => {
                  go(m);
                  error("");
                  if (m !== "Cases") pick("");
                }}
              >
                {m}
                {m === "Cases" ? " (" + cases.length + ")" : ""}
              </button>
            ))}
          </div>
          {atlas.current&&(mode==="Investigate"||mode==="Cases")&&<LibraryView key={mode==="Cases"?c?.id+"/"+c?.row:part} atlas={atlas} machine={machine} part={mode==="Cases"?c?.current.part:part} back={back}/>}
          {mode === "Investigate" && (
            <>
              <article>
                {atlas.focus&&<p>Illustration · <b>{atlas.focus}</b> · {!family?"Choose a channel and defect family to compare source labels.":featureParts.length===1?
                  <button type="button" onClick={()=>focus(featureParts[0])}>Filter by {featureParts[0]}</button>:"No unique label match in this selection. Confirm the component manually."}</p>}
                <small>Choose a reported defect · No automatic match to synthetic tags</small>
                <div className="ah-controls">
                  {[1, 2].map((v) => (
                    <button
                      key={v}
                      aria-pressed={channel === v}
                      onClick={() => {
                        ch(v);
                        focus("");
                      }}
                    >
                      Channel {v}
                    </button>
                  ))}
                  <select
                    aria-label="Defect family"
                    value={family}
                    onChange={(e) => {
                      choose(e.target.value);
                      focus("");
                    }}
                  >
                    <option value="">Select defect family</option>
                    {lines.map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                  {scope.length > 0 && !part && (
                    <button className="rf-primary" onClick={() => begin()}>
                      Start investigation <ArrowRight size={15} />
                    </button>
                  )}
                </div>
                <p>
                  {!family
                    ? "Select a family to highlight matching components."
                    : !scope.length
                      ? "No matching path for this channel. Escalate to a reviewer."
                      : scope.length +
                        " source rows · " +
                        uniq(scope.map((r) => r.part)).length +
                        " components · Matched verified rehearsals first, then workbook order."}
                </p>
                <div className="rf-map" role="group" aria-label="Component schematic">
                  {parts.map((name) => {
                    const count = scope.filter((r) => r.part === name).length;
                    return (
                      <button
                        key={name}
                        disabled={!count}
                        aria-pressed={part === name}
                        onClick={() => focus(name === part ? "" : name)}
                      >
                        <Icon part={name} />
                        {name}
                        <small>{count ? count + " rows" : "—"}</small>
                      </button>
                    );
                  })}
                </div>
                <small>
                  Illustrative component index · Select a highlighted component to filter. Select again to
                  clear.
                </small>
              </article>
              <div className="rf-split">
                {filtered.map((r) => {
                  const duplicate = scope.find(
                    (v) =>
                      v.part === r.part &&
                      v.cause === r.cause &&
                      v.inspection === r.inspection &&
                      v.reference === r.reference &&
                      v.action === r.action,
                  );
                  const verified = cases.filter((c) => same(c, r, s.book.rev) && c.status === result).length;
                  return (
                    <article key={r.id}>
                      <Source r={r} />
                      {duplicate && duplicate.id !== r.id ? (
                        <p>Duplicate · Grouped with #{duplicate.id}</p>
                      ) : (
                        <button onClick={() => begin(r.id)}>Review action {r.id}</button>
                      )}{" "}
                      {verified > 0 && <small>{verified} verified rehearsals</small>}
                    </article>
                  );
                })}
              </div>
            </>
          )}
          {mode === "Cases" && (
            <>
              <select aria-label="Library case" value={id} onChange={(e) => pick(e.target.value)}>
                <option value="">Choose a rehearsal</option>
                {cases.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.id.slice(-6)} · Ch {t.channel} · {t.family} · {caseStatus(t)}
                  </option>
                ))}
              </select>
              {!cases.length && <p>Start an investigation using a channel and defect family.</p>}
              {c && <Flow key={c.id + c.row + c.status} c={c} send={send} ask={ask} />}
            </>
          )}
          {mode === "Outcomes" && (
            <article>
              <h3>Rehearsal outcomes · {machine}</h3>
              <p>
                Only independently verified improvements count toward the next recommendation for the same
                machine, revision, channel, family and action. Recurrences remove that credit.
              </p>
              {uniq(cases.map((t) => t.current.part)).map((p) => {
                const subset = cases.filter((t) => t.current.part === p && t.simulated);
                const finished = subset.filter((t) => [result, "Reinvestigate"].includes(caseStatus(t)));
                const hit = finished.filter((t) => t.status === result).length;
                return (
                  <div className="ah-row" key={p}>
                    <b>{p}</b>
                    <span>
                      {finished.length
                        ? hit +
                          " / " +
                          finished.length +
                          " effective · " +
                          ((100 * hit) / finished.length).toFixed(0) +
                          "%"
                        : "No completed reviews"}
                    </span>
                    <span>
                      {subset.filter((t) => t.recurring).length} recurrences ·{" "}
                      {subset.length - finished.length} pending
                    </span>
                  </div>
                );
              })}
              {!cases.length && <p>No recorded rehearsals yet.</p>}
              {cases.map((t) => (
                <button
                  className="rf-link"
                  key={t.id}
                  onClick={() => {
                    pick(t.id);
                    go("Cases");
                  }}
                >
                  {t.id.slice(-6)} · {t.current.part} · Ch {t.channel} · {t.family} · #{t.row} · {caseStatus(t)}
                </button>
              ))}
            </article>
          )}
          {mode === "Versions" && <Versions s={s} send={send} />}
        </fieldset>
      )}
    </section>
  );
}
