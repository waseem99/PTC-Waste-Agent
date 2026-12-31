import { type Row } from "./factory";
import { watchList } from "./reasoning";
import { date, fmt, type WindowRange } from "./presentation";
export function Watch({
  rows,
  range,
  choose,
  busy,
}: {
  rows: Row[];
  range: WindowRange;
  choose: (r: Row) => void;
  busy: boolean;
}) {
  const list = watchList(rows, range);
  const end = Date.parse(range.end);
  const time = (hours: number) => date(new Date(end - hours * 3600000).toISOString());
  return (
    <section className="st-watch" aria-label="Early warnings">
      <div className="st-watch-head">
        <div>
          <h3>Rising waste rates</h3>
          <small>
            Final 6 hours · two 3-hour blocks · {list.available} of {rows.length} lines comparable
          </small>
        </div>
        <span>
          {!list.complete
            ? "Ranking withheld"
            : list.leaders.length > 1
              ? "Tied priority"
              : list.leaders.length
                ? "Review suggested"
                : "No increase"}
        </span>
      </div>
      {list.alerts.map((s) => (
        <button className="st-signal" key={s.row.machine.id} disabled={busy} onClick={() => choose(s.row)}>
          <b>
            {list.complete && list.leaders.includes(s) ? "Priority · " : ""}
            {s.row.machine.name}
          </b>
          <span>
            {fmt(s.before.rate, true)} → {fmt(s.after.rate, true)}
          </span>
          <strong>+{s.delta < 0.005 ? "<0.005" : fmt(s.delta)} pp</strong>
          <span>Review →</span>
        </button>
      ))}
      {!list.alerts.length && (
        <p>
          {list.available
            ? "No increase among comparable lines."
            : "Six complete hourly reports with production are required."}
        </p>
      )}
      <details>
        <summary>How these signals are calculated</summary>
        <p>
          {time(6)} to {time(3)} compared with {time(3)} to {time(0)}. Each rate uses total waste divided by
          total production. A positive difference is a review signal. Priority uses excess units at the
          earlier rate and later output only with full coverage. This does not change approved targets.
        </p>
        {list.alerts.map((s) => (
          <p key={s.row.machine.id}>
            {s.row.machine.name} · {s.before.w}/{s.before.p} → {s.after.w}/{s.after.p} · {s.ids.join(", ")}
          </p>
        ))}
      </details>
    </section>
  );
}
