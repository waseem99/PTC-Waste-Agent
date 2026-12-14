"""Read-only, bounded full-snapshot List adapter for approved reporting windows."""
import json
import re
from hashlib import sha256
from urllib.parse import urlsplit,urlencode
from backend.microsoft.graph import GraphReader,GraphError,Source,path_part,stamp,MAX_BYTES

REQUIRED={"quality":{"equipment","defect","timestamp","quantity"},"states":{"equipment","start","end","state"}}
OPTIONAL={"quality":{"product"},"states":{"duration_seconds"}}

class ListReader(GraphReader):
    """Same reader contract as file ingestion; no list delta claim or source writeback."""
    def __init__(self,client,token,*,site_id,list_id,alias,kind,start,end,fields,expected_ids,wait=None,max_pages=100,max_items=2000):
        if kind not in REQUIRED or not isinstance(fields,dict) or not REQUIRED[kind]<=fields.keys() or not fields.keys()<=REQUIRED[kind]|OPTIONAL[kind]:
            raise GraphError("invalid_list_mapping")
        if any(not isinstance(v,str) or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,127}",v) for v in fields.values()) or len(set(fields.values()))!=len(fields):
            raise GraphError("invalid_list_mapping")
        if not isinstance(expected_ids,list) or not 1<=len(expected_ids)<=max_items or any(not isinstance(x,str) or not re.fullmatch(r"[0-9]{1,20}",x) for x in expected_ids) or len(set(expected_ids))!=len(expected_ids):
            raise GraphError("invalid_list_manifest")
        if stamp(end)<=stamp(start):
            raise GraphError("invalid_list_manifest")
        self.client,self.token=client,token
        if wait is None:
            from time import sleep
            wait=sleep
        self.wait=wait
        self.max_pages,self.max_items=max_pages,max_items
        self.path="/v1.0/sites/"+path_part(site_id)+"/lists/"+path_part(list_id)+"/items"
        self.root="https://graph.microsoft.com"+self.path+"?"+urlencode({"$expand":"fields($select="+",".join(sorted(fields.values()))+")","$select":"id,eTag,fields"})
        self.fields=dict(fields)
        self.expected=frozenset(expected_ids)
        self.key="snapshot-"+sha256((stamp(start).isoformat()+"|"+stamp(end).isoformat()).encode()).hexdigest()
        # Include mapping/approved IDs in connector configuration fingerprint, but preserve
        # source identity across mappings and revisions of the same reporting window.
        self.source=Source(alias,"list:"+sha256((site_id+"|"+list_id).encode()).hexdigest(),
            {self.key:dict(kind=kind,fmt="json",start=start,end=end,fields=fields,expected_ids=sorted(expected_ids))})
        self.snapshot=None

    def check(self,url,graph=True):
        try:
            u=urlsplit(url)
            if not graph or u.scheme!="https" or u.hostname!="graph.microsoft.com" or u.username or u.password or u.port not in {None,443} or u.fragment or u.path!=self.path:
                raise GraphError("untrusted_list_scope")
        except (ValueError,TypeError):
            raise GraphError("untrusted_list_scope") from None

    def collect(self):
        url=self.root
        seen=set()
        records={}
        count=0
        for _ in range(self.max_pages):
            self.check(url)
            if url in seen:
                raise GraphError("pagination_cycle")
            seen.add(url)
            doc=self.document(url)
            rows=doc.get("value")
            if not isinstance(rows,list):
                raise GraphError("invalid_graph_document")
            for row in rows:
                count+=1
                if count>self.max_items:
                    raise GraphError("too_many_items")
                if not isinstance(row,dict) or not isinstance(row.get("id"),str):
                    raise GraphError("invalid_graph_document")
                item=row["id"]
                if item not in self.expected:
                    continue
                if item in records or "deleted" in row or not isinstance(row.get("eTag"),str) or not row["eTag"] or not isinstance(row.get("fields"),dict):
                    raise GraphError("list_snapshot_unstable")
                field=row["fields"]
                if any(v not in field for k,v in self.fields.items() if k in REQUIRED[self.source.items[self.key]["kind"]]):
                    raise GraphError("missing_list_field")
                values={k:field[v] for k,v in self.fields.items() if v in field}
                if any(type(v) not in {str,int,float,type(None)} for v in values.values()):
                    raise GraphError("unsupported_list_field")
                records[item]=(row["eTag"],dict(id=item,**values))
            url=doc.get("@odata.nextLink")
            if not url:
                if doc.get("@odata.deltaLink"):
                    raise GraphError("unexpected_list_delta")
                if set(records)!=self.expected:
                    raise GraphError("list_manifest_items_missing")
                return records
        raise GraphError("page_limit")

    def delta(self,checkpoint=None):
        # Two bounded scans detect changed revisions/content; not a transactional Graph snapshot.
        first=self.collect()
        if first!=self.collect():
            raise GraphError("list_snapshot_unstable")
        try:
            payload=json.dumps([first[k][1] for k in sorted(first)],sort_keys=True,separators=(",",":"),allow_nan=False).encode()
            revision=sha256(json.dumps(first,sort_keys=True,separators=(",",":"),allow_nan=False).encode()).hexdigest()
        except (ValueError,TypeError):
            raise GraphError("invalid_list_field") from None
        if len(payload)>MAX_BYTES:
            raise GraphError("response_too_large")
        self.snapshot=(revision,payload)
        marker="list-snapshot:"+revision
        return [{"id":self.key,"eTag":revision,"file":{}}],marker

    def download(self,row):
        if row.get("id")!=self.key or self.snapshot is None or row.get("eTag")!=self.snapshot[0]:
            raise GraphError("revision_changed")
        return self.snapshot
