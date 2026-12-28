import { useEffect, useRef, useState } from "react";
import { Bell, ArrowUpRight, X, ClipboardList } from "lucide-react";
import type { Team } from "./Team";
import type { Row } from "./factory";
import { date, fmt } from "./presentation";
import { notices, type Task } from "./command";
import "./command.css";

export function CommandDesk({
  team,
  rows,
  show,
  expand,
  disabled,
  visit,
  open,
  resume,
}: {
  team?: Team;
  rows: Row[];
  show: boolean;
  expand: (open: boolean) => void;
  disabled: boolean;
  visit: (row: Row) => void;
  open: (id: string, cid: string) => void;
  resume: (id: string, cid: string) => void;
}) {
  const command = team?.command;
  const [seen, mark] = useState<string[]>([]);
  const list = notices(command);
  const active = list.map((a) => a.token);
  const unread = list.filter((a) => !seen.includes(a.token));
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (command)
      mark((old) => (old.every((t) => active.includes(t)) ? old : old.filter((t) => active.includes(t))));
  }, [command]);
  useEffect(() => {
    if (!show) return;
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, [show]);
  const name = (id: string) => rows.find((r) => r.machine.id === id)?.machine.name;
  const label = command?.leaders.map(name).join(" / ");
  function go(id: string, t: Task) {
    expand(false);
    if (!t.saved || t.closed || ["changed", "withdrawn", "restart", "escalated"].includes(t.status))
      open(id, t.id);
    else resume(id, t.id);
  }
  const ordered = [...rows].sort(
    (a, b) =>
      Number(command?.leaders.includes(b.machine.id)) - Number(command?.leaders.includes(a.machine.id)),
  );
  return (
    <>
      <button className="cc-launch" onClick={() => expand(true)} aria-label="Team handover">
        <ClipboardList size={15} /> Team handover
        {unread.length > 0 && (
          <strong>
            <Bell size={13} />
            {unread.length}
          </strong>
        )}
      </button>
      <span className="cc-sr" role="status" aria-atomic="true">
        {unread.length > 0 ? unread.map((a) => name(a.id) + " · " + a.label).join(". ") : ""}
      </span>
      {show && (
        <dialog
          className="sl-dialog cc-desk"
          ref={ref}
          aria-label="Team handover"
          onCancel={(e) => {
            e.preventDefault();
            expand(false);
          }}
        >
          <header>
            <b>Team handover</b>
            <button aria-label="Close handover" onClick={() => expand(false)}>
              <X size={16} />
            </button>
          </header>
          <div className="sl-body">
            {!command || !team ? (
              <p>Current handover unavailable. Refresh the shift evidence.</p>
            ) : (
              <>
                <small>ALL SHIFTS · VISIBLE CASES · SYNTHETIC</small>
                <h2>{label ? label + " first" : "Shift summary"}</h2>
                <p>{command.reason}. Saved work is rechecked against current reports.</p>
                {!!list.length && (
                  <section className="cc-alerts" aria-label="Shift notifications">
                    <div>
                      <b>{unread.length} unread</b>
                      <button disabled={!unread.length} onClick={() => mark(active)}>
                        Mark all seen
                      </button>
                    </div>
                    {list.map((a) => (
                      <p key={a.token} className={seen.includes(a.token) ? "seen" : ""}>
                        <Bell size={13} />
                        <b>{name(a.id)}</b> · {a.label}
                      </p>
                    ))}
                    <small>
                      Reminders follow one hour without a saved operator step. Marking alerts seen applies to
                      this session only.
                    </small>
                  </section>
                )}
                <div className="cc-lines">
                  {ordered.map((row) => {
                    const id = row.machine.id,
                      w = command.lines[id],
                      line = team.lines[id];
                    if (!w || !line) return null;
                    return (
                      <section key={id}>
                        <div>
                          <b>{row.machine.name}</b>
                          <button
                            disabled={disabled}
                            onClick={() => {
                              expand(false);
                              visit(row);
                            }}
                          >
                            View briefing <ArrowUpRight size={14} />
                          </button>
                        </div>
                        <small>
                          {line.state === "unknown"
                            ? "Shift coverage incomplete"
                            : fmt(line.rate, true) + " · " + line.state + " · " + date(line.end)}
                        </small>
                        <h3>
                          {w.pending} open · {w.awaiting} checks pending · {w.verified} verified
                        </h3>
                        <p>{w.step}</p>
                        {w.tasks.some((t) => !t.saved && t.stage === "open") && (
                          <details>
                            <summary>
                              Cases without a guided review ·{" "}
                              {w.tasks.filter((t) => !t.saved && t.stage === "open").length}
                            </summary>
                            {w.tasks
                              .filter((t) => !t.saved && t.stage === "open")
                              .map((t) => (
                                <button
                                  className="cc-unlinked"
                                  key={t.id}
                                  disabled={disabled}
                                  onClick={() => go(id, t)}
                                >
                                  {t.start ? date(t.start) : "Manual"} · {t.tag || "Case"} · {t.status} ·{" "}
                                  {t.id.slice(-7)}
                                </button>
                              ))}
                          </details>
                        )}
                        {w.tasks
                          .filter((t) => t.saved || t.stage !== "open")
                          .map((t) => (
                            <details key={t.id} className={"cc-" + t.stage}>
                              <summary>
                                {t.tag || "Case"} ·{" "}
                                {t.stage === "verified"
                                  ? "Verified improvement"
                                  : t.status === "verified"
                                    ? "Closed · quality review"
                                    : t.status.replaceAll("_", " ")}{" "}
                                {t.late ? "· Response due" : ""} · {t.id.slice(-7)}
                              </summary>
                              {t.saved && (
                                <>
                                  <small>
                                    {date(t.saved)} · {t.last} · {t.action} · channel {t.channel} · edition{" "}
                                    {t.edition}
                                  </small>
                                  <p>
                                    {t.component || "Guidance unavailable"} · {t.reports?.length} evidence
                                    points · inspections {t.quality?.replaceAll("_", " ") || "pending"}
                                  </p>
                                  {t.reports?.map((r) => (
                                    <small key={r}>{r}</small>
                                  ))}
                                </>
                              )}
                              <p>{t.step}</p>
                              <button disabled={disabled} onClick={() => go(id, t)}>
                                {!t.saved ||
                                t.closed ||
                                ["changed", "withdrawn", "restart", "escalated"].includes(t.status)
                                  ? "Open case"
                                  : "Continue investigation"}
                              </button>
                            </details>
                          ))}
                      </section>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </dialog>
      )}
    </>
  );
}
