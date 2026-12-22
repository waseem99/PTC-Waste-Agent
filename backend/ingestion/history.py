"""Optional invented five-calendar-month dataset, isolated from the original demo."""
from datetime import datetime,timedelta,timezone
from sqlalchemy import select
from backend.db import build_engine
from backend.intelligence.common import reflected,write_tx
from backend.intelligence.cases import Principal
from backend.intelligence.targets import publish_target
from backend.ingestion.runtime import ingest
from backend.ingestion.synthetic import waste_workbook,json_bytes

EQUIPMENT="DEMO-02"
START=datetime(2020,1,1,tzinfo=timezone.utc)
END=datetime(2020,6,1,tzinfo=timezone.utc)

def records():
    waste=[]
    quality=[]
    states=[]
    for i in range((END-START).days):
        a=START+timedelta(days=i)
        b=a+timedelta(days=1)
        production=10000+100*(i%5)
        qty=400+i+((i%7)-3)*8
        waste.append(dict(id=f"history-w-{i}",equipment=EQUIPMENT,start=a.isoformat(),end=b.isoformat(),
            production=production,waste=qty,reported_rate=round(100*qty/production,6),
            tags={"D-A":qty//2,"D-B":qty-qty//2}))
        quality.append(dict(id=f"history-q-{i}",equipment=EQUIPMENT,defect="D-A",
            timestamp=(a+timedelta(hours=1)).isoformat(),quantity=qty//2,product="DEMO-P"))
        for j,(left,right,state) in enumerate([(0,10,"RUN"),(10,11,"FAIL"),(11,23,"RUN"),(23,24,"STOP")]):
            states.append(dict(id=f"history-m-{i}-{j}",equipment=EQUIPMENT,start=(a+timedelta(hours=left)).isoformat(),
                end=(a+timedelta(hours=right)).isoformat(),state=state))
    return {"quality":quality,"waste":waste,"states":states}

def seed_history(url=None):
    import os
    if os.getenv("APP_MODE","synthetic")!="synthetic":
        raise RuntimeError("Synthetic history disabled outside demo")
    engine=build_engine(url)
    try:
        with write_tx(engine) as conn:
            t=reflected(conn,"equipment","schedules")
            e,s=t["equipment"],t["schedules"]
            existing = conn.execute(select(e.c.name).where(e.c.id == EQUIPMENT)).first()
            if existing and existing.name != "Five-month synthetic history":
                raise RuntimeError("History requires a separate synthetic volume")
            if not existing:
                conn.execute(e.insert().values(id=EQUIPMENT,code=EQUIPMENT,name="Five-month synthetic history"))
            for i in range((END-START).days):
                key=f"history-slot-{i}"
                if not conn.execute(select(s.c.id).where(s.c.id==key)).first():
                    a=(START+timedelta(days=i)).replace(tzinfo=None)
                    conn.execute(s.insert().values(id=key,equipment_id=EQUIPMENT,starts_at=a,ends_at=a+timedelta(hours=8),kind="VI"))
        for kind,rows in records().items():
            key="synthetic-history-"+kind
            with engine.connect() as conn:
                h=reflected(conn,"source_heads")["source_heads"]
                if conn.execute(select(h.c.source_id).where(h.c.source_kind==kind,h.c.external_key==key)).first():
                    continue
            payload=waste_workbook(rows) if kind=="waste" else json_bytes(rows)
            result=ingest(engine,kind=kind,external_key=key,revision="1",payload=payload,fmt="xlsx" if kind=="waste" else "json")
            if result.status not in {"accepted","duplicate"}:
                raise RuntimeError("Synthetic history rejected: "+kind)
        with engine.connect() as conn:
            t=reflected(conn,"target_versions")["target_versions"]
            exists=conn.execute(select(t.c.id).where(t.c.equipment_id==EQUIPMENT,t.c.metric=="waste_percent")).first()
        if not exists:
            publish_target(engine,Principal("demo-manager","manager",frozenset({EQUIPMENT})),EQUIPMENT,"waste_percent",4,START)
    finally:
        engine.dispose()

if __name__=="__main__":
    seed_history()
