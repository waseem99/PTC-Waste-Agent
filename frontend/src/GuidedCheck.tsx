import { useEffect, useRef, useState } from "react";
import { X, Volume2, Mic } from "lucide-react";
import { useVoice } from "./Voice";
import type { Decision } from "./continuity";
import type { Path } from "./operatorModel";

function StationStrip({ active }: { active: string }) {
  return (
    <ol className="dr-map" aria-label="Training station schematic">
      {["Intake", "Transfer", "Inspection", "Output"].map((station, i) => (
        <li key={station} aria-current={active === station ? "step" : undefined}>
          <span>{i + 1}</span>
          {station}
        </li>
      ))}
    </ol>
  );
}
type Props = {
  name: string;
  component: Path;
  position: number;
  total: number;
  phase: string;
  decision?: Decision | null;
  busy: boolean;
  error: string;
  blocked: boolean;
  reading: string;
  evidence: string;
  comparison: string;
  enter: (s: string) => void;
  note: (s: string) => void;
  contrast: (s: string) => void;
  close: () => void;
  step: (op: string) => void;
};
export function GuidedCheck(p: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const voice = useVoice();
  const [choice, select] = useState("");
  const [transcript, hear] = useState("");
  const d = p.decision,
    initial = p.phase === "physical",
    held = d?.status === "deviation",
    needs = d?.status === "missing";
  const ask = initial
    ? "Is the physical defect confirmed?"
    : held
      ? "Reading outside the approved training range"
      : needs
        ? "What is the measured sample index?"
        : "Is this station on standard?";
  const ready = !p.busy && !p.blocked;
  const validRef = !!p.evidence.trim();
  const compare = !d?.comparison || (!!p.comparison.trim() && p.comparison.trim() !== p.evidence.trim());
  const commands: Record<string, string> = initial
    ? { confirmed: "physical", unsure: "pause" }
    : { "on standard": "exclude", "non standard": "support", unsure: "pause" };
  function propose(value: string) {
    hear(value);
    const phrase = value
      .toLowerCase()
      .replace(/-/g, " ")
      .replace(/[.?!]+$/, "")
      .trim();
    select(Object.hasOwn(commands, phrase) ? commands[phrase] : "");
  }
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => {
      dialog.close();
      voice.stop();
    };
  }, []);
  const save = (op: string) => {
    voice.stop();
    p.step(op);
  };
  return (
    <dialog
      className="tm-guide"
      aria-label="Guided station check"
      ref={modal}
      onCancel={(e) => {
        e.preventDefault();
        if (!p.busy) p.close();
      }}
    >
      <header>
        <small>
          TECHNICAL AGENT · {p.position} OF {p.total}
        </small>
        <button aria-label="Dismiss check" disabled={p.busy} onClick={p.close}>
          <X size={16} />
        </button>
      </header>
      <h2>
        {p.name} · {p.component.component}
      </h2>
      <StationStrip active={p.component.component} />
      <p>{p.component.inspection}</p>
      <div className="tm-range">
        <small>
          {d?.band
            ? "Training index · " + d.band.join(" to ") + " · Saved " + (d.value ?? "—")
            : "Published checklist · physical reference"}
        </small>
        <b>{ask}</b>
      </div>
      <button onClick={() => voice.speak(p.component.inspection + " " + ask, true)}>
        <Volume2 size={15} />
        Read check
      </button>
      {!held && !needs && (
        <button disabled={p.busy} onClick={() => voice.dictate(propose)}>
          <Mic size={15} />
          Dictate answer
        </button>
      )}
      {voice.notice && <p>{voice.notice.replace("press Send", "confirm your answer")}</p>}
      {transcript && (
        <p>
          Heard “{transcript}” · {choice ? "Check before confirming." : "Choose a response below."}
        </p>
      )}
      {p.error && <p role="alert">{p.error}</p>}
      {p.blocked && <p role="alert">Review the pending edit in the station form first.</p>}
      {held ? (
        <>
          <p>
            Refer this deviation to a supervisor. Correct transcription errors only against a new reference.
          </p>
          <button disabled={p.busy} onClick={p.close}>
            Return to referral controls
          </button>
        </>
      ) : (
        <>
          {!initial && (
            <>
              {needs && (
                <label>
                  Sample index
                  <input
                    aria-label="Guided index"
                    inputMode="numeric"
                    maxLength={3}
                    value={p.reading}
                    onChange={(e) => p.enter(e.target.value)}
                  />
                </label>
              )}
              {!needs && d?.comparison && (
                <label>
                  Compare competing observations
                  <input
                    aria-label="Guided comparison"
                    maxLength={160}
                    value={p.comparison}
                    onChange={(e) => p.contrast(e.target.value)}
                  />
                </label>
              )}
              <label>
                Reference for this observation
                <input
                  aria-label="Guided reference"
                  maxLength={160}
                  value={p.evidence}
                  onChange={(e) => p.note(e.target.value)}
                />
              </label>
            </>
          )}
          <div className="tm-choices">
            {needs ? (
              <button
                className="tm-start"
                disabled={!ready || !validRef || !/^(?:0|[1-9]\d?|100)$/.test(p.reading)}
                onClick={() => save("measure")}
              >
                Confirm index
              </button>
            ) : (
              <>
                {Object.entries(commands).map(([name, op]) => (
                  <button
                    key={op}
                    disabled={!ready}
                    aria-pressed={choice === op}
                    onClick={() => {
                      hear("");
                      select(op);
                    }}
                  >
                    {name === "non standard" ? "Non-standard" : name[0].toUpperCase() + name.slice(1)}
                  </button>
                ))}
                {choice && (
                  <>
                    <small>
                      {choice === "pause"
                        ? "Save a pause for another observation."
                        : choice === "exclude"
                          ? "Rule out this hypothesis and check the next station, or refer if no path remains."
                          : choice === "support"
                            ? "Record supporting evidence for human review. No machine action will run."
                            : "Proceed to the published station checks."}
                    </small>
                    <button
                      className="tm-start"
                      disabled={!ready || (!initial && choice !== "pause" && (!validRef || !compare))}
                      onClick={() => save(choice)}
                    >
                      Confirm answer
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </>
      )}
    </dialog>
  );
}

// A rehearsal deliberately has no case identifier or write callback.
export function Rehearsal({
  paths,
  close,
  speak,
}: {
  paths: Path[];
  close: () => void;
  speak: (text: string) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [index, next] = useState(0),
    [finding, mark] = useState("");
  const station = paths[index];
  useEffect(() => {
    const d = modal.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog className="tm-guide" aria-label="Inspection rehearsal" ref={modal} onCancel={close}>
      <header>
        <small>
          PREVIEW · {index + 1} OF {paths.length}
        </small>
        <button aria-label="Leave preview" onClick={close}>
          <X size={16} />
        </button>
      </header>
      <h2>{station.component}</h2>
      <StationStrip active={station.component} />
      <p>{station.inspection}</p>
      <button onClick={() => speak(station.inspection)}>
        <Volume2 size={16} />
        Read check
      </button>
      <div className="tm-range" aria-live="polite">
        <b>
          {finding === "review"
            ? "Request independent review"
            : finding === "issue"
              ? "Possible deviation"
              : "Is this station on standard?"}
        </b>
        {finding === "issue" && (
          <p>
            {station.action} {station.verification}
          </p>
        )}
        {finding === "review" && (
          <p>Keep the cause open. Request a sample and reference before drawing conclusions.</p>
        )}
      </div>
      <small>
        Training only · no observation saved. A measured case and new reports are required for verification.
      </small>
      <div className="tm-choices">
        {!finding ? (
          <>
            <button onClick={() => (index + 1 < paths.length ? next(index + 1) : mark("review"))}>
              On standard
            </button>
            <button onClick={() => mark("issue")}>Non-standard</button>
            <button onClick={() => mark("review")}>Unsure</button>
          </>
        ) : (
          <>
            {finding === "issue" && (
              <button
                onClick={() => {
                  if (index + 1 < paths.length) {
                    next(index + 1);
                    mark("");
                  } else mark("review");
                }}
              >
                Still persists
              </button>
            )}
            <button onClick={() => mark("")}>Recheck station</button>
            <button className="tm-start" onClick={close}>
              Return to case selection
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
