"""Single-tenant delegated Entra access-token validation, with server-side scope grants."""
from dataclasses import dataclass
from uuid import UUID
import jwt
from backend.intelligence.cases import Principal

class AuthError(ValueError):
    pass

@dataclass(frozen=True)
class Grant:
    role:str
    equipment_ids:frozenset[str]

class EntraVerifier:
    def __init__(self,tenant,audience,client_ids,grants,key_resolver=None):
        self.tenant=str(UUID(tenant))
        self.audience=audience
        self.clients=frozenset(client_ids)
        self.grants=dict(grants)
        self.issuer="https://login.microsoftonline.com/"+self.tenant+"/v2.0"
        if not audience or not self.clients:
            raise ValueError("audience and authorized clients required")
        self.jwks=jwt.PyJWKClient("https://login.microsoftonline.com/"+self.tenant+"/discovery/v2.0/keys",timeout=5) if key_resolver is None else None
        self.resolve=key_resolver or self.jwks.get_signing_key_from_jwt

    def authenticate(self,header):
        if not isinstance(header,str) or not header.startswith("Bearer ") or len(header)>16384:
            raise AuthError("invalid_token")
        token=header[7:]
        try:
            head=jwt.get_unverified_header(token)
            if head.get("alg")!="RS256" or not isinstance(head.get("kid"),str) or not head["kid"] or len(head["kid"])>256:
                raise ValueError()
            if any(x in head for x in ("jku","jwk","x5u","crit")):
                raise ValueError()
            key=self.resolve(token)
            claims=jwt.decode(token,getattr(key,"key",key),algorithms=["RS256"],audience=self.audience,issuer=self.issuer,
                options={"require":["exp","iat","nbf","iss","aud","tid","oid","azp","ver","scp"],"strict_aud":True})
            if claims["tid"]!=self.tenant or claims["ver"]!="2.0" or claims["azp"] not in self.clients:
                raise ValueError()
            if not isinstance(claims["scp"],str) or "Waste.Access" not in claims["scp"].split():
                raise ValueError()
            oid=str(UUID(claims["oid"]))
            roles=claims.get("roles",[])
            if not isinstance(roles,list) or any(not isinstance(x,str) for x in roles):
                raise ValueError()
        except (jwt.PyJWTError,ValueError,TypeError,KeyError,OSError,AttributeError):
            raise AuthError("invalid_token") from None
        grant=self.grants.get(oid)
        if not grant or grant.role not in {"manager","operator","reviewer"} or "Waste."+grant.role not in roles or not grant.equipment_ids:
            raise AuthError("forbidden")
        return Principal(oid,grant.role,grant.equipment_ids)
