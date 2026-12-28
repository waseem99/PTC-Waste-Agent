import { useEffect, useLayoutEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { ArrowRight, MessagesSquare, RotateCcw, Send } from "lucide-react";
import { type Team } from "./Team";
import { empty, interpret, state, explain, changeBrief, type Plan } from "./inquiry";
import { Prediction, projectionText, responseText } from "./Prediction";
import "./inquiry.css";
import { ActivityStrip, Followups, Guide } from "./OperatorThread";
import {
  carry,
  clean,
  contextReply,
  followQuestion,
  detail,
  type Turn,
  type ThreadRecord,
} from "./conversation";

export type Dialog = { speaker: () => string; ask: (s: string) => string | undefined; clear: () => void };
type Props = {
  team: Team;
  id: string;
  name: (id: string) => string;
  choose: (id: string) => void;
  role?: string;
  disabled: boolean;
  control: Ref<Dialog>;
  handoff?: (notes: string[]) => void;
  resume?: () => void;
};
const heading: Record<string, string> = {
  inspect: "Investigate",
  hold: "Evidence needed",
  prevent: "Preventive check",
  monitor: "Monitoring",
  escalate: "Supervisor review",
  watch: "Following up",
  verify: "Independent review",
  resume: "Saved check",
};
const storageKey = (role: string, id: string) => "agent-inquiry-v1/" + role + "/" + id;
function forget(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* Private browsing */
  }
}
function recover(plan: Plan, key: string) {
  const blank = { memory: empty(), history: [] as Turn[], events: [] as string[], stale: false };
  if (!key) return blank;
  try {
    const value = localStorage.getItem(key);
    if (!value) return blank;
    const data = JSON.parse(value);
    if (data.key !== plan.key || !Number.isFinite(data.at) || Math.abs(Date.now() - data.at) > 86400000)
      return { ...blank, stale: true };
    if (!Array.isArray(data.events) || !data.events.length || data.events.length > 32) return blank;
    let memory = empty();
    const history: Turn[] = [];
    for (const token of data.events) {
      if (typeof token !== "string" || token.length > 40) return blank;
      const entry = interpret(plan, memory, token);
      if (!entry || memory === entry.memory) return blank;
      history.push({ label: entry.label, reply: entry.reply });
      memory = entry.memory;
    }
    return { history, memory, events: data.events as string[], stale: false };
  } catch {
    return blank;
  }
}
function canonical(label: string) {
  if (label.endsWith(" · on standard")) return "On standard";
  if (label.endsWith(" · non-standard")) return "Non-standard";
  if (label.startsWith("Unmatched")) return "";
  return label;
}

export function Inquiry(props: Props) {
  const { id, team, role } = props;
  const plan = team.command.inquiries?.[id];
  const previous = useRef({ team, id, role });
  const record = useRef<ThreadRecord | undefined>(undefined);
  const [change, alert] = useState("");
  useEffect(() => {
    const prior = previous.current;
    if (prior.id !== id || prior.role !== role) alert("");
    else if (prior.team !== team) {
      const update = changeBrief(prior.team, team, id, props.name);
      if (update) alert(update);
    }
    previous.current = { team, id, role };
  }, [team, id, role, props.name]);
  if (!plan) return null;
  return (
    <>
      {change && (
        <div className="iq-change" role="status">
          <b>Agents rechecked the reports</b> {change}{" "}
          <button onClick={() => alert("")}>Dismiss update</button>
        </div>
      )}
      <Thread
        change={change}
        key={[role, id, plan.key].join("/")}
        record={record}
        {...props}
        plan={plan}
        storage={role ? storageKey(role, id) : ""}
      />
    </>
  );
}

