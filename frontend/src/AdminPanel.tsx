import {useEffect,useState} from "react";
type Role="manager"|"operator"|"reviewer";
type Version={id:string;kind:string;config_key:string;version:number;status:string;payload:Record<string,unknown>};
type Config={versions:Version[];defects:Record<string,unknown>[];targets:Record<string,unknown>[];procedures:Record<string,unknown>[];schedules:Record<string,unknown>[]};
type Kind="target"|"defect"|"mapping"|"procedure"|"schedule";
const templates:Record<Kind,object>={
 target:{metric:"waste_percent",threshold:3,effective_from:"2020-01-02T00:00:00Z"},
 defect:{code:"DEMO-C",name:"Synthetic defect C"},
 mapping:{source_kind:"quality",category:"defect",external_code:"DEMO-EXT-C",canonical_id:"DEMO-C"},
 procedure:{defect_id:"D-A",title:"Synthetic evidence review v2",edges:{review_evidence:{yes:"record_observation",no:"collect_evidence",unknown:"human_review"}}},
 schedule:{start:"2020-01-01T00:00:00Z",end:"2020-01-01T02:00:00Z"}
};
async function call<T>(url:string,body?:object):Promise<T>{
 const res=await fetch("/api/v1"+url,body?{method:"POST",headers:{"Content-Type":"application/json","X-Demo-Command":"synthetic-only"},body:JSON.stringify(body)}:{});
 if(!res.ok){const data=await res.json().catch(()=>null);throw new Error(data?.detail?.code?.replaceAll("_"," ")??"Request failed");}
 return res.json();
}
export default function AdminPanel({equipment,role,enabled,onChange}:{equipment:string;role:Role;enabled:boolean;onChange:()=>void}){
 const [data,setData]=useState<Config|null>(null),[kind,setKind]=useState<Kind>("target"),[payload,setPayload]=useState(JSON.stringify(templates.target,null,2)),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
 useEffect(()=>{let active=true;setData(null);if(equipment)call<Config>("/admin/configuration?equipment_id="+encodeURIComponent(equipment)+"&role="+role).then(v=>{if(active)setData(v)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false};},[equipment,role,refresh]);
 const writable=enabled&&role==="manager"&&!!equipment;
 async function mutate(id?:string){setBusy(true);setError("");setNotice("");try{if(id)await call("/demo/admin/drafts/"+id+"/publish",{equipment_id:equipment,role});else await call("/demo/admin/drafts",{equipment_id:equipment,role,kind,payload:JSON.parse(payload)});setNotice(id?"Version published.":"Draft saved.");setRefresh(n=>n+1);onChange();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <section className="panel"><h2>Administration</h2><p className="muted">Synthetic configuration only. Publishing changes future processing; previous facts and pinned procedures remain.</p>{!writable&&<p>Read-only for this demo persona.</p>}
 {error&&<p role="alert" className="alert">{error}</p>}{notice&&<p role="status" className="notice">{notice}</p>}
 {writable&&<div className="commands"><label>Configuration type<select value={kind} onChange={e=>{const k=e.target.value as Kind;setKind(k);setPayload(JSON.stringify(templates[k],null,2));}}>{Object.keys(templates).map(k=><option key={k}>{k}</option>)}</select></label><label>Draft configuration (JSON)<textarea style={{minHeight:170,fontFamily:"monospace"}} value={payload} onChange={e=>setPayload(e.target.value)}/></label><p className="muted">Use invented values and fixed evidence-review branches only. A new version is created rather than overwriting an approved procedure.</p><div className="buttons"><button disabled={busy} onClick={()=>mutate()}>Save draft</button></div></div>}
 <h3>Version history</h3>{data?.versions.length?<div className="tablewrap"><table><thead><tr><th>Type</th><th>Key</th><th>Version</th><th>Status</th><th>Action</th></tr></thead><tbody>{data.versions.map(v=><tr key={v.id}><td>{v.kind}</td><td>{v.config_key}</td><td>{v.version}</td><td>{v.status}</td><td><div className="buttons"><button className="secondary" onClick={()=>{setKind(v.kind as Kind);setPayload(JSON.stringify(v.payload,null,2));}}>Load draft values</button>{writable&&v.status==="draft"&&<button disabled={busy} onClick={()=>mutate(v.id)}>Publish</button>}</div></td></tr>)}</tbody></table></div>:<p>No configuration versions yet.</p>}
 {data&&(["defects","targets","procedures","schedules"] as const).map(key=><div key={key}><h3>{key}</h3>{data[key].length?data[key].map((row,i)=><p key={i} className="event">{String(row.name??row.title??row.metric??row.kind)} · {String(row.code??row.defect_id??row.id)} {row.version!=null?" · v"+row.version:""} {row.threshold!=null?" · "+row.threshold+"%":""} {row.status!=null?" · "+row.status:""} {row.starts_at!=null?" · "+row.starts_at:""}</p>):<p>None configured.</p>}</div>)}</section>;
}
