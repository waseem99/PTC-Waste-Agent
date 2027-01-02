import {Conversation} from "./Conversation";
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
import { useEquipmentCatalog, useEquipmentViews, cleanName } from "./EquipmentViews";
import { Equipment, stations } from "./Equipment";
import "./agent-home.css";
import { IntakeReview } from "./Intake";
import { ReferenceReview, useReference } from "./ReferenceReview";
import {
  focusOn,
  collaboration,
  useNotes,
  useSelection,
  consult,
  chooseTopic,
  corroborate,
  measured,
} from "./partnership";
import { type Topic, type InquiryState, trendText, routesFor, followSummary } from "./coordination";
import { useLatestWindow, ActionsMap, OutcomeComparison } from "./ReviewFlow";
import "./partnership.css";
import type { Row } from "./factory";
import { candidate, finding, routeTopic, training, gate, type Tracked } from "./coordination";
import { Verification } from "./Verification";
import {
  Targets,
  Investigation,
  Scenario,
  useShiftReview,
  forecastFor,
  ConsolidatedReport,
} from "./ShiftReport";
const agents = [
  { name: "Vanguard", role: "Waste", tint: "#65dcff", icon: AudioLines },
  { name: "Sentinel", role: "Quality", tint: "#bb9aff", icon: ScanEye },
  { name: "Forge", role: "Technical", tint: "#ffbd64", icon: Wrench },
] as const;
const tabs = [
  "Home",
  "Status",
  "Quality",
  "Repair",
  "Actions",
  "Forecast",
  "Report",
  "Intake",
  "Log",
] as const;
type Tab = (typeof tabs)[number] | "Action library";
const pct = (n: number | null) => (n == null ? "Pending" : n.toFixed(2) + "%");
const clock = (s: string) => date(s).slice(11, 16);
type Props = {
  ctx: Context;
  azure?: boolean;
  scopeRole: string;
  rows: Row[];
  openCase: (id: string) => void;
  refresh: () => void;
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
export function AgentHome(props:Props&{advanced:boolean;setAdvanced:(v:boolean)=>void}){
 if(!props.advanced)return <Conversation {...props} tools={()=>props.setAdvanced(true)}/>;
 return <><button className="uc-back" onClick={()=>props.setAdvanced(false)}>← Conversation</button><Workbench {...props}/></>
}
function Workbench({ ctx, team, select, leave, rows, openCase, refresh, azure, scopeRole }: Props) {
  const library = useReference();
  const catalog = useEquipmentCatalog();
  const atlas = useEquipmentViews(ctx.current.name, catalog);
  const [tab, scene] = useState<Tab>("Home"),
    [agent, assign] = useState(0);
  const [messages, save] = useState<string[]>([]);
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
  const [limits, adjust] = useState(training),
    [cut] = useState(20);
  const { signals } = useShiftReview(line, machine, limits);
  const plan = team.command.inquiries?.[machine.id];
  const tasks: Tracked[] = team.command.lines[machine.id]?.tasks ?? [];
  const scope = "operator.v1." + scopeRole + "." + machine.id;
  const [chosenCase, chooseCase] = useSelection(scope);
  const { active: outcome, alert, ambiguous, missing } = focusOn(tasks, chosenCase, line);
  const [prior, keep] = useState<Topic[]>([]);
  const [cloud, enableCloud] = useState(!!azure);
  const [notes, edit] = useNotes(
    scope + "." + (outcome?.id || "shift"),
    JSON.stringify([line?.start, line?.edition, plan?.routes.map((r) => [r.tag, r.channel, r.sku])]),
    plan,
    outcome,
  );
  const history = notes.readings,
    memory = notes.memory;
  const { route: branch, step } = candidate(plan, memory);
  const situation = collaboration(line, signals, outcome, step, memory.paused);
  const results = measured(outcome);
  const [replyScope, setReplyScope] = useState<Topic>();
  function pickCase(id: string) {
    stop();
    turn.current++;
    wait(false);
    show(undefined);
    setReplyScope(undefined);
    route(undefined);
    keep([]);
    setOverride(undefined);
    chooseCase(id);
    save((old) => [...old, "Case focus · " + (id ? id.slice(-7) : "Automatic priority")].slice(-20));
  }
  const supported = !!(
    line &&
    signals.quality != null &&
    !line.decision.hold &&
    branch &&
    line.paths.some((p) => p.channel === branch.channel && p.tag === branch.tag) &&
    line.quality.matches.some((m) => m.tag === branch.tag)
  );
  const update = (v: InquiryState) => {
    edit(v.index !== memory.index ? { memory: v, answers: {}, readings: [], station: 0 } : { memory: v });
    const { route: r, step: n } = candidate(plan, v);
    save((old) =>
      [
        ...old,
        machine.name +
          " · " +
          (r?.tag || "Review") +
          " · " +
          (v.paused
            ? "Paused for sample check"
            : n
              ? "Next possible cause · " + n.hypothesis
              : "Escalate for review"),
      ].slice(-20),
    );
  };
  const evidenceKey = JSON.stringify([plan?.key, tasks.map((t) => [t.id, t.stage, t.status, t.followup])]);
  const previousKey = useRef(evidenceKey);
  useEffect(() => {
    if (previousKey.current === evidenceKey) return;
    previousKey.current = evidenceKey;
    keep([]);
    setReplyScope(undefined);
    turn.current++;
    wait(false);
    show(undefined);
    stop();
    route(undefined);
    save((old) =>
      [...old, machine.name + " · Evidence updated · " + (outcome ? gate(outcome) : "Review shift")].slice(
        -20,
      ),
    );
  }, [evidenceKey]);
  const windowData = useLatestWindow(
    rows.find((r) => r.machine.id === machine.id)!,
    ctx.range,
    line,
  );
  const learned = supported && step?.earlier?.reduction != null ? step.earlier : undefined;
  const [override, setOverride] = useState<number>();
  const scenarioCut = override ?? learned?.reduction ?? cut;
  const outlook = windowData
    ? forecastFor(windowData.row, windowData.range, limits.waste, scenarioCut, line?.end, line?.reports)
    : undefined;
  const basis =
    override == null && learned
      ? "Based on " +
        learned.count +
        " prior verified result(s) for the same action, family, channel and sample."
      : "Illustrative assumption · no verified effect implied.";
  const [chain, route] = useState<number[]>();
  const attention =
    signals.highWaste ||
    signals.highQuality ||
    signals.highStops ||
    line?.state === "critical" ||
    line?.state === "warning";
  const flow = chain ?? situation.chain;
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
    (missing
      ? "The selected case is no longer available. Choose a case in Actions."
      : chosenCase && outcome && agent === 0
        ? followSummary(outcome)
        : "") ||
    (line && agent === 0
      ? (line.remaining && selected(line) != null
          ? "At the recent pace, waste could finish at " +
            pct(selected(line)) +
            " by " +
            clock(line.finish) +
            " UTC. "
          : "") +
        (outcome && gate(outcome) === "Reinvestigate"
          ? "A recorded action needs reinvestigation. Check the linked reports with a supervisor."
          : !attention
            ? "Monitor the next report."
            : memory.paused
              ? "Sentinel needs an independent sample check."
              : supported && step
                ? "Sentinel found " +
                  branch.tag +
                  " in the same hours. Forge suggests checking " +
                  step.component.toLowerCase() +
                  " on channel " +
                  branch.channel +
                  ". Confirm the sample first."
                : !step && memory.excluded.length
                  ? "Checks exhausted. Escalate for review."
                  : "Reconcile the inspection evidence with Sentinel.")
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
    who = next === "Repair" || next === "Actions"
      ? 2
      : next === "Quality"
        ? 1
        : next === "Home" || next === "Status"
          ? 0
          : agent,
  ) {
    turn.current++;
    wait(false);
    voice.stop();
    show(undefined);
    setReplyScope(undefined);
    type("");
    if (who !== agent)
      save((a) => [...a, person.name + " → " + agents[who].name + " · " + machine.name].slice(-20));
    route(undefined);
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
  const [narrator, narrate] = useState<number>();
  function playTeam() {
    if (voice.playing) {
      stop();
      return;
    }
    const roles = [...new Set([...flow, agent])];
    function speak(i: number) {
      if (i >= roles.length || document.hidden) {
        narrate(undefined);
        return;
      }
      const index = roles[i];
      narrate(index);
      voice.speak(agents[index].name + ". " + situation.facts[index] + ".", index === 2, () => speak(i + 1));
    }
    speak(0);
  }
  useEffect(() => {
    if (!voice.playing) narrate(undefined);
  }, [voice.playing]);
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
    // Resolve explicit visual navigation locally before any model request.
    if(ready&&atlas.current){
      const target=cleanName(command).replace(/^(?:please )?(?:(?:show|open|display|find|locate|view|inspect)(?: me)?|where is)(?: the)? /,"");
      if(atlas.map.component(target.replace(/[?!.]+$/,""))&&atlas.command(command))return navigate("Repair")
      const station=stations.findIndex(s=>[cleanName(s.name),cleanName(s.label)].includes(target));
      if(station>=0){atlas.select("");edit({station});return navigate("Repair")}
      if(atlas.command(command))return navigate("Repair")
    }
    if (/^(?:open |show )?(?:report intake|intake|report delivery|specialist alerts|quality alerts|stop alerts)$/.test(command)) return navigate("Intake");
    if (library && /^(?:show |view |open )?(?:action library|private review|library)$/.test(command))
      return navigate("Action library", 2);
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
    if (/^(?:open |show )?(?:actions|corrective actions)$/.test(command)) return navigate("Actions");
    if (/^(?:open |show )?(?:shift )?report$/.test(command)) return navigate("Report");
    if (/^(?:open |show )?forecast$/.test(command)) return navigate("Forecast");
    const last = prior.at(-1);
    const topic =
      chooseTopic(command, last) ??
      routeTopic(command) ??
      (agent === 2 && /^(?:what else|another cause|next possible cause|what other cause)$/.test(command)
        ? "fault"
        : undefined);

    const named = command.match(/\b(?:cyg|demo|line|machine)[ -]?0*\d+\b/g);
    if (
      topic &&
      (!named ||
        named.every((n) => [machine.id, machine.name, machine.code].some((v) => v?.toLowerCase() === n)))
    ) {
      const alternative =
        topic === "fault" &&
        /^(?:what else|another cause|next possible cause|what other cause)$/.test(command);

      if (alternative && step && supported) {
        const other = branch.steps.find(
          (v) =>
            !v.referred && !v.repeated && !memory.excluded.includes(v.action) && v.action !== step.action,
        );
        const text = other
          ? "Another possible cause for " +
            branch.tag +
            " is " +
            other.hypothesis.toLowerCase() +
            ". " +
            other.inspection +
            " The current check stays open."
          : "No additional supported cause. Request supervisor review.";
        route([1, 2]);
        assign(2);
        save((old) => [...old, machine.name + " · Forge · " + text].slice(-20));
        show({ text, machine, planner: "Shift evidence", source: "Sentinel → Forge" });
        if (speaking && !document.hidden) read(text, true);
        return;
      }
      const requestId = ++turn.current;
      const scoped = missing || ambiguous ? undefined : outcome;
      const requestedTime = command.match(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/)?.[0];
      const requestedId = command.match(/\bcase\s+#?([a-z0-9]{7,})\b/)?.[1];
      const different =
        (requestedTime && scoped?.start?.slice(11, 16) !== requestedTime.padStart(5, "0")) ||
        (requestedId &&
          !["pending", "verified", "resolved", "working", "effective"].includes(requestedId) &&
          !scoped?.id.toLowerCase().endsWith(requestedId));
      if (topic === "follow" && (!scoped || different)) {
        assign(2);
        route([2]);
        setReplyScope("follow");
        show({
          machine,
          planner: "Case evidence",
          text: missing
            ? "Selected case unavailable. Choose another case in Actions."
            : "Choose a case in Actions before assessing improvement. No result has been assumed.",
        });
        return;
      }
      let resolved: Topic =
        topic === "explore"
          ? situation.follow && scoped
            ? "follow"
            : !prior.includes("quality")
              ? "quality"
              : !prior.includes("fault")
                ? "fault"
                : "stops"
          : topic;
      let strategy = "",
        engine = "Local checks";
      if (cloud && azure && plan && ctx.shiftRole && line) {
        wait(true);
        const opinion = await consult(ctx.shiftRole, machine.id, plan.key, scoped?.id, topic, q, prior);
        if (requestId !== turn.current) return;
        wait(false);
        if (opinion === "hold" || opinion === "stale") {
          show({
            machine,
            text:
              opinion === "stale"
                ? "The evidence changed. Review the refreshed case before proceeding."
                : "Review held. Ask for a read-only evidence check.",
          });
          if (opinion === "stale") refresh();
          return;
        }
        if (opinion !== "local") {
          resolved = opinion.topic;
          strategy = corroborate(opinion, signals, scoped, line);
          engine = "Azure OpenAI";
        } else engine = "Local checks · planner unavailable";
      }
      const result = finding(
        resolved,
        line,
        signals,
        limits,
        plan,
        scoped ? [scoped] : [],
        outlook?.summary || "Forecast withheld. Check aligned hourly history.",
        command,
        memory,
      );
      if (resolved === "follow" && scoped && gate(scoped) === "Reinvestigate") {
        const r = routesFor(plan).find(
          (r) => r.tag === scoped.tag && r.channel === scoped.channel && r.sku === scoped.sku,
        );
        const alt = r?.steps.find(
          (t) =>
            !t.referred &&
            !t.repeated &&
            t.action !== scoped.action &&
            (!memory.excluded.includes(t.action) || r.tag !== branch?.tag),
        );
        result.text +=
          alt && line && !line.decision.hold && !memory.paused
            ? " Alternative for review · " + alt.hypothesis + ". " + alt.inspection
            : " Hold for supervisor review.";
      }
      const path = result.chain.map((i) => agents[i].name).join(" → ");
      route(result.chain);
      assign(result.who);
      setReplyScope(resolved);
      keep((old) => [...old, resolved].slice(-6));
      save((old) => [...old, machine.name + " · " + path + " · " + result.text].slice(-20));
      show({
        text: result.text,
        machine,
        planner: resolved === "follow" ? "Case evidence · " + engine : "Shift evidence · " + engine,
        source: strategy || path,
      });
      if (speaking && !document.hidden) read(result.text, result.who === 2);
      return;
    }
    setReplyScope(undefined);
    route(undefined);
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
        result = await generalAnswer(q, cloud ? ctx : { ...ctx, shiftRole: undefined }, reply);
        const fallback = !cloud || !ctx.shiftRole || result.planner?.includes("unavailable");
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
          {library && (
            <button aria-pressed={tab === "Action library"} onClick={() => navigate("Action library", 2)}>
              Action library
            </button>
          )}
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
            {tab === "Intake"
              ? "Report rehearsal · 01 Mar 2020"
              : line
                ? date(line.start) + " – " + clock(line.end) + " UTC"
                : "Coverage pending"}
          </span>
          <span>
            {tab === "Intake"
              ? "Isolated training files"
              : priority
                ? "Priority · " + priority
                : team.aligned
                  ? "Review status"
                  : "Ranking withheld"}{" "}
            · {machine.name} selected
          </span>
        </div>
        {line && ["Home", "Status", "Quality"].includes(tab) && (
          <Targets
            line={line}
            s={signals}
            l={limits}
            adjust={(v) => {
              adjust(v);
              show(undefined);
              route(undefined);
              stop();
            }}
          />
        )}
        {tab === "Intake" && (
          <IntakeReview
            inspect={() => navigate("Repair")}
            id={machine.id}
            label={machine.name}
            open={library ? () => navigate("Action library", 2) : undefined}
          />
        )}
        {library && tab === "Action library" && <ReferenceReview machine={machine.name} atlas={atlas} back={()=>navigate("Repair")}/>}
        {tab === "Home" && (
          <>
            <div
              className="ah-people joint"
              aria-label="Specialist findings"
              data-speaking={busy || voice.playing || voice.listening}
            >
              {agents.map((a, i) => (
                <button
                  key={a.name}
                  aria-label={a.name}
                  style={{ "--tint": a.tint } as CSSProperties}
                  data-engaged={flow.includes(i)}
                  data-talking={voice.playing && (narrator ?? agent) === i}
                  aria-pressed={agent === i}
                  onClick={() => navigate("Home", i)}
                >
                  <a.icon size={18} />

                  <div>
                    {a.name}
                    <small>
                      {(voice.playing ? (narrator ?? agent) : agent) === i
                        ? voice.playing
                          ? "Speaking"
                          : busy
                            ? "Checking…"
                            : voice.listening
                              ? "Listening"
                              : "Lead · " + a.role
                        : flow.includes(i)
                          ? i === 1
                            ? "Sample review"
                            : i === 2
                              ? "Technical check"
                              : "Waste review"
                          : "On standby"}
                    </small>
                    <span className="joint-fact">{situation.facts[i]}</span>
                  </div>
                </button>
              ))}
            </div>
            <div className="co-chain" aria-label="Agent coordination">
              {outlook && (
                <button
                  className="drift"
                  data-high={outlook.last.rate > limits.waste}
                  onClick={() => navigate("Forecast")}
                >
                  +8 h · {pct(outlook.last.rate)}{" "}
                  {outlook.last.rate > limits.waste ? "above target" : "within target"}
                </button>
              )}
              <button onClick={playTeam} disabled={busy || voice.listening}>
                {voice.playing ? "Stop briefing" : "Hear team"}
              </button>
              <span>{flow.map((i) => agents[i].name).join(" → ")}</span>
              {missing ? (
                <button onClick={() => navigate("Actions")}>Reselect case</button>
              ) : outcome ? (
                <button data-result={gate(outcome)} onClick={() => navigate("Actions")}>
                  {chosenCase ? "Case " + outcome.id.slice(-7) : "Priority"} · {gate(outcome)}
                </button>
              ) : (
                <small>
                  {!line || line.decision.hold
                    ? "Waiting for evidence"
                    : attention
                      ? "Operator confirmation needed"
                      : "Monitoring shift"}
                </small>
              )}
            </div>
            {alert && alert.id !== outcome?.id && (
              <button
                className="joint-alert"
                onClick={() => {
                  pickCase(alert.id);
                  navigate("Actions");
                }}
              >
                Also needs review · {alert.id.slice(-7)} · {gate(alert)}
              </button>
            )}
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
                      reply.planner?.startsWith("Case evidence")
                        ? ""
                        : reply.planner?.startsWith("Shift evidence") ||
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
                    onClick={() =>
                      replyScope === "follow"
                        ? navigate("Actions")
                        : agent === 2
                          ? navigate("Repair")
                          : navigate("Home", agent + 1)
                    }
                  >
                    {replyScope === "follow"
                      ? "Review actions"
                      : agent === 2
                        ? "Open schematic"
                        : "Hand off to " + agents[agent + 1].name}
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
              {azure && (
                <label>
                  <input
                    type="checkbox"
                    checked={cloud}
                    disabled={busy}
                    onChange={(e) => enableCloud(e.target.checked)}
                  />{" "}
                  Azure specialist review
                </label>
              )}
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
            <p>{trendText(signals)}</p>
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
              <ActionsMap tasks={tasks} chosen={outcome?.id} pick={pickCase} />
              <Equipment
                atlas={atlas} library={library ? ()=>navigate("Action library",2) : undefined}
                key={outcome?.id}
                notes={notes}
                edit={edit}
                linked={outcome}
                name={machine.name}
                history={history}
                record={(r) => edit({ readings: [...history, r].slice(-100) })}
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
              <Investigation
                key={plan?.key}
                plan={plan}
                blocked={!supported}
                memory={memory}
                update={update}
              />
            </>
          ) : (
            <p>Missing shift evidence. Choose a covered machine in Status.</p>
          ))}
        {tab === "Actions" && (
          <Verification
            chosen={chosenCase}
            pick={pickCase}
            task={outcome}
            tasks={tasks}
            open={openCase}
            refresh={refresh}
          />
        )}
        {tab === "Forecast" && (
          <>
            <OutcomeComparison
              task={ambiguous ? undefined : outcome}
              summary={basis}
              measured={results}
              learned={learned?.reduction}
              reset={() => setOverride(undefined)}
            />
            <Scenario
              outlook={outlook}
              target={limits.waste}
              cut={scenarioCut}
              setCut={setOverride}
              end={line?.end}
            />
          </>
        )}
        {tab === "Report" &&
          (line ? (
            <ConsolidatedReport
              notes={notes}
              chosen={outcome?.id}
              basis={basis}
              memory={memory}
              team={team}
              items={ctx.items}
              line={line}
              name={machine.name}
              s={signals}
              l={limits}
              plan={plan}
              tasks={tasks}
              history={history}
              outlook={outlook}
            />
          ) : (
            <p>No complete shift evidence. Check Status.</p>
          ))}
        {tab === "Log" && (
          <>
            <h2>{machine.name} · Session log</h2>
            <p>
              Practice checks stay in this tab for the selected role, line and case. They cannot verify an
              action.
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
