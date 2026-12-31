"""Local-only measured baseline: 15 virtual users, mixed read-only dashboard traffic."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from math import ceil
from statistics import mean
from time import perf_counter
from pathlib import Path
import json
import httpx

ROOT="http://127.0.0.1:8000/api/v1"
SHORT="equipment_id=DEMO-01&start=2020-01-01T00:00:00Z&end=2020-01-01T16:00:00Z"
LONG="equipment_id=DEMO-02&start=2020-01-01T00:00:00Z&end=2020-06-01T00:00:00Z"
ROUTES={
 "kpis":"/kpis?"+SHORT,
 "quality":"/quality?"+SHORT,
 "cases":"/cases?equipment_id=DEMO-01",
 "forecast":"/analytics?"+LONG+"&horizon=14",
 "status":"/data-status?equipment_id=DEMO-02",
}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",default="qa-results/load.json")
    args=parser.parse_args()
    def user(i):
        results=[]
        with httpx.Client(timeout=30,trust_env=False) as client:
            for j in range(10):
                key=list(ROUTES)[(i+j)%len(ROUTES)]
                before=perf_counter()
                ok=False
                try:
                    response=client.get(ROOT+ROUTES[key])
                    ok=response.status_code==200
                    if ok:
                        value=response.json()
                        if key=="forecast":
                            ok=len(value["points"])==152 and len(value["forecast"]["projection"])==14
                        elif key=="kpis":
                            ok=float(value["waste_percent"])==4.666667
                except (httpx.HTTPError,ValueError,KeyError,TypeError):
                    pass
                results.append((key,(perf_counter()-before)*1000,ok))
        return results
    started=perf_counter()
    with ThreadPoolExecutor(max_workers=15) as pool:
        rows=[r for result in pool.map(user,range(15)) for r in result]
    elapsed=perf_counter()-started
    def stats(rows):
        times=sorted(x[1] for x in rows)
        return {"requests":len(rows),"errors":sum(not x[2] for x in rows),"mean_ms":round(mean(times),2),
            "p95_ms":round(times[ceil(.95*len(times))-1],2),"max_ms":round(times[-1],2)}
    report={"mode":"synthetic_local_http","users":15,"requests_per_user":10,"elapsed_s":round(elapsed,2),
        "requests_per_s":round(len(rows)/elapsed,2),"overall":stats(rows),
        "routes":{key:stats([x for x in rows if x[0]==key]) for key in ROUTES},
        "provisional_gate":{"max_errors":0,"p95_ms":10000},"production_sla_validated":False}
    output=Path(args.output)
    output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report,indent=2))
    if report["overall"]["errors"] or report["overall"]["p95_ms"]>10000:
        raise SystemExit("Local provisional load gate failed")

if __name__=="__main__":
    main()
