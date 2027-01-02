import { useState, useEffect, useCallback } from "react";
import { AreaBox, type Atlas } from "./EquipmentViews";
import { areaTransform, describe } from "./inspectionMap";
import {
  exchange,
  caseStatus,
  changeText,
  missingRecheck,
  SavedRecheck,
  type State,
  type Case,
} from "./ReferenceReview";
import { pct119 as pct } from "./coordination";

export function useGuidance(enabled: boolean, machine: string) {
  const [state, set] = useState<State>(),
    [busy, wait] = useState(false),
    [err, error] = useState(""),
    [id, pick] = useState("");
  const cases =
    state?.cases.filter((c) => c.machine === machine && c.focus) || [];
  const c = cases.find((item) => item.id === id);
  const refresh = useCallback(async () => {
    try {
      const s = await exchange<State>("state");
      error("");
      set((old) => (old && old.version > s.version ? old : s));
    } catch {
      set(undefined);
      error("Library unavailable. Check access and refresh.");
    }
  }, []);
  useEffect(() => {
    if (enabled) void refresh();
    else set(undefined);
  }, [enabled]);
  useEffect(() => {
    if (
      !enabled ||
      !id ||
      busy ||
      (c &&
        ![
          "Awaiting evidence",
          "Independent review required",
          "Verified in rehearsal",
        ].includes(c.status))
    )
      return;
    // Keep the assigned check fresh after a second operator reviews the evidence.
    let reading = false;
    const sync = async () => {
      if (document.hidden || reading) return;
      reading = true;
      try {
        await refresh();
      } finally {
        reading = false;
      }
    };
    const timer = window.setInterval(
      sync,
      c?.status === "Awaiting evidence" && !c.missing ? 2000 : 10000,
    );
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [enabled, id, c?.status, c?.missing, busy]);
  async function send(op: string, extra: object = {}) {
    if (!state || busy || (!c && op !== "begin")) return;
    wait(true);
    error("");
    try {
      const next = await exchange<State>("change", {
        op,
        token: crypto.randomUUID(),
        version: state.version,
        ...(op === "begin"
          ? { machine, revision: state.book.rev }
          : { row: c!.row, case: c!.id, revision: c!.rev }),
        ...extra,
      });
      set(next);
      if (op === "begin") pick(next.cases[0].id);
    } catch {
      await refresh();
      error(
        "The record changed or the request failed. Check the latest step before retrying.",
      );
    } finally {
      wait(false);
    }
  }
  async function ask(question: string) {
    if (!state || !c) return "Choose the channel and defect first.";
    const a = await exchange<{ text: string; row: number; rev: string }>(
      "question",
      { case: c.id, question, version: state.version },
    );
    return a.rev === c.rev && a.row === c.row
      ? a.text
      : "Refresh the investigation.";
  }
  return { state, busy, err, c, cases, send, pick, ask, refresh, machine };
}
type Guide = ReturnType<typeof useGuidance>;
function Reading({
  g,
  r,
  drafts,
  inspection,
}: {
  g: Guide;
  r: Case["current"];
  drafts: Map<string, string>;
  inspection: Inspection;
}) {
  const recheck = g.c!.status === "Deviation";
  const rule = r.rule as typeof r.rule & {
    low?: string;
    high?: string;
    due?: string;
  };
  const unit = rule.unit || "";
  const { inner, side, readingKey, question, setInner } = inspection;
  const [value, record] = useState(() => drafts.get(readingKey) || "");
  const [confirmed, confirm] = useState(false);
  const numeric = !!unit && ["range", "interval"].includes(rule.kind);
  if (recheck && (!r.action.trim() || (!numeric && rule.kind !== "check")))
    return <p>Missing action or limit. Request a technical review.</p>;
  const values = inner ? [inner, value] : [value];
  const next = side === "inner";
  const valid = /^\d{1,7}(?:\.\d{1,6})?$/.test(value);
  const ready = numeric ? !next && valid : confirmed;
  const pass =
    ready &&
    (!numeric ||
      values.every((v) =>
        rule.kind === "range"
          ? Number(rule.low) <= Number(v) && Number(v) <= Number(rule.high)
          : Number(v) < Number(rule.due),
      ));
  const check = (observation: string) =>
    g.send("check", { value: observation, unit, outer: "" });
  return (
    <div className={recheck ? "repeat" : undefined}>
      {recheck ? <strong>Recheck · {r.reference}</strong> : null}
      {(!recheck || r.paired) && <h3>{question}</h3>}
      {rule.kind === "check" && !recheck ? (
        <div className="uc-row">
          <button onClick={() => check("standard")}>Standard</button>
          <button onClick={() => check("deviation")}>Non-standard</button>
        </div>
      ) : unit || recheck ? (
        <form
          className={recheck ? "repeat" : "uc-row"}
          onSubmit={(e) => {
            e.preventDefault();
            if (next) {
              if (!valid) return;
              drafts.set(readingKey, value);
              setInner(value);
              return;
            }
            if (recheck && !pass) return;
            if (unit && !valid) return;
            g.send(recheck ? "complete" : "check", {
              value: unit ? inner || value : "standard",
              outer: inner ? value : "",
              unit,
            });
          }}
        >
          {inner && (
            <>
              <span>
                Inner · {inner} {unit}
              </span>
              <button
                type="button"
                onClick={() => {
                  drafts.delete(readingKey);
                  setInner("");
                }}
              >
                Edit inner reading
              </button>
            </>
          )}
          {unit ? (
            <label>
              {recheck
                ? "New " + (side || "reading")
                : side === "inner"
                  ? "Inner"
                  : side === "outer"
                    ? "Outer"
                    : "Reading"}{" "}
              <input
                name={inner ? "outer" : "reading"}
                value={value}
                onChange={(e) => {
                  drafts.set(readingKey, e.currentTarget.value);
                  record(e.currentTarget.value);
                }}
                inputMode="decimal"
                required
                pattern="[0-9]{1,7}([.][0-9]{1,6})?"
              />{" "}
              {unit}
            </label>
          ) : (
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => confirm(e.target.checked)}
              />{" "}
              Rechecked on standard
            </label>
          )}
          {recheck && ready && (
            <small>
              {pass
                ? "Recheck OK · verify with new reports"
                : "Still outside standard · recheck or escalate"}
            </small>
          )}
          <button
            className="uc-primary"
            disabled={next ? !valid : recheck && !pass}
          >
            {next
              ? "Next · Outer reading"
              : recheck
                ? "Action completed in rehearsal"
                : "Check reading"}
          </button>
        </form>
      ) : (
        <p>Standard unclear. Escalate for review.</p>
      )}
      {!recheck && (
        <button onClick={() => check("unknown")}>Unable to verify</button>
      )}
    </div>
  );
}
const rate = (p: Case["points"][number]) =>
  (p.minute ? "+" + p.minute + " min" : "Baseline") +
  " · waste " +
  pct((100 * p.waste) / p.production) +
  " · defects " +
  pct((100 * p.defects) / p.sample);
