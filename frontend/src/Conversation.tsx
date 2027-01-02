import { useWatch, WatchStrip } from "./ShiftWatch";
import { suggest } from "./incidents";
import { useState, useEffect, useRef } from "react";
import {
  ArrowUp,
  Mic,
  Volume2,
  Layers,
  History,
  Activity,
  VolumeX,
  ArrowRight,
} from "lucide-react";
import type { Team } from "./Team";
import type { Context } from "./tools";
import { generalAnswer, type ChatReply } from "./generalAssistant";
import { date } from "./presentation";
import { useVoice } from "./Voice";
import {
  caseStatus,
  missingRecheck,
  useReference,
  type Case,
} from "./ReferenceReview";
import { describe } from "./inspectionMap";
import {
  useEquipmentCatalog,
  useEquipmentViews,
  EquipmentViews,
} from "./EquipmentViews";

import { pct119 as pct, training } from "./coordination";
import {
  Guided,
  useGuidance,
  useInspection,
  events,
  CaseSignal,
} from "./Guided";
import { Horizon } from "./Horizon";
import "./conversation.css";
import { agents, summon, signalState, wasteRequest, type Agent } from "./cycle";
import { highest, type Floor, type Profile } from "./floor";
import {
  Orb,
  Wave,
  Cycle,
  Stats,
  Comparison,
  colors,
  pc,
} from "./CommandCenter";
import "./command-center.css";
import {
  LineStatus,
  Breakdown,
  useBreakdown,
  identities,
  statusText,
  type Applied,
  type Choice,
} from "./Journey";
import "./journey.css";

type Props = {
  ctx: Context;
  team: Team;
  azure?: boolean;
  tools: () => void;
  refresh: () => void;
  select: (id: string) => void;
};
// A proposal has no case id until the operator confirms it. Never substitute
// an older open case just because it belongs to the same machine.
type Checkpoint =
  | { kind: "quality"; match: Choice; day: boolean }
  | { kind: "proposal"; match: Applied; day: boolean }
  | ({ kind: "case" } & Pick<Case, "id" | "rev" | "channel" | "family">);
