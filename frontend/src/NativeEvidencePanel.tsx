import {useEffect,useState} from "react";
import {request} from "./auth";

type Num=string|number|null;
type Tag={tag_id:string;label:string;module:string;quantity:number;share_percent:Num;cumulative_percent:Num};
type Waste={report_id:string;source_id:string;unit:string|null;good_production:number;whole_waste:number;partial_waste:number;whole_denominator:number;partial_denominator:number;whole_rate:Num;partial_rate:Num;partial_exceeds_whole:boolean;pareto:Tag[]};
type Machine={coverage_complete:boolean;interval_count:number;covered_seconds:number;running_seconds:Num;planned_stop_seconds:Num;unplanned_stop_seconds:Num;process_failure_flagged_intervals:number;mtbf_hours:Num;mtbf_reason:string;shifts:Record<string,Record<string,number>>|null;source_ids:string[]};
type Day={production_day:string;start:string;end:string;waste:Waste|null;machine:Machine|null};
type Evidence={equipment_id:string;definition:string;waste_window_complete:boolean;machine_window_complete:boolean;range_totals:{unit:string;good_production:number;whole_waste:number;partial_waste:number;whole_rate:Num;partial_rate:Num}|null;range_totals_reason:string;days:Day[]};
const fmt=(n:Num|undefined)=>n==null?"N/A":Number(n).toLocaleString("en-US",{maximumFractionDigits:2});
const percent=(n:Num|undefined)=>n==null?"N/A":Number(n).toLocaleString("en-US",{maximumFractionDigits:6})+"%";
const hours=(n:Num|undefined)=>n==null?"N/A":fmt(Number(n)/3600)+" h";
export default function NativeEvidencePanel({equipment,range,refresh}:{equipment:string;range:{start:string;end:string}|null;refresh:number}){
 const [evidence,setEvidence]=useState<Evidence|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(false),[selectedDay,setSelectedDay]=useState("");
 useEffect(()=>{
  let active=true;setEvidence(null);setError("");setSelectedDay("");
  if(!equipment||!range){setLoading(false);return;}
  setLoading(true);
  const q=new URLSearchParams({equipment_id:equipment,start:range.start,end:range.end});
  request<Evidence>("/native/evidence?"+q.toString()).then(data=>{if(active){setEvidence(data);setSelectedDay(data.days.at(-1)?.production_day??"");}}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[equipment,range,refresh]);
 const day=evidence?.days.find(d=>d.production_day===selectedDay);
 const waste=day?.waste,machine=day?.machine;
 if(loading)return <p role="status">Loading native evidence…</p>;
 if(error)return <p role="alert" className="alert">{error}</p>;
 if(!evidence)return <section className="panel"><p>Select equipment and a complete production-day window.</p></section>;
 return <div>
  <section className="panel"><div className="heading"><div><h2>Native production evidence</h2><p className="muted">Source-defined rates · private review · no live actions</p></div><span className="state">{evidence.definition}</span></div>
   <div className="cards"><article><h2>Production days</h2><strong>{evidence.days.length}</strong><small>Observed production-day windows</small></article><article><h2>Waste coverage</h2><strong>{evidence.waste_window_complete?"Complete":"Partial"}</strong><small>Selected UTC range</small></article><article><h2>Machine coverage</h2><strong>{evidence.machine_window_complete?"Complete":"Partial"}</strong><small>Selected UTC range</small></article></div>
   {evidence.range_totals?<div className="cards"><article><h2>Good production</h2><strong>{fmt(evidence.range_totals.good_production)}</strong><small>{evidence.range_totals.unit}</small></article><article><h2>Weighted whole waste</h2><strong>{percent(evidence.range_totals.whole_rate)}</strong><small>Whole waste / (good + whole waste)</small></article><article><h2>Weighted partial rejection</h2><strong>{percent(evidence.range_totals.partial_rate)}</strong><small>Partial count / (good + partial count)</small></article></div>:<p className="muted">{evidence.range_totals_reason==="production_unit_unconfirmed"?"Range totals withheld until production units are confirmed. Daily counts and source rates remain available.":"Range totals unavailable because daily waste coverage is incomplete."}</p>}
  </section>
  <section className="panel"><h2>Daily reconciliation</h2><div className="tablewrap"><table><thead><tr>{["Production day","Good production","Whole waste","Whole waste %","Partial count","Partial %","Run time","Unplanned stop"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{evidence.days.map(d=><tr key={d.production_day}><td><button className="link" aria-pressed={selectedDay===d.production_day} onClick={()=>setSelectedDay(d.production_day)}>{d.production_day}</button></td><td>{fmt(d.waste?.good_production)}</td><td>{fmt(d.waste?.whole_waste)}</td><td>{percent(d.waste?.whole_rate)}</td><td>{fmt(d.waste?.partial_waste)}</td><td>{percent(d.waste?.partial_rate)}</td><td>{hours(d.machine?.running_seconds)}</td><td>{hours(d.machine?.unplanned_stop_seconds)}</td></tr>)}</tbody></table></div>{!evidence.days.length&&<p>No source-covered production-day windows in this range.</p>}</section>
  {day&&<><section className="panel"><div className="heading"><h2>Selected day: {day.production_day}</h2><span className="muted">{day.start} – {day.end}</span></div>
   {waste?<><div className="cards"><article><h2>Whole waste denominator</h2><strong>{fmt(waste.whole_denominator)}</strong><small>Good + whole waste</small></article><article><h2>Partial denominator</h2><strong>{fmt(waste.partial_denominator)}</strong><small>Good + partial count</small></article><article><h2>Distinct metrics</h2><strong>{waste.partial_exceeds_whole?"Review":"Reconciled"}</strong><small>Tag counts are not unique rejects</small></article></div><p className="muted">Source revision: <span className="mono">{waste.source_id}</span></p>
    <h3>Rejection Pareto</h3>{waste.pareto.length?<div className="tablewrap"><table><thead><tr><th>Module / tag</th><th>Count</th><th>Share of partial count</th><th>Cumulative share</th></tr></thead><tbody>{waste.pareto.map(t=><tr key={t.tag_id}><td>{t.module} / {t.label}</td><td>{fmt(t.quantity)}</td><td>{percent(t.share_percent)}</td><td>{percent(t.cumulative_percent)}</td></tr>)}</tbody></table></div>:<p>No rejection tags for this day.</p>}</>:<p>Waste report unavailable for this machine-day.</p>}
   </section>
   <section className="panel"><h2>Machine states and shifts</h2>{machine?<><div className="cards"><article><h2>Running time</h2><strong>{hours(machine.running_seconds)}</strong></article><article><h2>Planned stops</h2><strong>{hours(machine.planned_stop_seconds)}</strong></article><article><h2>Unplanned stops</h2><strong>{hours(machine.unplanned_stop_seconds)}</strong></article><article><h2>Failure-flagged intervals</h2><strong>{fmt(machine.process_failure_flagged_intervals)}</strong><small>Not a confirmed event count · MTBF unavailable</small></article></div>
    {machine.shifts?<div className="tablewrap"><table><thead><tr><th>Shift</th><th>Run time</th><th>Planned stops</th><th>Unplanned stops</th><th>Flags at interval start</th></tr></thead><tbody>{Object.entries(machine.shifts).map(([key,r])=><tr key={key}><td>{key}</td><td>{hours(r.RUN_seconds??0)}</td><td>{hours(r.PLANNED_seconds??0)}</td><td>{hours(r.UNPLANNED_seconds??0)}</td><td>{fmt(r.process_failure_flags??0)}</td></tr>)}</tbody></table></div>:<p>Shift durations unavailable because source coverage is incomplete.</p>}<p className="muted">Machine source revision(s): {machine.source_ids.join(", ")}</p></>:<p>Machine states unavailable.</p>}</section></>}
  <section className="panel"><h2>Not enabled</h2><p>Actual Quality VI observations, approved MTBF events, predictive forecasts, target alerts and corrective procedures are not yet available for this native dataset.</p></section>
 </div>;
}