// Reconstruct from the saved case, including attempts superseded by advance().
function ActionHistory({ c }: { c: Case }) {
  const journal = c.journal ?? [];
  const attempts = journal.flatMap((event, i) => {
    const proof = event.correction;
    if (event.op !== "complete" || !proof || proof.rev !== c.rev) return [];
    const later = journal.slice(i + 1).filter((e) => e.row === event.row);
    const failed = later.find(
      (e) => e.op === "return" || e.op === "persistent",
    );
    const verified = later.some((e) => e.op === "verify");
    const outcome = failed
      ? failed.op === "return"
        ? "Loss returned"
        : "Loss persists"
      : verified
        ? "Verified in rehearsal"
        : event.row !== c.row
          ? "Review needed"
          : c.missing
            ? "Report delayed"
            : c.status === "Awaiting evidence"
              ? "Monitoring"
              : "Review pending";
    return [
      <li
        key={i}
        data-outcome={failed ? "failed" : verified ? "verified" : "open"}
      >
        <div>
          <strong>{proof.part}</strong>
          <b>{outcome}</b>
        </div>
        <span>{proof.action}</span>
        <small>
          <em>Recheck passed</em> · {changeText(proof)}
        </small>
      </li>,
    ];
  });
  return attempts.length ? (
    <section aria-label="Action history" className="action-history">
      <h4>Action history</h4>
      <ol>{attempts.reverse()}</ol>
    </section>
  ) : null;
}
// Keep one source of truth for the card, image, speech and dictated readings.
// A confirmation belongs to one visit to one pinned row, never to a component name.
export function useInspection(
  atlas: Atlas,
  c: Case | undefined,
  active: boolean,
) {
  const target = atlas.map.target(c?.current.part ?? "");
  const key = c
    ? JSON.stringify([
        c.machine,
        c.channel,
        c.family,
        c.id,
        c.rev,
        c.row,
        target.name,
        target.view?.key,
      ])
    : "";
  const [located, confirm] = useState("");
  const [broken, fail] = useState("");
  const failed = !!key && broken === key;
  const confirmationKey = key + (failed ? "/failed" : "");
  // Inner and outer belong to a single observation. Never reuse the original
  // measurement to prove a correction, or send a half pair to the service.
  const visit = JSON.stringify([confirmationKey, c?.status]);
  const [first, save] = useState({ visit: "", value: "" });
  const inner = c?.current.paired && first.visit === visit ? first.value : "";
  const side = c?.current.paired ? (inner ? "outer" : "inner") : "";
  const readingKey = JSON.stringify([
    c?.id,
    c?.rev,
    c?.row,
    c?.status,
    side,
    inner,
  ]);
  const rule = c?.current.rule;
  const question = side
    ? "What is the " +
      (c?.status === "Deviation" ? "new " : "") +
      side +
      " reading in " +
      rule?.unit +
      "?"
    : rule?.kind === "check"
      ? "Does it meet this standard?"
      : rule?.kind === "interval"
        ? "How many " +
          (rule.unit === "min"
            ? "minutes"
            : rule.unit === "running h"
              ? "running hours"
              : "hours") +
          " since the last confirmed service?"
        : rule?.unit
          ? "What reading did you observe in " + rule.unit + "?"
          : "Request review.";
  useEffect(() => {
    save({ visit: "", value: "" });
  }, [visit, active]);
  useEffect(() => {
    confirm("");
    fail("");
  }, [key, active]);
  const needsConfirmation = !!(
    active &&
    c?.mine &&
    ["Inspect", "Deviation"].includes(c.status) &&
    (!target.point || failed) &&
    located !== confirmationKey
  );
  const description =
    failed || !target.view ? "No location shown" : describe[target.status];
  const prompt =
    target.name +
    ". " +
    description +
    ". Confirm the component location or request review.";
  return {
    target,
    key,
    inner,
    side,
    question,
    readingKey,
    setInner: (value: string) => save({ visit, value }),
    failed,
    description,
    prompt,
    needsConfirmation,
    confirm: () => confirm(confirmationKey),
    onError: () => fail(key),
  };
}
type Inspection = ReturnType<typeof useInspection>;

