import { useWatch, WatchStrip } from "./ShiftWatch";
import { suggest } from "./incidents";
import { useState, useEffect, useRef } from "react";
import { ArrowUp, Mic, Volume2, Layers, History, Activity } from "lucide-react";
import type { Team } from "./Team";
import type { Context } from "./tools";
import { generalAnswer, type ChatReply } from "./generalAssistant";
import { date } from "./presentation";
import { useVoice } from "./Voice";
import { useReference } from "./ReferenceReview";
import { useEquipmentViews, EquipmentViews } from "./EquipmentViews";

import { pct119 as pct, training } from "./coordination";
import { Guided, useGuidance, events, CaseSignal } from "./Guided";
import { Horizon } from "./Horizon";
import "./conversation.css";
import { agents, summon, signalState, type Agent } from "./cycle";
import { highest, type Floor, type Profile } from "./floor";
import {
  Orb,
  Wave,
  Cycle,
  Stats,
  Notices,
  Comparison,
  colors,
  pc,
} from "./CommandCenter";
import "./command-center.css";

type Props = {
  ctx: Context;
  team: Team;
  azure?: boolean;
  tools: () => void;
  refresh: () => void;
  select: (id: string) => void;
};
type Panel =
  | "home"
  | "compare"
  | "answer"
  | "stops"
  | "status"
  | "forecast"
  | "fleet"
  | "trend"
  | "guide"
  | "timeline"
  | "schematic"
  | "quality";
