"""Invented Graph transport, including delta pages and preauthenticated downloads."""
from dataclasses import dataclass
from backend.integrations.graph import Drive,Graph
from backend.ingestion.history import records
from backend.ingestion.synthetic import waste_workbook,json_bytes
from backend.intelligence.common import reflected,write_tx
from sqlalchemy import select
from backend.integrations.poll import poll

@dataclass
class Response:
    status:int=200
    data:object=None
    content:bytes=b""
    headers:dict|None=None
    def __post_init__(self):
        if self.headers is None:
            self.headers={}
    def json(self):
        return self.data

class MockTransport:
    def __init__(self,drive,files):
        self.drive=drive
        self.files=files
        self.calls=[]
        self.overrides={}
    def item(self,k):
        payload,tag,name=self.files[k]
        return {"id":k,"name":name,"eTag":tag,"size":len(payload),"parentReference":{"id":self.drive.folder_id},"file":{}}
    def get(self,url,headers,max_bytes):
        self.calls.append((url,dict(headers)))
        if url in self.overrides and self.overrides[url]:
            return self.overrides[url].pop(0)
        if url==self.drive.delta:
            return Response(data={"value":[self.item(k) for k in self.files],"@odata.deltaLink":self.drive.delta+"?token=demo"})
        if url==self.drive.delta+"?token=demo":
            return Response(data={"value":[self.item(k) for k in self.files],"@odata.deltaLink":url})
        for k,(payload,_,_) in self.files.items():
            if url==self.drive.item(k):
                return Response(data=self.item(k))
            if url==self.drive.item(k)+"/content":
                return Response(302,headers={"Location":"https://download.invalid/"+k})
            if url=="https://download.invalid/"+k:
                return Response(content=payload)
        return Response(404)

def mock_backfill(engine):
    # Separate equipment to avoid conflicting with the original demo or optional history.
    eq="DEMO-03"
    with write_tx(engine) as conn:
        e=reflected(conn,"equipment")["equipment"]
        if not conn.execute(select(e.c.id).where(e.c.id==eq)).first():
            conn.execute(e.insert().values(id=eq,code=eq,name="Mock Graph historical backfill"))
    output=[]
    for kind,rows in records().items():
        for row in rows:
            row["equipment"]=eq
        drive=Drive(kind,"demo-"+kind,"demo-folder",frozenset({"download.invalid"}))
        # Partition into bounded calendar-month snapshots.
        groups={}
        for row in rows:
            month=(row.get("timestamp") or row["start"])[:7]
            groups.setdefault(month,[]).append(row)
        files={}
        for month,items in groups.items():
            fmt="xlsx" if kind=="waste" else "json"
            data=waste_workbook(items) if fmt=="xlsx" else json_bytes(items)
            # XLSX zip metadata can vary between runs: stable bytes needed for duplicate revisions.
            if fmt=="xlsx":
                data=stable_xlsx(data)
            files[month]=(data,"demo-v1",month+"."+fmt)
        client=Graph(MockTransport(drive,files),lambda:"mock-only",sleep=lambda _:None)
        output.append(dict(kind=kind,**poll(engine,client,drive)))
    return output

def stable_xlsx(payload):
    from io import BytesIO
    from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
    # Openpyxl embeds creation/modification timestamps; normalize both core XML and zip metadata.
    import re
    output=BytesIO()
    with ZipFile(BytesIO(payload)) as src,ZipFile(output,"w",compression=ZIP_DEFLATED) as dst:
        for name in src.namelist():
            data=src.read(name)
            if name=="docProps/core.xml":
                data=re.sub(rb"(<dcterms:(?:created|modified)[^>]*>)[^<]*(</dcterms:(?:created|modified)>)",rb"\g<1>2020-01-01T00:00:00Z\g<2>",data)
            info=ZipInfo(name,date_time=(2020,1,1,0,0,0))
            info.compress_type=ZIP_DEFLATED
            dst.writestr(info,data)
    return output.getvalue()