function Zone({
  inspection,
  standard,
  parts,
}: {
  inspection: Inspection;
  standard?: string;
  parts: string[];
}) {
  const { target, failed, description, onError } = inspection;
  const { name: part, point, area, view } = target;
  const [zoom, set] = useState<boolean>();
  const focusable = !!(area || point);
  useEffect(() => {
    if (
      !focusable ||
      zoom !== undefined ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const timer = window.setTimeout(() => set(true), 550);
    return () => window.clearTimeout(timer);
  }, [focusable, zoom]);
  const left = (point?.x ?? 0.5) * 100 + "%",
    top = (point?.y ?? 0.5) * 100 + "%";
  return (
    <figure className="zone" aria-label="Inspection zone">
      {part && (
        <div className="focus-part">
          <strong>{part}</strong>
          <small>
            {standard ? "Standard · " + standard : "Standard unavailable"}
          </small>
        </div>
      )}
      {view && !failed ? (
        <button
          type="button"
          aria-label={
            point
              ? "Highlighted " + part
              : area
                ? "Review area " + part
                : "Machine overview"
          }
          aria-pressed={!!zoom}
          disabled={!focusable}
          onClick={() => set(!zoom)}
        >
          <span
            style={
              zoom
                ? area
                  ? areaTransform(area)
                  : {
                      transformOrigin: left + " " + top,
                      transform: "scale(1.8)",
                    }
                : undefined
            }
          >
            <img
              alt={view.title}
              src={"/api/v1/studio/equipment-views/" + view.key}
              onError={onError}
            />
            {point && <i className="focus-pin" style={{ left, top }} />}
            {area && <AreaBox area={{ ...area, name: part }} />}
          </span>
        </button>
      ) : (
        <small>View unavailable</small>
      )}
      {!part && (
        <div className="parts">
          {parts.map((n) => (
            <small key={n}>{n}</small>
          ))}
        </div>
      )}
      <figcaption aria-live="polite">
        {!view || failed
          ? "No location shown"
          : !part
            ? "Machine overview"
            : point
              ? part
              : area
                ? description + " · Confirm on site"
                : description + " · overview"}
        {view &&
          !failed &&
          focusable &&
          " · " + (zoom ? "Full view" : "Zoom in")}
      </figcaption>
    </figure>
  );
}
export function Guided({
  drafts,
  dictated,
  linked,
  route,
  suggestion,
  g,
  focus,
  atlas,
  inspection,
  tag,
}: {
  drafts: Map<string, string>;
  dictated: number;
  linked: boolean;
  route: { channel: number; family: string };
  suggestion?: import("./incidents").Route;
  g: Guide;
  focus: string;
  atlas: Atlas;
  inspection: Inspection;
  tag: string;
}) {
  const { state, c, send, machine } = g;
  const [checked, confirm] = useState(!!c || linked);
  const [hint, setHint] = useState(route.family);
  const [channel, ch] = useState(route.channel),
    [stream, choose] = useState("normal");
  const [override, edit] = useState(false);
  const proposed = override ? undefined : suggestion;
  const rows =
    state?.book.rows.filter((r) => r.machines.includes(machine)) || [];
  const families = [
    ...new Set(rows.filter((r) => r.channel === channel).map((r) => r.family)),
  ];
  const r = c?.current;
  const { needsConfirmation, target } = inspection;
  const reading = r && c?.mine && !needsConfirmation && (
    <Reading
      key={inspection.readingKey + "/" + dictated}
      inspection={inspection}
      drafts={drafts}
      g={g}
      r={r}
    />
  );
  useEffect(() => {
    if (r && !atlas.locate(r.part, true)) atlas.select("");
  }, [c?.id, c?.rev, r?.id, atlas.views]);
  if (!state) return <p>{g.err || "Loading reference…"}</p>;
  const last = c?.journal?.at(-1);
  const result = last?.op === "check" ? c?.history.at(-1)?.result : undefined;
  return (
    <div className="technical">
      <div className="diagram">
        <small>
          {machine} ·{" "}
          {r && c
            ? "Channel " + c.channel + " · Inspection"
            : "Transformation points"}
        </small>
        <Zone
          inspection={inspection}
          standard={r?.reference}
          key={inspection.key}
          parts={[
            ...new Set(
              rows
                .filter(
                  (a) =>
                    a.channel ===
                      (c?.channel || proposed?.channel || channel) &&
                    a.family === (c?.family || proposed?.family || hint),
                )
                .map((a) => atlas.map.canonical(a.part)),
            ),
          ]}
        />
      </div>
      {needsConfirmation && (
        <div
          className="location-choice"
          role="group"
          aria-label="Confirm location"
        >
          <button
            disabled={g.busy}
            className="uc-primary"
            aria-label="Confirm component location"
            onClick={inspection.confirm}
          >
            Confirm location
          </button>
          <button
            disabled={g.busy}
            aria-label="Location unclear · Request review"
            onClick={() => send("escalate")}
          >
            Request review
          </button>
        </div>
      )}
      <fieldset
        key={c ? c.id + c.row + c.status : "select"}
        role="dialog"
        aria-label="Technical check"
        disabled={g.busy}
        className="uc-guide"
      >
        {g.err && <p role="alert">{g.err}</p>}
        {!c ? (
          <>
            <small>
              {machine} · {focus} → Technical review
            </small>
            {g.cases.length > 0 && (
              <details>
                <summary>Resume a rehearsal ({g.cases.length})</summary>
                {g.cases.map((v) => (
                  <button key={v.id} onClick={() => g.pick(v.id)}>
                    #{v.id.slice(-6)} · Ch {v.channel} · {v.family} ·{" "}
                    {caseStatus(v)}
                  </button>
                ))}
              </details>
            )}
            {tag && <p>Signal · {tag}</p>}
            {proposed && (
              <div className="suggested">
                <b>
                  Suggested · {proposed.family}
                  {proposed.channel ? " · Channel " + proposed.channel : ""}
                </b>
                <small>
                  {linked
                    ? "Selected for this rehearsal · Confirm your observation"
                    : "Report and library match · Confirm against your sample"}
                </small>
                <button
                  onClick={() => {
                    edit(true);
                    ch(0);
                    setHint("");
                  }}
                >
                  Choose manually
                </button>
              </div>
            )}
            {!checked ? (
              <>
                <h3>Have you checked the Action Library for this defect?</h3>
                <div className="uc-row">
                  <button onClick={() => confirm(true)}>Yes, continue</button>
                  <button onClick={() => confirm(true)}>
                    Check it with me
                  </button>
                </div>
              </>
            ) : !channel && !proposed?.channel ? (
              <>
                <h3>Which channel did you observe?</h3>
                <div className="uc-row">
                  {[
                    ...new Set(
                      rows
                        .filter(
                          (x) =>
                            !(proposed?.family || hint) ||
                            x.family === (proposed?.family || hint),
                        )
                        .map((x) => x.channel),
                    ),
                  ].map((n) => (
                    <button key={n} onClick={() => ch(n)}>
                      Channel {n}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                {!proposed?.channel && (
                  <button
                    onClick={() => {
                      ch(0);
                      setHint("");
                    }}
                  >
                    ← Channel {channel}
                  </button>
                )}
                <h3>
                  {proposed
                    ? "Confirm the observed defect"
                    : "Which defect was observed?"}
                </h3>
                <div className="uc-row">
                  {(proposed ? [proposed.family] : [...families])
                    .filter((f) => !hint || hint === f)
                    .sort((a, b) => Number(b === tag) - Number(a === tag))
                    .map((family) => (
                      <button
                        key={family}
                        onClick={() =>
                          send("begin", {
                            channel: proposed?.channel || channel,
                            family,
                            focus,
                            stream,
                          })
                        }
                      >
                        {proposed ? "Confirm · " : ""}
                        {family}
                      </button>
                    ))}
                </div>
                <details>
                  <summary>Simulation settings</summary>
                  <label>
                    Test feed{" "}
                    <select
                      value={stream}
                      onChange={(e) => choose(e.target.value)}
                    >
                      <option value="normal">Standard replay</option>
                      <option value="late">Delayed report</option>
                      <option value="persistent">Persistent defect</option>
                    </select>
                  </label>
                </details>
              </>
            )}
            {!rows.length && (
              <p>
                No matching reference for this machine. Escalate for mapping.
              </p>
            )}
          </>
        ) : (
          r && (
            <>
              <small>
                {machine} · Channel {c.channel} · {c.family}
              </small>
              {result && (
                <p
                  role="status"
                  className="verdict"
                  data-ok={result === "standard" || result === "not due"}
                >
                  {result === "standard" || result === "not due"
                    ? "OK · " +
                      (c.status === "Inspect"
                        ? "Next check"
                        : "No further checks")
                    : result === "deviation" || result === "due"
                      ? "Needs adjustment"
                      : "Unable to verify · Request review"}
                </p>
              )}
              <h3
                className={
                  caseStatus(c) === "Verified in rehearsal" ? "recovered" : ""
                }
              >
                {target.name} · {caseStatus(c)}
              </h3>
              {c.status === "Inspect" && (
                <>
                  <small>
                    Step {c.history.length + 1} · Possible cause · {r.cause}
                  </small>
                  <p>{r.inspection}</p>
                  <strong>Standard · {r.reference}</strong>
                  {r.flags.length > 0 && (
                    <p>
                      Source flagged. Confirm with a reviewer before operational
                      use.
                    </p>
                  )}
                  {reading}
                </>
              )}
              {c.status === "Deviation" && !needsConfirmation && (
                <>
                  <p>Next action for review · {r.action}</p>
                  {reading}
                </>
              )}
              <SavedRecheck c={c} />
              <ActionHistory c={c} />
              {c.points.length > 0 && (
                <>
                  <progress
                    aria-label="Evidence reports"
                    max={2}
                    value={c.points.length - 1}
                  />
                  <small>Separate training feed · 15 min per 8 seconds</small>
                  {c.points.map((p) => (
                    <p key={p.report}>{rate(p)}</p>
                  ))}
                </>
              )}
              {c.status === "Awaiting evidence" &&
                !missingRecheck(c) &&
                (c.missing ? (
                  <>
                    <p>Missing report. Verification paused.</p>
                    {c.mine && (
                      <button onClick={() => send("recover")}>
                        Replay delayed report
                      </button>
                    )}
                  </>
                ) : (
                  <p role="status">
                    Action recorded. Checking both rates at +15 and +30 minutes.
                    This case stays open.
                  </p>
                ))}
              {c.status === "Independent review required" &&
                !missingRecheck(c) && (
                  <>
                    <p>
                      Both rates improved twice. A different reviewer must
                      confirm.
                    </p>
                    {!c.mine && (
                      <button onClick={() => send("verify")}>
                        Confirm rehearsal evidence
                      </button>
                    )}
                  </>
                )}
              {c.status === "Verified in rehearsal" && (
                <button onClick={() => send("return")}>
                  Report recurrence
                </button>
              )}
              {["Reinvestigate", "Escalated"].includes(c.status) && (
                <p>Technical review required. No automatic resolution.</p>
              )}
              {c.journal?.at(-1)?.op === "persistent" && (
                <p role="status">
                  The defect persisted. I excluded the previous component and
                  checked for another supported cause.
                </p>
              )}
              <div className="uc-row">
                <button onClick={() => g.pick("")}>Other investigations</button>
                <button onClick={g.refresh}>Refresh evidence</button>
                {c.mine &&
                  !needsConfirmation &&
                  [
                    "Inspect",
                    "Deviation",
                    "Awaiting evidence",
                    "Independent review required",
                  ].includes(c.status) && (
                    <button onClick={() => send("escalate")}>
                      {c.status === "Deviation"
                        ? "Still persists · Escalate"
                        : "Escalate"}
                    </button>
                  )}
              </div>
            </>
          )
        )}
      </fieldset>
    </div>
  );
}
export function CaseSignal({ entry: c }: { entry: Case }) {
  const last = c.journal?.at(-1)?.op;
  const [tone, message] = missingRecheck(c)
    ? ["held", "New check required"]
    : c.status === "Awaiting evidence"
      ? c.missing
        ? ["held", "Report delayed · Verification paused"]
        : c.points.length === 2
          ? ["progress", "Both rates improved · 1/2"]
          : ["held", "Monitoring · 0/2"]
      : c.status === "Independent review required"
        ? ["progress", "Both rates improved · 2/2 · Review pending"]
        : c.status === "Verified in rehearsal"
          ? ["verified", "Recovery verified"]
          : last === "return" ||
              last === "persistent" ||
              c.status === "Reinvestigate"
            ? ["high", "Recheck required"]
            : c.status === "Deviation"
              ? ["high", "Deviation confirmed"]
              : ["", ""];
  if (!message) return null;
  return (
    <div
      role="status"
      aria-label="Rehearsal progress"
      className="case-progress"
      data-tone={tone}
    >
      {c.machine} · Rehearsal · {message}
    </div>
  );
}
export function events(c?: Case) {
  return (
    c?.journal?.map((e) => ({
      stamp: e.stamp,
      text:
        "Action " +
        e.row +
        " · " +
        (e.op === "return" ? "recurrence" : e.op) +
        " · " +
        [
          e.actor,
          e.correction &&
            [
              e.correction.part,
              e.correction.action,
              changeText(e.correction),
              e.correction.reference,
              e.correction.after.result,
            ].join(" · "),
          e.value &&
            e.value !== e.result &&
            [e.value, e.unit].filter(Boolean).join(" "),
          e.result?.toLowerCase() !== e.status.toLowerCase() && e.result,
          e.point && rate(e.point),
          e.status,
        ]
          .filter(Boolean)
          .join(" · "),
    })) || []
  );
}
