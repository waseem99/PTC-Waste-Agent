import { useState, useEffect } from "react";
import { cleanName, type Atlas } from "./EquipmentViews";
import { exchange, type State, type Case } from "./ReferenceReview";
import { pct119 as pct } from "./coordination";

export function useGuidance(enabled: boolean, machine: string) {
  const [state, set] = useState<State>(),
    [busy, wait] = useState(false),
    [err, error] = useState(""),
    [id, pick] = useState("");
  const cases =
    state?.cases.filter((c) => c.machine === machine && c.focus) || [];
  const c = cases.find((item) => item.id === id);
  const refresh = async () => {
    try {
      const s = await exchange<State>("state");
      error("");
      set((old) => (old && old.version > s.version ? old : s));
    } catch {
      set(undefined);
      error("Library unavailable. Check access and refresh.");
    }
  };
  useEffect(() => {
    if (enabled) void refresh();
    else set(undefined);
  }, [enabled]);
  useEffect(() => {
    if (!c || c.status !== "Awaiting evidence" || c.missing || busy) return;
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [c?.id, c?.status, c?.missing, busy]);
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
function Reading({ g, r }: { g: Guide; r: Case["current"] }) {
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
function Zone({ atlas, part }: { atlas: Atlas; part?: string }) {
  const [zoom, set] = useState(true),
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
  const left = (point?.x ?? 0.5) * 100 + "%",
    top = (point?.y ?? 0.5) * 100 + "%";
  return (
    <figure className="zone" aria-label="Inspection zone">
      {view && !failed ? (
        <button
          type="button"
          aria-label={point ? "Highlighted " + part : "Machine overview"}
          aria-pressed={zoom}
          onClick={() => set(!zoom)}
        >
          <span
            style={{
              transformOrigin: left + " " + top,
              transform: zoom ? "scale(" + (point ? 1.8 : 1.1) + ")" : "none",
            }}
          >
            <img
              alt={view.title}
              src={"/api/v1/studio/equipment-views/" + view.key}
              onError={() => fail(true)}
            />
            {point && <i style={{ left, top }} />}
          </span>
        </button>
      ) : (
        <small>View unavailable</small>
      )}
      <figcaption>
        {!view || failed
          ? "No location shown"
          : point
            ? part
            : part
              ? "Location unconfirmed · overview"
              : "Machine overview"}
        {view && !failed && " · " + (zoom ? "Full view" : "Zoom in")}
      </figcaption>
    </figure>
  );
}
export function Guided({
  route,
  g,
  focus,
  atlas,
  tag,
}: {
  route: { channel: number; family: string };
  g: Guide;
  focus: string;
  atlas: Atlas;
  tag: string;
}) {
  const { state, c, send, machine } = g;
  const [checked, confirm] = useState(!!c);
  const [hint, setHint] = useState(route.family);
  const [channel, ch] = useState(route.channel),
    [stream, choose] = useState("normal");
  const rows =
    state?.book.rows.filter((r) => r.machines.includes(machine)) || [];
  const families = [
    ...new Set(rows.filter((r) => r.channel === channel).map((r) => r.family)),
  ];
  const r = c?.current;
  useEffect(() => {
    if (r && !atlas.locate(r.part)) atlas.select("");
  }, [c?.id, r?.id, atlas.views]);
  if (!state) return <p>{g.err || "Loading reference…"}</p>;
  const last = c?.journal?.at(-1);
  const result = last?.op === "check" ? c?.history.at(-1)?.result : undefined;
  return (
    <div className="technical">
      <Zone atlas={atlas} part={r?.part} key={r?.id} />
      <fieldset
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
                    #{v.id.slice(-6)} · Ch {v.channel} · {v.family} · {v.status}
                  </button>
                ))}
              </details>
            )}
            {tag && <p>Signal · {tag}</p>}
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
            ) : !channel ? (
              <>
                <h3>Which channel did you observe?</h3>
                <div className="uc-row">
                  {[
                    ...new Set(
                      rows
                        .filter((x) => !hint || x.family === hint)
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
                <button
                  onClick={() => {
                    ch(0);
                    setHint("");
                  }}
                >
                  ← Channel {channel}
                </button>
                <h3>Which defect was observed?</h3>
                <div className="uc-row">
                  {[...families]
                    .filter((f) => !hint || hint === f)
                    .sort((a, b) => Number(b === tag) - Number(a === tag))
                    .map((family) => (
                      <button
                        key={family}
                        onClick={() =>
                          send("begin", { channel, family, focus, stream })
                        }
                      >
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
                {machine} · Channel {c.channel} · {c.family} · #{c.id.slice(-6)}{" "}
                · {c.rev.slice(0, 8)}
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
                  c.status === "Verified in rehearsal" ? "recovered" : ""
                }
              >
                {r.part} · {c.status}
              </h3>
              {c.status === "Inspect" && (
                <>
                  <p>Possible cause · {r.cause}</p>
                  <p>{r.inspection}</p>
                  <strong>Standard · {r.reference}</strong>
                  {r.flags.length > 0 && (
                    <p>
                      Source flagged. Confirm with a reviewer before operational
                      use.
                    </p>
                  )}
                  {c.mine && <Reading key={r.id} g={g} r={r} />}
                </>
              )}
              {c.status === "Deviation" && (
                <>
                  <p>Next action for review · {r.action}</p>
                  {c.mine && (
                    <button
                      className="uc-primary"
                      onClick={() => send("complete")}
                    >
                      Action completed in rehearsal
                    </button>
                  )}
                </>
              )}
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
              {c.status === "Independent review required" && (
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
                    <button onClick={() => send("escalate")}>Escalate</button>
                  )}
              </div>
            </>
          )
        )}
      </fieldset>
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
        e.op +
        " · " +
        [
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
