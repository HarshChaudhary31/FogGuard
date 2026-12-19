"""HTTP API v2 request authorizer. The issuer is deployment configuration only."""

import hashlib
import os
import uuid
from functools import lru_cache

import jwt


@lru_cache(maxsize=1)
def keys(issuer):
    return jwt.PyJWKClient(issuer + "/.well-known/jwks.json", timeout=4, lifespan=300)


def identity(header):
    scheme, token = header.split()
    if scheme.lower() != "bearer" or len(token) > 12000:
        raise ValueError()
    issuer = os.environ["SUPABASE_URL"].rstrip("/") + "/auth/v1"
    meta = jwt.get_unverified_header(token)
    if meta.get("alg") not in ("ES256", "RS256") or not meta.get("kid"):
        raise ValueError()
    key = keys(issuer).get_signing_key(meta["kid"])
    if key.algorithm_name != meta["alg"]:
        raise ValueError()
    claims = jwt.decode(
        token,
        key.key,
        algorithms=[key.algorithm_name],
        issuer=issuer,
        audience="authenticated",
        options={
            "require": [
                "exp",
                "iat",
                "iss",
                "sub",
                "aud",
                "role",
                "email",
                "session_id",
            ]
        },
    )
    if (
        claims["role"] != "authenticated"
        or claims.get("is_anonymous")
        or not isinstance(claims["email"], str)
        or "@" not in claims["email"]
    ):
        raise ValueError()
    sub = str(uuid.UUID(claims["sub"]))
    uuid.UUID(claims["session_id"])
    namespace = hashlib.sha256(issuer.encode()).hexdigest()[:24]
    return {
        "uid": "sb#" + namespace + "#" + sub,
        "email": claims["email"],
        "role": claims["role"],
    }


def handler(event, context):
    try:
        user = identity(event["headers"]["authorization"])
        return {"isAuthorized": True, "context": user}
    except Exception:
        return {"isAuthorized": False}