function Thread({
  change,
  record,
  role,
  id,
  name,
  team,
  choose,
  disabled,
  plan,
  storage,
  control,
  handoff,
  resume,
}: Props & {
  plan: Plan;
  storage: string;
  change: string;
  record: import("react").MutableRefObject<ThreadRecord | undefined>;
}) {
  const [seed] = useState(() => {
    const draft = recover(plan, storage);
    const prior = carry(record.current, id, role, team);
    return { ...draft, expanded: prior?.open, history: [...(prior?.turns || []), ...draft.history] };
  });
  const [guided, guide] = useState(false);
  const [open, expand] = useState(seed.expanded ?? seed.events.length > 0),
    [query, edit] = useState(""),
    [memory, update] = useState(seed.memory),
    [history, log] = useState(seed.history),
    [selected, preview] = useState("");
  const speaker = useRef("Technical");
  const events = useRef(seed.events);
  useLayoutEffect(() => {
    record.current = { id, role, team, turns: history, open };
  }, [id, role, team, history, open, record]);
  const [restored, show] = useState(
    seed.stale
      ? "Reports, guidance or saved work changed, or the draft expired. Recheck the sample."
      : seed.events.length
        ? "Resumed this device’s provisional check."
        : "",
  );
  const [local, temporary] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const v = state(plan, memory);
  const current = v.step;
  const pinned = v.steps.find((s) => s.action === selected);
  const line = team.lines[id];
  const queue = team.command.queue || [];
  const mode = heading[plan.mode] || "Review";
  const stationOrder = ["Intake", "Transfer", "Inspection", "Output"];
  const map = [...v.steps].sort(
    (a, b) => stationOrder.indexOf(a.component) - stationOrder.indexOf(b.component),
  );
  useEffect(() => {
    if (seed.stale && storage) forget(storage);
  }, [seed, storage]);
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history, open]);
  function clear() {
    temporary(false);
    update(empty());
    log([]);
    preview("");
    edit("");
    show("");
    events.current = [];
    if (storage) forget(storage);
  }
  function ask(s: string, inside = false) {
    speaker.current = "Technical";
    const q = s.trim();
    if (!q) return;
    const start =
      /^(?:(?:start|open|resume) (?:an? )?(?:agent )?investigation|investigate this|check with agents|tahqeeq shuru karo|jaanch shuru karo)[?.!]?$/i.test(
        q,
      );
    const summaryQuery =
      /^(?:what changed|what did i miss|kya badla|kya tabdeeli aayi|kya change hua)[?.!]?$/i.test(q);
    const compare = /^(?:compare responses|act now or wait|wait or act|abhi ya baad mein)[?.!]?$/i.test(q);
    const predict = /^(?:selected forecast|prediction range|forecast range|kitna waste hoga)[?.!]?$/i.test(q);
    const normalized = clean(q);
    const guidedRequest =
      /^(?:guide me|start guided check|guide me through this|check shuru karo|step by step batao)$/.test(
        normalized,
      );
    const follow = followQuestion(normalized, history.at(-1), plan);
    const supplemental = follow || contextReply(plan, memory, v.steps, normalized, v.text);
    if (!inside && supplemental?.label === "Clarification" && !v.buttons.length) return;
    const direct = guidedRequest || (!!supplemental && supplemental.label !== "Clarification");
    if (!open && !start && !inside && !summaryQuery && !compare && !predict && !direct) return;
    if (disabled) return "Wait for the refreshed reports.";
    expand(true);
    edit("");
    if (start || guidedRequest) {
      if (guidedRequest && plan.routes.length) guide(true);
      return v.text;
    }
    const r = follow ? undefined : interpret(plan, memory, q);
    const explanation = explain(team, id, q);
    if (!inside && !r && !summaryQuery && !compare && !predict && !supplemental && !explanation) return;
    const reply =
      (summaryQuery ? change || "No new report changes seen since opening this line." : "") ||
      (compare ? responseText(plan, memory, v.step, v.text) : "") ||
      (predict && line.state !== "unknown" ? projectionText(line) : "") ||
      r?.reply ||
      supplemental?.reply ||
      explanation ||
      "I can only check this line’s current evidence. Ask a supervisor about anything outside this checklist.";
    if (r && r.memory !== memory) {
      if (r.label === "Reset check") {
        clear();
        return r.reply;
      }
      update(r.memory);
      preview("");
      show("");
      const token = canonical(r.label);
      if (!token) {
        events.current = [];
        if (storage) forget(storage);
      } else if (storage) {
        const list = [...events.current, token];
        events.current = list;
        try {
          if (list.length > 32) {
            forget(storage);
            temporary(true);
          } else
            localStorage.setItem(storage, JSON.stringify({ key: plan.key, at: Date.now(), events: list }));
        } catch {
          forget(storage);
          temporary(true);
        }
      }
    }
    const label =
      r?.label ||
      supplemental?.label ||
      (compare
        ? "Compare responses"
        : predict
          ? "Forecast range"
          : summaryQuery
            ? "What changed"
            : explanation
              ? "Evidence question"
              : "Unrecognized request");
    speaker.current = supplemental?.agent || (predict ? "Waste" : summaryQuery ? "Team" : "Technical");
    log((items) =>
      [
        ...items,
        {
          label,
          reply,
          agent: speaker.current,
        },
      ].slice(-24),
    );
    return reply;
  }
  useImperativeHandle(control, () => ({ ask, clear, speaker: () => speaker.current }));
  const send = (s: string) => ask(s, true);
  const summary = plan.messages[0].text;
  const stepLabel = v.text;
  const live = team.command.lines[id];
  return (
    <section className="iq" aria-label="Agent investigation">
      <div className="iq-title">
        <div>
          <small>AGENT INVESTIGATION · {name(id)}</small>
          <h3>
            {mode} <span>{plan.confidence}</span>
          </h3>
        </div>
        <button className="iq-action" disabled={disabled} aria-expanded={open} onClick={() => expand(!open)}>
          <MessagesSquare size={15} />
          {open ? "Minimize conversation" : "Work with agents"}
        </button>
      </div>
      <ActivityStrip plan={plan} memory={memory} unknown={line.state === "unknown"} />
      <Followups
        items={plan.followups || []}
        onPick={(f) => {
          expand(true);
          log((items) => [...items, { label: f.label, agent: "Quality", reply: detail(f) }].slice(-24));
        }}
      />
      <div aria-live="polite" className="iq-signal">
        {!open && (
          <>
            <span>{summary}</span> <b>{stepLabel}</b>
          </>
        )}
      </div>
      {line.state !== "unknown" && (
        <Prediction line={line} plan={plan} memory={memory} steps={v.steps} current={v.text} />
      )}
      {restored && <p role="status">{restored}</p>}
      {team.aligned ? (
        <div className="iq-queue" aria-label="Incident priorities">
          {queue.map((group, i) =>
            group.ids.map((eq) => (
              <button
                disabled={disabled}
                key={eq}
                aria-pressed={eq === id}
                onClick={() => {
                  if (id !== eq) choose(eq);
                }}
              >
                <strong>{i + 1}</strong>
                {name(eq)} · {group.reason}
              </button>
            )),
          )}
        </div>
      ) : (
        <small>Different report cutoffs · review each line separately</small>
      )}
      {guided && (
        <Guide
          title={name(id)}
          plan={plan}
          memory={memory}
          disabled={disabled}
          send={send}
          close={() => guide(false)}
        />
      )}
      {open && (
        <fieldset disabled={disabled}>
          <div className="iq-body">
            <div>
              {history.some((t) => t.past) && (
                <details className="oc-past">
                  <summary>Earlier exchanges · expired</summary>
                  <p>For reference only. Recheck observations against the current report.</p>
                  {history
                    .filter((t) => t.past)
                    .map((t, i) => (
                      <div key={i}>
                        <b>{t.label}</b>
                        <p>{t.reply}</p>
                      </div>
                    ))}
                </details>
              )}
              {change && <p className="oc-change">{change}</p>}
              <div className="iq-agents">
                {plan.messages.map((m, i) => (
                  <div key={i}>
                    <b>{m.agent}</b>
                    <span>
                      {m.agent === "Technical" && v.route
                        ? memory.finding
                          ? "Request independent review of the flagged check."
                          : v.step
                            ? "Checking " +
                              v.step.component +
                              " for " +
                              memory.tag +
                              ". " +
                              memory.excluded.length +
                              " station(s) excluded."
                            : v.text
                        : m.text}
                    </span>
                  </div>
                ))}
              </div>
              {history.some((t) => !t.past) && (
                <div ref={logRef} className="iq-log" role="log" aria-label="Check history">
                  {history
                    .filter((t) => !t.past)
                    .map((t, i) => (
                      <div key={i}>
                        <b>{t.label}</b>
                        <p>
                          <strong>{t.agent || "Technical"} · </strong>
                          {t.reply}
                        </p>
                      </div>
                    ))}
                </div>
              )}
              <div className="iq-prompt">
                <strong>{stepLabel}</strong>
                {plan.routes.length > 0 && !memory.referral && (
                  <button className="oc-start" onClick={() => guide(true)}>
                    Guided sample check
                  </button>
                )}
                <div className="iq-options">
                  {v.buttons.map((text) => (
                    <button key={text} onClick={() => send(text)}>
                      {text}
                    </button>
                  ))}
                  {(memory.excluded.length > 0 || memory.finding) && !memory.paused && (
                    <button onClick={() => send("Undo last check")}>Undo last check</button>
                  )}
                  {plan.routes.length > 0 && !memory.paused && !memory.referral && (
                    <button onClick={() => send("Unsure")}>Need a second check</button>
                  )}
                </div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  send(query);
                }}
              >
                <input
                  value={query}
                  maxLength={180}
                  aria-label="Investigation reply"
                  placeholder={
                    current?.band && memory.value === undefined
                      ? "Type the sample index…"
                      : "Reply or ask why…"
                  }
                  onChange={(e) => edit(e.target.value)}
                />
                <button aria-label="Send investigation reply" disabled={!query.trim()}>
                  <Send size={16} />
                </button>
              </form>
              <div className="iq-options">
                <button onClick={() => send("Why this check")}>Why this check?</button>
                <button onClick={() => send("Alternatives")}>Other hypotheses</button>
                <button onClick={() => send("Shift risk")}>Risk by shift end</button>
                <button onClick={() => send("Compare responses")}>Compare responses</button>
                <button onClick={() => send("Forecast range")}>Forecast range</button>
                <button onClick={() => send("Earlier shifts")}>Earlier shifts</button>
                <button onClick={() => send("Follow-up")}>Follow-up result</button>
                <button onClick={clear}>
                  <RotateCcw size={12} /> Reset check
                </button>
              </div>
            </div>
            <aside>
              <small>
                {map.length ? "STATION MAP" : "EVIDENCE"} · {name(id)}
              </small>
              {map.length > 0 ? (
                <>
                  <div className="iq-map" aria-label="Station map">
                    {map.map((s, i) => (
                      <button
                        key={s.action}
                        aria-current={current === s ? "step" : undefined}
                        aria-pressed={selected === s.action}
                        onClick={() => preview(s.action)}
                      >
                        <svg
                          viewBox="0 0 52 32"
                          width="52"
                          aria-hidden="true"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                        >
                          <path d="M3 26h46M8 29h36" />
                          <path
                            d={
                              [
                                "M8 4h36L32 16v7H20v-7Z",
                                "M4 10h44v12H4ZM10 16a3 3 0 1 0 6 0a3 3 0 1 0-6 0m14 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0m14 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
                                "M8 24V4h36v20M18 8h16v5H18ZM26 13v8m-6-4-5 5m17-5 5 5",
                                "M8 10l18-7 18 7v13H8ZM8 10h36M26 10v13",
                              ][stationOrder.indexOf(s.component)] || "M4 4h44v20H4Z"
                            }
                          />
                        </svg>
                        <b>{s.component}</b>
                        <span>
                          {s.referred
                            ? "Refer"
                            : memory.excluded.includes(s.action)
                              ? "Excluded"
                              : s === current
                                ? memory.finding
                                  ? "Flagged"
                                  : "Current"
                                : "Alternative"}
                        </span>
                      </button>
                    ))}
                  </div>
                  <p>
                    {memory.tag} · Channel {memory.channel} · {memory.sku}
                  </p>
                  {(pinned || current) && <Station step={(pinned || current)!} />}
                  <p>Station selection previews evidence. Only your answers change the check.</p>
                </>
              ) : (
                <p>{plan.messages.at(-1)?.text}</p>
              )}
              {line.state !== "unknown" && (
                <details>
                  <summary>Source reports · {line.reports.length}</summary>
                  {line.reports.map((r) => (
                    <p key={r.id}>
                      {r.at.slice(11, 16)} UTC · {r.id} · {r.source}
                    </p>
                  ))}
                  <p>Supporting sources · {line.sources.join(" · ")}</p>
                </details>
              )}
              {resume && live.tasks.length > 0 && (
                <button onClick={resume}>
                  Review linked work <ArrowRight size={14} />
                </button>
              )}
              {handoff && current && !memory.paused && !v.route?.compare && memory.finding && (
                <button
                  className="iq-action"
                  onClick={() =>
                    handoff([
                      memory.tag + " · " + memory.sku + " · Channel " + memory.channel,
                      current.component + " flagged for confirmation",
                      ...memory.excluded.map((x) => "Provisional exclusion · " + x),
                    ])
                  }
                >
                  Confirm in measured case <ArrowRight size={14} />
                </button>
              )}
              <small>
                Provisional only · {storage && !local ? "24-hour draft on this device" : "this session only"}{" "}
                · no changes to cases
              </small>
            </aside>
          </div>
        </fieldset>
      )}
    </section>
  );
}
function Station({ step: s }: { step: import("./inquiry").Step }) {
  return (
    <div className="iq-station">
      <b>
        {s.component} · {s.action}
      </b>
      <p>{s.hypothesis} · unconfirmed</p>
      <p>
        {s.referred
          ? "Repeated or unsuccessful outcomes. Request supervisor review."
          : s.reasons.join(" / ") || "Reviewed checklist order."}
      </p>
      <p>
        {s.reports.length} matching hours · {s.prior} comparable verified outcomes
      </p>
    </div>
  );
}
