"""Strict manifest-to-reader factory; injected transport only, no live runner."""
from backend.microsoft.graph import GraphReader,GraphError,Source,path_part,stamp
from backend.microsoft.lists import ListReader

def reader_from_manifest(client,token,manifest,**options):
    if not isinstance(manifest,dict):
        raise GraphError("invalid_source_manifest")
    transport=manifest.get("transport")
    if transport=="list":
        keys={"site_id","list_id","alias","kind","start","end","fields","expected_ids"}
        if set(manifest)!=(keys|{"transport"}):
            raise GraphError("invalid_source_manifest")
        path_part(manifest["alias"])
        return ListReader(client,token,**{k:manifest[k] for k in keys},**options)
    if transport!="file" or set(manifest)!={"transport","alias","drive_id","download_hosts","items"}:
        raise GraphError("invalid_source_manifest")
    path_part(manifest["alias"])
    path_part(manifest["drive_id"])
    items=manifest["items"]
    hosts=manifest["download_hosts"]
    if not isinstance(items,dict) or not 1<=len(items)<=2000 or not isinstance(hosts,list) or not 1<=len(hosts)<=16 or not all(isinstance(h,str) and h for h in hosts):
        raise GraphError("invalid_source_manifest")
    for key,spec in items.items():
        path_part(key)
        if not isinstance(spec,dict) or set(spec)!={"kind","fmt","start","end"} or spec["kind"] not in {"quality","waste","states"} or spec["fmt"] not in {"json","xlsx"} or (spec["kind"]=="waste" and spec["fmt"]!="xlsx") or stamp(spec["end"])<=stamp(spec["start"]):
            raise GraphError("invalid_source_manifest")
    return GraphReader(client,token,Source(manifest["alias"],manifest["drive_id"],items),hosts,**options)
