import { useState, useEffect, useRef } from "react";
import {
  ArrowUp,
  Mic,
  Volume2,
  Layers,
  History,
  ArrowRight,
} from "lucide-react";
import type { Team } from "./Team";
import type { Context } from "./tools";
import { generalAnswer, type ChatReply } from "./generalAssistant";
import { date } from "./presentation";
import { useVoice } from "./Voice";
import { useReference } from "./ReferenceReview";
import { useEquipmentViews, EquipmentViews } from "./EquipmentViews";
import { useShiftReview } from "./ShiftReport";
import { pct119 as pct, training } from "./coordination";
import { Guided, useGuidance, events } from "./Guided";
import { Horizon } from "./Horizon";
import "./conversation.css";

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
  const pending = useRef<{ id: string; question: string } | undefined>(
    undefined,
  );
  const first =
    ctx.items.find((m) => team.aligned && m.id === team.priority[0]) ||
    ctx.current;
  const [machine, select] = useState(first);
  const [turns, save] = useState<Record<string, Turn[]>>({});
  return (
    <Session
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
  pending: { current: { id: string; question: string } | undefined };
  change: (m: Context["current"]) => void;
  turns: Turn[];
  append: (t: Turn) => void;
}) {
  const [panel, open] = useState<Panel>("home"),
    [text, type] = useState(""),
    [busy, wait] = useState(false),
    [focus, setFocus] = useState("waste");
  const [cloud, enable] = useState(!!azure);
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
  const { signals: s } = useShiftReview(line, m, training);
  const lead = Object.entries(line?.quality.counts || {}).sort(
    (a, b) => b[1] - a[1],
  )[0];
  const tag = lead?.[1] ? lead[0] : "";
  const alert = line
    ? m.name +
      " waste is " +
      pct(line.rate) +
      (s.highWaste ? ", above the " : ", within the ") +
      pct(training.waste) +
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
    (tag ? " " + tag + " leads with " + lead[1] + " defects." : "") +
    " " +
    (s.stops == null
      ? "Stop coverage unconfirmed."
      : s.stops + " unplanned stops.") +
    " " +
    (s.highQuality || s.highWaste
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
    panel === "home" ||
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
  function investigate(kind: string) {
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
    const all = /\b(all|fleet|every|four)\b/.test(q);
    const say = (text: string, source = "Shift reports", privateCase = false) =>
      append({
        stamp: new Date().toISOString(),
        question,
        window: line?.end,
        text,
        source,
        scope: privateCase ? scope : undefined,
      });
    try {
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
        return say("That machine is outside this shift. Choose a listed line.");
      if ((names.length > 1 || new Set(numbers).size > 1) && !all)
        return say("Choose one machine or ask for all four.");
      if (selected && selected.id !== m.id && !all) {
        change(selected);
        pending.current = { id: selected.id, question };
        return;
      }
      if (/\b(approve|override|restart|actuate|bypass|close|execute)\b/.test(q))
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
      if (/forecast|predict|outlook|next 24|impact|end of (the )?day/.test(q)) {
        open(all ? "fleet" : "forecast");
        return say(
          "Here is the 24-hour comparison for " +
            (all ? "all machines" : m.name) +
            ". Adjust the recovery assumption to compare outcomes.",
          "Training projection",
        );
      }
      if (/trend|last 24|past 24|history/.test(q) && /defect|quality/.test(q)) {
        open("trend");
        return say(
          "Here are the observed hourly defect rates. Gaps stay blank.",
        );
      }
      if (/timeline|activity log/.test(q)) {
        open("timeline");
        return;
      }
      if (atlas.command(question) || /schematic|machine image/.test(q)) {
        if (c && !atlas.locate(c.current.part)) atlas.select("");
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
        /investigat|troubleshoot|inspect|start (a )?check|action library/.test(
          q,
        ) &&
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
        open("home");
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
        /quality|defect/.test(q) &&
        !/why|caus|compar|increas|decreas/.test(q)
      ) {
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
      )
        return say(
          "Select the observed channel and defect so I can check the correct reference.",
          "Technical review",
        );
      if (!line)
        return say("I need a complete shift before comparing these reports.");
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
      open("home");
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
  return (
    <section className="uc" aria-label="Operator conversation">
      <header>
        <b>
          <span>◉</span> Shift assistant
        </b>
        <small>Simulation</small>
        <select
          aria-label="Machine"
          value={m.id}
          disabled={waiting}
          onChange={(e) =>
            change(ctx.items.find((x) => x.id === e.target.value)!)
          }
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
          <Layers size={16} /> All tools
        </button>
      </header>
      <div className="uc-body">
        <div
          className={
            "uc-orb " +
            (waiting || voice.playing || voice.listening ? "live" : "")
          }
          aria-hidden="true"
        >
          <i />
          <i />
          <i />
        </div>
        <small className="uc-kicker">
          {line
            ? date(line.start).slice(0, 16) +
              " – " +
              date(line.end).slice(0, 16) +
              " UTC"
            : date(l?.end)}{" "}
          · {line?.state || "incomplete"}
        </small>
        <h1>
          {m.name} <em className={line?.state}>{pct(line?.rate ?? null)}</em>{" "}
          waste
        </h1>
        {showAnswer && (
          <div className="uc-response" aria-live="polite">
            {visible && last.question && <small>You · {last.question}</small>}
            <p>{busy ? "Checking the evidence…" : response}</p>
            {visible && last.source && <small>{last.source}</small>}
          </div>
        )}
        {panel === "home" && (
          <>
            <div className="uc-row uc-actions">
              <button
                className="uc-primary"
                onClick={() => investigate("waste")}
              >
                Investigate {m.name} <ArrowRight size={16} />
              </button>
              {s.highQuality && (
                <button
                  className="uc-critical"
                  onClick={() => investigate("quality")}
                >
                  Critical quality · {pct(s.quality)}
                </button>
              )}
              <button onClick={() => open("fleet")}>24h forecast</button>
              <button onClick={() => open("status")}>Line status</button>
            </div>
            {guide.cases.some(
              (a) =>
                a.mine &&
                !["Escalated", "Verified in rehearsal"].includes(a.status),
            ) && (
              <button
                onClick={() => {
                  guide.pick(
                    guide.cases.find(
                      (a) =>
                        a.mine &&
                        !["Escalated", "Verified in rehearsal"].includes(
                          a.status,
                        ),
                    )!.id,
                  );
                  open("guide");
                }}
              >
                Resume investigation
              </button>
            )}
          </>
        )}
        {panel !== "home" && (
          <div className="uc-panel" key={panel}>
            <div className="uc-row">
              <button onClick={() => open("home")}>← Back</button>
              {c && panel !== "guide" && (
                <button onClick={() => open("guide")}>Return to check</button>
              )}
            </div>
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
            {["fleet", "forecast", "trend"].includes(panel) && (
              <>
                <Horizon
                  machines={panel === "fleet" ? ctx.items : [m]}
                  team={team}
                  trend={panel === "trend"}
                />
                {panel !== "trend" && (
                  <button
                    onClick={() =>
                      open(panel === "fleet" ? "forecast" : "fleet")
                    }
                  >
                    {panel === "fleet" ? "Only " + m.name : "All four machines"}
                  </button>
                )}
              </>
            )}
            {panel === "quality" && (
              <>
                <p>
                  {s.highQuality
                    ? "Critical · " + quality
                    : "No confirmed critical quality alert for this line."}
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
                <details>
                  <summary>Investigation · Waste → Quality → Technical</summary>
                  <p>{handoff}</p>
                  <button onClick={() => open("trend")}>
                    24h defect trend
                  </button>
                </details>
                {access ? (
                  <Guided
                    key={route.channel + route.family}
                    route={route}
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
            onClick={() =>
              voice.playing ? voice.stop() : voice.speak(response, false)
            }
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
                Azure planning · Answers checked against reports
              </label>
            ) : (
              "Local evidence · Synthetic data"
            ))}
        </small>
      </footer>
    </section>
  );
}
