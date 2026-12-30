import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  AudioLines,
  ArrowRight,
  LayoutGrid,
  Mic,
  Send,
  Volume2,
  VolumeX,
  ScanEye,
  Wrench,
  Activity,
} from "lucide-react";
import { Trace, agentAnswer, type Team } from "./Team";
import { selected } from "./Prediction";
import type { Context } from "./tools";
import { generalAnswer, type ChatReply } from "./generalAssistant";
import { date } from "./presentation";
import { useVoice } from "./Voice";
import { Equipment, stations, type Reading } from "./Equipment";
import "./agent-home.css";
const agents = [
  { name: "Vanguard", role: "Waste", tint: "#65dcff", icon: AudioLines },
  { name: "Sentinel", role: "Quality", tint: "#bb9aff", icon: ScanEye },
  { name: "Forge", role: "Technical", tint: "#ffbd64", icon: Wrench },
] as const;
const tabs = ["Home", "Status", "Quality", "Repair", "Log"] as const;
type Tab = (typeof tabs)[number];
const pct = (n: number | null) => (n == null ? "Pending" : n.toFixed(2) + "%");
const clock = (s: string) => date(s).slice(11, 16);
type Props = {
  ctx: Context;
  team: Team;
  select: (id: string) => void;
  leave: (destination: "console" | "workspace" | "case" | "demo") => void;
};
function Core({ active }: { active: boolean }) {
  return (
    <svg viewBox="-125 -125 250 250" className={"ah-core" + (active ? " live" : "")} aria-hidden="true">
      <defs>
        <radialGradient id="ah-light">
          <stop stopColor="#fff" />
          <stop offset=".08" stopColor="currentColor" />
          <stop offset=".39" stopColor="currentColor" stopOpacity=".4" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle r="118" fill="url(#ah-light)" />
      <g fill="none" stroke="currentColor">
        {[112, 106, 97, 88, 81, 68, 59, 53, 40].map((r, i) => (
          <circle
            key={r}
            r={r}
            strokeWidth={i % 3 === 0 ? 2 : 1}
            strokeDasharray={["1 5", "58 17 4 12", "108 75", "2 3", "29 8 57 42", "100 50 10 50"][i % 6]}
            opacity={0.46 + i * 0.045}
            style={{ animationDuration: 12 + i * 2 + "s", animationDirection: i % 2 ? "reverse" : "normal" }}
          />
        ))}
        {Array.from({ length: 18 }, (_, i) => (
          <path key={i} transform={"rotate(" + 20 * i + ")"} d="M0 100v9 M-3 71h6" />
        ))}
      </g>
      <circle r="57" fill="url(#ah-light)" className="ah-breathe" />
    </svg>
  );
}
export function AgentHome({ ctx, team, select, leave }: Props) {
  const [tab, scene] = useState<Tab>("Home"),
    [agent, assign] = useState(0);
  const [history, log] = useState<Reading[]>([]),
    [messages, save] = useState<string[]>([]);
  const [typed, type] = useState(""),
    [busy, wait] = useState(false),
    [reply, show] = useState<ChatReply>();
  const [speaking, sound] = useState(false);
  const [handsFree, follow] = useState(false);
  const voice = useVoice(),
    turn = useRef(0);
  const person = agents[agent],
    machine = ctx.current;
  const source = team.lines[machine.id],
    line = source?.state !== "unknown" ? source : undefined;
  const priority = team.aligned
    ? ctx.items
        .filter((i) => team.priority.includes(i.id))
        .map((i) => i.name)
        .join(", ")
    : "";
  const description = line
    ? agentAnswer(line, person.role)
    : "Incomplete reports. Select a line with coverage.";
  const text =
    reply?.text ||
    (line && agent === 0
      ? (line.remaining && selected(line) != null
          ? "At the recent pace, waste could finish at " +
            pct(selected(line)) +
            " by " +
            clock(line.finish) +
            " UTC. "
          : "") +
        (line.state === "normal"
          ? "Within the training band. Monitor the next report."
          : "Review the inspection evidence with Sentinel before selecting a check.")
      : description);
  const ready = !!line;
  function stop() {
    voice.stop();
    sound(false);
    follow(false);
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop();
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") stop();
    };
    window.addEventListener("keydown", keys);
    document.addEventListener("visibilitychange", hide);
    return () => {
      turn.current++;
      window.removeEventListener("keydown", keys);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  function navigate(
    next: Tab,
    who = next === "Repair" ? 2 : next === "Quality" ? 1 : next === "Home" || next === "Status" ? 0 : agent,
  ) {
    turn.current++;
    wait(false);
    voice.stop();
    show(undefined);
    type("");
    if (who !== agent)
      save((a) => [...a, person.name + " → " + agents[who].name + " · " + machine.name].slice(-20));
    assign(who);
    scene(next);
    if (next !== "Home") {
      sound(false);
      follow(false);
    } else if (speaking && line) read(agentAnswer(line, agents[who].role), who === 2);
  }
  function read(message: string, technical: boolean) {
    voice.speak(message, technical, () => {
      if (handsFree && !document.hidden) voice.dictate(type);
    });
  }
  function voiceStart() {
    if (voice.listening || voice.playing) {
      stop();
      return;
    }
    sound(true);
    voice.dictate(type);
  }
  async function ask() {
    const q = typed.trim();
    if (!q || busy) return;
    const command = q
      .toLowerCase()
      .replace(/[?.!]$/, "")
      .replace(/\bc\s*y\s*g\s*([1-4])\b/g, "cyg$1");
    type("");
    voice.stop();
    const other = ctx.items.find((m) =>
      [m.name, m.id, m.code].some(
        (a) => a && a.toLowerCase() === command.replace(/^(show|select|switch to) /, ""),
      ),
    );
    if (other) {
      select(other.id);
      return;
    }
    if (/^(?:show |view |open )?(?:status|all lines|lines and forecast)$/.test(command))
      return navigate("Status");
    if (/^(?:open |show |start )?(?:repair|repair readings|schematic|inspection)$/.test(command))
      return navigate("Repair");
    if (/^(?:open |show )?(?:log|history)$/.test(command)) return navigate("Log");
    const chosen = agents.findIndex((a) =>
      [a.name, a.role, a.role + " agent"].some(
        (word) =>
          word.toLowerCase() ===
          command.replace(
            /^(?:hand off to |switch to |bring in |ask |send (?:to )?|talk to |show |open )(?:the )?/,
            "",
          ),
      ),
    );
    if (chosen >= 0) return navigate("Home", chosen);
    const id = ++turn.current;
    wait(true);
    try {
      let result: ChatReply;
      if (/^(?:clear chat|clear conversation|start over)$/.test(command)) {
        show(undefined);
        return;
      }
      if (
        /^(?:what (?:is|are) (?:my |the )?next checks?|what (?:should i|do i) check next|what reading do you need)$/.test(
          command,
        ) &&
        agent === 2
      ) {
        const pending = stations.findIndex(
          (_, i) => history.filter((r) => r.index === i).at(-1)?.state !== "Within range",
        );
        result = {
          machine,
          text:
            pending < 0
              ? "All four training readings are in range. Independent review is required."
              : "Open the schematic to review " +
                stations[pending].label +
                " at " +
                stations[pending].name +
                ". " +
                stations[pending].hint,
          source: "Training preview",
        };
      } else {
        result = await generalAnswer(q, ctx, reply);
        const fallback = !ctx.shiftRole || result.planner?.includes("unavailable");
        if (
          fallback &&
          /^(?:where should (?:we|i) (?:start|focus(?: first)?)|which (?:line|machine)(?: should (?:i|we) check)? first|what needs attention|what is the priority|why that machine)$/.test(
            command,
          )
        ) {
          const leads = ctx.items.filter((m) => team.aligned && team.priority.includes(m.id));
          const evidence = leads
            .map((m) => {
              const l = team.lines[m.id];
              return !l || l.state === "unknown"
                ? ""
                : m.name +
                    " · " +
                    pct(l.rate) +
                    " shift waste (" +
                    l.waste +
                    " / " +
                    l.production +
                    "), " +
                    l.state +
                    ".";
            })
            .filter(Boolean);
          result = {
            machine,
            text: evidence.length
              ? evidence.join(" ") + " Check inspection evidence before assigning a cause."
              : "No confirmed shift priority. Check line coverage and status.",
            planner: "Local rules · shift priority",
          };
        }
      }
      if (id !== turn.current) return;
      show(result);
      if (speaking && !document.hidden) read(result.text, agent === 2);
    } catch {
      if (id === turn.current)
        show({ machine, text: "Evidence unavailable. Check the report window in Operator console." });
    } finally {
      if (id === turn.current) wait(false);
    }
  }
  const counts = line?.quality.counts;
  const countsSorted = Object.entries(counts || {}).sort((a, b) => b[1] - a[1]);
  const lineCards = (
    <div className="ah-lines">
      {ctx.items.map((m) => {
        const data = team.lines[m.id],
          l = data?.state !== "unknown" ? data : undefined;
        return (
          <button
            key={m.id}
            className={"ah-line " + (l?.state || "")}
            aria-pressed={machine.id === m.id}
            onClick={() => select(m.id)}
          >
            <span>
              <b>{m.name}</b>
              <em>{l?.state === "normal" ? "Within band" : l?.state || "No data"}</em>
            </span>
            {l ? (
              <>
                <div>
                  <strong>{pct(l.rate)}</strong>
                  <Trace l={l} />
                </div>
                <span>
                  {l.remaining ? "By " + clock(l.finish) : "Shift complete"}{" "}
                  <b>{l.remaining ? pct(selected(l)) : "Actual"}</b>
                </span>
              </>
            ) : (
              <small>Incomplete report</small>
            )}
          </button>
        );
      })}
    </div>
  );
  return (
    <section className="ah" aria-label="Agent home" style={{ "--ink": person.tint } as CSSProperties}>
      <div className="ah-top">
        <div className="ah-brand">
          <Activity size={21} /> WASTE AGENT
        </div>
        <div className="ah-tabs">
          {tabs.map((n) => (
            <button key={n} aria-pressed={n === tab} onClick={() => navigate(n)}>
              {n}
            </button>
          ))}
        </div>
        <button onClick={() => leave("console")}>
          <LayoutGrid size={15} />
          Operator console
        </button>
      </div>
      <div className="ah-body">
        <div className="ah-context">
          <span>
            <i /> SYNTHETIC ·{" "}
            {line ? date(line.start) + " – " + clock(line.end) + " UTC" : "Coverage pending"}
          </span>
          <span>
            {priority ? "Priority · " + priority : team.aligned ? "Review status" : "Ranking withheld"} ·{" "}
            {machine.name} selected
          </span>
        </div>
        {tab === "Home" && (
          <>
            <div className="ah-people">
              {agents.map((a, i) => (
                <button
                  key={a.name}
                  aria-label={a.name}
                  style={{ "--tint": a.tint } as CSSProperties}
                  aria-pressed={agent === i}
                  onClick={() => navigate("Home", i)}
                >
                  <a.icon size={18} />
                  <div>
                    {a.name}
                    <small>{a.role} agent</small>
                  </div>
                </button>
              ))}
            </div>
            <div className="ah-hero">
              <button
                className="ah-talk"
                aria-label={voice.listening || voice.playing ? "Stop voice" : "Start voice"}
                disabled={busy}
                onClick={voiceStart}
              >
                <Core active={busy || voice.listening || voice.playing} />
                <span>
                  <Mic size={16} />
                  {voice.listening
                    ? "Listening…"
                    : voice.playing
                      ? "Speaking…"
                      : busy
                        ? "Reviewing…"
                        : "Start voice"}
                </span>
              </button>
              <div className="ah-dialog">
                <div className="ah-kicker">
                  {person.name} / {person.role} agent
                </div>
                <h2>
                  {machine.name} ·{" "}
                  {line
                    ? agent === 0
                      ? pct(line.rate) + " shift waste"
                      : agent === 1
                        ? "Review the sample"
                        : "Check the equipment"
                    : "Waiting for evidence"}
                </h2>
                <p aria-live="polite">{busy ? "Checking the reports…" : text}</p>
                {reply && (
                  <small>
                    {[
                      reply.planner || reply.engine,
                      reply.source,
                      reply.planner?.includes("shift priority")
                        ? "Current shift"
                        : date(ctx.range.start) + " – " + date(ctx.range.end),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                )}
                <div className="ah-controls">
                  <button
                    className="ah-primary"
                    disabled={!ready}
                    onClick={() => (agent === 2 ? navigate("Repair") : navigate("Home", agent + 1))}
                  >
                    {agent === 2 ? "Open schematic" : "Hand off to " + agents[agent + 1].name}
                    <ArrowRight size={15} />
                  </button>
                  <button onClick={() => navigate("Status")}>View status</button>
                </div>
              </div>
            </div>
            <form
              className="ah-ask"
              onSubmit={(e) => {
                e.preventDefault();
                ask();
              }}
            >
              <button
                type="button"
                aria-label={voice.playing ? "Mute reply" : "Read reply"}
                onClick={() => (voice.playing ? stop() : voice.speak(text, agent === 2))}
              >
                {voice.playing ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
              <input
                maxLength={320}
                disabled={busy}
                aria-label="Ask an agent"
                placeholder="Ask a question or say “Open schematic”"
                value={typed}
                onChange={(e) => {
                  voice.stop();
                  type(e.target.value);
                }}
              />
              <button aria-label="Send to agent" disabled={busy || !typed.trim()}>
                <Send size={17} />
              </button>
            </form>
            <div className="ah-voice-opt">
              <label>
                <input
                  type="checkbox"
                  checked={handsFree}
                  onChange={(e) => {
                    if (e.target.checked) {
                      follow(true);
                      sound(true);
                      if (!typed) voice.dictate(type);
                    } else stop();
                  }}
                />{" "}
                Voice follow-ups
              </label>
              <select
                value={voice.language}
                aria-label="Speech language"
                onChange={(e) => {
                  stop();
                  voice.selectLanguage(e.target.value);
                }}
              >
                <option value="en-US">English</option>
                <option value="ur-PK">اردو</option>
              </select>
            </div>
            <div className="ah-note" role="status">
              {voice.listening
                ? "Listening locally · Review before sending"
                : voice.notice || "Voice stays on device. Review your words before sending."}
            </div>
          </>
        )}
        {tab === "Status" && (
          <>
            <h2>Lines &amp; forecast</h2>
            <p>
              Shift to date · Warning ≥ {team.warning}% · Critical ≥ {team.critical}%. Dashed sections are
              estimates.
            </p>
          </>
        )}
        {(tab === "Home" || tab === "Status" || tab === "Quality") && lineCards}
        {tab === "Status" && line && (
          <>
            <h2>
              {machine.name} · {line.waste} waste / {line.production} produced
            </h2>
            <div className="ah-handoff">
              {agents.map((a, i) => (
                <button key={a.name} onClick={() => navigate("Home", i)}>
                  <b>
                    {a.name} → {agents[i + 1]?.name || "Operator"}
                  </b>
                  <span>{agentAnswer(line, a.role)}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {tab === "Quality" && (
          <>
            <h2>{machine.name} · Inspection quantities</h2>
            {countsSorted.length ? (
              countsSorted.map(([k, n]) => (
                <div key={k} className="ah-count">
                  <b>{k}</b>
                  <meter value={n} min="0" max={Math.max(1, countsSorted[0][1])} />
                  <b>{n}</b>
                </div>
              ))
            ) : (
              <p>No comparable inspection quantities.</p>
            )}
            <p>
              {line?.exchange.find((item) => item.agent === "Quality")?.text} An inspection count alone cannot
              establish a cause.
            </p>
            <button className="ah-primary" disabled={!ready} onClick={() => navigate("Repair")}>
              Hand off to Forge <ArrowRight size={16} />
            </button>
          </>
        )}
        {tab === "Repair" &&
          (line ? (
            <>
              <Equipment
                name={machine.name}
                history={history}
                record={(r) => log((old) => [...old, r].slice(-100))}
              />
              <p>
                Training references only · No machine adjustments or case changes. Verify deviations against
                approved site procedures.
              </p>
              <div className="ah-controls">
                <button onClick={() => navigate("Log")}>Review readings</button>
                <button onClick={() => leave("case")} disabled={!line.paths.length}>
                  Open guided inspection
                </button>
              </div>
            </>
          ) : (
            <p>Missing shift evidence. Choose a covered machine in Status.</p>
          ))}
        {tab === "Log" && (
          <>
            <h2>{machine.name} · Session log</h2>
            <p>
              Training only. Changing line, leaving this view for the console or receiving updated evidence
              resets the rehearsal.
            </p>
            {messages.map((m, i) => (
              <div key={i} className="ah-row">
                {m}
              </div>
            ))}
            {!history.length && <p>No training readings yet.</p>}
            {history.map((r, i) => (
              <div key={i} className="ah-row">
                <small>{r.at.slice(11, 19)} UTC</small>
                <b>{stations[r.index].name}</b>
                <span>{r.value === null ? "No reading" : r.value + " " + stations[r.index].unit}</span>
                <b>{r.state}</b>
              </div>
            ))}
            {history.length > 0 && (
              <button
                onClick={() => {
                  const target = history.map((r) =>
                    [
                      r.at,
                      stations[r.index].label,
                      r.value ?? "Unknown",
                      stations[r.index].unit,
                      r.state,
                    ].join(","),
                  );
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(
                    new Blob([["Time UTC,Training check,Value,Unit,Result", ...target].join("\n")], {
                      type: "text/csv",
                    }),
                  );
                  a.download = machine.name + "-training-readings.csv";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                }}
              >
                Download training CSV
              </button>
            )}
          </>
        )}
        <div className="ah-foot">
          <span>Human review required · No machine control</span>
          <button onClick={() => leave("demo")}>Factory demo</button>
          <button onClick={() => leave("workspace")}>Workspace</button>
        </div>
      </div>
    </section>
  );
}
