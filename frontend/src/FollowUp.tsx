import { Outcome } from "./Team";
import { useState, useEffect, useRef } from "react";
import type { Pulse } from "./continuity";
import { message, threshold, pointLabel } from "./continuity";
import { request } from "./auth";
import { fmt, date } from "./presentation";
import type { Equipment } from "./main";
import "./follow.css";
import { type Group, triage, inspect } from "./arrival";
export function Progress({ p }: { p: Pulse }) {
  const max = Math.max(1, ...p.points.map((h) => (100 * h.waste) / h.production));
  return (
    <section className="fp" aria-label="Action evidence">
      <Outcome p={p} /> <b>{message(p)}</b>
      {p.recovery && <p className="st-caution">Next review · {p.recovery}</p>}
      {p.quality_check && (
        <p>
          Quality Agent · {p.tag} per hour · {p.quality_check.counts.join(" → ") || "Unavailable"} ·{" "}
          {p.quality_check.status.replaceAll("_", " ")}. Independent review required.
        </p>
      )}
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
          {p.quality_check?.sources.map((s) => (
            <p key={s}>Inspection · {s}</p>
          ))}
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
export function useFleet(items: Equipment[], role: string) {
  const [data, set] = useState<Group[]>([]),
    [changed, notify] = useState(false),
    [seq, refresh] = useState(0);

  // Reopening follow-up restarts polling. Retain the last completed snapshot
  // across that restart, but never compare different roles or machine scopes.
  const previous = useRef({ scope: "", version: "" });
  const scope = JSON.stringify([role, items.map((item) => item.id)]);
  useEffect(() => {
    if (previous.current.scope !== scope) {
      previous.current = { scope, version: "" };
      notify(false);
      set([]);
    }
    let live = true,
      pending = false,
      queued = false;
    const scan = async () => {
      if (!live || document.hidden) return;
      if (pending) {
        queued = true;
        return;
      }
      pending = true;
      const next = await Promise.all(
        items.map(async (machine) => {
          try {
            const result = await request<{
              equipment_id: string;
              pulse: Records;
              pending: Group["pending"];
              latest: Group["latest"];
            }>("/studio/pulse?" + new URLSearchParams({ equipment_id: machine.id, role }));
            if (result.equipment_id !== machine.id) throw Error();
            return { machine, records: result.pulse, pending: result.pending, latest: result.latest };
          } catch {
            return { machine };
          }
        }),
      );
      pending = false;
      if (!live) return;
      const version = JSON.stringify(next);
      const last = previous.current.version;
      if (last && version !== last) notify(true);
      previous.current = { scope, version };
      set(next);
      if (queued) {
        queued = false;
        void scan();
      }
    };
    scan();
    const timer = setInterval(scan, 30000);
    document.addEventListener("visibilitychange", scan);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", scan);
    };
  }, [items, role, seq, scope]);

  return {
    data,
    changed,
    check: () => {
      notify(false);
      refresh((n) => n + 1);
    },
    brief: triage(data, items.length),
  };
}
export function FollowUp({
  fleet,
  open,
  investigate,
  compact = false,
}: {
  fleet: ReturnType<typeof useFleet>;
  open: (id: string, cid: string) => void;
  investigate: (id: string, cid: string) => void;
  compact?: boolean;
}) {
  const { data, changed, check, brief } = fleet;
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
  const target = brief.leaders[0]?.group.machine;
  const top = brief.leaders.length === 1 ? tasks.find((t) => t.line.id === target?.id) : undefined;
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
        <button onClick={check}>Check now</button>
      </div>
      <small>All dates · scoped technical sessions · rechecked every 30 seconds while visible</small>
      {changed && (
        <p role="status" className="st-caution">
          Evidence or case status changed. Review the current result.
        </p>
      )}
      <section className="ad-branch" aria-label="Latest shift priorities">
        <b>{brief.text}</b>
        <p>
          Latest active reports, independent of the selected dates. Exceptions and recurrences come first,
          then rising rates and open work. Within each tier, compare excess waste at current output, then
          visible open cases. Ties stay visible.
        </p>
      </section>
      <div className="fp-lines">
        {data.map((g) => {
          const { machine, records } = g,
            c = inspect(g);
          const rows = Object.values(records ?? {});
          return (
            <section className="fp" key={machine.id}>
              <b>{machine.name}</b>
              {c && g.latest ? (
                <>
                  <strong>{c.rates}</strong>
                  <span>{c.reason}</span>
                  <small>
                    {date(c.end)} · {c.open} open · {g.pending?.recurring ?? "—"} recurring
                  </small>
                  <details>
                    <summary>16 reports</summary>
                    {g.latest.reports.map((r) => (
                      <small key={r.id}>
                        {r.id} · {r.source}
                      </small>
                    ))}
                  </details>
                </>
              ) : (
                <span>Report comparison unavailable</span>
              )}
              {g.pending?.oldest && (
                <button onClick={() => open(machine.id, g.pending!.oldest!)}>Oldest open case</button>
              )}
              <small>
                {records
                  ? rows.filter((p) => priority.includes(p.status)).length + " linked alerts"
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
