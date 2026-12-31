import { useEffect, useState, useRef } from "react";

type Role = "manager" | "operator" | "reviewer";
type Message = {
  sequence: number;
  speaker: "waste" | "technical" | "human";
  text: string;
  metadata: Record<string, unknown>;
};
type View = {
  case_id: string;
  case_version: number;
  case_status: string;
  session_id: string | null;
  version: number;
  state: string;
  blocked_reason?: string | null;
  procedure_id: string | null;
  step_key: string | null;
  defect_id: string | null;
  choices: { id: string; label: string }[];
  recommendation: string | null;
  messages: Message[];
};
type Props = {
  caseId: string;
  caseVersion: number;
  caseStatus: string;
  role: Role;
  owner: string | null;
  actor: string | undefined;
  writeEnabled: boolean;
  onCaseChange: () => void;
  onRecommendation: (value: string) => void;
};
const speaker = { waste: "Waste Agent", technical: "Technical Agent", human: "Human operator" };
const words = (s: string) => s.replaceAll("_", " ");
import { request } from "./auth";
export default function AgentPanel({
  caseId,
  caseVersion,
  caseStatus,
  role,
  owner,
  actor,
  writeEnabled,
  onCaseChange,
  onRecommendation,
}: Props) {
  const [view, setView] = useState<View | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [observation, setObservation] = useState(""),
    [reload, setReload] = useState(0);
  const [pending, setPending] = useState<{ signature: string; key: string } | null>(null);
  useEffect(() => {
    let active = true;
    setView(null);
    setError("");
    request<View>("/cases/" + encodeURIComponent(caseId) + "/agent?role=" + role)
      .then((v) => {
        if (active) setView(v);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [caseId, caseVersion, role, reload]);
  const history = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [view]);
  const canAct =
    writeEnabled &&
    caseStatus === "investigating" &&
    role !== "reviewer" &&
    (role === "manager" || actor === owner);
  async function run(operation: string, choice?: string) {
    if (!view || busy || !canAct) return;
    setBusy(true);
    setError("");
    const body = {
      role,
      expected_version: view.version,
      expected_case_version: view.case_version,
      operation,
      choice: choice ?? null,
      observation: observation.trim() || null,
    };
    const signature = JSON.stringify(body),
      key = pending?.signature === signature ? pending.key : crypto.randomUUID();
    setPending({ signature, key });
    try {
      const result = await request<View>("/demo/cases/" + encodeURIComponent(caseId) + "/agent/commands", {
        ...body,
        command_key: key,
      });
      setView(result);
      setPending(null);
      setObservation("");
      if (result.case_version !== caseVersion) onCaseChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="agent-panel" aria-label="Simulated agent conversation">
      <div className="heading">
        <div>
          <h3>Waste Agent &amp; Technical Agent</h3>
          <p className="muted">Guided synthetic checks · human verification required.</p>
        </div>
        {view && <span className="state">{words(view.state)}</span>}
      </div>
      {error && (
        <p role="alert" className="alert">
          {error}{" "}
          <button className="secondary" onClick={() => setReload((n) => n + 1)}>
            Reload guidance
          </button>
        </p>
      )}
      {!view && !error && <p role="status">Loading agent history…</p>}
      {view && (
        <>
          {view.blocked_reason && (
            <p role="alert" className="alert">
              Guidance stopped: {words(view.blocked_reason)}. Historical messages are retained for audit only;
              request human assistance.
            </p>
          )}
          <div className="agent-history" ref={history} aria-live="polite">
            {view.messages.length ? (
              view.messages.map((m) => (
                <div key={m.sequence} className={"agent-message " + m.speaker}>
                  <b>{m.metadata.specialist === "Sentinel" ? "Sentinel · Quality Agent" : speaker[m.speaker]}</b>
                  <p>{m.text}</p>
                  {m.metadata.evaluation_id != null && (
                    <small>Evaluation: {String(m.metadata.evaluation_id)}</small>
                  )}
                  {m.metadata.procedure_id != null && (
                    <small>Procedure: {String(m.metadata.procedure_id)}</small>
                  )}
                  {m.speaker === "human" && m.metadata.observation != null && (
                    <small>Observation: {String(m.metadata.observation)}</small>
                  )}
                </div>
              ))
            ) : (
              <p>Start guidance once the case is assigned and investigating.</p>
            )}
          </div>
          {view.procedure_id && (
            <p className="muted">
              Pinned procedure: {view.procedure_id} · historical conversation retained; not current
              instructions.
            </p>
          )}
          {canAct && (
            <div className="agent-controls">
              {view.state === "not_started" && (
                <button disabled={busy} onClick={() => run("start")}>
                  Start agent guidance
                </button>
              )}
              {view.state === "escalated" && role === "manager" && (
                <button disabled={busy} onClick={() => run("resume")}>
                  Resume agent guidance
                </button>
              )}
              {["choose_defect", "question", "recommendation", "needs_human"].includes(view.state) && (
                <label>
                  Agent observation / question
                  <textarea
                    value={observation}
                    onChange={(e) => setObservation(e.target.value)}
                    maxLength={1000}
                    placeholder="Use invented observations only"
                  />
                </label>
              )}
              <div className="buttons">
                {view.choices.map((c) => (
                  <button
                    disabled={busy}
                    key={c.id}
                    onClick={() => run(view.state === "choose_defect" ? "choose_defect" : "answer", c.id)}
                  >
                    {c.label}
                  </button>
                ))}
                {["choose_defect", "question", "recommendation"].includes(view.state) && (
                  <button
                    className="secondary"
                    disabled={busy || !observation.trim()}
                    onClick={() => run("ask")}
                  >
                    Request human help
                  </button>
                )}
                {view.state === "needs_human" && (
                  <button disabled={busy || !observation.trim()} onClick={() => run("escalate")}>
                    Confirm human escalation
                  </button>
                )}
                {view.step_key === "collect_evidence" && (
                  <p role="status">
                    Evidence is missing. Request the report or observation from the reviewer before
                    documenting a corrective action.
                  </p>
                )}
                {view.step_key === "document_action" &&
                  view.state === "recommendation" &&
                  !view.blocked_reason &&
                  view.recommendation && (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => onRecommendation(view.recommendation!)}
                    >
                      Copy demo recommendation to action note
                    </button>
                  )}
              </div>
            </div>
          )}
          {!canAct && (
            <p className="muted">Conversation history is read-only for this persona or case status.</p>
          )}
        </>
      )}
    </section>
  );
}
