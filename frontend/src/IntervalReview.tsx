import {useState} from "react";

export type Quarter = {start:string; defects:Record<string,number>|null};

export function withinDay(start:string,end:string){
  const a=Date.parse(start), b=Date.parse(end);
  const step=15*60*1000;
  return b>a && b-a<=86400000 && a%step===0 && b%step===0;
}

function clock(iso:string){
  return new Date(iso).toISOString().slice(0,16).replace("T"," ");
}

export default function IntervalReview({slots}:{slots:Quarter[]}){
  const [offset,setOffset]=useState(0);
  const missing=slots.filter(slot=>slot.defects===null).length;
  const page=slots.slice(offset,offset+4);
  return <section className="panel" aria-label="Quarter-hour evidence">
    <div className="heading"><div><h2>15-minute quality records</h2>
      <p className="muted">{slots.length-missing} of {slots.length} intervals with observations · Counts are independent of hourly waste.</p>
    </div>
    <div className="buttons">
      <button className="secondary" disabled={offset===0} onClick={()=>setOffset(offset-4)}>Earlier</button>
      <button className="secondary" disabled={offset+4>=slots.length} onClick={()=>setOffset(offset+4)}>Later</button>
    </div></div>
    <p className="muted" role="status" aria-live="polite">Showing {page.length?offset+1:0}–{offset+page.length} of {slots.length} intervals</p>
    <div className="quarters">{page.map(slot=><article key={slot.start}>
      <small>{clock(slot.start)} UTC</small>
      {slot.defects===null?<b>Unavailable</b>:Object.entries(slot.defects).map(([code,count])=>
        <b key={code}>{code} · {count.toLocaleString("en-US")}</b>)}
    </article>)}</div>
  </section>;
}