type Turn = {
  stamp: string;
  text: string;
  question?: string;
  window?: string;
  source?: string;
  scope?: string;
};
export function Conversation(props: Props) {
  const { ctx, team } = props;
  const [cloud, enable] = useState(!!props.azure);
  const pending = useRef<{ id: string; question: string } | undefined>(
    undefined,
  );
  const [agent, activate] = useState<Agent>("Waste");
  const { floor, cut, reduce, dismissed } = useWatch();
  const first = highest(team, ctx.items) || ctx.current;
  const [machine, select] = useState(first);
  const [turns, save] = useState<Record<string, Turn[]>>({});
  return (
    <Session
      {...{ agent, activate, cut, reduce, floor, dismissed, cloud, enable }}
      pending={pending}
      key={machine.id}
      {...props}
      ctx={{ ...ctx, current: machine }}
      change={select}
      turns={turns[machine.id] || []}
      append={(v) =>
        save((a) => ({
          ...a,
          [machine.id]: [...(a[machine.id] || []), v].slice(-60),
        }))
      }
    />
  );
}
function Session({
  agent,
  activate,
  cut,
  reduce,
  floor,
  dismissed,
  cloud,
  enable,
  refresh,
  pending,
  ctx,
  team,
  azure,
  tools,
  select,
  change,
  turns,
  append,
}: Props & {
  cloud: boolean;
  enable: (v: boolean) => void;
  agent: Agent;
  activate: (a: Agent) => void;
  cut: number;
  reduce: (n: number) => void;
  floor: Floor;
  dismissed: { current: string[] };
  pending: { current: { id: string; question: string } | undefined };
  change: (m: Context["current"]) => void;
  turns: Turn[];
  append: (t: Turn) => void;
}) {
  const [panel, open] = useState<Panel>("home"),
    [text, type] = useState(""),
    [busy, wait] = useState(false),
    [focus, setFocus] = useState("waste");
  const [day, setDay] = useState(true);

  const prev = useRef<ChatReply | undefined>(undefined),
    voice = useVoice(),
    atlas = useEquipmentViews(),
    access = useReference();
  const m = ctx.current,
    l = team.lines[m.id],
    line = l?.state !== "unknown" ? l : undefined;
  useEffect(() => {
    prev.current = undefined;
  }, [line?.start, line?.end]);
  useEffect(() => {
    if (panel === "status") refresh();
  }, [panel]);
  const guide = useGuidance(access, m.name),
    c = guide.c;
  const profile = floor.profiles.find((p) => p.machine.id === m.id)!;
  const s = profile.signals;
  const lead = Object.entries(line?.quality.counts || {}).sort(
    (a, b) => b[1] - a[1],
  )[0];
  const tag = profile.defect || "";
  const alert = line
    ? m.name +
      " waste is " +
      pct(line.rate) +
      (line.rate > team.warning ? ", above the " : ", within the ") +
      pct(team.warning) +
      " training target."
    : "I need complete reports for " + m.name + ".";
  const quality =
    s.quality == null
      ? "Quality coverage is unconfirmed."
      : "Defects are " +
        pct(s.quality) +
        " against " +
        pct(training.quality) +
        " (" +
        s.count +
        " of " +
        s.sample +
        " assumed inspections).";
  const handoff =
    quality +
    (tag
      ? " " +
        tag +
        (profile.spike
          ? " increased in the latest hour."
          : profile.uniqueTag
            ? " leads with " + lead[1] + " defects."
            : " are tied. Confirm the defect.")
      : "") +
    " " +
    (s.stops == null
      ? "Stop coverage unconfirmed."
      : s.stops + " unplanned stops.") +
    " " +
    (s.highQuality || profile.spike || (line && line.rate > team.warning)
      ? "I recommend a technical check."
      : "Review the evidence before assigning a cause.");
  const scope = c ? c.id + "/" + c.row + "/" + c.status : undefined;
  const last = [...turns]
    .reverse()
    .find((t) => t.question && t.window === line?.end);
  const [route, routeTo] = useState({ channel: 0, family: "" });

  const visible =
    last && (!last.scope || last.scope === scope) && (!last.scope || access);
  const response = visible
    ? last.text
    : alert + (s.highQuality ? " Quality also needs attention." : "");
  const showAnswer =
    panel === "answer" ||
    (panel === "guide" &&
      !!visible &&
      (!!last.scope ||
        [
          "Reference check",
          "Technical review",
          "Review only",
          "Evidence unavailable",
        ].includes(last.source || "")));
  const waiting = busy || guide.busy;
  const evidence = useRef("");
  useEffect(() => {
    const msg = alert + " " + handoff;
    if (
      s.quality !== null &&
      evidence.current !== msg &&
      !turns.some((t) => t.text === msg)
    ) {
      evidence.current = msg;
      append({
        stamp: new Date().toISOString(),
        text: msg,
        source: "Automatic investigation · " + date(line?.end),
      });
    }
  }, [alert, handoff]);
  function switchTo(a: Agent) {
    voice.stop();
    activate(a);
    open("home");
    trace("");
    type("");
  }
  function handOver(p: Profile, quality: boolean) {
    voice.stop();
    if (p.machine.id !== m.id) {
      pending.current = {
        id: p.machine.id,
        question: quality ? "Investigate quality" : "Investigate waste",
      };
      change(p.machine);
    } else investigate(quality ? "quality" : "waste");
  }
  function investigate(kind: string) {
    voice.stop();
    activate("Technical");
    routeTo({ channel: 0, family: "" });
    setFocus(kind);
    open("guide");
  }
  async function ask(raw: string) {
    const question = raw.trim();
    if (!question || waiting) return;
    type("");
    voice.stop();
    wait(true);
    const q = question.toLowerCase();
    const names = ctx.items.filter((x) =>
      [x.name, x.code, x.id].some(
        (n) =>
          n &&
          (" " + q.replace(/[^a-z0-9-]/g, " ") + " ").includes(
            " " + n.toLowerCase() + " ",
          ),
      ),
    );
    const all = /\b(all|fleet|every|four (?:lines|machines))\b/.test(q);
    const say = (
      text: string,
      source = "Shift reports",
      privateCase = false,
    ) => {
      if (["Review only", "Evidence unavailable", "Selection"].includes(source))
        open("answer");
      append({
        stamp: new Date().toISOString(),
        question,
        window: line?.end,
        text,
        source,
        scope: privateCase ? scope : undefined,
      });
    };
    try {
      const role = summon(q);
      if (role) return switchTo(role);
      if (
        /^(?:go |return |back )?(?:to )?(?:the )?home(?: screen)?[.! ]*$/.test(
          q,
        )
      )
        return switchTo(agent);
      const target = names[0];
      const requested = q.match(/\b(?:cyg|line|machine)\s*[- ]?\d+\b/g) || [];
      const numbers = requested.map((x) => Number(x.match(/\d+$/)?.[0]));
      const selected =
        target ||
        ctx.items.find((x) => Number(x.name.match(/\d+$/)?.[0]) === numbers[0]);
      if (
        numbers.some(
          (n) =>
            !ctx.items.some((x) => Number(x.name.match(/\d+$/)?.[0]) === n),
        )
      )
        return say(
          "That machine is outside this shift. Choose a listed line.",
          "Selection",
        );
      if ((names.length > 1 || new Set(numbers).size > 1) && !all)
        return say("Choose one machine or ask for all four.", "Selection");
      if (selected && selected.id !== m.id && !all) {
        change(selected);
        pending.current = { id: selected.id, question };
        return;
      }
      if (
        /\b(approve|override|restart|actuate|bypass|close(?! (?:forecast|waste|of (?:shift|day)))|execute)\b/.test(
          q,
        )
      )
        return say(
          "I can review reports and guide a rehearsal. A human must verify the result.",
          "Review only",
        );
      const sourceRows =
        guide.state?.book.rows.filter((r) => r.machines.includes(m.name)) || [];
      const channels = [...q.matchAll(/\b(?:ch|channel)\s*#?([0-9]+)\b/g)].map(
        (v) => Number(v[1]),
      );
      const families = [
        ...new Set(
          sourceRows
            .filter((r) => q.includes(r.family.toLowerCase()))
            .map((r) => r.family),
        ),
      ];
      if (!c && (channels.length || families.length) && guide.state) {
        activate("Technical");
        const channel = channels[0] || 0;
        const family = families.length === 1 ? families[0] : "";
        open("guide");
        if (
          new Set(channels).size > 1 ||
          families.length > 1 ||
          !sourceRows.some(
            (r) =>
              (!channels.length || channel === r.channel) &&
              (!family || family === r.family),
          )
        ) {
          routeTo({ channel: 0, family: "" });
          return say(
            "I couldn’t confirm one exact route. Choose a supported channel and defect.",
            "Reference check",
          );
        }
        routeTo({ channel, family });
        return say(
          "Confirm the matching reference before starting a rehearsal.",
          "Reference check",
        );
      }
      if (
        /forecast|predict|outlook|next 24|impact|closing waste|end of (?:the |my )?(?:day|shift)|recovery curve/.test(
          q,
        )
      ) {
        activate("Waste");
        setDay(!/shift/.test(q));
        open(all ? "fleet" : "forecast");
        return say(
          "Here is the " +
            (/shift/.test(q) ? "shift" : "24-hour") +
            " comparison for " +
            (all ? "all machines" : m.name) +
            ". Adjust the recovery assumption to compare outcomes.",
          "Training projection",
        );
      }
      if (/trend|last 24|past 24|history/.test(q) && /defect|quality/.test(q)) {
        activate("Quality");
        open("trend");
        return say(
          "Here are the observed hourly defect rates. Gaps stay blank.",
        );
      }
      if (/timeline|activity log/.test(q)) {
        open("timeline");
        return;
      }
      if (
        /^((please )?show (me )?|what.s |what is )?(the )?(current )?floor waste( rate| percentage)?[?.! ]*$/.test(
          q,
        )
      ) {
        activate("Waste");
        open("answer");
        return say(
          floor.waste == null
            ? "Aligned reports are unavailable."
            : "Floor waste · " +
                pc(floor.waste) +
                " this shift. Target " +
                pc(team.warning),
        );
      }
      if (
        all &&
        /waste|compare/.test(q) &&
        !/defect|quality|stop|why|cause|investigat|troubleshoot/.test(q)
      ) {
        activate("Waste");
        open("compare");
        return say(
          floor.profiles
            .map((p) => p.machine.name + " " + pc(p.line?.rate))
            .join(", ") +
            ". Target " +
            pc(team.warning),
        );
      }
      if (
        /stops? (?:vs|against)|^show (?:me )?(?:all )?stops[?.! ]*$/.test(q) &&
        !selected
      ) {
        open("stops");
        return;
      }
      if (atlas.command(question) || /schematic|machine image/.test(q)) {
        if (
          c &&
          /schematic|machine image/.test(q) &&
          !atlas.locate(c.current.part)
        )
          atlas.select("");
        activate("Technical");
        open("schematic");
        return;
      }
      if (
        /\b(status|timestamp|last update|all machines|all lines)\b/.test(q) &&
        !/(action|case|verification)/.test(q)
      ) {
        open("status");
        return say(alert + " Latest report · " + date(l?.end));
      }
      if (
        (/investigat|troubleshoot|inspect|start (a )?check|action library/.test(
          q,
        ) ||
          (agent === "Technical" &&
            !c &&
            /what next|what should (?:we|i) (?:check|do)|guide me|where (?:do|should) (?:we|i) start/.test(
              q,
            ))) &&
        !(c && panel === "guide")
      ) {
        investigate(/quality|defect/.test(q) ? "quality" : "waste");
        return say(handoff);
      }
      if (
        c &&
        panel === "guide" &&
        /^(?:i |we )?(?:have )?(?:completed|done|finished|cleaned|action completed|cleaning completed)[.! ]*$/.test(
          q,
        )
      )
        return say(
          c.status === "Deviation"
            ? "Confirm with Action completed in rehearsal. I will then compare both follow-up reports."
            : "I need a recorded deviation before starting verification. Check the current step below.",
          "Action review",
          true,
        );
      if (
        c &&
        (/what next|did it work|what should (i|we) (do|check)|action status|case status|standard|inspection|cleaning|next component/.test(
          q,
        ) ||
          panel === "guide")
      ) {
        activate("Technical");
        open("guide");
        return say(
          await guide.ask(question),
          "Action " + c.row + " · source row " + c.current.row,
          true,
        );
      }
      if (
        /^(?:show |what is |what.s )?(?:the )?(?:current )?(?:shift )?(?:waste|waste rate|waste percentage)(?: for [a-z]+[ -]?\d+)?[?.! ]*$/i.test(
          q,
        )
      ) {
        activate("Waste");
        open("answer");
        return say(
          line
            ? m.name +
                " · " +
                line.waste +
                " / " +
                line.production +
                " · " +
                pct(line.rate) +
                " waste."
            : alert,
          "Shift reports",
        );
      }
      if (
        (/quality|defect/.test(q) ||
          (agent === "Quality" &&
            /what.s high|which issue|what.s wrong|what is high/.test(q))) &&
        !/why|caus|compar|increas|decreas/.test(q)
      ) {
        activate("Quality");
        open("quality");
        return say(quality);
      }
      if (
        panel === "guide" ||
        sourceRows.some((r) =>
          [r.part, r.sourcePart, r.action, r.inspection].some(
            (t) => t && q.includes(t.toLowerCase()),
          ),
        )
      ) {
        activate("Technical");
        open("guide");
        return say(
          "Select the observed channel and defect so I can check the correct reference.",
          "Technical review",
        );
      }
      if (!line)
        return say(
          "I need a complete shift before comparing these reports.",
          "Selection",
        );
      // The outer workspace filter can cover multiple shifts. Keep this conversation
      // and its follow-ups on the same UTC interval as the visible line.
      const result = await generalAnswer(
        !prev.current &&
          /^(why|why this machine|what next|what should i check next)[?.! ]*$/i.test(
            question,
          )
          ? "Which machine should I focus on first?"
          : question,
        {
          ...ctx,
          range: { start: line.start, end: line.end },
          shiftRole: cloud ? ctx.shiftRole : undefined,
        },
        prev.current,
      );
      prev.current = result;
      open("answer");
      say(
        result.text,
        result.planner || result.engine || result.source || "Report evidence",
      );
    } catch {
      say(
        "I couldn’t confirm that from the available evidence. Refresh and retry.",
        "Evidence unavailable",
      );
    } finally {
      wait(false);
    }
  }

  useEffect(() => {
    if (pending.current?.id === m.id) {
      const q = pending.current.question;
      pending.current = undefined;
      if (q === "Investigate quality" || q === "Investigate waste")
        trace(
          (q.endsWith("quality") ? "Quality" : "Waste") +
            " → Technical · " +
            m.name,
        );
      void ask(q);
    }
  }, [m.id]);
  const advanced = () => {
    select(m.id);
    tools();
  };
  const trail: Turn[] = [
    ...turns.filter((t) => !t.scope || t.scope.startsWith(c?.id + "/")),
    ...events(c),
  ].sort((a, b) => Date.parse(a.stamp) - Date.parse(b.stamp));
  const mine = guide.cases.find(
    (a) => a.mine && !["Escalated", "Verified in rehearsal"].includes(a.status),
  );
  const watch = useWatch();
  const danger =
    !!floor.losses.length || !!watch.held.some((k) => k.endsWith("/waste"));
  const priority = watch.alerts.find(
    (a) => !watch.handled.split("|").includes(a.id),
  );
  const [seconds, count] = useState(10);
  const idle =
    panel === "home" &&
    !text &&
    !waiting &&
    !voice.playing &&
    !voice.listening &&
    !c;
  const automatic = !!(
    idle &&
    access &&
    guide.state &&
    floor.aligned &&
    priority &&
    !watch.request &&
    !watch.team.error
  );
  const acknowledge = () => {
    if (watch.identity) watch.acknowledge(watch.identity);
  };
  const [origin, trace] = useState("");
  function take(a: NonNullable<typeof priority>) {
    acknowledge();
    const machine = a.profile.machine;
    const reason = a.quality ? "Quality" : "Waste";
    if (machine.id === m.id) {
      guide.pick("");
      trace(reason + " → Technical · " + a.label);
      investigate(a.quality ? "quality" : "waste");
    } else {
      handOver(a.profile, a.quality);
    }
  }
  // Only switch an idle Home. Re-reading an incident, returning from a
  // check or selecting another specialist must not trigger the same jump.
  useEffect(() => {
    if (!watch.request || !floor.ready) return;
    const hit = watch.alerts.find((a) => a.id === watch.request);
    watch.jump("");
    if (hit) take(hit);
  }, [watch.request, floor.ready]);
  useEffect(() => {
    if (!automatic || !priority) return;
    count(10);
    let remaining = 10;
    const timer = window.setInterval(() => {
      if (
        document.hidden ||
        document.activeElement?.matches(
          "input, textarea, select, [contenteditable]",
        )
      )
        return;
      count(--remaining);
      if (remaining === 0) {
        window.clearInterval(timer);
        take(priority);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [automatic, watch.identity, priority?.id]);
  const activeTag = profile.uniqueTag;
  const suggestion =
    !watch.team.error &&
    guide.state &&
    line &&
    activeTag &&
    s.quality !== null &&
    floor.aligned &&
    line.quality.matches.some(
      (x) => x.tag === activeTag && line.reports.some((y) => y.id === x.report),
    )
      ? suggest(
          guide.state.book.rows,
          m.name,
          activeTag,
          line.paths,
          !!line.decision.hold,
        )
      : undefined;
  const verified = c?.status === "Verified in rehearsal";
  const speaker = voice.playing
    ? "Speaking"
    : voice.listening
      ? "Listening"
      : waiting
        ? "Thinking"
        : "Ready";
  const time = line
    ? date(line.start).slice(0, 16) +
      " – " +
      date(line.end).slice(0, 16) +
      " UTC"
    : "Incomplete reports";
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    voice.stop();
    content.current?.closest(".uc")?.scrollIntoView({ block: "start" });
  }, [panel, c?.row, c?.status]);
  const read = () => {
    const focusText = content.current?.querySelector<HTMLElement>(
      ".uc-response,.uc-guide,.uc-panel",
    )?.innerText;
    voice.speak(
      focusText ||
        (agent === "Quality"
          ? quality + (tag ? " Signal " + tag : "")
          : agent === "Technical"
            ? m.name + ". Ready for a guided check."
            : floor.losses.length
              ? "Above target this shift. " +
                floor.losses
                  .map((v) => v.machine.name + " " + pc(v.line?.rate))
                  .join(", ")
              : alert),
      agent === "Technical",
      undefined,
      agent === "Quality",
    );
  };
  return (
    <section
      className="uc command"
      aria-label="Operator conversation"
      data-agent={agent}
      onClickCapture={acknowledge}
      onKeyDownCapture={acknowledge}
      data-state={signalState(
        agent,
        danger,
        !watch.missing &&
          (watch.recovered ||
            (verified &&
              watch.complete &&
              !watch.alerts.length &&
              !watch.checking.length)),
      )}
    >
      <header>
        <b>
          <Activity size={21} /> AEGIS
        </b>
        <small>Simulation</small>
        <select
          aria-label="Machine"
          value={m.id}
          disabled={waiting}
          onChange={(e) => {
            switchTo(agent);
            change(ctx.items.find((x) => x.id === e.target.value)!);
          }}
        >
          {ctx.items.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <button onClick={() => open("timeline")} aria-label="Timeline">
          <History size={17} />
        </button>
        <button onClick={advanced}>
          <Layers size={16} />
          All tools
        </button>
      </header>
      <div className="presence">
        <div className="roles">
          {agents.map((a) => (
            <button
              disabled={waiting}
              aria-label={a + " Agent"}
              aria-pressed={agent === a}
              style={{ color: agent === a ? "var(--light)" : colors[a] }}
              key={a}
              onClick={() => switchTo(a)}
            >
              <i />
              {a}
            </button>
          ))}
        </div>
        <div role="status">
          <Wave live={speaker !== "Ready"} />
          {agent} Agent · {speaker}
        </div>
        {voice.playing && <div className="subtitle">{voice.caption}</div>}
        {c && <CaseSignal entry={c} />}
        <WatchStrip
          compact={panel === "home" && agent !== "Technical"}
          locked={
            waiting ||
            !!text ||
            voice.listening ||
            voice.playing ||
            panel === "guide"
          }
          open={take}
        />
      </div>
      <div className="uc-body" ref={content}>
        {panel === "home" ? (
          <>
            <div className="centerpiece">
              <Orb agent={agent} />
              {(agent !== "Technical" || automatic) && (
                <Notices
                  dismissed={dismissed}
                  agent={agent}
                  floor={floor}
                  limit={team.warning}
                  countdown={automatic ? seconds : undefined}
                  defer={acknowledge}
                  incident={automatic ? priority : undefined}
                  act={(p, q) => {
                    const alert = watch.alerts.find(
                      (a) =>
                        a.profile.machine.id === p.machine.id &&
                        a.quality === q,
                    );
                    if (alert) take(alert);
                    else handOver(p, q);
                  }}
                />
              )}
              <div className="resume">
                {mine ? (
                  <button
                    onClick={() => {
                      guide.pick(mine.id);
                      investigate(mine.focus || "waste");
                    }}
                  >
                    Resume investigation
                  </button>
                ) : (
                  (agent === "Technical" ||
                    floor.losses[0]?.machine.id !== m.id) && (
                    <button
                      onClick={() =>
                        investigate(agent === "Quality" ? "quality" : "waste")
                      }
                    >
                      Investigate {m.name}
                    </button>
                  )
                )}
              </div>
            </div>
            <Stats
              floor={floor}
              limit={team.warning}
              compare={() => open("compare")}
              predict={() => {
                setDay(true);
                open("fleet");
              }}
              status={() => open("stops")}
            />
            <small className="window">
              Shift · {time} · {pc(team.warning)} training target
            </small>
            {floor.lead ? (
              <Cycle
                compact
                day
                profile={floor.lead}
                reduction={cut}
                open={() => {
                  setDay(true);
                  if (floor.lead!.machine.id === m.id) open("forecast");
                  else
                    void ask(
                      "Show 24h forecast for " + floor.lead!.machine.name,
                    );
                }}
              />
            ) : (
              <small>Awaiting line reports</small>
            )}
          </>
        ) : (
          <div className="uc-panel" key={panel}>
            <div className="uc-row navrow">
              <button onClick={() => open("home")}>← Back</button>
              {c && panel !== "guide" && (
                <button onClick={() => investigate(c.focus || "waste")}>
                  Return to check
                </button>
              )}
              <small>{time}</small>
            </div>
            {showAnswer && (
              <div className="uc-response" aria-live="polite">
                {visible && last.question && (
                  <small>You · {last.question}</small>
                )}
                <p>{busy ? "Checking the evidence…" : response}</p>
                {visible && last.source && <small>{last.source}</small>}
              </div>
            )}
            {panel === "compare" && (
              <Comparison floor={floor} limit={team.warning} />
            )}
            {panel === "stops" && (
              <>
                <h2>Unplanned stops · shift</h2>
                {floor.profiles.map((p) => (
                  <article key={p.machine.id}>
                    {p.machine.name} · {p.signals.stops ?? "—"} /{" "}
                    {training.stops} target
                  </article>
                ))}
              </>
            )}
            {panel === "status" && (
              <>
                <h2>Latest line reports</h2>
                {ctx.items.map((x) => {
                  const v = team.lines[x.id];
                  return (
                    <button
                      className="uc-line"
                      key={x.id}
                      onClick={() => {
                        change(x);
                        open("home");
                      }}
                    >
                      <b>{x.name}</b>{" "}
                      {v?.state === "unknown" ? "Incomplete" : pct(v?.rate)} ·{" "}
                      {v?.state} <small>{date(v?.end)}</small>
                    </button>
                  );
                })}
              </>
            )}
            {panel === "trend" && <Horizon machines={[m]} team={team} trend />}
            {(panel === "fleet" || panel === "forecast") && (
              <>
                <div className="uc-row forecast-controls">
                  <button aria-pressed={!day} onClick={() => setDay(false)}>
                    Shift
                  </button>
                  <button aria-pressed={day} onClick={() => setDay(true)}>
                    24h day
                  </button>
                  <label>
                    What if waste falls by {cut}%?{" "}
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={cut}
                      onChange={(e) => reduce(Number(e.target.value))}
                    />
                  </label>
                </div>
                <div className={panel === "fleet" ? "forecast-grid" : ""}>
                  {(panel === "fleet" ? floor.profiles : [profile]).map((p) => (
                    <Cycle
                      key={p.machine.id + day}
                      profile={p}
                      day={day}
                      reduction={cut}
                    />
                  ))}
                </div>
              </>
            )}
            {panel === "quality" && (
              <>
                <p>
                  {m.name} · {quality} {tag && " Signal · " + tag}
                </p>
                <button onClick={() => open("trend")}>24h defect trend</button>
                <button onClick={() => investigate("quality")}>
                  Investigate quality
                </button>
              </>
            )}
            {panel === "schematic" &&
              (atlas.current ? (
                <EquipmentViews atlas={atlas} machine={m.name} />
              ) : (
                <p>No approved image available.</p>
              ))}
            {panel === "guide" && (
              <>
                {origin && <div className="handover-label">{origin}</div>}
                <details>
                  <summary>Investigation · Waste → Quality → Technical</summary>
                  <p>{handoff}</p>
                  <button onClick={() => open("trend")}>
                    24h defect trend
                  </button>
                </details>
                {access ? (
                  <Guided
                    key={JSON.stringify([route, c ? c.id : suggestion])}
                    route={route}
                    suggestion={
                      !route.channel && !route.family ? suggestion : undefined
                    }
                    g={guide}
                    focus={focus}
                    tag={tag}
                    atlas={atlas}
                  />
                ) : (
                  <p>
                    No reference access. Use All tools → Actions for generic
                    training checks.
                  </p>
                )}
              </>
            )}
            {panel === "timeline" && (
              <>
                <h2>{m.name} · Timeline</h2>
                <small>
                  Conversation this session and saved checks for the selected
                  case
                </small>
                {trail.map((t, i) => (
                  <article key={i}>
                    <small>{date(t.stamp)}</small>
                    {"question" in t && t.question && <p>You · {t.question}</p>}
                    {t.text}
                  </article>
                ))}
              </>
            )}
          </div>
        )}
      </div>
      <footer>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(text);
          }}
        >
          <button
            type="button"
            aria-label={voice.listening ? "Stop voice" : "Start voice"}
            onClick={() =>
              voice.listening ? voice.stop() : voice.dictate(type)
            }
          >
            <Mic size={19} />
          </button>
          <input
            aria-label="Ask the assistant"
            placeholder={
              panel === "guide"
                ? "Ask about this check…"
                : "Ask about waste, quality or stops…"
            }
            value={text}
            maxLength={panel === "guide" ? 320 : 450}
            onChange={(e) => type(e.target.value)}
          />
          <button
            type="button"
            aria-label="Read answer"
            onClick={() => (voice.playing ? voice.stop() : read())}
          >
            <Volume2 size={18} />
          </button>
          <button
            className="uc-primary"
            aria-label="Send"
            disabled={waiting || !text.trim()}
          >
            <ArrowUp size={20} />
          </button>
        </form>
        <small>
          {voice.notice ||
            (voice.listening ? (
              "Listening…"
            ) : panel === "guide" ? (
              "Local reference · Rehearsal only"
            ) : azure ? (
              <label>
                <input
                  type="checkbox"
                  checked={cloud}
                  onChange={(e) => enable(e.target.checked)}
                />{" "}
                Azure planning
              </label>
            ) : (
              "Synthetic data"
            ))}
        </small>
      </footer>
    </section>
  );
}
