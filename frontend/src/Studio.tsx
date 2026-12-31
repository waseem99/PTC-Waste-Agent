import {useWatch} from "./ShiftWatch";
import { Startup } from "./Startup";
import { AgentHome } from "./AgentHome";
import { useEffect, useState, useRef } from "react";
import { Activity as ActivityIcon, AudioLines, Expand, Minimize } from "lucide-react";
import { type Equipment, type Case } from "./main";
import { date, fmt, type WindowRange } from "./presentation";
import { readRows, type Row, value } from "./factory";
import { reconciled, spikeLabel, spikes, spikeRule } from "./briefing";
import { answer, type Reply } from "./tools";
import { phrasing } from "./phrasing";
import { Watch } from "./Watch";
import { reason, type Advice, type Topic, nextCheck, comparison, impactLabel } from "./reasoning";
import { available } from "./intent";
import { selected as selectedRate } from "./Prediction";
import { shiftIntent, needsWorkbench } from "./operatorRoutes";
import { verified } from "./auth";
import { useAssisted } from "./Assisted";
import { Voice, useVoice } from "./Voice";
import { useBook, opening, routeCommand, horizon } from "./operatorModel";
import { Diagnosis } from "./Diagnose";
import { Log, Outlook } from "./Outlook";
import { inquiry, type Focus, type Language } from "./shift";
import { Supervisor, ShiftPrompt, type InvestigationChat } from "./Supervisor";
import { consult, type Draft, type Packet } from "./continuity";
import { bundle, type Bundle, type Context } from "./dialogue";
import { technicalQuestion } from "./advice";
import { FollowUp, useFleet } from "./FollowUp";
import { Activity } from "./Activity";
import { observation } from "./observations";
import "./studio.css";
import { FactoryDemo } from "./FactoryDemo";
import { CommandDesk } from "./CommandDesk";
import { requestTopic, describe } from "./command";
import { ShiftLab, AgentBar, type Section } from "./ShiftLab";
import { decisionQuery } from "./shiftQuery";
import { type Discussion, explainDecision } from "./ShiftReview";
import { TeamBoard, agentAnswer, handover } from "./Team";
const tabs = [
  "Briefing",
  "Planner",
  "Follow-up",
  "Activity",
  "Status",
  "Diagnose",
  "Categories",
  "Forecast",
  "Log",
] as const;
type View = (typeof tabs)[number];
type Props = {
  items: Equipment[];
  range: WindowRange;
  current: Equipment;
  role: string;
  enabled: boolean;
  startFocused?: boolean;
  azure?: boolean;
  active?: Case;
  open: (eq: string, id: string) => void;
};
export function Studio(p: Props) {
  // Shift data and the line report window are independent reads.
  const {team} = useWatch();
  const [rows, set] = useState<Row[]>([]),
    [pending, offer] = useState<Row[]>(),
    [error, fail] = useState(""),
    [version, restart] = useState(0);
  useEffect(() => {
    let live = true,
      loading = false,
      baseline = "";
    const scan = async () => {
      if (loading || !live) return;
      loading = true;
      try {
        const data = await readRows(p.items, p.range, ["rate", "stops", "downtime"]);
        if (!live) return;
        const key = JSON.stringify(data);
        if (!baseline) {
          baseline = key;
          set(data);
        } else offer(key !== baseline ? data : undefined);
        fail("");
      } catch {
        if (live) fail("Window refresh failed. Check coverage.");
      } finally {
        loading = false;
      }
    };
    scan();
    const timer = window.setInterval(() => {
      if (!document.hidden) scan();
    }, 60000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [p.items, p.range, version]);
  return rows.length ? (
    <Console
      key={p.role + "/" + version}
      {...p}
      team={team}
      liveRows={pending || rows}
      rows={rows}
      refresh={
        pending || error
          ? () => {
              set([]);
              offer(undefined);
              restart((x) => x + 1);
            }
          : undefined
      }
      warning={error}
    />
  ) : p.startFocused && !p.active ? (
    <Startup failure={error || undefined} retry={() => {
      fail("");
      restart((n) => n + 1);
    }} />
  ) : (
    <p>{error || "Reconciling line evidence…"}</p>
  );
}
function Console({
  team,
  items,
  current,
  range,
  role,
  enabled,
  startFocused,
  azure,
  active,
  open,
  rows,
  liveRows,
  refresh,
  warning,
}: Props & { team: ReturnType<typeof useWatch>["team"]; rows: Row[]; liveRows: Row[]; refresh?: () => void; warning: string }) {
  const [advanced,setAdvanced]=useState(false);
  const [home, setHome] = useState(!!startFocused && !active);
  const {request:watchRequest}=useWatch();
  useEffect(()=>{
    if(watchRequest){setHome(true);setAdvanced(false)}
  },[watchRequest]);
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
    [full, expand] = useState(!!startFocused && !active);
  const anchor = useRef<{ id: string; cid: string } | undefined>(undefined);
  const planner = useRef<InvestigationChat>(null);
  const [packet, carry] = useState<Packet>();
  const [draft, propose] = useState<Draft>();
  const [revision, revise] = useState(0);
  const [planQuery, orderPlan] = useState({
    question: "",
    focus: "auto" as Focus,
    language: "en" as Language,
  });
  const [practice, preview] = useState(false);
  const [sequence, advance] = useState(0);
  const [turns, save] = useState<{ question: string; response: string; source: string; line: string }[]>([]);
  const [topic, discuss] = useState<Topic | undefined>(active ? "technical" : undefined),
    [choices, offer] = useState<Row[]>(),
    [model, enable] = useState(false),
    [hasModel, detect] = useState(false),
    [resultId, result] = useState("");
  useEffect(() => {
    let live = true;
    available().then((v) => {
      if (live) detect(v);
    });
    return () => {
      live = false;
    };
  }, []);
  const voice = useVoice(),
    technical = view === "Diagnose",
    lib = useBook(row.machine.id, role);
  const fleet = useFleet(items, role);
  const discussion = useRef<Discussion>(null);
  const agentDialog = useRef<import("./Inquiry").Dialog>(null);
  function inspectShift(packet: Packet) {
    const target = rows.find((r) => r.machine.id === packet.eq);
    if (!target || refresh || busy) return;
    change("Diagnose", target);
    carry(packet);
    savePick({ ...picks, [packet.eq]: "" });
    lib.reload();
    say(
      target.machine.name +
        " · Review the handoff. Confirm a measured case, tag and channel before recording observations.",
    );
  }
  const [context, retain] = useState<Context>();
  const [card, display] = useState<Bundle>();
  const session = lib.result?.runs[picks[row.machine.id]];
  const sessionVersion = useRef("");
  const updated = fleet.data.find((g) => g.machine.id === row.machine.id)?.records?.[picks[row.machine.id]];
  const lastPulse = useRef("");
  useEffect(() => {
    if (!updated || !session || !technical || updated.version < session.version) return;
    const token = JSON.stringify([session.case_id, updated]);
    if (lastPulse.current === token) return;
    lastPulse.current = token;
    const prior = lib.result?.pulse[session.case_id];
    if (
      prior &&
      updated.case_version >= prior.case_version &&
      JSON.stringify(updated) !== JSON.stringify(prior)
    ) {
      propose(undefined);
      voice.stop();
      say("Case evidence changed. Rechecking guidance…");
      lib.reload();
    }
  }, [updated, session, technical]);

  useEffect(() => {
    if (!session || !technical) return;
    anchor.current = { id: row.machine.id, cid: session.case_id };
    const key = [session.case_id, session.version, session.pinned !== null, session.advice?.step].join("/");
    if (key !== sessionVersion.current) {
      sessionVersion.current = key;
      voice.stop();
      say(
        row.machine.name +
          " · " +
          (session.advice?.step === "changed"
            ? "Evidence changed. Request a fresh review."
            : nextCheck(session)),
      );
      discuss("technical");
    }
  }, [session, technical, row]);
  const board = useRef<HTMLDivElement>(null);
  const [factory, present] = useState(false);
  function launchFactory() {
    voice.stop();
    present(true);
  }
  const [desk, showDesk] = useState(false);
  function handoverDesk() {
    voice.stop();
    team.check();
    showDesk(true);
  }
  const [tools, showTools] = useState<Section>();
  const openTools = (s: Section) => {
    voice.stop();
    showTools(s);
  };
  const attention = team.data?.priority;
  const investigation = team.data?.lines[row.machine.id];
  const critical = rows.filter((r) => team.data?.lines[r.machine.id]?.state === "critical");
  const stage = voice.listening
    ? "Listening"
    : voice.playing
      ? "Speaking"
      : busy
        ? "Investigating"
        : team.error || refresh
          ? "Waiting for evidence"
          : !team.data
            ? "Checking reports"
            : technical
              ? session?.phase === "paused"
                ? "Waiting for a sample"
                : "Investigating"
              : view === "Follow-up"
                ? "Monitoring actions"
                : investigation?.state === "unknown"
                  ? "Waiting for reports"
                  : investigation?.decision.hold
                    ? "Waiting for review"
                    : investigation?.decision.triggers.length
                      ? "Investigating"
                      : "Monitoring";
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
  function change(next: View, r = next === "Briefing" ? intro.row : row) {
    voice.stop();
    retain(undefined);
    display(undefined);
    offer(undefined);
    result("");
    discuss(
      next === "Diagnose"
        ? "technical"
        : next === "Forecast"
          ? "forecast"
          : next === "Categories"
            ? "tags"
            : undefined,
    );
    preview(false);
    propose(undefined);
    carry(undefined);
    revise((n) => n + 1);
    orderPlan({ question: "", focus: "auto", language: "en" });
    scene(next);
    if (next === "Follow-up") fleet.check();
    if (r !== row) {
      remember(undefined);
      focus(r);
    }
    const projection = next === "Forecast" ? horizon([r], range, 0) : null;
    say(
      {
        Briefing:
          r === intro.row
            ? intro.text
            : r.machine.name +
              " · I have switched the shift review to this line. Ask the Quality Agent about inspection counts or select a handoff.",
        Activity: "Review new evidence, unresolved questions and saved shift handovers.",
        "Follow-up": "Checking linked investigations across all lines. Results require independent review.",
        Planner: "Reviewing two eight-hour windows…",
        Status: description(r),
        Diagnose: r.machine.name + " · " + nextCheck(r === row ? session : undefined),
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
  const [resumeVersion, reopen] = useState(0);
  function resume(id: string, cid: string) {
    sessionVersion.current = "";
    const target = rows.find((r) => r.machine.id === id);
    if (!target) return;
    if (technical && target === row && picks[id] !== cid) reopen((n) => n + 1);
    savePick({ ...picks, [id]: cid });
    change("Diagnose", target);
    lib.reload();
    say(target.machine.name + " · Rechecking linked evidence…");
  }
  function respond(question: string, a: Advice) {
    voice.stop();
    if (a.row !== row) result("");
    remember(undefined);
    focus(a.row);
    scene(a.view);
    discuss(a.topic);
    offer(a.choices);
    if (
      /^(?:applied (?:UTC|report) window|report filter)/i.test(a.source) ||
      /Weighted waste rate/i.test(a.text)
    ) {
      const used = rows.filter(
        (r) =>
          r === a.row ||
          a.text.toLowerCase().includes(r.machine.name.toLowerCase()) ||
          a.text.includes(r.machine.code),
      );
      const totals = used
        .filter((r) => r.k?.production && r.k.waste != null)
        .map((r) => r.machine.name + " " + r.k!.waste + " / " + r.k!.production);
      a = {
        ...a,
        source: [a.source, "Report filter " + date(range.start) + " – " + date(range.end), ...totals].join(
          " · ",
        ),
      };
    }
    say(a.text);
    advance((x) => x + 1);
    save((old) =>
      [...old, { question, line: a.row.machine.name, response: a.text, source: a.source }].slice(-30),
    );
  }
  const assisted = useAssisted(
    {
      eq: row.machine.id,
      role,
      end: range.end,
      name,
      enabled: enabled && !verified() && !practice && !refresh && !choices?.length && view === "Briefing",
      scope: [row.machine.id, role, range.start, range.end, revision].join("/"),
    },
    (q, text, source) => respond(q, { row, view: "Briefing", text, source }),
    () => {
      voice.stop();
      save([]);
      say("Evidence expired. Reload the investigation before continuing.");
    },
  );
  const latestLine = JSON.stringify(team.data?.lines[row.machine.id]);
  const priorLine = useRef({ id: row.machine.id, snapshot: latestLine });
  useEffect(() => {
    const previous = priorLine.current;
    priorLine.current = { id: row.machine.id, snapshot: latestLine };
    if (
      view === "Briefing" &&
      previous.id === row.machine.id &&
      previous.snapshot &&
      previous.snapshot !== latestLine
    ) {
      assisted.close();
      voice.stop();
      save([]);
      say("The shift evidence changed. Ask again using the latest reports.");
    }
  }, [latestLine, row.machine.id, view]);
  const outdated = !!refresh;
  useEffect(() => {
    if (outdated) {
      voice.stop();
      save([]);
      say("Evidence expired. Refresh the report window before continuing.");
    }
  }, [outdated]);
  function submitQuestion(q: string) {
    if (!assisted.active) return ask(q);
    if (/^(?:clear conversation|forget|start over)$/i.test(q.trim())) {
      assisted.close();
      return ask(q);
    }
    if (shiftIntent(q, items) || needsWorkbench(q)) {
      assisted.close();
      return ask(q);
    }
    return assisted.send(q);
  }
  async function shiftLine(id: string) {
    if (team.data || team.error) return team.data?.lines[id];
    wait(true);
    try {
      return (await team.initial.current)?.lines[id];
    } finally {
      wait(false);
    }
  }
  async function ask(s: string) {
    const question = s.trim();
    if (!question || busy) return;
    if (refresh) {
      say("Refresh the changed window before asking another question.");
      return;
    }
    if (/^(?:open |start )?factory demo$/i.test(question)) {
      launchFactory();
      return;
    }
    const reliability = question
      .toLowerCase()
      .trim()
      .match(
        /^(?:what is (?:the )?)?(?:mtbf|mean time between failures)(?: (?:for |on )?(?:machine ?|line ?|cyg ?|demo-)(\d+))?[?.!]*$/,
      );
    if (reliability && view === "Briefing" && !practice) {
      const target = reliability[1]
        ? rows.find((x) => x.machine.id === "DEMO-" + reliability[1].padStart(2, "0"))
        : row;
      if (!target) return say("Choose an available line for MTBF.");
      const m = target.quality?.machine;
      return respond(question, {
        row: target,
        view: "Briefing",
        text:
          target.machine.name +
          " · " +
          (m?.mtbf_hours == null
            ? "MTBF unavailable. Check state coverage and qualifying stops."
            : "MTBF " + fmt(m.mtbf_hours) + " h · " + fmt(m.failure_events) + " distinct unplanned stops."),
        source: "Machine states · Report filter " + date(range.start) + " – " + date(range.end),
      });
    }
    const forecast = shiftIntent(question, items);
    if (forecast && !practice) {
      const target =
        forecast.kind === "named"
          ? rows.find((x) => x.machine.id === forecast.id)
          : forecast.kind === "current"
            ? row
            : undefined;
      const current = target && (await shiftLine(target.machine.id));
      if (!target || !current || current.state === "unknown") {
        say("Select one available line with complete shift reports before asking for a forecast.");
        return;
      }
      change("Briefing", target);
      return respond(question, {
        row: target,
        view: "Briefing",
        text:
          target.machine.name +
          " · " +
          (selectedRate(current) == null
            ? agentAnswer(current, "Waste")
            : "Shift waste is " +
              fmt(current.rate, true) +
              ". Estimated shift end " +
              fmt(selectedRate(current), true) +
              " by " +
              date(current.finish) +
              "."),
        source:
          "Shift to date · " +
          date(current.start) +
          " – " +
          date(current.end) +
          " · " +
          current.waste +
          " / " +
          current.production +
          " · " +
          current.reports.length +
          " reports",
      });
    }
    const normalized = phrasing(question, items);
    const toolName: Record<string, Section> = {
      "open shift lab": "Simulation",
      "show prior cases": "Prior cases",
      "session history": "Conversation",
      "show imports": "Imports",
    };
    const targetTool = toolName[question.toLowerCase()];
    if (Object.hasOwn(toolName, question.toLowerCase()) && targetTool) {
      if (targetTool === "Imports" && role === "operator") {
        say("Import monitoring requires a manager or reviewer.");
        return;
      }
      openTools(targetTool);
      return;
    }
    display(undefined);
    if (/^(forget|clear conversation|start over)$/.test(normalized)) {
      agentDialog.current?.clear();
      save([]);
      remember(undefined);
      savePick({});
      anchor.current = undefined;
      change("Briefing");
      return;
    }
    if (practice) {
      say("Practice only. Exit replay to ask about saved reports.");
      return;
    }
    if (
      /^(?:what should (?:we|i) (?:look at|review|check) first|latest priorities|which line needs attention|sab se pehle kya dekhein|پہلے کیا دیکھیں)[?.؟]*$/i.test(
        question,
      )
    ) {
      change("Follow-up");
      respond(question, {
        row,
        view: "Follow-up",
        text: fleet.brief.text,
        source: "Latest active reports · scoped linked cases",
      });
      return;
    }
    if (
      /^(?:show |open )?(?:fleet follow[- ]?up|action monitor|follow[- ]?up board|check all actions|تمام کیسز)$/i.test(
        question,
      )
    ) {
      change("Follow-up");
      return;
    }
    if (
      /^(?:agent activity|activity centre|what happened while i was away|show shared signals|what do the lines have in common|background checks|agent ki activity|مشترکہ نقائص)[?؟.]*$/i.test(
        question,
      )
    ) {
      change("Activity");
      return;
    }
    if (
      /^(?:resume (?:my |the )?(?:investigation|case)|where were we|back to (?:my|the) case|wapis case|کیس پر واپس)[?؟.]*$/i.test(
        question,
      )
    ) {
      if (anchor.current) resume(anchor.current.id, anchor.current.cid);
      else handoverDesk();
      return;
    }
    const answerFromReports = () =>
      reason(question, {
        rows,
        row,
        range,
        view,
        topic,
        choices,
        session,
        effect: lib.result?.effects[resultId],
      });
    // A line choice takes precedence over replies to a previous inspection.
    if (choices?.length) {
      const selection = answerFromReports();
      if (selection?.choices?.length) {
        respond(question, selection);
        return;
      }
    }
    const provisional = agentDialog.current?.ask(question);
    if (provisional) {
      respond(question, {
        row,
        view: "Briefing",
        text: (agentDialog.current?.speaker() || "Technical") + " Agent · " + name + " · " + provisional,
        source: "Provisional investigation · confirm in a measured case",
      });
      return;
    }
    const agentQ = question.toLowerCase().replace(/[.?!؟۔]+$/, "");
    const input = discussion.current?.observe(agentQ);
    if (input) {
      respond(question, {
        row,
        view: "Briefing",
        text: "Technical Agent · " + name + " · " + input,
        source: "Provisional observation · confirm in a measured case",
      });
      return;
    }
    const intentCommand = requestTopic(question);
    if (intentCommand?.topic === "handover") {
      handoverDesk();
      return;
    }
    if (intentCommand && !(technical && session && intentCommand.topic === "next" && !intentCommand.n)) {
      const previous = turns.at(-1);
      const followPriority =
        !intentCommand.n &&
        intentCommand.topic === "why" &&
        previous?.response === speech &&
        requestTopic(previous.question)?.topic === "priority";
      const target = intentCommand.n ? rows.find((r) => r.machine.id === "DEMO-0" + intentCommand.n) : row;
      if (!target) {
        say("Choose one visible machine.");
        return;
      }
      let data = team.data;
      if (!data && !team.error) {
        wait(true);
        try {
          data = await team.initial.current;
        } finally {
          wait(false);
        }
      }
      if (!data || !data.command) {
        say("Team evidence unavailable. Refresh the briefing.");
        return;
      }
      const priority = intentCommand.topic === "priority";
      const names = data.command.leaders
        .map((id) => rows.find((r) => r.machine.id === id)?.machine.name)
        .join(" / ");
      if (followPriority) {
        const reason =
          data.command.leaders.length === 1
            ? names + " · " + describe(data, data.command.leaders[0], "why")
            : data.command.leaders.length
              ? names + " share priority. Specify one line to inspect its evidence."
              : data.command.reason;
        say(reason);
        save((old) =>
          [
            ...old,
            { question, response: reason, source: "Current priority · Team handover", line: names || name },
          ].slice(-30),
        );
        return;
      }
      const provisional =
        intentCommand.topic === "next" &&
        target === row &&
        !["hold", "escalate"].includes(data.command.lines[target.machine.id]?.stage)
          ? discussion.current?.prompt()
          : undefined;
      const reply = priority
        ? (names ? names + " · " : "") + data.command.reason
        : target.machine.name +
          " · " +
          (provisional || describe(data, target.machine.id, intentCommand.topic));
      if (technical) {
        say(reply);
        save((old) =>
          [...old, { question, response: reply, source: "Team handover", line: target.machine.name }].slice(
            -30,
          ),
        );
      } else {
        if (target !== row || view !== "Briefing") change("Briefing", target);
        respond(question, {
          row: target,
          view: "Briefing",
          text: reply,
          source: "Team handover · current scoped evidence",
        });
      }
      return;
    }
    const review = decisionQuery(agentQ);
    if (review && !(review.topic === "lead" && technical && session && !review.n)) {
      const target = review.n ? rows.find((r) => r.machine.id === "DEMO-0" + review.n) : row;
      const l = target && (await shiftLine(target.machine.id));
      if (!target || !l || l.state === "unknown") {
        say("Shift evidence unavailable. Check the latest complete reports.");
        return;
      }
      const specialist =
        review.topic === "lead" ? "Technical" : review.topic === "evidence" ? "Quality" : "Waste";
      const decisionText =
        target === row && discussion.current
          ? discussion.current.answer(review.topic)
          : explainDecision(l, review.topic);
      change("Briefing", target);
      respond(question, {
        row: target,
        view: "Briefing",
        text: specialist + " Agent · " + target.machine.name + " · " + decisionText,
        source: date(l.start) + " – " + date(l.end) + " · " + l.reports.length + " hourly reports",
      });
      return;
    }
    const match = agentQ.match(
      /^(?:(?:ask|bring in|show|consult) )?(quality agent|technical handoff|shift end forecast|shift-end forecast|where will we land|how will the shift end|what did quality find|quality ka kya kehna hai|کوالٹی ایجنٹ)(?: (?:for |on )?(?:line ?|machine ?|cyg)([1-4]))?$/,
    );
    if (match) {
      const target = match[2] ? rows.find((r) => r.machine.id === "DEMO-0" + match[2]) : row;
      const l = target && (await shiftLine(target.machine.id));
      if (!target || !l || l.state === "unknown") {
        say("Shift evidence unavailable. Check the latest complete reports.");
        return;
      }
      const who = /quality|کوالٹی/.test(match[1])
        ? "Quality"
        : match[1] === "technical handoff"
          ? "Technical"
          : "Waste";
      change("Briefing", target);
      respond(question, {
        row: target,
        view: "Briefing",
        text: who + " Agent · " + target.machine.name + " · " + agentAnswer(l, who),
        source: date(l.start) + " – " + date(l.end),
      });
      return;
    }
    if (
      /^(?:guide me|guided inspection|inspection guide|inspect this line|inspect (?:cyg|machine ?|line ?)[1-4]|start guided inspection)$/.test(
        agentQ,
      )
    ) {
      const n = agentQ.match(/[1-4]$/)?.[0];
      const target = n ? rows.find((r) => r.machine.id === "DEMO-0" + n) : row;
      const l = target && (await shiftLine(target.machine.id));
      if (target && l && l.state !== "unknown" && l.paths.length)
        inspectShift(handover(target.machine.id, l));
      else say("No matched inspection path. Review the evidence with a supervisor.");
      return;
    }
    if (view === "Planner") {
      const answer = question.toLowerCase().replace(/[.?!؟۔]+$/, "");
      const choice = /^(yes|yes i checked|haan|han|جی ہاں|ہاں)$/.test(answer)
        ? "Yes"
        : /^(no|nope|nahi|nahin|نہیں)$/.test(answer)
          ? "No"
          : /^(unknown|unsure|not sure|pata nahi|معلوم نہیں)$/.test(answer)
            ? "Unknown"
            : /^(bring in technical agent|hand over|technical review|open technical review|diagnose)$/.test(
                  answer,
                )
              ? "handoff"
              : "";
      if (choice) {
        if (planner.current) planner.current.answer(choice);
        else say("Wait for the shift evidence before answering.");
        return;
      }
    }
    if (technical) {
      const pulse = lib.result?.pulse[picks[row.machine.id]];
      const detailed = technicalQuestion(
        review?.topic === "lead" ? "why this check" : question,
        session,
        pulse,
      );
      const reply = detailed
        ? { text: detailed, draft: undefined }
        : (consult(question, session, pulse) ?? observation(question, session, pulse));
      if (reply) {
        const text = reply.draft && !enabled ? "Read-only session. No changes made." : reply.text;
        propose(
          enabled
            ? (reply.draft ??
                ("uncertain" in reply &&
                reply.uncertain &&
                session &&
                draft?.id === session.case_id &&
                draft.version === session.version
                  ? { id: draft.id, version: draft.version }
                  : undefined))
            : undefined,
        );
        respond(question, {
          text,
          row,
          view: "Diagnose",
          topic: "technical",
          source: session
            ? "Case · " +
              session.scope.tag +
              " · edition " +
              session.scope.edition +
              " · step " +
              session.version
            : "Technical review",
        });
        return;
      }
    }
    const multi = bundle(question, rows, row, range, context);
    if (multi && !(view === "Planner" && multi.readings.length === 1 && !context)) {
      if (!multi.clarify) {
        propose(undefined);
        carry(undefined);
        retain(multi.memory);
      }
      respond(question, {
        row: multi.line,
        view: multi.clarify ? view : "Status",
        text: multi.text,
        source: multi.source,
      });
      display(multi);
      return;
    }
    retain(undefined);
    const intent = inquiry(question, items, row.machine, view === "Planner");
    if (intent) {
      const target = rows.find((r) => r.machine.id === intent.machine.id);
      if (intent.ambiguity || !target) {
        say("Choose one known line for the shift review.");
        return;
      }
      change("Planner", target);
      orderPlan({ question, focus: intent.focus, language: intent.language });
      return;
    }
    const response = answerFromReports();
    if (response) {
      respond(question, response);
      return;
    }
    const route = routeCommand(normalized);
    if (route && route !== "hold") {
      change(route);
      const r = route === "Briefing" ? intro.row : row;
      const text =
        route === "Briefing"
          ? intro.text
          : route === "Status"
            ? description(r)
            : route === "Diagnose"
              ? r.machine.name + " · " + nextCheck(session)
              : route === "Log"
                ? r.machine.name + " · Review observed outcomes across all dates."
                : route === "Categories"
                  ? r.machine.name + " · Compare recorded tags and library mappings."
                  : "Review the selected line forecast.";
      respond(question, {
        row: r,
        view: route,
        text,
        topic:
          route === "Diagnose"
            ? "technical"
            : route === "Categories"
              ? "tags"
              : route === "Forecast"
                ? "forecast"
                : undefined,
        source: "Operator console",
      });
      return;
    }
    wait(true);
    try {
      const reply = await answer(
        question,
        { current: row.machine, items, range, canDraft: false },
        last,
        model,
      );
      const r = rows.find((r) => r.machine.id === reply.machine.id) || row;
      respond(question, {
        row: r,
        view: reply.intent === "guidance" ? "Diagnose" : reply.intent === "tags" ? "Categories" : "Status",
        text: reply.text,
        source: [reply.engine, reply.source].filter(Boolean).join(" · ") || "Scoped evidence",
      });
      remember(reply);
    } catch {
      say("Evidence unavailable. Choose the line and time again.");
      remember(undefined);
      discuss(undefined);
      offer(undefined);
    } finally {
      wait(false);
    }
  }
  function chooseLine(r: Row) {
    const a = reason(r.machine.code, {
      rows,
      row: r,
      range,
      view,
      topic: topic || "rise",
      session: lib.result?.runs[picks[r.machine.id]],
    });
    if (a) respond(r.machine.name, a);
    else change("Status", r);
  }
  useEffect(() => {
    if (!full) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) expand(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [full]);
  if (home && (!team.data || warning)) {
    return <Startup
      failure={warning || (team.error ? "Couldn’t load shift reports." : undefined)}
      retry={warning ? refresh : team.error ? team.reload : undefined}
    />;
  }
  if (home && !warning && team.data) {
    const currentTeam = team.data;
    return (
      <div className="studio st-wide ah-shell" role="region" aria-label="Operator console">
        <AgentHome advanced={advanced} setAdvanced={setAdvanced}
          key={JSON.stringify([advanced ? latestLine : null, role, range, row.machine.id])}
          ctx={{ current: row.machine, items, range, canDraft: false, shiftRole: enabled ? role : undefined }}
          team={currentTeam}
          rows={liveRows}
          azure={azure}
          scopeRole={role}
          openCase={(cid) => open(row.machine.id, cid)}
          refresh={team.check}
          select={(id) => {
            const next = rows.find((r) => r.machine.id === id);
            if (next) change("Briefing", next);
          }}
          leave={(dest) => {
            setHome(false);
            expand(dest !== "workspace");
            if (dest === "case" && investigation && investigation.state !== "unknown")
              inspectShift(handover(row.machine.id, investigation));
            if (dest === "demo") launchFactory();
          }}
        />
      </div>
    );
  }
  return (
    <div
      ref={board}
      className={"studio" + (technical ? " tech" : "") + (full ? " st-wide" : "")}
      aria-label="Operator console"
      role="region"
    >
      <div className="st-top">
        <strong>
          <ActivityIcon size={17} /> Operator mode
        </strong>
        <small>
          Synthetic · {enabled ? "Training" : "Read-only"} · Report filter {date(range.start)} –{" "}
          {date(range.end)}
        </small>
        {team.data && !refresh && (
          <button
            disabled={busy || assisted.busy}
            onClick={() => {
              assisted.close();
              change("Briefing", row);
              setHome(true);
            }}
          >
            Agent home
          </button>
        )}
        <button
          type="button"
          className="ask-jump"
          onClick={() => {
            const input = board.current?.querySelector<HTMLInputElement>(
              'input[aria-label="Operator question"]',
            );
            input?.scrollIntoView({ block: "center" });
            input?.focus({ preventScroll: true });
          }}
        >
          Ask agents
        </button>
        <button aria-label={full ? "Exit focus mode" : "Focus mode"} onClick={() => expand(!full)}>
          {full ? (
            <>
              <Minimize size={16} /> Workspace
            </>
          ) : (
            <Expand size={16} />
          )}
        </button>
      </div>
      <AgentBar role={role} state={stage} onOpen={openTools}>
        <button className="fd-start" onClick={launchFactory}>
          <ActivityIcon size={15} />
          Factory demo
        </button>
        <CommandDesk
          rows={rows}
          team={team.data}
          disabled={!!refresh || busy || practice}
          show={desk}
          expand={(v) => (v ? handoverDesk() : showDesk(false))}
          visit={(r) => change("Briefing", r)}
          open={open}
          resume={resume}
        />
      </AgentBar>
      {factory && <FactoryDemo rows={rows} close={() => present(false)} />}
      {tools && (
        <ShiftLab
          start={tools}
          role={role}
          id={row.machine.id}
          rows={rows}
          turns={turns}
          close={() => showTools(undefined)}
          open={open}
        />
      )}
      {!practice && critical.length > 0 && view !== "Briefing" && (
        <div className="sl-alert">
          <strong>Critical · {critical.map((r) => r.machine.name).join(" / ")}</strong>
          <small>
            {attention?.length
              ? "Check the latest shift before acting."
              : "Different coverage · priority withheld."}
          </small>
          <button
            disabled={busy || !!refresh}
            onClick={() => {
              change("Briefing", critical[0]);
              board.current?.scrollTo({ top: 0 });
            }}
          >
            Review shift
          </button>
        </div>
      )}
      {refresh && (
        <div className="st-caution" role="alert">
          {warning ||
            "Source data changed. Previous snapshot shown. Refresh clears the current conversation and unsaved inputs."}{" "}
          <button onClick={refresh} disabled={busy}>
            Refresh snapshot
          </button>
        </div>
      )}
      <div className="st-tabs">
        {tabs.map((t) => (
          <button disabled={busy} aria-pressed={view === t} key={t} onClick={() => change(t)}>
            {t}
          </button>
        ))}
      </div>
      {view === "Briefing" && (
        <TeamBoard
          desk={handoverDesk}
          team={team}
          discussion={discussion}
          role={role}
          agentDialog={agentDialog}
          ask={ask}
          rows={rows}
          row={row}
          groups={fleet.data}
          busy={busy || !!refresh}
          choose={(r) => change("Briefing", r)}
          inspect={inspectShift}
          speak={(text) => voice.speak(text, false)}
        />
      )}
      <div className={"st-hero " + (view === "Briefing" ? "st-lead" : "")}>
        <div
          className={"st-orb " + (voice.listening || voice.playing || busy ? "pulse" : "")}
          aria-hidden="true"
        >
          <AudioLines />
        </div>
        <div>
          <span>
            {technical
              ? "TECHNICAL AGENT"
              : speech.startsWith("Quality Agent ·")
                ? "QUALITY AGENT"
                : speech.startsWith("Technical Agent ·")
                  ? "TECHNICAL AGENT"
                  : "WASTE AGENT"}{" "}
            · {busy ? "REVIEWING" : voice.listening ? "LISTENING" : name}
          </span>
          <p aria-live="polite">
            {view === "Briefing" && speech === intro.text ? "Report filter · " : ""}
            {speech}
          </p>
          {turns.at(-1)?.response === speech && <small>{turns.at(-1)?.source}</small>}
        </div>
      </div>
      {card && card.text === speech && (
        <section className="ad-reply" aria-label="Answer evidence">
          {card.readings.length > 0 && (
            <div className="ad-values">
              {card.readings.map((r) => (
                <div key={r.field}>
                  <small>{r.label}</small>
                  <strong>{r.detail}</strong>
                </div>
              ))}
            </div>
          )}
          <div className="st-actions">
            {card.clarify ? (
              <>
                {rows.map((r) => (
                  <button key={r.machine.id} disabled={busy} onClick={() => change("Status", r)}>
                    Select {r.machine.name}
                  </button>
                ))}
              </>
            ) : (
              <>
                {context &&
                  rows
                    .filter((r) => r !== row)
                    .map((r) => (
                      <button
                        key={r.machine.id}
                        disabled={busy}
                        onClick={() => ask("Same for line " + Number(r.machine.code.match(/\d+$/)?.[0]))}
                      >
                        Same for {r.machine.name}
                      </button>
                    ))}
                {context?.prior && <button onClick={() => ask("previous line again")}>Previous line</button>}
              </>
            )}
          </div>
        </section>
      )}
      {!practice &&
        !refresh &&
        view !== "Follow-up" &&
        fleet.data.length > 0 &&
        (view === "Briefing" || fleet.changed) && (
          <button className="sp-prompt" disabled={busy} onClick={() => ask("Latest priorities")}>
            <span role="status">
              {fleet.changed ? "Updated evidence" : "Latest review"} · {fleet.brief.text}
            </span>{" "}
            →
          </button>
        )}
      {technical && session?.advice && (
        <div className="st-actions">
          {["Why this check", "Similar cases", "What if this fails"].map((q) => (
            <button key={q} disabled={busy || !!refresh} onClick={() => ask(q)}>
              {q}
            </button>
          ))}
        </div>
      )}
      {assisted.panel}
      <Voice
        turn={sequence}
        line={row.machine.id}
        voice={voice}
        ask={submitQuestion}
        assisted={assisted.active}
        busy={busy || assisted.busy || (assisted.active && !assisted.ready)}
        text={speech}
        technical={technical}
      />
      {choices?.length ? (
        <div className="st-actions">
          {choices.map((r) => (
            <button disabled={busy || !!refresh} key={r.machine.id} onClick={() => chooseLine(r)}>
              Choose {r.machine.name}
            </button>
          ))}
        </div>
      ) : null}
      <div className="st-actions st-options">
        {session && (
          <button disabled={busy} onClick={() => ask(technical ? "back to waste agent" : "next check")}>
            {technical ? "Return to analysis" : "Resume technical review"} · {session.scope.tag}
          </button>
        )}
        {hasModel && (
          <label>
            <input type="checkbox" checked={model} onChange={(e) => enable(e.target.checked)} /> On-device
            intent model
          </label>
        )}
        {!!turns.length && (
          <details className="st-thread">
            <summary>
              Conversation · {turns.length} {turns.length === 1 ? "exchange" : "exchanges"}
            </summary>
            {turns.map((t, i) => (
              <article key={i}>
                <small>
                  {t.line} · {t.source}
                </small>
                <p>
                  <b>{t.question}</b>
                </p>
                <p>{t.response}</p>
              </article>
            ))}
            <button disabled={busy} onClick={() => ask("clear conversation")}>
              Clear conversation
            </button>
          </details>
        )}
      </div>
      {view !== "Briefing" && (
        <>
          <small className="tm-scope">
            Selected reporting period · {date(range.start)} – {date(range.end)}
          </small>
          <div className="st-lines">
            {rows.map((r) => (
              <button
                key={r.machine.id}
                disabled={busy}
                aria-pressed={row === r}
                onClick={() => change(view, r)}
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
                  <small className="st-caution">
                    {spikes(r, range).items.length} hourly spikes for review
                  </small>
                )}
              </button>
            ))}
          </div>
        </>
      )}
      {view === "Briefing" && (
        <div className="st-actions">
          {[
            "What needs attention?",
            "Shift briefing",
            "What are my top losses?",
            "Ask Quality Agent",
            "Shift end forecast",
            "What if we do nothing?",
            "Compare options",
            "Forecast reliability",
            "Bring in technical agent",
            "8-hour forecast",
            "Waste categories",
          ].map((q) => (
            <button key={q} disabled={busy} onClick={() => ask(q)}>
              {q}
            </button>
          ))}
        </div>
      )}
      {view === "Briefing" && (
        <Watch
          rows={rows}
          range={range}
          busy={busy || !!refresh}
          choose={(r) =>
            respond("Review " + r.machine.name, {
              row: r,
              view: "Status",
              topic: "rise",
              text: comparison(r, range) + " Investigate this line?",
              source: "Last six hours",
            })
          }
        />
      )}
      {view === "Briefing" && !refresh && (
        <ShiftPrompt
          key={row.machine.id}
          eq={row.machine.id}
          end={range.end}
          role={role}
          busy={busy}
          ask={ask}
        />
      )}
      {view === "Planner" &&
        (refresh ? (
          <p>Refresh the changed window before reviewing a plan.</p>
        ) : (
          <Supervisor
            key={[row.machine.id, role, range.end, revision].join("/")}
            eq={row.machine.id}
            end={range.end}
            role={role}
            enabled={enabled}
            chat={planner}
            query={planQuery}
            onPractice={preview}
            onOpen={handoff}
            onDiagnose={(packet) => {
              if (packet.eq !== row.machine.id) return;
              change("Diagnose");
              carry(packet);
              savePick({ ...picks, [packet.eq]: packet.pick ?? "" });
              lib.reload();
              say(name + " · Shift context attached. Confirm the exact case and physical evidence.");
            }}
            onSummary={(text, source, q) => {
              if (q) respond(q, { row, view: "Planner", text, source });
              else {
                voice.stop();
                say(text);
              }
            }}
          />
        ))}
      {(view === "Briefing" || view === "Follow-up") && !refresh && (
        <FollowUp fleet={fleet} open={open} compact={view === "Briefing"} investigate={resume} />
      )}
      {view === "Activity" && (
        <Activity
          items={items}
          role={role}
          selected={row.machine.id}
          follow={() => change("Follow-up")}
          inspect={(id) =>
            change(
              "Planner",
              rows.find((r) => r.machine.id === id),
            )
          }
        />
      )}
      {view === "Status" && (
        <div className="studio-split">
          <div>
            <h3>{name} · Recorded evidence</h3>
            <p>{description(row)}</p>
            <p>{comparison(row, range)}</p>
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
          key={row.machine.id + "/" + resumeVersion}
          onSaved={() => {
            team.check();
            fleet.check();
          }}
          packet={packet?.eq === row.machine.id ? packet : undefined}
          obsolete={
            packet?.eq === row.machine.id &&
            !!packet.snapshot &&
            packet.snapshot !== JSON.stringify(team.data?.lines[row.machine.id])
          }
          draft={draft}
          initial={picks[row.machine.id]}
          onPick={(id) => {
            propose(undefined);
            savePick({ ...picks, [row.machine.id]: id });
            discuss("technical");
            say(name + " · " + nextCheck(lib.result?.runs[id]));
            voice.stop();
          }}
          row={row}
          library={lib}
          role={role}
          enabled={enabled}
          open={handoff}
          onSpeak={(s) => voice.speak(s, true)}
        />
      )}
      {view === "Forecast" && <Outlook rows={rows} focus={row} range={range} />}
      {view === "Log" && (
        <Log
          key={row.machine.id}
          focus={row}
          effects={lib.result?.effects || {}}
          select={(id) => {
            const e = lib.result?.effects[id];
            if (e) {
              result(id);
              respond("Discuss result " + id.slice(0, 8), {
                row,
                view: "Log",
                topic: "results",
                text: name + " · " + impactLabel(e),
                source: "Reviewed follow-ups",
              });
            }
          }}
          open={handoff}
        />
      )}
    </div>
  );
}
