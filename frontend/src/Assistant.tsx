import { useEffect, useRef, useState } from "react";
import { ArrowUp, Bot, Expand, X } from "lucide-react";
import { date, screens, type Screen } from "./Workspace";
import { available } from "./intent";
import { answer, type Context, type Reply } from "./tools";

import { generalAnswer, type ChatReply } from "./generalAssistant";

type Props = Context & {
  azure: boolean;
  guidance?: React.ReactNode;
  factoryCodes?: string;
  drawer: boolean;
  full: boolean;
  close: () => void;
  navigate: (s: Screen) => void;
  jump: (id: string, page: Screen, selection?: Reply["comparison"]) => void;
  review: (id: string) => void;
  create: (text: string) => Promise<void>;
};
export default function Assistant(props: Props) {
  const { drawer, full, current, range, close, navigate, jump } = props;
  const [turns, set] = useState<(ChatReply & { question: string })[]>([]);
  const [azure, connect] = useState(props.azure);
  const assisted = props.azure && azure;
  const [query, type] = useState(""),
    [pending, wait] = useState(false),
    [local, enable] = useState(false),
    [model, detect] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    log = useRef<HTMLDivElement>(null);
  const last = turns.at(-1);
  useEffect(() => {
    if (drawer && !full) dialog.current?.showModal();
    else dialog.current?.close();
  }, [drawer, full]);
  useEffect(() => {
    if (drawer || full) available().then(detect);
  }, [drawer, full]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns, drawer, full, pending]);
  async function ask(question: string) {
    if (!question.trim() || pending) return;
    if (/^(?:clear conversation|forget|start over)$/i.test(question.trim())) {
      set([]);
      type("");
      return;
    }
    wait(true);
    type("");
    const reply = await (
      assisted ? generalAnswer(question, props, last) : answer(question, props, last, local)
    ).catch(() => ({
      machine: current,
      text: "I couldn’t retrieve that evidence. Refresh and check the reporting window.",
    }));
    set((t) => [...t.slice(-29), { ...reply, question }]);
    wait(false);
  }
  function review(r: Reply) {
    if (!r.caseId) return;
    if (r.machine.id !== current.id) jump(r.machine.id, "cases");
    props.review(r.caseId);
  }
  async function confirm(draft: string) {
    wait(true);
    await props.create(draft);
    wait(false);
  }
  useEffect(() => {
    const el = log.current;
    if (!full || !el || last?.intent !== "guidance") return;
    const watcher = new MutationObserver(() => {
      el.scrollTop = el.scrollHeight;
    });
    watcher.observe(el, { childList: true, subtree: true });
    return () => watcher.disconnect();
  }, [last, full]);
  const panel = (
    <div className="assistant">
      <div className="heading">
        <b>
          <Bot size={20} /> Waste Agent
        </b>
        <div>
          <button
            className="link"
            disabled={pending}
            onClick={() => {
              set([]);
              type("");
            }}
          >
            Clear chat
          </button>
          {!full && (
            <>
              <button className="link" aria-label="Expand assistant" onClick={() => navigate("assistant")}>
                <Expand size={16} />
              </button>
              <button className="link" aria-label="Close assistant" onClick={close}>
                <X size={18} />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="scope">
        <b>
          {last?.comparison?.axis === "fleet"
            ? last.comparison.ids.length + " machines"
            : (last?.machine ?? current).name}
        </b>{" "}
        · {date(range.start)} – {date(range.end)}
        <br />
        Synthetic evidence · {assisted ? "Azure OpenAI enabled" : "local analysis"} · missing values shown as
        —
      </div>
      <div ref={log} role="log" aria-live="polite">
        {!turns.length && (
          <div className="hello">
            <Bot size={32} />
            <h2>What needs attention?</h2>
            <p>
              Ask about a machine, compare the fleet or investigate a breach. I’ll use your selected reporting
              window and link to the evidence.
            </p>
          </div>
        )}
        {turns.map((r, i) => (
          <div key={i}>
            <div className="question">{r.question}</div>
            <article>
              <b>
                {r.comparison?.axis === "fleet" ? "Fleet" : r.machine.name} ·{" "}
                {r.intent === "guidance" ? "Technical Agent" : "Waste Agent"}
              </b>
              {r.planner && <small>{r.planner}</small>}
              <p>{r.text}</p>
              {r.source && (
                <small>
                  {r.source} · {r.engine ?? "Manual workflow"}
                </small>
              )}
              <div className="buttons">
                {r.page && (
                  <button className="secondary" onClick={() => jump(r.machine.id, r.page!, r.comparison)}>
                    View {screens[r.page][0].toLowerCase()}
                  </button>
                )}
                {r.caseId && <button onClick={() => review(r)}>Review investigation</button>}
                {r.draft && last === r && props.canDraft && (
                  <button disabled={pending} onClick={() => confirm(r.draft!)}>
                    Confirm &amp; create case
                  </button>
                )}
              </div>
            </article>
            {last === r &&
              r.intent === "guidance" &&
              r.caseId &&
              r.caseId === props.activeCase?.id &&
              (full ? (
                props.guidance
              ) : (
                <button onClick={() => navigate("assistant")}>Continue with Technical Agent</button>
              ))}
          </div>
        ))}
        {pending && (
          <p role="status">{assisted ? "Checking reports and possible next steps…" : "Checking records…"}</p>
        )}
      </div>
      <div className="prompts">
        {props.activeCase && (
          <button
            className="secondary"
            disabled={pending}
            onClick={() => ask("Technical guidance for " + current.code)}
          >
            Selected case guidance
          </button>
        )}
        {props.factoryCodes && (
          <button
            className="secondary"
            disabled={pending}
            onClick={() => ask("Combined waste rate and downtime for " + props.factoryCodes)}
          >
            Summarize displayed machines
          </button>
        )}
        {(turns.length
          ? [
              ...(assisted && last?.review ? ["Why that machine?", "What else should I check?"] : []),
              ...(last?.plan
                ? ["Challenge your recommendation", "Compare alternatives", "What if we try 20% instead?"]
                : ["Daily management briefing"]),
              "Top defects",
              "Highest waste hour",
              "Hours above target",
              "Unplanned stops",
              "Open cases",
            ]
          : [
              "What needs attention?",
              "Daily management briefing",
              "Which two machines should I look at first if I have one technician?",
              "How many waste units must we remove to get factory waste below 3%?",
              "Which machines look unusual?",
              "Factory summary",
              "What if we reduce factory waste by 10%?",
              "Prioritize machines for downtime",
              "Data health",
              "Prioritize waste, downtime and reliability",
              "Which machine has the longest streak above target?",
              "Show emerging issues",
              "Compare machines",
              "Top defect tags",
              "Which hours exceeded target?",
              "What should I do next?",
            ]
        ).map((item) => (
          <button className="secondary" key={item} disabled={pending} onClick={() => ask(item)}>
            {item}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(query);
        }}
      >
        <input
          autoFocus
          aria-label="Message Waste Agent"
          placeholder="Ask a question about the data…"
          maxLength={450}
          value={query}
          onChange={(e) => type(e.target.value)}
        />
        <button disabled={!query.trim() || pending} aria-label="Send message">
          <ArrowUp size={18} />
        </button>
      </form>
      {props.azure && (
        <label className="model">
          <input
            type="checkbox"
            checked={assisted}
            disabled={pending}
            onChange={(e) => {
              connect(e.target.checked);
              set([]);
              enable(false);
            }}
          />
          Use Azure OpenAI
        </label>
      )}
      {model && !assisted && (
        <label className="model">
          <input type="checkbox" checked={local} onChange={(e) => enable(e.target.checked)} />
          Use available on-device language model for intent
        </label>
      )}
      <small>
        {assisted
          ? "Only topics and signals go to Azure. Figures come from reports."
          : "Local analysis · session only."}{" "}
        Case changes need confirmation.
      </small>
    </div>
  );
  if (full) return panel;
  return (
    <dialog
      ref={dialog}
      aria-label="Waste Agent conversation"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      {drawer && panel}
    </dialog>
  );
}
