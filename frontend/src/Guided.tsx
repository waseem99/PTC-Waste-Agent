import { useState, useEffect, useCallback } from "react";
import { AreaBox, cleanName, type Atlas } from "./EquipmentViews";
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
}: {
  g: Guide;
  r: Case["current"];
  drafts: Map<string, string>;
}) {
  const prefix = g.c!.id + "/" + g.c!.rev + "/" + r.id + "/";
  const unit = r.rule.unit || "";
  const check = (value: string, outer = "") =>
    g.send("check", { value, unit, outer });
  return (
    <>
      <h3>
        {r.rule.kind === "interval"
          ? "How long since the last confirmed service?"
          : r.rule.kind === "check"
            ? "Does it meet this standard?"
            : "What reading did you observe?"}
      </h3>
      {r.rule.kind === "check" ? (
        <div className="uc-row">
          <button onClick={() => check("standard")}>Standard</button>
          <button onClick={() => check("deviation")}>Non-standard</button>
        </div>
      ) : unit ? (
        <form
          className="uc-row"
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            check(String(d.get("reading")), String(d.get("outer") || ""));
          }}
        >
          {(r.paired ? ["reading", "outer"] : ["reading"]).map((n) => (
            <label key={n}>
              {r.paired ? (n === "reading" ? "Inner" : "Outer") : "Reading"}{" "}
              <input
                name={n}
                defaultValue={drafts.get(prefix + n) || ""}
                onChange={(e) => drafts.set(prefix + n, e.currentTarget.value)}
                inputMode="decimal"
                required
                pattern="[0-9]{1,7}([.][0-9]{1,6})?"
              />{" "}
              {unit}
            </label>
          ))}
          <button className="uc-primary">Check reading</button>
        </form>
      ) : (
        <p>Standard unclear. Escalate for review.</p>
      )}
      <button onClick={() => check("unknown")}>Unable to verify</button>
    </>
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
function Zone({
  atlas,
  part,
  standard,
  parts,
}: {
  atlas: Atlas;
  part?: string;
  standard?: string;
  parts: string[];
}) {
  const [zoom, set] = useState(false),
    [failed, fail] = useState(false);
  const matches = (f: { name: string }) =>
    part && cleanName(f.name) === cleanName(part);
  const schematic = atlas.views.find((v) => v.key === "wireframe");
  const view =
    (schematic?.features.some(matches)
      ? schematic
      : part && atlas.matching(part)) ||
    schematic ||
    atlas.current;
  const candidates = view?.features.filter(matches) || [];
  const point = candidates.length === 1 ? candidates[0] : null;
  const area =
    part && !point && view === schematic ? atlas.areaFor(part) : undefined;
  useEffect(() => {
    if (!point || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    const h = window.setTimeout(() => set(true), 650);
    return () => window.clearTimeout(h);
  }, [point?.name, part]);
  const left = (point?.x ?? (area ? area.x + area.width / 2 : 0.5)) * 100 + "%",
    top = (point?.y ?? (area ? area.y + area.height / 2 : 0.5)) * 100 + "%";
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
          aria-pressed={zoom}
          disabled={!point}
          onClick={() => {
            if (point) set(!zoom);
          }}
        >
          <span
            style={{
              transformOrigin: left + " " + top,
              transform: zoom ? "scale(1.8)" : "none",
            }}
          >
            <img
              alt={view.title}
              src={"/api/v1/studio/equipment-views/" + view.key}
              onError={() => fail(true)}
            />
            {view === schematic &&
              parts
                .filter((n) => n !== part)
                .map((n) => {
                  const points = view.features.filter(
                    (f) => cleanName(f.name) === cleanName(n),
                  );
                  const area = atlas.areaFor(n);
                  if (points.length === 1)
                    return (
                      <i
                        key={n}
                        className="other-point"
                        title={n}
                        style={{
                          left: points[0].x * 100 + "%",
                          top: points[0].y * 100 + "%",
                        }}
                      />
                    );
                  return area ? (
                    <span
                      key={n}
                      className="other-area"
                      title={n + " · approximate"}
                      style={{
                        left: area.x * 100 + "%",
                        top: area.y * 100 + "%",
                        width: area.width * 100 + "%",
                        height: area.height * 100 + "%",
                      }}
                    />
                  ) : null;
                })}
            {point && <i className="focus-pin" style={{ left, top }} />}
            {area && <AreaBox area={area} />}
          </span>
        </button>
      ) : (
        <small>View unavailable</small>
      )}
      <div className="parts">
        {parts.map((n) => (
          <small data-active={part === n} key={n}>
            {n}
          </small>
        ))}
      </div>
      <figcaption>
        {!view || failed
          ? "No location shown"
          : point
            ? part
            : area
              ? part + " · Illustrative area · Confirm on site"
              : part
                ? "Location unconfirmed · overview"
                : "Machine overview"}
        {view && !failed && point && " · " + (zoom ? "Full view" : "Zoom in")}
      </figcaption>
    </figure>
  );
}
function Recheck({
  r,
  complete,
  drafts,
  prefix,
}: {
  r: Case["current"];
  complete: (reading: { value: string; outer: string; unit: string }) => void;
  drafts: Map<string, string>;
  prefix: string;
}) {
  const [ok, confirm] = useState(false);
  const [values, record] = useState<string[]>(() =>
    [0, 1].map((i) => drafts.get(prefix + i) || ""),
  );
  const rule = r.rule as typeof r.rule & {
    low?: string;
    high?: string;
    due?: string;
  };
  const pair = r.paired ? ["Inner", "Outer"] : ["Reading"];
  const numeric = !!rule.unit && ["range", "interval"].includes(rule.kind);
  if (!r.action.trim() || (!numeric && rule.kind !== "check"))
    return <p>Missing action or limit. Request a technical review.</p>;
  const ready = numeric
    ? pair.every((_, i) => /^\d{1,7}(?:\.\d{1,6})?$/.test(values[i] || ""))
    : ok;
  const pass =
    ready &&
    (!numeric ||
      pair.every((_, i) =>
        rule.kind === "range"
          ? Number(rule.low) <= Number(values[i]) &&
            Number(values[i]) <= Number(rule.high)
          : Number(values[i]) < Number(rule.due),
      ));
  return (
    <div className="repeat">
      <strong>Recheck · {r.reference}</strong>
      {numeric ? (
        pair.map((v, i) => (
          <label key={v}>
            New {v.toLowerCase()}{" "}
            <input
              inputMode="decimal"
              value={values[i] || ""}
              onChange={(e) => {
                const next = values.slice();
                next[i] = e.target.value;
                drafts.set(prefix + i, next[i]);
                record(next);
              }}
            />{" "}
            {rule.unit}
          </label>
        ))
      ) : (
        <label>
          <input
            type="checkbox"
            checked={ok}
            onChange={(e) => confirm(e.target.checked)}
          />{" "}
          Rechecked on standard
        </label>
      )}
      {ready && (
        <small>
          {pass
            ? "Recheck OK · verify with new reports"
            : "Still outside standard · recheck or escalate"}
        </small>
      )}
      <button
        disabled={!pass}
        className="uc-primary"
        onClick={() =>
          complete({
            value: numeric ? values[0] : "standard",
            outer: r.paired ? values[1] : "",
            unit: rule.unit || "",
          })
        }
      >
        Action completed in rehearsal
      </button>
    </div>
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
  const [located, confirmLocation] = useState("");
  const locationKey = c ? JSON.stringify([c.id, c.rev, c.row]) : "";
  const precise =
    r &&
    atlas
      .matching(r.part)
      ?.features.filter((p) => cleanName(p.name) === cleanName(r.part))
      .length === 1;
  const needsConfirmation = !!r && !precise && located !== locationKey;
  useEffect(() => {
    if (r && !atlas.locate(r.part)) atlas.select("");
  }, [c?.id, r?.id, atlas.views]);
  if (!state) return <p>{g.err || "Loading reference…"}</p>;
  const last = c?.journal?.at(-1);
  const result = last?.op === "check" ? c?.history.at(-1)?.result : undefined;
  return (
    <div className="technical">
      <div className="diagram">
        <small>{machine} · Transformation points</small>
        <Zone
          atlas={atlas}
          part={r?.part}
          standard={r?.reference}
          key={r?.id}
          parts={[
            ...new Set(
              rows
                .filter(
                  (a) =>
                    a.channel ===
                      (c?.channel || proposed?.channel || channel) &&
                    a.family === (c?.family || proposed?.family || hint),
                )
                .map((a) => a.part),
            ),
          ]}
        />
      </div>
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
                {r.part} · {caseStatus(c)}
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
                  {c.mine && needsConfirmation && (
                    <div className="uc-row">
                      <button onClick={() => confirmLocation(locationKey)}>
                        Confirm component location
                      </button>
                      <button onClick={() => send("escalate")}>
                        Location unclear · Request review
                      </button>
                    </div>
                  )}
                  {c.mine && !needsConfirmation && (
                    <Reading
                      key={r.id + "/" + dictated}
                      drafts={drafts}
                      g={g}
                      r={r}
                    />
                  )}
                </>
              )}
              {c.status === "Deviation" && (
                <>
                  <p>Next action for review · {r.action}</p>
                  {c.mine && (
                    <Recheck
                      r={r}
                      drafts={drafts}
                      prefix={locationKey + "/recheck/"}
                      complete={(reading) => send("complete", reading)}
                    />
                  )}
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
