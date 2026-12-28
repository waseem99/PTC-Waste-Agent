import { useState, useEffect } from "react";
import type { Pulse } from "./continuity";
import { message, threshold, pointLabel } from "./continuity";
import { request } from "./auth";
import { fmt, date } from "./presentation";
import type { Equipment } from "./main";
import "./follow.css";
export function Progress({ p }: { p: Pulse }) {
  const max = Math.max(1, ...p.points.map((h) => (100 * h.waste) / h.production));
  return (
    <section className="fp" aria-label="Action evidence">
      <b>{message(p)}</b>
      {p.recurring && <p className="st-caution">Linked recurrence · manual review required</p>}
      {p.target && <p>{threshold(p)}</p>}
      {p.reason !== p.status && p.reason !== "continue_investigation" && (
        <p>{p.reason.replaceAll("_", " ")}</p>
      )}
      {p.points.map((h, i) => (
        <div className="fp-report" key={h.report}>
          <span>{i ? "After " + i : "Baseline"}</span>
          <div>
            <div className="fp-bar" style={{ width: ((100 * h.waste) / h.production / max) * 100 + "%" }} />
            <small>{pointLabel(h)}</small>
          </div>
          <strong>
            {p.tag} × {fmt(h.quantity)}
          </strong>
        </div>
      ))}
      {!!p.points.length && (
        <details>
          <summary>Report references</summary>
          {p.points.map((h) => (
            <p key={h.report}>
              {h.report} · {h.source}
            </p>
          ))}
        </details>
      )}
    </section>
  );
}
type Records = Record<string, Pulse>;
type Group = { machine: Equipment; records?: Records };
export function FollowUp({
  items,
  role,
  open,
  investigate,
  compact = false,
}: {
  items: Equipment[];
  role: string;
  open: (id: string, cid: string) => void;
  investigate: (id: string, cid: string) => void;
  compact?: boolean;
}) {
  const [data, set] = useState<Group[]>([]),
    [changed, notify] = useState(false),
    [seq, refresh] = useState(0);
  useEffect(() => {
    let live = true,
      previous = "",
      pending = false;
    const scan = async () => {
      if (!live || pending || document.hidden) return;
      pending = true;
      const next = await Promise.all(
        items.map(async (machine) => {
          try {
            const result = await request<{ equipment_id: string; pulse: Records }>(
              "/studio/pulse?" + new URLSearchParams({ equipment_id: machine.id, role }),
            );
            if (result.equipment_id !== machine.id) throw Error();
            return { machine, records: result.pulse };
          } catch {
            return { machine };
          }
        }),
      );
      pending = false;
      if (!live) return;
      const version = JSON.stringify(next);
      if (previous && version !== previous) notify(true);
      previous = version;
      set(next);
    };
    scan();
    const timer = setInterval(scan, 30000);
    document.addEventListener("visibilitychange", scan);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", scan);
    };
  }, [items, role, seq]);
  const priority = [
    "recurrence",
    "reassess",
    "deviation",
    "withdrawn",
    "changed",
    "refer",
    "wait",
    "missing",
    "compare",
    "decision",
    "review",
    "submit",
  ];
  const rank = (status: string) => (priority.includes(status) ? priority.indexOf(status) : priority.length);
  const tasks = data
    .flatMap((g) => Object.entries(g.records ?? {}).map(([id, p]) => ({ id, p, line: g.machine })))
    .sort((a, b) => rank(a.p.status) - rank(b.p.status));
  const top = tasks[0];
  if (compact)
    return top && priority.includes(top.p.status) ? (
      <button
        className="sp-prompt"
        onClick={() => (top.p.case_status === "closed" ? open : investigate)(top.line.id, top.id)}
      >
        {top.line.name} · {message(top.p)} Review follow-up →
      </button>
    ) : null;
  return (
    <section className="fp-board" aria-label="Fleet follow-up">
      <div className="st-actions">
        <h3>Case follow-up</h3>
        <button onClick={() => refresh((n) => n + 1)}>Check now</button>
      </div>
      <small>All dates · scoped technical sessions · rechecked every 30 seconds while visible</small>
      {changed && (
        <p role="status" className="st-caution">
          Evidence or case status changed. Review the current result.
        </p>
      )}
      <div className="fp-lines">
        {data.map(({ machine, records }) => {
          const rows = Object.values(records ?? {});
          return (
            <section className="fp" key={machine.id}>
              <b>{machine.name}</b>
              <strong>{records ? rows.length : "—"}</strong>
              <small>
                {records
                  ? rows.filter((p) => priority.includes(p.status)).length + " flagged"
                  : "Unavailable"}
              </small>
            </section>
          );
        })}
      </div>
      {data.length === 0 ? (
        <p>Checking cases…</p>
      ) : tasks.length === 0 ? (
        <p>No linked reviews visible on available lines.</p>
      ) : null}
      {tasks.map(({ id, p, line }) => (
        <article key={id} className="fp-entry">
          <div>
            <h3>
              {line.name} · {p.tag}
            </h3>
            <small>
              {date(p.starts_at + "Z")} · {p.case_status.replaceAll("_", " ")} · {p.action} · edition{" "}
              {p.edition}
            </small>
            <div className="st-actions">
              {p.case_status !== "closed" && (
                <button onClick={() => investigate(line.id, id)}>Resume investigation</button>
              )}
              <button onClick={() => open(line.id, id)}>View case</button>
            </div>
          </div>
          <Progress p={p} />
        </article>
      ))}
    </section>
  );
}
