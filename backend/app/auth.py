"""Authentication: bcrypt password hashing, HS256 JWT tokens, session revocation & RBAC.
- Roles: 'owner' and 'admin'.
- Admin account is created ONLY from ADMIN_EMAIL / ADMIN_PASSWORD in backend/.env.
- Public signup strictly creates 'owner' accounts with empty businesses (never admin).
- Signed JWTs carry sub/user_id, email, role, business_id, company_id, iat, exp, jti.
- Active token hashes are tracked in `sessions` so logout immediately revokes JWTs.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
from fastapi import HTTPException

from .config import (
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    ENV,
    JWT_SECRET_KEY,
    LOCAL_DB_PATH,
    SESSION_TTL_HOURS,
)
from .storage import StorageManager


def _get_jwt_secret() -> bytes:
    if JWT_SECRET_KEY:
        return JWT_SECRET_KEY.encode("utf-8")
    if ENV.strip().lower() == "production":
        raise RuntimeError(
            "JWT_SECRET_KEY is required when CARBONLENS_ENV=production. "
            "Refusing to sign tokens without an explicit server secret."
        )
    # Dev-only persisted random key so dev server restarts keep sessions valid
    secret_file = LOCAL_DB_PATH.parent / ".jwt_dev_secret"
    if secret_file.exists():
        val = secret_file.read_text(encoding="utf-8").strip()
        if len(val) >= 32:
            return val.encode("utf-8")
    gen = secrets.token_urlsafe(48)
    secret_file.parent.mkdir(parents=True, exist_ok=True)
    secret_file.write_text(gen, encoding="utf-8")
    return gen.encode("utf-8")


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode((data + pad).encode("ascii"))


def encode_jwt(payload: dict) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(_get_jwt_secret(), signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}"


def decode_jwt(token: str) -> dict:
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(status_code=401, detail="Invalid JWT format.")
    h_b64, p_b64, s_b64 = parts
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    expected_sig = hmac.new(_get_jwt_secret(), signing_input, hashlib.sha256).digest()
    try:
        actual_sig = _b64url_decode(s_b64)
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid JWT signature encoding.")
    if not hmac.compare_digest(expected_sig, actual_sig):
        raise HTTPException(status_code=401, detail="Invalid JWT signature.")
    try:
        header = json.loads(_b64url_decode(h_b64).decode("utf-8"))
        payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=401, detail="Malformed JWT payload.")
    if header.get("alg") != "HS256":
        raise HTTPException(status_code=401, detail="Unsupported JWT algorithm.")
    exp = payload.get("exp")
    if not isinstance(exp, (int, float)) or datetime.now(timezone.utc).timestamp() >= exp:
        raise HTTPException(status_code=401, detail="JWT token has expired. Please sign in again.")
    return payload


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def public_user(user: dict) -> dict:
    bid = user.get("business_id")
    return {
        "id": user["id"],
        "user_id": user["id"],
        "email": user["email"],
        "name": user.get("name", ""),
        "role": user.get("role", "owner"),
        "business_id": bid,
        "company_id": bid,
        "login_count": user.get("login_count", 0),
        "last_login_at": user.get("last_login_at"),
        "created_at": user.get("created_at"),
    }


def ensure_admin_from_env(storage: StorageManager) -> None:
    """Create or sync admin account exclusively from environment variables."""
    if not ADMIN_EMAIL or not ADMIN_PASSWORD:
        return
    if len(ADMIN_PASSWORD) < 8:
        return
    existing = storage.get_by_id("users", ADMIN_EMAIL, id_field="email")
    now_iso = datetime.now(timezone.utc).isoformat()
    if not existing:
        storage.insert_item(
            "users",
            {
                "id": f"usr-admin-{uuid.uuid4().hex[:8]}",
                "email": ADMIN_EMAIL,
                "name": "CarbonLens Admin",
                "password_hash": hash_password(ADMIN_PASSWORD),
                "role": "admin",
                "business_id": None,
                "company_id": None,
                "login_count": 0,
                "last_login_at": None,
                "created_at": now_iso,
            },
        )
    elif existing.get("role") != "admin":
        updated = dict(existing)
        updated["role"] = "admin"
        storage.upsert_item("users", existing["id"], updated)


def create_session(storage: StorageManager, user_id: str, user: Optional[dict] = None) -> str:
    """Issue a signed HS256 JWT and persist its SHA-256 hash in `sessions` for revocation."""
    if user is None:
        user = storage.get_by_id("users", user_id) or {"id": user_id, "role": "owner", "email": ""}
    now = datetime.now(timezone.utc)
    expires = now + timedelta(hours=max(1, SESSION_TTL_HOURS))
    jti = uuid.uuid4().hex
    bid = user.get("business_id")
    jwt_payload = {
        "sub": user_id,
        "user_id": user_id,
        "email": user.get("email", ""),
        "role": user.get("role", "owner"),
        "business_id": bid,
        "company_id": bid,
        "iat": int(now.timestamp()),
        "exp": int(expires.timestamp()),
        "jti": jti,
    }
    token = encode_jwt(jwt_payload)
    storage.insert_item(
        "sessions",
        {
            "id": f"ses-{uuid.uuid4().hex[:10]}",
            "jti": jti,
            "token_hash": _hash_token(token),
            "user_id": user_id,
            "created_at": now.isoformat(),
            "expires_at": expires.isoformat(),
        },
    )
    return token


def delete_session(storage: StorageManager, raw_token: str) -> None:
    th = _hash_token(raw_token)
    remaining = [s for s in storage.list_items("sessions") if s.get("token_hash") != th]
    storage.replace_collection("sessions", remaining)


def delete_user_sessions(storage: StorageManager, user_id: str, keep_token: Optional[str] = None) -> None:
    keep_hash = _hash_token(keep_token) if keep_token else None
    remaining = [
        s
        for s in storage.list_items("sessions")
        if s.get("user_id") != user_id or (keep_hash and s.get("token_hash") == keep_hash)
    ]
    storage.replace_collection("sessions", remaining)


def extract_bearer_token(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return parts[1].strip() or None


def make_empty_business(business_id: str, owner_name: str, email: str, user_id: Optional[str] = None) -> dict:
    """Every newly signed-up owner gets an EMPTY business record."""
    now_iso = datetime.now(timezone.utc).isoformat()
    return {
        "business_id": business_id,
        "company_id": business_id,
        "owner_user_id": user_id,
        "business_name": "",
        "registration_number": "",
        "owner_name": owner_name,
        "email": email,
        "gstin": "",
        "udyam_number": "",
        "industry_type": "",
        "msme_category": "Small",
        "city": "",
        "state": "Maharashtra",
        "employees": 1,
        "turnover_range": "",
        "annual_turnover_inr": 0,
        "reporting_period": datetime.now(timezone.utc).strftime("%Y-%m"),
        "electricity_kwh": 0,
        "electricity_unit": "kWh",
        "electricity_tariff_inr": 0,
        "power_factor": 0,
        "diesel_litres": 0,
        "petrol_litres": 0,
        "lpg_kg": 0,
        "png_scm": 0,
        "production_quantity": 0,
        "production_unit": "units",
        "roof_area_sq_ft": 0,
        "not_applicable_categories": {},
        "suppliers": [],
        "registration_completed": False,
        "created_at": now_iso,
        "updated_at": now_iso,
    }


def resolve_user_from_token(storage: StorageManager, raw_token: Optional[str]) -> dict:
    if not raw_token:
        raise HTTPException(status_code=401, detail="Authentication required.")

    # Verify JWT signature & expiration when token is a JWT; fallback to session lookup for legacy tokens
    jwt_claims: Optional[dict] = None
    if raw_token.count(".") == 2:
        jwt_claims = decode_jwt(raw_token)

    th = _hash_token(raw_token)
    ses = storage.get_by_id("sessions", th, id_field="token_hash")
    if not ses:
        raise HTTPException(status_code=401, detail="Invalid, revoked, or expired session.")
    exp_str = ses.get("expires_at")
    if exp_str:
        try:
            if datetime.fromisoformat(exp_str) < datetime.now(timezone.utc):
                delete_session(storage, raw_token)
                raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
        except ValueError:
            pass
    user_id = jwt_claims["user_id"] if jwt_claims and "user_id" in jwt_claims else ses.get("user_id", "")
    user = storage.get_by_id("users", user_id)
    if not user:
        raise HTTPException(status_code=401, detail="Account no longer exists.")
    return user


def enforce_business_access(user: dict, requested_business_id: Optional[str]) -> str:
    """Strictly enforce tenant isolation in the backend.
    - 'owner' can ONLY access their own business_id / company_id (403 on cross-tenant access).
    - 'admin' may inspect any requested business_id.
    """
    role = user.get("role", "owner")
    own_biz = user.get("business_id")
    if role == "admin":
        if not requested_business_id:
            raise HTTPException(status_code=400, detail="business_id is required for admin requests.")
        return requested_business_id
    if not own_biz:
        raise HTTPException(status_code=403, detail="No business assigned to this account.")
    if requested_business_id and requested_business_id != own_biz:
        raise HTTPException(
            status_code=403,
            detail="Forbidden: you can only access your own business records.",
        )
    return own_biz
