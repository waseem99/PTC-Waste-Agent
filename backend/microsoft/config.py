"""Explicit verified synthetic workspace configuration. Never load live tenant settings in CI."""
import json
import os
from backend.microsoft.identity import EntraVerifier,Grant,uuid,IdentityError

def strict_json(value):
    def pairs(items):
        result={}
        for key,item in items:
            if key in result:
                raise ValueError("duplicate configuration key")
            result[key]=item
        return result
    return json.loads(value,object_pairs_hook=pairs)

def settings():
    mode=os.getenv("AUTH_MODE","demo")
    if mode=="demo":
        return None,None
    if mode!="verified":
        raise RuntimeError("Invalid AUTH_MODE")
    try:
        tenant=uuid(os.environ["ENTRA_TENANT_ID"])
        audience=uuid(os.environ["ENTRA_API_ID"])
        client=uuid(os.environ["ENTRA_SPA_ID"])
        client_values=strict_json(os.environ["ENTRA_ALLOWED_CLIENT_IDS"])
        if not isinstance(client_values,list):
            raise ValueError()
        clients=[uuid(x) for x in client_values]
        raw=strict_json(os.environ["ENTRA_EQUIPMENT_GRANTS"])
        grants={}
        for oid,row in raw.items():
            if row["role"] not in {"manager","operator","reviewer"} or not isinstance(row["equipment_ids"],list) or not all(isinstance(x,str) and x for x in row["equipment_ids"]):
                raise ValueError()
            canonical=uuid(oid)
            if canonical in grants:
                raise ValueError("duplicate canonical identity")
            grants[canonical]=Grant(row["role"],frozenset(row["equipment_ids"]))
        if client not in clients or not grants:
            raise ValueError()
        return EntraVerifier(tenant,audience,clients,grants),{"mode":"verified","tenant":tenant,"client_id":client,"scope":"api://"+audience+"/Waste.Access"}
    except (KeyError,ValueError,TypeError,AttributeError,IdentityError):
        raise RuntimeError("Verified workspace configuration invalid") from None