function canResume(c: Case) {
  return c.mine && !["Escalated", "Verified in rehearsal"].includes(c.status);
}
type Panel =
  | "resume"
  | "home"
  | "compare"
  | "answer"
  | "stops"
  | "status"
  | "line"
  | "diagnosis"
  | "floor"
  | "floorChart"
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
  const announced = useRef("");
  const pending = useRef<{ id: string; question: string } | undefined>(
    undefined,
  );
  const [agent, activate] = useState<Agent>("Waste");
  const { floor, cut, reduce } = useWatch();
  const first = highest(team, ctx.items) || ctx.current;
  const [machine, select] = useState(first);
  const catalog = useEquipmentCatalog();
  const [mute, setMute] = useState(false);
  const [isDay, setHorizon] = useState(false);
  const drafts = useRef(new Map<string, string>());
  const checkpoints = useRef(new Map<string, Checkpoint>());
  const [turns, save] = useState<Record<string, Turn[]>>({});
  return (
    <Session
      {...{ agent, activate, cut, reduce, floor, cloud, enable }}
      {...{ mute, setMute, drafts, checkpoints, isDay, setHorizon }}
      pending={pending}
      announced={announced}
      key={machine.id}
      catalog={catalog}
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
  catalog,
  agent,
  activate,
  cut,
  reduce,
  floor,
  cloud,
  enable,
  refresh,
  pending,
  announced,
  mute,
  setMute,
  drafts,
  checkpoints,
  isDay,
  setHorizon,
  ctx,
  team,
  azure,
  tools,
  select,
  change,
  turns,
  append,
}: Props & {
  catalog: ReturnType<typeof useEquipmentCatalog>;
  mute: boolean;
  setMute: (v: boolean) => void;
  drafts: { current: Map<string, string> };
  checkpoints: { current: Map<string, Checkpoint> };
  isDay: boolean;
  setHorizon: (v: boolean) => void;
  cloud: boolean;
  enable: (v: boolean) => void;
  agent: Agent;
  activate: (a: Agent) => void;
  cut: number;
  reduce: (n: number) => void;
  floor: Floor;
  announced: { current: string };
  pending: { current: { id: string; question: string } | undefined };
  change: (m: Context["current"]) => void;
  turns: Turn[];
  append: (t: Turn) => void;
}) {
  const [panel, open] = useState<Panel>("home"),
    [text, type] = useState(""),
    [busy, wait] = useState(false),
    [focus, setFocus] = useState("waste");
  const [dictated, setDraft] = useState(0);
  const [day, setDay] = useState(true);
  const [paused, pause] = useState(false);
  const [bound, bind] = useState<Applied>();
  const [resumeReady, setResumeReady] = useState(false);
  const [restored, setRestored] = useState<Choice>();
  const [from, setFrom] = useState<Panel>("home");
  const [hidden, hide] = useState("");
  const [diagnosisDay, period] = useState(false);

  const currentView = useRef(0);
  const promptInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.key !== "/" ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.defaultPrevented ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,select,textarea,[contenteditable]"))
      )
        return;
      e.preventDefault();
      promptInput.current?.focus();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  const prev = useRef<ChatReply | undefined>(undefined),
    voice = useVoice(),
    atlas = useEquipmentViews(ctx.current.name, catalog),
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
  const watch = useWatch();
  const floorView = panel === "floor" || panel === "floorChart";
  const floorAvailable =
    !watch.team.error &&
    floor.aligned &&
    floor.waste != null &&
    !!floor.cycle.shift.actual.length;
  const floorAnswer = floorAvailable
    ? "Floor waste · " +
      pc(floor.waste) +
      " this shift. Target " +
      pc(team.warning) +
      "."
    : "Floor waste is unavailable. Waiting for aligned reports from all four lines.";
  const forecast = day ? floor.cycle.daily : floor.cycle.shift;
  const floorWords =
    !floorAvailable || !forecast.actual.length
      ? "Waiting for complete hourly reports from all four lines."
      : (day ? "24-hour" : "Shift") +
        " floor waste is " +
        pc(forecast.actual.at(-1)) +
        ". " +
        (forecast.actual.length === forecast.length
          ? "This period has closed."
          : !forecast.unfixed.length
            ? "The forecast needs three complete hours."
            : "Projected close " +
              pc(forecast.unfixed.at(-1)) +
              ". With " +
              cut +
              "% less future waste, the estimate is " +
              pc(forecast.fixed.at(-1)) +
              ".");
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
  const inspection = useInspection(atlas, c, panel === "guide");
  const scope = c
    ? c.id +
      "/" +
      JSON.stringify([
        inspection.key,
        c.status,
        inspection.needsConfirmation,
        inspection.side,
      ])
    : undefined;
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
    bind(undefined);
    voice.stop();
    activate(a);
    open("home");
    trace("");
    type("");
  }
  function status() {
    voice.stop();
    activate("Waste");
    open("line");
    trace("");
    setFrom("home");
  }
  function explain(useDay = false) {
    voice.stop();
    setFrom(panel === "line" ? "line" : "home");
    period(useDay);
    setRestored(undefined);
    pause(false);
    bind(undefined);
    activate("Quality");
    open("diagnosis");
    trace("Waste → Quality · " + m.name);
  }
  function inspections() {
    voice.stop();
    activate("Quality");
    open("quality");
    setFrom("home");
    trace("Quality · " + m.name);
  }
  function switchLine(id: string, question = "Show current status") {
    const next = ctx.items.find((x) => x.id === id);
    if (!next) return;
    if (next.id === m.id) {
      status();
      return;
    }
    currentView.current++;
    voice.stop();
    pending.current = { id, question };
    change(next);
  }
  function handOver(p: Profile, quality: boolean) {
    voice.stop();
    if (p.machine.id !== m.id) {
      pending.current = {
        id: p.machine.id,
        question: quality ? "Show quality" : "Diagnose",
      };
      change(p.machine);
    } else if (quality) inspections();
    else explain();
  }
  function investigate(kind: string, match?: Applied) {
    setFrom(panel === "diagnosis" || panel === "quality" ? panel : "home");
    bind(match);
    voice.stop();
    activate("Technical");
    routeTo({ channel: 0, family: "" });
    setFocus(kind);
    open("guide");
  }
  function transfer() {
    const { route: chosen, selected, key } = review;
    if (
      !chosen ||
      !selected ||
      panel !== "diagnosis" ||
      waiting ||
      staleSelection
    )
      return;
    const match = { route: chosen, key, tag: selected.tag };
    checkpoints.current.set(m.id, {
      kind: "proposal",
      match,
      day: diagnosisDay,
    });
    guide.pick("");
    trace("Waste → Quality → Technical · " + m.name + " · " + selected.tag);
    investigate("waste", match);
  }
  function resume() {
    voice.stop();
    guide.pick("");
    bind(undefined);
    trace("");
    pause(true);
    setResumeReady(false);
    open("resume");
  }
  function resumeCase(item: Case) {
    guide.pick(item.id);
    investigate(item.focus || "waste");
  }
  function rememberQuality(match: Choice) {
    setRestored(match);
    checkpoints.current.set(m.id, {
      kind: "quality",
      match,
      day: diagnosisDay,
    });
  }
  function back() {
    voice.stop();
    if (panel === "guide" && from === "diagnosis") {
      // Back pauses a preview at Quality. Keep a confirmed case as the resume target.
      if (bound && !c) rememberQuality(bound);
      activate("Quality");
      pause(true);
      open("diagnosis");
      setFrom("line");
      return;
    }
    if (panel === "guide" && from === "quality") {
      inspections();
      return;
    }
    if (panel === "diagnosis" && from === "line") {
      status();
      return;
    }
    switchTo(agent);
  }
  async function ask(raw: string) {
    const question = raw.trim();
    if (!question || waiting) return;
    type("");
    voice.stop();
    const ticket = ++currentView.current;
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
      if (currentView.current !== ticket) return;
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
      if (
        role &&
        !(role === "Waste" && wasteRequest(q, false, false) === "floor")
      )
        return switchTo(role);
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
        switchLine(selected.id, question);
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
      // Resolve a scoped component before the generic "show LINE" path.
      // A line switch remounts this session but reuses the immutable catalog.
      const visualRequest = selected
        ? q.replace(
            /\s+(?:on|of|for|at) (?:cyg|line|machine)\s*[- ]?\d+[?!.]*$/,
            "",
          )
        : q;
      if (atlas.command(visualRequest)) {
        if (
          c &&
          /schematic|machine image/.test(q) &&
          !atlas.locate(c.current.part, true)
        )
          atlas.select("");
        activate("Technical");
        open("schematic");
        return;
      }
      if (/^resume\b/.test(q)) {
        if (panel !== "resume") resume();
        return;
      }
      if (
        panel === "diagnosis" &&
        /^((select|show|pick|choose) )?(channel|ch) ?[12][.!?]?$/.test(q)
      ) {
        const matches = review.flags.filter(
          (row) =>
            review.suggested(row.tag)?.channel === Number(q.match(/[12]/)?.[0]),
        );
        if (matches.length === 1) {
          const pick = matches[0];
          pause(true);
          review.select(pick.tag, review.suggested(pick.tag));
          return;
        }
      }
      if (panel === "diagnosis" && /^(pause|wait|stay|stop)/.test(q)) {
        pause(true);
        return;
      }
      if (
        panel === "diagnosis" &&
        /^((select|pick|choose|show) )?(d[- ]?[ab])[.!?]?$/.test(q)
      ) {
        const pick = review.flags.find((r) =>
          q
            .replace(/[- ]/g, "")
            .includes(r.tag.toLowerCase().replace(/[- ]/g, "")),
        );
        if (pick) {
          pause(true);
          review.select(pick.tag, review.suggested(pick.tag));
          return;
        }
      }
      if (
        panel === "guide" &&
        c &&
        /still (there|persists)|issue (is )?persist/.test(q)
      ) {
        return say(
          c.status === "Inspect"
            ? "Confirm this check on the card. If it meets the standard, I’ll look for the next supported check."
            : "Recheck the result or escalate for review. I’ll keep this case open.",
          "Check",
          true,
        );
      }
      if (
        panel === "diagnosis" &&
        /^(continue|yes|next|bring (up )?forge)[.! ]*$/.test(q) &&
        review.route
      ) {
        transfer();
        return;
      }
      if (
        /\bdiagnos|investigate waste|which (?:reject|defect).*?(?:waste|target)|why.*(?:waste|loss).*high|what.*driv.*waste/.test(
          q,
        ) ||
        (panel === "line" && /^(yes|please|check the defects)/.test(q))
      ) {
        explain(panel === "line" && isDay);
        return;
      }
      const scopeRequest = wasteRequest(q, !!selected, all);
      if (scopeRequest === "floor") {
        activate("Waste");
        open("floor");
        prev.current = undefined;
        return say(floorAnswer, "Floor reports");
      }
      if (
        scopeRequest === "floorChart" ||
        scopeRequest === "forecast" ||
        scopeRequest === "fleet"
      ) {
        activate("Waste");
        setDay(!/shift/.test(q));
        open(scopeRequest);
        prev.current = undefined;
        return say(
          "Showing the " +
            (/shift/.test(q) ? "shift" : "24-hour") +
            " outlook for " +
            (scopeRequest === "fleet"
              ? "each line"
              : scopeRequest === "floorChart"
                ? "the floor"
                : m.name) +
            ".",
          "Training projection",
        );
      }
      if (scopeRequest === "line") {
        if (/show|status|what about|how about/.test(q)) {
          setHorizon(false);
          return status();
        }
        activate("Waste");
        open("answer");
        return say(
          watch.team.error || !line
            ? "The latest line report is unavailable."
            : m.name +
                " · " +
                line.waste +
                " / " +
                line.production +
                " · " +
                pct(line.rate) +
                " waste.",
        );
      }
      if (
        !all &&
        !/case|verification|action|quality|defect|stop|forecast|predict/.test(
          q,
        ) &&
        (/\bstatus\b/.test(q) ||
          (selected && /what about|how about|show|^cyg|^line/.test(q)))
      ) {
        status();
        return;
      }
      if (
        c?.mine &&
        (c.status === "Inspect" ||
          (c.status === "Deviation" &&
            c.current.action.trim() &&
            ["range", "interval"].includes(c.current.rule.kind))) &&
        panel === "guide" &&
        c.current.rule.unit
      ) {
        const entry = q.match(
          /^(?:(?:my|the|current|new) )?(?:(inner|outer) )?(?:(?:reading|pressure|it) )?(?:is )?(\d{1,7}(?:\.\d{1,6})?)\s*([a-z°%·/ ]*)[.?]?$/,
        );
        if (entry) {
          if (inspection.needsConfirmation)
            return say(inspection.prompt, "Check", true);
          if (entry[1] && entry[1] !== inspection.side)
            return say(inspection.question, "Check", true);
          const unit = entry[3].trim().replace(/ /g, "");
          if (
            unit &&
            unit !== c.current.rule.unit.toLowerCase().replace(/ /g, "")
          )
            return say(
              "Check the unit. This step expects " + c.current.rule.unit + ".",
              "Check",
              true,
            );
          drafts.current.set(inspection.readingKey, entry[2]);
          setDraft((v) => v + 1);
          return say(
            "Review " +
              (inspection.side ? inspection.side + " " : "") +
              entry[2] +
              " " +
              c.current.rule.unit +
              (inspection.side === "inner"
                ? " and select Next for the outer reading."
                : c.status === "Deviation"
                  ? " and verify the recheck before confirming."
                  : " and select Check reading to confirm."),
            "Check",
            true,
          );
        }
      }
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
      if (/schematic|machine image/.test(q)) {
        if (!c || !atlas.locate(c.current.part, true)) atlas.select("");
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
        if (/investigat/.test(q) && agent !== "Technical") {
          if (/quality|defect/.test(q)) inspections();
          else explain();
          return;
        }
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
            ? "Recheck the standard on the card, then confirm the action. I’ll compare both follow-up reports."
            : missingRecheck(c)
              ? "Start a new investigation to record a fresh recheck."
              : c.status === "Awaiting evidence" ||
                  c.status === "Independent review required"
                ? "The action is already recorded. " + c.status + "."
                : "Check the current step on the card before confirming an action.",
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
      if (currentView.current !== ticket) return;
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
      if (currentView.current === ticket) wait(false);
    }
  }

  useEffect(() => {
    if (pending.current?.id === m.id) {
      const q = pending.current.question;
      pending.current = undefined;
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
  const eligible = guide.cases.filter(canResume);
  const checkpoint = checkpoints.current.get(m.id);
  const displayedRate =
    (panel === "line" && isDay) || (panel === "diagnosis" && diagnosisDay)
      ? profile.daily.actual.at(-1)
      : line?.rate;
  const danger = displayedRate != null && displayedRate > team.warning;
  const review = useBreakdown(
    panel === "diagnosis" || !!bound,
    profile,
    guide.state,
    !!watch.team.error || !floor.ready || !profile.shift.actual.length,
    diagnosisDay,
    rememberQuality,
  );
  const pendingSelection =
    panel === "guide" && !c
      ? bound
      : panel === "diagnosis"
        ? restored
        : undefined;
  const checkingBound = pendingSelection && !review.error && !review.data;
  const staleSelection =
    pendingSelection &&
    !checkingBound &&
    (pendingSelection.key !== review.key ||
      !review.flags.some((r) => r.tag === pendingSelection.tag) ||
      (pendingSelection.route &&
        !review.routes.some(
          (r) =>
            r.channel === pendingSelection.route?.channel &&
            r.family === pendingSelection.route?.family,
        )));
  useEffect(() => {
    if (!c) return;
    // A real case supersedes the preview, including manual selections.
    bind(undefined);
    const { id, rev, channel, family } = c;
    checkpoints.current.set(m.id, { kind: "case", id, rev, channel, family });
  }, [c?.id, c?.rev]);
  useEffect(() => {
    if (panel !== "resume" || !access) return;
    let active = true;
    void guide.refresh().then(() => {
      if (active) setResumeReady(true);
    });
    return () => {
      active = false;
    };
  }, [panel, access, guide.refresh]);
  useEffect(() => {
    if (panel !== "resume" || !resumeReady || !guide.state) return;
    if (checkpoint && checkpoint.kind !== "case") {
      period(checkpoint.day);
      setHorizon(checkpoint.day);
      review.restore(checkpoint.match);
      if (checkpoint.kind === "quality") {
        setRestored(checkpoint.match);
        setFrom("line");
        activate("Quality");
        open("diagnosis");
        return;
      }
      investigate("waste", checkpoint.match);
      setFrom("diagnosis");
      trace(
        "Waste → Quality → Technical · " +
          m.name +
          " · " +
          checkpoint.match.tag,
      );
      return;
    }
    const exact = checkpoint
      ? eligible.find(
          (item) =>
            item.id === checkpoint.id &&
            item.rev === checkpoint.rev &&
            item.channel === checkpoint.channel &&
            item.family === checkpoint.family,
        )
      : eligible.length === 1
        ? eligible[0]
        : undefined;
    if (exact) resumeCase(exact);
  }, [panel, resumeReady]);
  const priority = watch.alerts.find(
    (a) => !watch.handled.split("|").includes(a.id),
  );
  const homeWaste = panel === "home" && agent === "Waste";
  const breaches = watch.team.error
    ? []
    : watch.alerts
        .filter((a) => !a.quality)
        .sort((a, b) => b.profile.line!.rate - a.profile.line!.rate);
  const breachKey = breaches.map((a) => a.id).join("|");
  const briefing =
    homeWaste && floorAvailable
      ? floorAnswer +
        (breaches.length
          ? " Lines above target include " +
            breaches
              .map(
                ({ profile: p }) => p.machine.name + " at " + pc(p.line?.rate),
              )
              .join(", ") +
            "."
          : " All lines are within the waste target.")
      : "";
  const bulletin = briefing
    ? [line?.start, line?.end, breachKey, briefing].join("|")
    : "";
  // Count idle time only after the connection briefing has played or fallen
  // back to text. A long utterance must never be cut off by a panel change.
  const preparing = !!bulletin && !mute && announced.current !== bulletin;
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
    !preparing &&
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

    if (machine.id === m.id) {
      guide.pick("");
      if (a.quality) inspections();
      else explain();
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
  const verified = !!c && caseStatus(c) === "Verified in rehearsal";
  const speaker = voice.started
    ? "Speaking"
    : voice.playing
      ? "Preparing audio"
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
    content.current?.scrollTo({ top: 0 });
  }, [panel, c?.row, c?.status]);
  const notice =
    agent === "Technical"
      ? undefined
      : agent === "Quality"
        ? watch.alerts.find((a) => a.quality && a.profile.machine.id === m.id)
        : (watch.alerts.find((a) => a.profile.machine.id === m.id) ?? priority);
  const focusRate = floorView
    ? panel === "floorChart"
      ? forecast.actual.at(-1)
      : floor.waste
    : displayedRate;
  const tone =
    agent === "Waste" &&
    (!line ||
      watch.team.error ||
      focusRate == null ||
      (floorView && !floorAvailable))
      ? "unknown"
      : signalState(
          agent,
          homeWaste
            ? breaches.length > 0 || danger
            : focusRate != null && focusRate > team.warning,
          !watch.missing &&
            (watch.recovered ||
              (verified &&
                watch.complete &&
                !watch.alerts.length &&
                !watch.checking.length)),
        );
  const lineWords = watch.team.error
    ? "The last report is out of date. Refresh the feed before diagnosing."
    : statusText(profile, team.warning, isDay);
  const tip = c?.current;
  const instructions = inspection.needsConfirmation
    ? inspection.prompt
    : tip && c
      ? inspection.target.name +
        ". " +
        (c.status === "Inspect"
          ? tip.inspection +
            " Standard " +
            tip.reference +
            ". " +
            inspection.question
          : c.status === "Deviation"
            ? "Needs adjustment. " +
              tip.action +
              " Recheck against " +
              tip.reference +
              "." +
              (tip.paired ? " " + inspection.question : "")
            : caseStatus(c))
      : "";
  const selectedPart =
    panel === "schematic" && atlas.map.component(atlas.focus);
  const narration = selectedPart
    ? m.name +
      ". " +
      selectedPart.name +
      ". " +
      describe[selectedPart.status] +
      ". Confirm the component before checking."
    : homeWaste
      ? briefing
      : panel === "floor"
        ? floorAnswer
        : panel === "floorChart"
          ? floorWords
          : panel === "line"
            ? lineWords
            : panel === "diagnosis"
              ? staleSelection
                ? "The report changed. Review the latest evidence."
                : review.voice
              : panel === "quality"
                ? quality +
                  (tag ? " The leading inspection signal is " + tag + "." : "")
                : panel === "guide"
                  ? c
                    ? visible && last.scope
                      ? last.text
                      : instructions
                    : checkingBound
                      ? ""
                      : staleSelection
                        ? "The report changed. Review the latest evidence."
                        : bound
                          ? "Let’s inspect " +
                            m.name +
                            ", channel " +
                            bound.route.channel +
                            ". Confirm the defect on the schematic to begin."
                          : "Choose the observed channel and defect."
                  : panel === "answer" && !busy
                    ? response
                    : "";
  const frame = [
    panel,
    m.id,
    agent,
    narration,
    scope,
    ...(panel === "diagnosis"
      ? [
          review.data?.revision,
          review.selected?.tag,
          review.route?.channel,
          review.route?.family,
        ]
      : []),
    bulletin,
  ].join("|");
  const latest = useRef(frame);
  latest.current = frame;
  const locked = useRef(false);
  locked.current =
    paused || !!text || waiting || voice.listening || !!c || document.hidden;
  const handoffRef = useRef(transfer);
  handoffRef.current = transfer;
  const skipAuto = useRef(false);
  skipAuto.current = !!(
    mute ||
    !!staleSelection ||
    !review.automatic ||
    !guide.state ||
    watch.team.error ||
    !floor.aligned
  );
  useEffect(() => {
    const interrupt = () => {
      if (document.hidden) {
        voice.stop();
        pause(true);
      }
    };
    document.addEventListener("visibilitychange", interrupt);
    return () => document.removeEventListener("visibilitychange", interrupt);
  }, []);
  function finishNarration() {
    if (
      frame === latest.current &&
      !locked.current &&
      !document.hidden &&
      panel === "diagnosis" &&
      !skipAuto.current
    )
      handoffRef.current();
  }
  const spoken = useRef("");
  const busyVoice = useRef(false);
  busyVoice.current = voice.listening || voice.playing;
  useEffect(() => {
    if (homeWaste && (announced.current === bulletin || watch.request || c))
      return;
    if (!narration || mute || document.hidden || spoken.current === frame) {
      if (!narration) spoken.current = "";
      return;
    }
    const job = window.setTimeout(
      () => {
        if (
          frame !== latest.current ||
          document.hidden ||
          promptInput.current?.value ||
          busyVoice.current
        )
          return;
        if (homeWaste) {
          if (announced.current === bulletin) return;
          announced.current = bulletin;
        }
        spoken.current = frame;
        voice.speak(
          narration,
          agent === "Technical",
          finishNarration,
          agent === "Quality",
        );
      },
      panel === "guide" ? 600 : 280,
    );
    return () => {
      clearTimeout(job);
      voice.stop();
    };
  }, [frame, mute]);
  useEffect(() => {
    if (
      !narration ||
      panel === "home" ||
      panel === "guide" ||
      panel === "answer" ||
      panel === "floor" ||
      panel === "schematic"
    )
      return;
    append({
      stamp: new Date().toISOString(),
      text: identities[agent] + " · " + narration,
      window: line?.end,
      source: review.data?.revision,
    });
  }, [frame]);
  const read = () => {
    const focusText = content.current?.querySelector<HTMLElement>(
      ".uc-response,.uc-guide,.uc-panel",
    )?.innerText;
    if (homeWaste && bulletin) announced.current = bulletin;
    voice.speak(
      narration ||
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
      finishNarration,
      agent === "Quality",
    );
  };
  return (
    <section
      className="uc command journey"
      data-panel={panel}
      data-stage={
        ["line", "diagnosis", "quality"].includes(panel)
          ? "split"
          : panel === "home"
            ? "idle"
            : "detail"
      }
      aria-label="Operator conversation"
      data-agent={agent}
      onClickCapture={acknowledge}
      onKeyDownCapture={acknowledge}
      data-state={tone}
    >
      <header>
        <b>
          <Activity size={21} /> AEGIS
        </b>
        <small>Simulation</small>
        <select
          aria-label="Machine"
          value={floorView ? "" : m.id}
          disabled={waiting}
          onChange={(e) => {
            if (panel === "home") {
              switchTo(agent);
              change(ctx.items.find((x) => x.id === e.target.value)!);
            } else switchLine(e.target.value);
          }}
        >
          {floorView && (
            <option value="" disabled>
              Floor
            </option>
          )}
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
              {identities[a]}
            </button>
          ))}
        </div>
        {c && <CaseSignal entry={c} />}
        <WatchStrip
          compact={panel !== "compare" && panel !== "fleet"}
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
        {["home", "line", "diagnosis", "quality"].includes(panel) && (
          <div className="identity">
            <div className="orbit" key={agent}>
              <Orb agent={agent} />
            </div>
            <h1>{identities[agent]}</h1>
            <small>{agent} Agent</small>
            <strong className="locator">
              {danger ? "▲ " : ""}
              {m.name} · {pc(displayedRate)}
            </strong>
            {agent === "Waste" && (
              <small className="tone-label">
                {tone === "alert"
                  ? danger
                    ? "Above target"
                    : "Other lines above target"
                  : tone === "resolved"
                    ? "Recovered"
                    : tone === "unknown"
                      ? "Waiting for evidence"
                      : "On target"}
              </small>
            )}
            <Wave live={speaker !== "Ready"} />
            {panel === "home" && (
              <>
                <div className="home-actions">
                  <button
                    onClick={() =>
                      voice.listening ? voice.stop() : voice.dictate(type)
                    }
                  >
                    <Mic size={17} />
                    Speak
                  </button>
                  <button
                    onClick={() =>
                      agent === "Quality"
                        ? inspections()
                        : agent === "Technical"
                          ? investigate("waste")
                          : status()
                    }
                  >
                    {agent === "Quality"
                      ? "Investigate quality"
                      : agent === "Technical"
                        ? "Inspect"
                        : "Status"}{" "}
                    <ArrowRight size={17} />
                  </button>
                </div>
                {(eligible.length > 0 || !!checkpoint) && (
                  <button className="resume-line" onClick={resume}>
                    Resume investigation
                  </button>
                )}
                {homeWaste &&
                  !breaches.length &&
                  !voice.playing &&
                  briefing &&
                  voice.notice && (
                    <button className="resume-line" onClick={read}>
                      Play briefing
                    </button>
                  )}
                {homeWaste && breaches.length > 0 ? (
                  <div
                    className="breach-list"
                    role={hidden !== breachKey ? "alert" : undefined}
                  >
                    <div className="breach-title">
                      <span>Above {pc(team.warning)} target</span>
                      {!voice.playing && briefing && (
                        <button aria-label="Play briefing" onClick={read}>
                          <Volume2 size={14} /> Briefing
                        </button>
                      )}
                      {hidden !== breachKey && (
                        <button
                          aria-label="Dismiss alert"
                          onClick={() => {
                            voice.stop();
                            hide(breachKey);
                          }}
                        >
                          ×
                        </button>
                      )}
                    </div>
                    <div
                      className="breach-lines"
                      role="group"
                      aria-label="Lines above waste target"
                    >
                      {breaches.map(({ profile: p }) => (
                        <button
                          key={p.machine.id}
                          onClick={() => switchLine(p.machine.id)}
                        >
                          {p.machine.name} <strong>{pc(p.line?.rate)}</strong>
                          <ArrowRight aria-hidden size={13} />
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  notice &&
                  hidden !== notice.id &&
                  !watch.team.error && (
                    <div className="priority-chip" role="alert">
                      <button onClick={() => take(notice)}>
                        {notice.quality ? "Quality" : "Waste"} ·{" "}
                        {notice.profile.machine.name}
                        {notice.quality && notice.profile.defect
                          ? " · " + notice.profile.defect
                          : " above target"}
                      </button>
                      <button
                        aria-label="Dismiss alert"
                        onClick={() => hide(notice.id)}
                      >
                        ×
                      </button>
                    </div>
                  )
                )}
                {homeWaste &&
                  priority &&
                  !watch.request &&
                  !c &&
                  !text &&
                  !waiting &&
                  (preparing || voice.playing) &&
                  access &&
                  guide.state &&
                  floor.aligned && (
                    <button className="defer" onClick={acknowledge}>
                      Quality next · {priority.profile.machine.name} · Stay here
                    </button>
                  )}
                {automatic && (
                  <button className="defer" onClick={acknowledge}>
                    Quality in {seconds}s · {priority?.profile.machine.name} ·
                    Stay here
                  </button>
                )}
              </>
            )}
          </div>
        )}
        {panel !== "home" && (
          <div className="uc-panel" key={panel}>
            <div className="uc-row navrow">
              <button onClick={back}>← Back</button>
              {panel !== "line" && (
                <button
                  aria-label="Close panel"
                  onClick={() => switchTo("Waste")}
                >
                  Close
                </button>
              )}
              {c && panel !== "guide" && (
                <button onClick={() => investigate(c.focus || "waste")}>
                  Return to check
                </button>
              )}
              <small>
                {floorView && !floorAvailable
                  ? "Waiting for aligned reports"
                  : (
                        panel === "floorChart"
                          ? day
                          : panel === "diagnosis" ||
                              (panel === "guide" && bound)
                            ? diagnosisDay
                            : panel === "line" && isDay
                      )
                    ? date(floor.dayStart).slice(0, 16) +
                      " – " +
                      date(line?.end).slice(0, 16) +
                      " UTC"
                    : time}
              </small>
            </div>
            {showAnswer && (
              <div className="uc-response" aria-live="polite">
                {visible && last.question && (
                  <small>You · {last.question}</small>
                )}
                <p>{busy ? "Checking the evidence…" : response}</p>
                {panel !== "guide" && visible && last.source && (
                  <details>
                    <summary>Evidence source</summary>
                    <small>{last.source}</small>
                  </details>
                )}
              </div>
            )}
            {panel === "floor" && (
              <section className="floor-summary" aria-label="Floor status">
                <h2>All lines · Current shift</h2>
                <div className="uc-response" aria-live="polite">
                  {floorAvailable ? (
                    <>
                      <span>Floor waste</span>
                      <strong>{pc(floor.waste)}</strong>
                      <span>Target {pc(team.warning)}</span>
                    </>
                  ) : (
                    floorAnswer
                  )}
                </div>
                <button
                  className="uc-primary"
                  onClick={() => {
                    setDay(true);
                    open("floorChart");
                  }}
                >
                  Floor forecast <ArrowRight size={16} />
                </button>
              </section>
            )}
            {panel === "line" && (
              <LineStatus
                profile={profile}
                day={isDay}
                changeDay={setHorizon}
                profiles={floor.profiles}
                limit={team.warning}
                cut={cut}
                select={switchLine}
                diagnose={() => explain(isDay)}
              />
            )}
            {panel === "diagnosis" &&
              (staleSelection ? (
                <button onClick={() => explain(diagnosisDay)}>
                  Evidence changed · Review again
                </button>
              ) : (
                <Breakdown
                  review={review}
                  proceed={transfer}
                  paused={paused || mute}
                  pause={() => {
                    voice.stop();
                    pause(true);
                  }}
                  manual={() => {
                    guide.pick("");
                    investigate("waste");
                  }}
                />
              ))}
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
                <Stats
                  floor={floor}
                  limit={team.warning}
                  compare={() => open("compare")}
                  predict={() => {
                    setDay(true);
                    open("floorChart");
                  }}
                  status={() => open("stops")}
                />
                {ctx.items.map((x) => {
                  const v = team.lines[x.id];
                  return (
                    <button
                      className="uc-line"
                      key={x.id}
                      onClick={() => {
                        switchLine(x.id);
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
            {(panel === "fleet" ||
              panel === "forecast" ||
              panel === "floorChart") && (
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
                  {panel === "floorChart" ? (
                    floorAvailable && !!forecast.actual.length ? (
                      <Cycle
                        profile={floor.cycle}
                        key={String(day)}
                        day={day}
                        limit={team.warning}
                        reduction={cut}
                      />
                    ) : (
                      <p role="status">{floorWords}</p>
                    )
                  ) : (
                    (panel === "fleet" ? floor.profiles : [profile]).map(
                      (p) => (
                        <Cycle
                          key={p.machine.id + day}
                          profile={p}
                          day={day}
                          reduction={cut}
                        />
                      ),
                    )
                  )}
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
                <details className="trace-details">
                  <summary>
                    {origin || "Investigation · Waste → Quality → Technical"}
                  </summary>
                  <p>{handoff}</p>
                  <button onClick={() => open("trend")}>
                    24h defect trend
                  </button>
                </details>
                {checkingBound ? (
                  <p role="status">Checking report evidence…</p>
                ) : staleSelection ? (
                  <button onClick={() => explain(diagnosisDay)}>
                    Evidence changed · Review again
                  </button>
                ) : access ? (
                  <Guided
                    key={JSON.stringify([route, c ? c.id : suggestion])}
                    route={route}
                    inspection={inspection}
                    dictated={dictated}
                    drafts={drafts.current}
                    linked={!!bound && !staleSelection}
                    suggestion={
                      bound?.route ||
                      (!route.channel && !route.family && focus === "quality"
                        ? suggestion
                        : undefined)
                    }
                    g={guide}
                    focus={focus}
                    tag={bound?.tag || (focus === "quality" ? tag : "")}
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
            {panel === "resume" && (
              <section aria-label="Resume investigation">
                <h2>{m.name} · Resume investigation</h2>
                {!access || guide.err ? (
                  <p role="status">
                    {guide.err || "Reference access is required to resume."}
                  </p>
                ) : !resumeReady || !guide.state ? (
                  <p role="status">Checking saved investigations…</p>
                ) : (
                  <>
                    {checkpoint && (
                      <p role="status">
                        The previous investigation is no longer available.
                      </p>
                    )}
                    {eligible.length ? (
                      <>
                        <p>Choose the investigation you want to resume.</p>
                        {eligible.map((item) => (
                          <button
                            className="uc-line"
                            key={item.id}
                            onClick={() => resumeCase(item)}
                          >
                            Channel {item.channel} · {item.family} ·{" "}
                            {caseStatus(item)} · #{item.id.slice(-6)}
                          </button>
                        ))}
                      </>
                    ) : (
                      <p>No open investigation for this line.</p>
                    )}
                    <button onClick={() => explain(isDay)}>
                      Review current defects
                    </button>
                  </>
                )}
              </section>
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
        {(panel !== "home" ||
          voice.playing ||
          voice.listening ||
          agent !== "Waste") && (
          <div className="speaker-bar" key={agent}>
            <Orb agent={agent} />
            <div>
              <div className="speaker-heading">
                <b>{identities[agent]}</b>
                <span>
                  {agent} Agent · {speaker}
                </span>
                <Wave live={speaker !== "Ready"} />
              </div>
              <div
                aria-live="polite"
                dir="auto"
                className={voice.started ? "subtitle" : "cue"}
              >
                {voice.started
                  ? voice.caption
                  : voice.listening
                    ? "Listening…"
                    : narration || (panel === "fleet" ? "All lines" : m.name)}
              </div>
            </div>
            <button
              aria-label={mute ? "Enable narration" : "Mute narration"}
              onClick={() => {
                voice.stop();
                pause(true);
                setMute(!mute);
              }}
            >
              {mute ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>
          </div>
        )}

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
            ref={promptInput}
            aria-keyshortcuts="/"
            title="Press / to type"
            placeholder={
              panel === "guide"
                ? "Ask about this check…"
                : "Ask about waste, quality or stops…"
            }
            value={text}
            maxLength={panel === "guide" ? 320 : 450}
            onChange={(e) => {
              if (voice.playing) voice.stop();
              if (panel === "diagnosis") pause(true);
              type(e.target.value);
            }}
          />
          <button
            type="button"
            aria-label="Read answer"
            onClick={() => {
              if (voice.playing) {
                voice.stop();
                pause(true);
              } else read();
            }}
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
          {(homeWaste &&
          briefing &&
          voice.notice.startsWith("Local playback unavailable")
            ? "Select Play briefing to hear this update."
            : voice.notice) ||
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
