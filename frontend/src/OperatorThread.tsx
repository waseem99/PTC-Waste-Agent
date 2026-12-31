import { useEffect, useRef, useState } from "react";
import { ArrowRight, Activity, ScanEye, Wrench, X, CheckCircle2, Clock3 } from "lucide-react";
import { type Memory, type Plan, state } from "./inquiry";
import { detail, outcomes, type Followup, recall } from "./conversation";
import "./operator-thread.css";

export function ActivityStrip({ plan, memory, unknown }: { plan: Plan; memory: Memory; unknown: boolean }) {
  const v = state(plan, memory);
  const wait = plan.mode === "hold" || unknown || memory.paused;
  const conflict = plan.confidence === "contested";
  const technical =
    memory.referral || memory.finding
      ? "Review needed"
      : wait
        ? "Waiting"
        : v.step
          ? "Inspecting"
          : plan.mode === "monitor"
            ? "Monitoring"
            : plan.mode === "watch"
              ? "Following up"
              : plan.mode === "verify"
                ? "Verifying"
                : plan.mode === "escalate"
                  ? "Escalating"
                  : plan.routes.length
                    ? "Awaiting sample"
                    : "Case review";
  return (
    <div className="oc-strip" role="group" aria-label="Specialist activity">
      <div>
        <Activity size={16} />
        <span>
          Waste<b>{unknown ? "Waiting" : plan.review?.active ? "Risk assessed" : "Monitoring"}</b>
        </span>
      </div>
      <ArrowRight size={14} />
      <div data-hold={conflict || wait}>
        <ScanEye size={16} />
        <span>
          Quality
          <b>
            {conflict
              ? "Challenging"
              : wait
                ? "Waiting"
                : plan.confidence === "corroborated"
                  ? "Matched"
                  : "Checking"}
          </b>
        </span>
      </div>
      <ArrowRight size={14} />
      <div data-hold={wait || !!memory.referral}>
        <Wrench size={16} />
        <span>
          Technical<b>{technical}</b>
        </span>
      </div>
    </div>
  );
}

export function Followups({ items, onPick }: { items: Followup[]; onPick: (f: Followup) => void }) {
  if (!items.length) return null;
  const f = items[0];
  return (
    <section aria-label="Report follow-ups" className="oc-outcome">
      <div className="oc-event" data-state={f.status} role="status">
        {f.status === "verified" ? <CheckCircle2 size={17} /> : <Clock3 size={17} />}
        <div>
          <b>
            {f.label} · {outcomes[f.status]}
          </b>
          <p>{f.step}</p>
        </div>
      </div>
      <details>
        <summary>Review follow-ups ({items.length})</summary>
        {items.map((item, i) => (
          <div className="oc-case" key={i}>
            <b>
              {item.label} · {item.windows} of 2 reports
            </b>
            <p>{detail(item)}</p>
            <small>{item.reports.join(" · ")}</small>
            <button onClick={() => onPick(item)}>Discuss {item.label}</button>
          </div>
        ))}
      </details>
    </section>
  );
}

export function Guide({
  title,
  plan,
  memory,
  send,
  close,
  disabled,
}: {
  title: string;
  plan: Plan;
  memory: Memory;
  send: (s: string) => void;
  close: () => void;
  disabled: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const question = useRef<HTMLHeadingElement>(null);
  const [input, edit] = useState("");
  const v = state(plan, memory);
  const reading = !!v.step?.band && !memory.paused && !memory.finding && !v.route?.compare;
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    edit("");
    question.current?.focus();
  }, [v.text]);
  const steps = ["Defect", "Channel", "Sample", "Station"];
  const at = !memory.tag ? 0 : !memory.channel ? 1 : !memory.sku ? 2 : 3;
  return (
    <dialog
      className="oc-guide"
      aria-label="Guided sample check"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="oc-heading">
        <small>{title} · PROVISIONAL</small>
        <button aria-label="Close sample check" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <ol aria-label="Inspection progress">
        {steps.map((s, i) => (
          <li key={s} aria-current={i === at ? "step" : undefined} data-done={i < at}>
            {i + 1} {s}
          </li>
        ))}
      </ol>
      <p>
        {[memory.tag, memory.channel && "Channel " + memory.channel, memory.sku]
          .filter(Boolean)
          .join(" · ") || "Technical agent"}
      </p>
      <h3 tabIndex={-1} ref={question} aria-live="polite">
        {v.text}
      </h3>
      {v.step && !memory.paused && <p>{recall(v.step)}</p>}
      <fieldset disabled={disabled}>
        {reading && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (/^(100|[1-9]?\d)$/.test(input)) send("Index " + input);
            }}
          >
            <input
              aria-label="Measured training index"
              placeholder="0–100"
              inputMode="numeric"
              value={input}
              onChange={(e) => edit(e.target.value)}
            />
            <button disabled={!/^(100|[1-9]?\d)$/.test(input)}>Check reading</button>
          </form>
        )}
        <div className="oc-answers">
          {v.buttons.map((b) => (
            <button key={b} onClick={() => send(b)}>
              {b}
            </button>
          ))}
        </div>
        <div className="oc-nav">
          {!memory.paused && !memory.referral && !memory.finding && (
            <button onClick={() => send("Unsure")}>Unsure</button>
          )}
          {(memory.excluded.length > 0 || memory.finding) && !memory.paused && (
            <button onClick={() => send("Undo last check")}>Undo observation</button>
          )}
          {memory.tag && !memory.referral && <button onClick={() => send("Reset check")}>Start over</button>}
          <button onClick={close}>Back to conversation</button>
        </div>
      </fieldset>
      <p>Answers update this provisional check. Only the measured case can record an intervention.</p>
    </dialog>
  );
}
