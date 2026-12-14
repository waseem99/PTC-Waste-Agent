"""Read-only Graph drive delta protocol; transport injected for offline tests."""
from dataclasses import dataclass
import hashlib
from urllib.parse import quote,urlsplit
import time

MAX_BYTES=5_000_000
ORIGIN="https://graph.microsoft.com"
class GraphError(RuntimeError):
    pass

@dataclass(frozen=True)
class Drive:
    kind:str
    drive_id:str
    folder_id:str
    download_hosts:frozenset[str]
    def __post_init__(self):
        if self.kind not in {"quality","waste","states"} or not self.drive_id or not self.folder_id:
            raise GraphError("invalid_drive_configuration")
    @property
    def prefix(self):
        return "/v1.0/drives/"+quote(self.drive_id,safe="")+"/"
    @property
    def delta(self):
        return ORIGIN+self.prefix+"root/delta"
    def item(self,item_id):
        return ORIGIN+self.prefix+"items/"+quote(item_id,safe="")

class Graph:
    def __init__(self,transport,token_provider,*,sleep=time.sleep,retries=3,max_pages=50,max_items=2000):
        self.transport=transport
        self.token_provider=token_provider
        self.sleep=sleep
        self.retries=retries
        self.max_pages=max_pages
        self.max_items=max_items

    def get(self,url,drive,*,download=False):
        parsed=urlsplit(url)
        if parsed.scheme!="https" or parsed.username or parsed.password or parsed.port not in (None,443) or parsed.fragment:
            raise GraphError("untrusted_url")
        if download:
            if parsed.hostname not in drive.download_hosts:
                raise GraphError("untrusted_download_host")
        elif parsed.netloc!="graph.microsoft.com" or not parsed.path.startswith(drive.prefix):
            raise GraphError("untrusted_graph_link")
        for attempt in range(self.retries+1):
            try:
                # Injected transport must not follow redirects; read bounded body.
                headers={} if download else {"Authorization":"Bearer "+self.token_provider()}
                response=self.transport.get(url,headers=headers,max_bytes=MAX_BYTES)
            except (OSError,TimeoutError):
                if attempt==self.retries:
                    raise GraphError("transport_unavailable") from None
                self.sleep(min(2**attempt,30))
                continue
            if response.status in {429,500,502,503,504}:
                if attempt==self.retries:
                    raise GraphError("retry_exhausted")
                try:
                    wait=max(0,int(response.headers.get("Retry-After","1")))
                except ValueError:
                    wait=2**attempt
                if wait>60:
                    raise GraphError("retry_after_exceeds_budget")
                self.sleep(max(wait,min(2**attempt,30)))
                continue
            if response.status==410:
                raise GraphError("delta_reset_requires_review")
            if response.status not in ({200} if download else {200,302}):
                raise GraphError("graph_request_failed")
            return response
        raise GraphError("retry_exhausted")

    def changes(self,drive,cursor=None):
        url=cursor or drive.delta
        seen=set()
        latest={}
        for _ in range(self.max_pages):
            if url in seen:
                raise GraphError("pagination_cycle")
            seen.add(url)
            response=self.get(url,drive)
            if response.status!=200:
                raise GraphError("invalid_delta")
            data=response.json()
            if not isinstance(data,dict) or not isinstance(data.get("value"),list):
                raise GraphError("invalid_delta")
            for item in data["value"]:
                if not isinstance(item,dict) or not isinstance(item.get("id"),str) or not item["id"]:
                    raise GraphError("invalid_item")
                latest[item["id"]]=item
                if len(latest)>self.max_items:
                    raise GraphError("inventory_limit")
            if data.get("@odata.nextLink"):
                url=data["@odata.nextLink"]
            elif data.get("@odata.deltaLink"):
                link=data["@odata.deltaLink"]
                parsed=urlsplit(link)
                if parsed.scheme!="https" or parsed.netloc!="graph.microsoft.com" or not parsed.path.startswith(drive.prefix) or parsed.fragment:
                    raise GraphError("untrusted_graph_link")
                return latest,link
            else:
                raise GraphError("missing_delta_link")
        raise GraphError("pagination_limit")

    def metadata(self,drive,item_id):
        response=self.get(drive.item(item_id),drive)
        if response.status!=200:
            raise GraphError("invalid_metadata")
        data=response.json()
        if not isinstance(data,dict) or data.get("id")!=item_id:
            raise GraphError("invalid_metadata")
        return data

    def download(self,drive,item):
        item_id=item["id"]
        before=self.metadata(drive,item_id)
        tag=before.get("eTag")
        if not tag or tag!=item.get("eTag") or before.get("parentReference",{}).get("id")!=drive.folder_id or "file" not in before:
            raise GraphError("changed_or_out_of_scope_item")
        size=before.get("size")
        if type(size) is not int or not 0<size<=MAX_BYTES:
            raise GraphError("file_size_limit")
        name=before.get("name","")
        fmt="xlsx" if name.lower().endswith(".xlsx") else "json" if name.lower().endswith(".json") else None
        if fmt is None or drive.kind=="waste" and fmt!="xlsx":
            raise GraphError("unsupported_format")
        response=self.get(drive.item(item_id)+"/content",drive)
        if response.status==302:
            response=self.get(response.headers.get("Location",""),drive,download=True)
        payload=response.content
        after=self.metadata(drive,item_id)
        if not isinstance(payload,bytes) or len(payload)!=size or after.get("eTag")!=tag or after.get("parentReference",{}).get("id")!=drive.folder_id:
            raise GraphError("changed_or_incomplete_download")
        key="graph:"+hashlib.sha256((drive.drive_id+":"+item_id).encode()).hexdigest()
        revision=hashlib.sha256(tag.encode()).hexdigest()
        return key,revision,fmt,payload
