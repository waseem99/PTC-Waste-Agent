import { useEffect, useState, useRef } from "react";
import { ListChecks, ArrowRight } from "lucide-react";
import { request } from "./auth";
import { readShift, stamp, labels, type Shift, type Tool } from "./shift";
import "./assisted.css";

const engines = {
  accepted: "Azure OpenAI · checks selected",
  rules: "Local rules · Azure off",
  clarify: "Clarification · no model call",
  hold: "Evidence hold · no model call",
  limit: "Local rules · call limit reached",
  unavailable: "Local rules · Azure unavailable",
  identity: "Local rules · identity unavailable",
  invalid: "Local rules · model plan rejected",
};
type Response = {
  snapshot: string;
  equipment_id: string;
  language: "roman" | "en";
  status: keyof typeof engines;
  summary: string;
  step: string;
  checks: { tool: Tool; text: string }[];
};
type Scope = { eq: string; role: string; end: string; name: string; scope: string; enabled: boolean };
type Session = { scope: string; plan?: Shift; answer?: Response; prior: Tool[]; error?: string };
export function useAssisted(
  { eq, role, end, name, scope, enabled }: Scope,
  report: (question: string, text: string, source: string) => void,
) {
  const [state, save] = useState<Session>();
  const token = useRef(0);
  const [busy, wait] = useState(false);
  const session = state?.scope === scope && enabled ? state : undefined;
  function close() {
    token.current++;
    save(undefined);
    wait(false);
  }
  useEffect(() => {
    close();
    return () => {
      token.current++;
    };
  }, [enabled, scope]);
  async function begin() {
    const id = ++token.current;
    save({ scope, prior: [] });
    wait(true);
    try {
      const plan = await readShift(eq, end, role);
      if (!plan.snapshot || !/^[a-f0-9]{64}$/.test(plan.snapshot)) throw Error();
      if (id === token.current) save({ scope, plan, prior: [] });
    } catch {
      if (id === token.current)
        save({ scope, prior: [], error: "Shift evidence unavailable. Check the reporting window." });
    } finally {
      if (id === token.current) wait(false);
    }
  }
  async function send(question: string) {
    if (!session?.plan || busy) return;
    const { plan, prior } = session;
    const id = ++token.current;
    wait(true);
    try {
      const r = await request<Response>("/demo/studio/investigate", {
        equipment_id: eq,
        role,
        end,
        snapshot: plan.snapshot,
        question,
        prior,
        language: session.answer?.language || "en",
      });
      if (id !== token.current) return;
      if (
        r.equipment_id !== eq ||
        r.snapshot !== plan.snapshot ||
        !Object.hasOwn(engines, r.status) ||
        !Array.isArray(r.checks) ||
        r.checks.length > 3 ||
        r.checks.some((x) => !Object.hasOwn(labels, x.tool))
      )
        throw Error();
      const topics = [...new Set([...r.checks.map((c) => c.tool), ...prior])].slice(0, 5);
      save({ scope, plan, prior: topics, answer: r });
      report(
        question,
        [name, r.summary, r.checks[0]?.text, r.step].filter(Boolean).join(" "),
        engines[r.status] + " · 8h ending " + stamp(plan, 0),
      );
    } catch {
      if (id === token.current)
        save({
          scope,
          prior: [],
          error: "The evidence changed or could not be checked. Reload before continuing.",
        });
    } finally {
      if (id === token.current) wait(false);
    }
  }
  const data = session?.plan;
  const answer = session?.answer;
  const panel = !enabled ? null : !session ? (
    <div className="st-actions">
      <button onClick={begin}>
        <ListChecks size={16} /> Investigate this shift
      </button>
    </div>
  ) : (
    <section className="ai-invest" aria-label="Assisted shift investigation">
      <div className="ai-top">
        <b>{name} · Shift investigation</b>
        <button onClick={close}>{busy ? "Cancel investigation" : "Exit investigation"}</button>
      </div>
      {session.error ? (
        <p role="alert">
          {session.error} <button onClick={begin}>Reload evidence</button>
        </p>
      ) : (
        data && (
          <>
            <small>
              {data.provider === "azure"
                ? "Azure OpenAI configured · only approved topics and signals are sent"
                : "Local evidence only · Azure off"}{" "}
              · Synthetic · Read only
            </small>
            <p>8 hours ending {stamp(data, 0)} · compared with the preceding 8 hours</p>
            {answer && (
              <>
                <strong>{engines[answer.status]}</strong>
                <p>{answer.summary}</p>
                {answer.checks.length > 0 && (
                  <ol>
                    {answer.checks.map((c) => (
                      <li key={c.tool}>
                        <b>{labels[c.tool]}</b>
                        <span>{c.text}</span>
                      </li>
                    ))}
                  </ol>
                )}
                {answer.step && (
                  <div className="ai-next">
                    <ArrowRight size={17} />
                    {answer.step}
                  </div>
                )}
                <details>
                  <summary>Source reports and coverage</summary>
                  <p>Cases span all dates. Report overlap alone cannot establish a cause.</p>
                  {data.hours.map((h, i) => (
                    <small key={i}>
                      {stamp(data, 16 - i)} · {h ? h.report + " · " + h.source : "Missing report"}
                    </small>
                  ))}
                  {data.sources.map((s) => (
                    <small key={s}>Inspection or state source · {s}</small>
                  ))}
                </details>
              </>
            )}
            <div className="st-actions">
              {(answer?.checks.length
                ? ["What supports that?", "What else should I check?", "Compare stops and quality"]
                : ["Why did waste rise?", "Which defects matched inspections?", "What should I check first?"]
              ).map((q) => (
                <button key={q} disabled={busy} onClick={() => send(q)}>
                  {q}
                </button>
              ))}
            </div>
            <small>
              Ask below in English or Roman Urdu. Use this machine only. Keep private information out of
              questions.
            </small>
          </>
        )
      )}
      {busy && <p role="status">{data ? "Reviewing the evidence…" : "Reading the selected shift…"}</p>}
    </section>
  );
  return { panel, busy: enabled && busy, active: !!session, send, close, ready: !!data };
}
