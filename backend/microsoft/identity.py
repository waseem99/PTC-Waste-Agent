"""Tenant-pinned delegated access token validation and server-owned equipment grants."""
from dataclasses import dataclass
from uuid import UUID
import jwt
from backend.intelligence.cases import Principal

class IdentityError(ValueError):
    pass

ROLES={"Waste.Manager":"manager","Waste.Operator":"operator","Waste.Reviewer":"reviewer"}

def uuid(value):
    try:
        return str(UUID(str(value)))
    except (ValueError,TypeError,AttributeError):
        raise IdentityError("invalid_identity") from None

@dataclass(frozen=True)
class Grant:
    role: str
    equipment_ids: frozenset[str]

class EntraVerifier:
    def __init__(self,tenant,audience,allowed_clients,grants,key_resolver=None):
        self.tenant=uuid(tenant)
        self.audience=uuid(audience)
        self.clients=frozenset(uuid(x) for x in allowed_clients)
        self.grants=dict(grants)
        self.issuer=f"https://login.microsoftonline.com/{self.tenant}/v2.0"
        if not self.clients:
            raise IdentityError("no_allowed_clients")
        # Fixed tenant-specific HTTPS JWKS, never token-supplied jku/x5u.
        jwks=jwt.PyJWKClient(f"https://login.microsoftonline.com/{self.tenant}/discovery/v2.0/keys",timeout=5,lifespan=300)
        self.key_resolver=key_resolver or (lambda token:jwks.get_signing_key_from_jwt(token).key)

    def authenticate(self,header):
        if not isinstance(header,str) or not header.startswith("Bearer ") or len(header)>16384:
            raise IdentityError("invalid_token")
        token=header[7:]
        try:
            hdr=jwt.get_unverified_header(token)
            if hdr.get("alg")!="RS256" or not isinstance(hdr.get("kid"),str) or not hdr["kid"] or len(hdr["kid"])>256 or "jku" in hdr or "x5u" in hdr:
                raise IdentityError("invalid_token")
            claims=jwt.decode(token,self.key_resolver(token),algorithms=["RS256"],audience=self.audience,issuer=self.issuer,
                options={"require":["exp","nbf","iat","iss","aud","tid","oid","sub","ver","azp","scp","roles"],"strict_aud":True},leeway=0)
            if claims["ver"]!="2.0" or uuid(claims["tid"])!=self.tenant or uuid(claims["azp"]) not in self.clients:
                raise IdentityError("invalid_token")
            if not isinstance(claims["scp"],str) or "Waste.Access" not in claims["scp"].split() or claims.get("idtyp")=="app":
                raise IdentityError("delegated_scope_required")
            actor=uuid(claims["oid"])
            roles=claims["roles"]
            if not isinstance(roles,list) or not all(isinstance(x,str) for x in roles):
                raise IdentityError("invalid_token")
        except (jwt.PyJWTError,TypeError,ValueError,KeyError):
            raise IdentityError("invalid_token") from None
        grant=self.grants.get(actor)
        if not grant or grant.role not in {ROLES[x] for x in roles if x in ROLES} or not grant.equipment_ids:
            raise IdentityError("forbidden")
        return Principal(self.tenant+":"+actor,grant.role,grant.equipment_ids)

    def owner(self,oid,equipment):
        oid=uuid(oid)
        grant=self.grants.get(oid)
        if not grant or grant.role not in {"manager","operator"} or equipment not in grant.equipment_ids:
            raise IdentityError("forbidden")
        return self.tenant+":"+oid
