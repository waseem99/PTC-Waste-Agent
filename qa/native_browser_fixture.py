"""Loopback-only synthetic browser fixture. Never use client records or tenant identities."""
import os
import sys
from pathlib import Path
from uuid import UUID
from datetime import datetime, timedelta, timezone
import jwt
import uvicorn
from cryptography.hazmat.primitives.asymmetric import rsa
from alembic import command
from alembic.config import Config
from backend.db import build_engine
from backend.intelligence.common import write_tx,reflected
from backend.ingestion.native_operational import import_review,hash_file
from backend.microsoft.identity import EntraVerifier,Grant
from backend.main import create_app

def main():
    if os.getenv("APP_MODE")!="synthetic" or os.getenv("NATIVE_BROWSER_FIXTURE")!="1":
        raise RuntimeError("Synthetic fixture mode required")
    root=Path(sys.argv[1]).resolve()
    if not root.is_dir() or any(root.iterdir()):
        raise RuntimeError("Fresh fixture directory required")
    dist=Path(sys.argv[2]).resolve()
    if not (dist/"index.html").is_file():
        raise RuntimeError("Fixture build missing")
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tests"))
    from test_native_review import NativeReviewTest
    url="sqlite:///"+str(root/"invented.sqlite")
    config=Config("alembic.ini")
    os.environ["DATABASE_URL"]=url
    command.upgrade(config,"head")
    engine=build_engine(url)
    partial=os.getenv("PARTIAL_SCOPE_FIXTURE")=="1"
    scope=None
    if partial:
        from backend.ingestion.partial_scope import PartialScope
        scope=PartialScope(frozenset({"DEMO-01","DEMO-02","DEMO-03","DEMO-04"}),
            2,{"DEMO-01":{"draft_actions":1,"matched_draft_tags":1,"mapping_pending":1}},
            eligible_action_codes=frozenset({"SYNTHETIC-01"}),expansion_candidates=("Future asset",))
        from dataclasses import replace
        from backend.ingestion.mixed_feed_review import build_review
        from test_mixed_feed_review import hourly_document
        scope=replace(scope,feed_review=build_review(hourly_document(),scope,confirmed_waste=True))
    operator=os.getenv("OPERATOR_BROWSER_FIXTURE")=="1"
    if operator:
        if partial:
            raise RuntimeError("Separate profiles required")
        from backend.seed import seed
        engine.dispose()
        seed(url,profile="fleet")
        os.environ.update(AUTH_MODE="verified",OPERATOR_REHEARSAL="1")
    else:
        fixture=NativeReviewTest()
        fixture.setUp()
        try:
            fixture.run_stage()
            with write_tx(engine) as c:
                table=reflected(c,"equipment")["equipment"]
                equipment=sorted(scope.equipment_ids|{"DEMO-OUTSIDE"}) if scope else ("DEMO-01","DEMO-LEGACY","DEMO-OUTSIDE")
                for eq in equipment:
                    c.execute(table.insert().values(id=eq,code=eq,name="Invented equipment"))
            import_review(engine,fixture.db,hash_file(fixture.db),{"DEMO-01":"DEMO-01"})
        finally:
            fixture.tearDown()
            engine.dispose()
    tenant,api,client,actor=(str(UUID(int=i)) for i in range(1,5))
    key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    verifier=EntraVerifier(tenant,api,[client],{actor:Grant("manager",frozenset({"DEMO-03"}) if operator else scope.equipment_ids|{"DEMO-OUTSIDE"} if scope else frozenset({"DEMO-01","DEMO-LEGACY"}))},key_resolver=lambda _token:key.public_key())
    now=datetime.now(timezone.utc)
    claims={"exp":now+timedelta(minutes=15),"iat":now,"nbf":now,"iss":verifier.issuer,"aud":api,
            "tid":tenant,"oid":actor,"sub":actor,"ver":"2.0","azp":client,"scp":"Waste.Access","roles":["Waste.Manager"]}
    token=jwt.encode(claims,key,algorithm="RS256",headers={"kid":"local-fixture"})
    fd=os.open(root/"fixture-token",os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,"w") as f:
        f.write(token)
    app=create_app(url,str(dist),verifier=verifier,partial_scope=scope,auth_config={"mode":"verified","tenant":tenant,"client_id":client,"scope":"api://"+api+"/Waste.Access"})
    uvicorn.run(app,host="127.0.0.1",port=8001,access_log=False,log_level="warning")

if __name__=="__main__":
    main()
