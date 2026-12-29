import { useEffect, useState } from "react";
import type { Equipment } from "./main";
import { useAssisted } from "./Assisted";
import { Voice, useVoice } from "./Voice";
import { date, fmt } from "./presentation";
import { stamp, readShift } from "./shift";
import "./studio.css";
import { shiftIntent } from "./operatorRoutes";

type Props = {
  current: Equipment;
  items: Equipment[];
  end: string;
  role: string;
  open: (id: string) => void;
};
export function VerifiedOperator({ current, items, end, role, open }: Props) {
  const [reply, set] = useState({ text: "", source: "", turn: 0 });
  const [reading, wait] = useState(false);
  const voice = useVoice();
  const say = (text: string, source: string) => set((old) => ({ text, source, turn: old.turn + 1 }));
  const review = useAssisted(
    {
      eq: current.id,
      name: current.name,
      end,
      role,
      enabled: true,
      scope: [current.id, role, end].join("/"),
    },
    (_, text, source) => say(text, source),
  );
  const s = review.data,
    brief = s?.console,
    line = brief?.line;
  useEffect(() => {
    void review.begin();
  }, []);
  useEffect(() => {
    if (!s) set({ text: "", source: "", turn: 0 });
  }, [s]);
  const visible = s?.memory.pending.filter((r) => r.case_id) ?? [];
  async function ask(q: string) {
    if (!s || !line || reading) return;
    const forecast = shiftIntent(q, items);
    if (forecast?.kind === "unknown" || (forecast?.kind === "named" && forecast.id !== current.id))
      return say(
        "Select the permitted equipment before reviewing its shift.",
        "No change to the current scope.",
      );
    const v = q
      .trim()
      .toLowerCase()
      .replace(/[?.!]+$/, "");
    const reliability = /^(?:what is (?:the )?)?(?:mtbf|mean time between failures)$/.test(v);
    if (/^(?:guide me|start guided inspection|technical handoff|open case)$/.test(v)) {
      return say(
        visible.length
          ? "Choose the relevant case below to continue its saved checks."
          : "No visible pending case. Ask a manager to review assignments.",
        "Case changes require explicit confirmation.",
      );
    }
    if (!forecast && !reliability) return review.send(q);
    wait(true);
    try {
      const fresh = await readShift(current.id, end, role);
      if (fresh.snapshot !== s.snapshot) throw Error();
      if (forecast) {
        if (line.rate == null || line.state === "unknown" || !brief)
          return say("Insufficient shift coverage. Check the source reports.", "Shift to date");
        return say(
          current.name +
            " · " +
            (brief.estimate == null
              ? "No current projection."
              : "Shift end " + fmt(brief.estimate, true) + " by " + date(line.finish) + ".") +
            " Measured " +
            fmt(line.rate, true) +
            ".",
          date(line.start) + " – " + date(line.end) + " · " + line.waste + " / " + line.production,
        );
      }
      say(
        brief?.mtbf == null
          ? "MTBF unavailable. Check state coverage and qualifying stops."
          : "MTBF " + fmt(brief.mtbf) + " h · " + brief.failures + " distinct unplanned stops.",
        "Rolling 8h · " + stamp(s, 8) + " – " + stamp(s, 0),
      );
    } catch {
      review.close();
    } finally {
      wait(false);
    }
  }
  return (
    <section className="studio" aria-label="Signed-in operator console">
      <div className="review-head">
        <h2>{current.name} · Shift review</h2>
        <small>Signed in as {role} · Synthetic evidence only</small>
      </div>
      {line && s && (
        <>
          <div className="review-cards">
            {line.exchange?.map((a) => (
              <article key={a.agent}>
                <b>
                  {a.agent} → {a.to}
                </b>
                {a.text}
              </article>
            ))}
          </div>
          {line.rate != null ? (
            <p>
              Shift to date · {date(line.start)} – {date(line.end)} · {line.waste} / {line.production} ·{" "}
              <b>{fmt(line.rate, true)}</b>
            </p>
          ) : (
            <p role="status">Incomplete shift. Review missing reports before deciding.</p>
          )}
          <Voice
            voice={voice}
            line={current.id}
            ask={ask}
            busy={review.busy || reading}
            text={reply.text}
            assisted
            turn={reply.turn}
            technical={false}
          />
          <div className="st-actions">
            {["Shift end forecast", "MTBF", "Guide me"].map((q) => (
              <button disabled={review.busy || reading} key={q} onClick={() => ask(q)}>
                {q}
              </button>
            ))}
          </div>
          {reply.text && (
            <article aria-live="polite">
              <p>{reply.text}</p>
              <small>{reply.source}</small>
            </article>
          )}
          <h3>Resume a case</h3>
          <div className="review-cases">
            {visible.map((c) => (
              <button key={c.case_id} onClick={() => open(c.case_id!)}>
                {date(c.at)} · {c.status.replaceAll("_", " ")} · {c.case_id!.slice(0, 8)}
              </button>
            ))}
            {!visible.length && (
              <p>No pending case visible in this review. Use the case queue for all records.</p>
            )}
          </div>
        </>
      )}
      {review.panel}
    </section>
  );
}
