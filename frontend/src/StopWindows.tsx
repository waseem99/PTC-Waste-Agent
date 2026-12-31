type Metric = number | string | null;
type Summary = {
  coverage_complete:boolean; stops:number|null; running_seconds:number|null;
  longest_stop_seconds?:number|null; unplanned_stop_seconds:number|null; mtbf_hours:Metric;
};
export type StopReport = {overall:Summary; hours:(Summary & {start:string; end:string})[]};
const fmt=(v:Metric, divisor=1)=>v==null?"N/A":(Number(v)/divisor).toLocaleString("en-US",{maximumFractionDigits:2});
const clock=(iso:string)=>new Date(iso).toISOString().slice(11,16);

function Cells({row}:{row:Summary}){
  return <><td>{fmt(row.stops)}</td><td>{fmt(row.unplanned_stop_seconds,60)}</td>
    <td>{fmt(row.running_seconds,60)}</td><td>{fmt(row.mtbf_hours)}</td></>;
}

export default function StopWindows({report,review=false}:{report:StopReport;review?:boolean}){
  const {overall,hours}=report;
  const crossDay=hours.length>0 && hours[0].start.slice(0,10)!==hours[hours.length-1].end.slice(0,10);
  return <section className="panel stop-windows" aria-label="Unplanned stops">
    <h2>Unplanned stops{review?" · review only":""}</h2>
    <p>Each hour counts a continuous stop once if it overlaps that hour. The selected period counts it once overall.
      Only the minutes inside each window count toward downtime.</p>
    {!review&&overall.longest_stop_seconds!=null&&<p>Longest continuous stop in selection · {fmt(overall.longest_stop_seconds,60)} min</p>}
    {review&&<p>Official MTBF is unavailable pending classification of default stops.</p>}
    {!overall.coverage_complete&&<p className="coverage-warning" role="status">Machine history is incomplete. Totals for this selection are unavailable. Only fully covered hours show results.</p>}
    <div className="tablewrap" role="region" aria-label="Hourly machine history" tabIndex={0}><table aria-label="Stop counts by window">
      <thead><tr><th>Window (UTC)</th><th>Stops</th><th>Unplanned downtime (min)</th><th>Uptime (min)</th><th>{review?"Draft ":""}MTBF (h)</th></tr></thead>
      <tbody><tr className="stop-total"><th scope="row">Selected period</th><Cells row={overall}/></tr>
        {hours.map(h=><tr key={h.start} className={h.stops?"has-stop":""}>
          <th scope="row">{crossDay?h.start.slice(0,10)+" ":""}{clock(h.start)}–{clock(h.end)}</th><Cells row={h}/>
        </tr>)}</tbody>
    </table></div>
    <p className="muted">MTBF divides uptime by unplanned stops in the same window. Planned stops are excluded.
      Missing coverage, zero uptime or zero stops gives no estimate.
      {!hours.length&&" Select up to 24 hours for hourly detail."}</p>
  </section>;
}
