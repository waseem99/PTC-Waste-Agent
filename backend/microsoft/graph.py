"""Bounded read-only Microsoft Graph transport; never forward bearer to download hosts."""
from dataclasses import dataclass
from datetime import datetime,timezone
from hashlib import sha256
from time import sleep
from urllib.parse import urlsplit,quote
import httpx

MAX_BYTES=5_000_000
ROOT="https://graph.microsoft.com/v1.0"

class GraphError(RuntimeError):
    pass

def path_part(value):
    if not isinstance(value,str) or not value or len(value)>256 or "/" in value or "\\" in value or value in {".",".."}:
        raise GraphError("invalid_identifier")
    return quote(value,safe="")

def digest(value):
    return sha256(value.encode()).hexdigest()

def stamp(value):
    try:
        d=datetime.fromisoformat(value.replace("Z","+00:00"))
        if d.tzinfo is None:
            raise ValueError()
        return d.astimezone(timezone.utc)
    except (ValueError,AttributeError,TypeError):
        raise GraphError("invalid_timestamp") from None

@dataclass(frozen=True)
class Source:
    alias:str
    drive_id:str
    # Explicit item IDs only; source classification and reporting periods are approved outside the repo.
    items:dict

class GraphReader:
    def __init__(self,client,token,source,download_hosts,wait=sleep,max_pages=100,max_items=2000):
        self.client=client
        self.token=token
        self.source=source
        self.hosts=frozenset(h.lower() for h in download_hosts)
        self.wait=wait
        self.max_pages=max_pages
        self.max_items=max_items
        self.prefix="/v1.0/drives/"+path_part(source.drive_id)+"/"
        self.root=ROOT+"/drives/"+path_part(source.drive_id)+"/root/delta"
        if not self.hosts or any(not h.endswith(".sharepoint.com") or h.startswith(".") or "*" in h for h in self.hosts):
            raise GraphError("explicit_download_hosts_required")

    def check(self,url,graph=True):
        try:
            u=urlsplit(url)
            if u.scheme!="https" or u.username or u.password or u.port not in {None,443} or u.fragment:
                raise GraphError("untrusted_url")
            if graph:
                if u.hostname!="graph.microsoft.com" or not u.path.startswith(self.prefix) or any(part in {".",".."} for part in u.path.split("/")):
                    raise GraphError("untrusted_graph_scope")
            elif u.hostname not in self.hosts:
                raise GraphError("untrusted_download_host")
        except (ValueError,TypeError):
            raise GraphError("untrusted_url") from None

    def get(self,url,graph=True,limit=MAX_BYTES,allow_download=False):
        self.check(url,graph)
        headers={"Accept":"application/json" if graph else "application/octet-stream"}
        # Build a fresh request: do not inherit default cookies or authorization from a client.
        for i in range(4):
            if graph:
                headers["Authorization"]="Bearer "+self.token()
            req=httpx.Request("GET",url,headers=headers)
            try:
                res=self.client.send(req,stream=True,follow_redirects=False,auth=None)
            except httpx.HTTPError:
                if i==3:
                    raise GraphError("transport_failed") from None
                self.wait(2**i)
                continue
            try:
                status=res.status_code
                if status in {429,500,502,503,504}:
                    if i==3:
                        raise GraphError("retry_exhausted")
                    retry=res.headers.get("Retry-After","")
                    delay=int(retry) if retry.isdecimal() and len(retry)<5 else 2**i
                    if delay>60:
                        raise GraphError("retry_deferred")
                    self.wait(delay)
                    continue
                if status in {301,302,303,307,308}:
                    if not graph or not allow_download or status!=302:
                        raise GraphError("unexpected_redirect")
                    location=res.headers.get("Location","")
                    self.check(location,False)
                    return self.get(location,False,limit)
                if status==410:
                    raise GraphError("delta_reset_required")
                if status!=200:
                    raise GraphError("http_"+str(status))
                size=res.headers.get("Content-Length")
                if size and (not size.isdecimal() or int(size)>limit):
                    raise GraphError("response_too_large")
                data=bytearray()
                for chunk in res.iter_bytes():
                    data.extend(chunk)
                    if len(data)>limit:
                        raise GraphError("response_too_large")
                return bytes(data)
            finally:
                res.close()
        raise GraphError("retry_exhausted")

    def document(self,url):
        import json
        try:
            obj=json.loads(self.get(url))
            if not isinstance(obj,dict):
                raise ValueError()
            return obj
        except (ValueError,UnicodeError):
            raise GraphError("invalid_graph_document") from None

    def delta(self,checkpoint=None):
        url=checkpoint or self.root
        self.check(url)
        if urlsplit(url).path not in {self.prefix+"root/delta",self.prefix+"delta"}:
            raise GraphError("invalid_delta_path")
        seen=set()
        selected={}
        for _ in range(self.max_pages):
            if url in seen:
                raise GraphError("pagination_cycle")
            seen.add(url)
            obj=self.document(url)
            rows=obj.get("value")
            if not isinstance(rows,list):
                raise GraphError("invalid_graph_document")
            for row in rows:
                if not isinstance(row,dict):
                    raise GraphError("invalid_graph_document")
                key=row.get("id")
                if isinstance(key,str) and key in self.source.items:
                    selected[key]=row
                if len(selected)>self.max_items:
                    raise GraphError("too_many_items")
            next_url=obj.get("@odata.nextLink")
            delta_url=obj.get("@odata.deltaLink")
            if next_url and delta_url:
                raise GraphError("invalid_pagination")
            if next_url:
                self.check(next_url)
                if urlsplit(next_url).path not in {self.prefix+"root/delta",self.prefix+"delta"}:
                    raise GraphError("invalid_delta_path")
                url=next_url
            elif delta_url:
                self.check(delta_url)
                if urlsplit(delta_url).path not in {self.prefix+"root/delta",self.prefix+"delta"}:
                    raise GraphError("invalid_delta_path")
                return list(selected.values()),delta_url
            else:
                raise GraphError("missing_delta_checkpoint")
        raise GraphError("page_limit")

    def download(self,row):
        key=row["id"]
        if key not in self.source.items or "deleted" in row or "file" not in row:
            raise GraphError("unavailable_item")
        etag=row.get("eTag")
        if not isinstance(etag,str) or not etag:
            raise GraphError("missing_revision")
        url=ROOT+"/drives/"+path_part(self.source.drive_id)+"/items/"+path_part(key)
        # Re-read metadata before and after transfer; a changed revision must be retried.
        before=self.document(url+"?$select=id,eTag,size,file")
        if before.get("id")!=key or before.get("eTag")!=etag or "file" not in before:
            raise GraphError("revision_changed")
        size=before.get("size")
        if type(size) is not int or not 0<size<=MAX_BYTES:
            raise GraphError("invalid_file_size")
        payload=self.get(url+"/content",limit=MAX_BYTES,allow_download=True)
        after=self.document(url+"?$select=id,eTag,size,file")
        if after.get("id")!=key or after.get("eTag")!=etag or after.get("size")!=size or len(payload)!=size:
            raise GraphError("revision_changed")
        return digest(etag),payload

def managed_identity_token(client_id=None):
    # Only invoked by an explicitly configured authorized integration runner.
    from azure.identity import ManagedIdentityCredential
    credential=ManagedIdentityCredential(client_id=client_id) if client_id else ManagedIdentityCredential()
    return lambda:credential.get_token("https://graph.microsoft.com/.default").token
