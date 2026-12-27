"""CarbonLens FastAPI Application — Prompt 2 Core Modules Backend.
Exposes Business Registration, Document Intelligence (upload + extraction + review),
Emission Factor Registry, Smart Validation, and Carbon Calculator APIs.
"""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import re
import secrets
import uuid
from typing import Literal, Optional

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from .calculator import calculate_emissions, summarize_calculations
from .config import ALLOWED_EXTENSIONS, CORS_ORIGINS, MAX_UPLOAD_BYTES, MAX_UPLOAD_MB, UPLOAD_DIR
from .factors import COVERED_SCOPE3_CATEGORIES, EMISSION_FACTORS, get_factor
from .ocr_service import extract_from_bytes, get_ocr_status
from .schemas import (
    BusinessProfileIn,
    CalculationRequest,
    DocumentReviewIn,
    SupplierIn,
)
from .storage import storage
from .auth import (
    create_session,
    delete_session,
    delete_user_sessions,
    enforce_business_access,
    ensure_admin_from_env,
    extract_bearer_token,
    hash_password,
    make_empty_business,
    public_user,
    resolve_user_from_token,
    verify_password,
)
from .validation import validate_calculation_input, validate_suppliers
from ml.services.duplicate_detector import analyze_data_quality
from ml.services.duplicate_engine import detect_duplicate_transactions
from ml.services.ml_inference import get_model_registry, predict_anomaly, predict_forecast, predict_monthly_forecast
from ml.services.trust_score import compute_carbon_trust_score, score_from_dimensions
from .roi_engine import calculate_financial_roi
from .recommendations_engine import generate_recommendations
from .carbontwin_service import simulate_carbontwin
from .intelligence_service import (
    analyze_double_counting,
    analyze_historical_trends,
    analyze_purchase_gaps,
    build_carbon_intelligence,
)
from .passport_service import build_carbon_passport
from pydantic import BaseModel, Field

app = FastAPI(
    title="CarbonLens API",
    version="2.0.0",
    description="AI-Powered Carbon Intelligence Platform for Indian MSMEs — Core Modules API",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def _bootstrap_admin():
    ensure_admin_from_env(storage)


_PUBLIC_API_EXACT = {
    "/api/health",
    "/api/emission-factors",
    "/api/auth/signup",
    "/api/auth/login",
}


@app.middleware("http")
async def enforce_api_auth(request: Request, call_next):
    path = request.url.path
    if request.method == "OPTIONS" or not path.startswith("/api/"):
        return await call_next(request)
    if path in _PUBLIC_API_EXACT or path.startswith("/api/passport/shared/"):
        return await call_next(request)
    raw_token = extract_bearer_token(request.headers.get("authorization"))
    try:
        request.state.user = resolve_user_from_token(storage, raw_token)
    except HTTPException as exc:
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
    return await call_next(request)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    return response


@app.exception_handler(Exception)
async def global_exception_handler(_request: Request, _exc: Exception):
    # Prevent raw stack traces or internal config details from leaking to clients
    return JSONResponse(status_code=500, content={"detail": "Internal server error."})


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "carbonlens-api",
        "version": "2.0.0",
        "storage": storage.get_status(),
        "ocr": get_ocr_status(),
    }


# ---------------------------------------------------------------------------
# AUTHENTICATION, ROLES (owner / admin) & ADMIN OVERVIEW
# ---------------------------------------------------------------------------
class SignupIn(BaseModel):
    name: str = Field(..., min_length=2)
    email: str = Field(..., min_length=5)
    password: str = Field(..., min_length=8)
    confirm_password: str = Field(..., min_length=8)


class LoginIn(BaseModel):
    email: str = Field(..., min_length=5)
    password: str = Field(..., min_length=1)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=8)
    confirm_new_password: str = Field(..., min_length=8)


class OrderCarbonIn(BaseModel):
    # `id`, `certificate_no`, and all 6 `*_co2e_kg` fields remain optional for API compatibility
    # but are ALWAYS ignored — server generates IDs and recalculates emissions authoritatively.
    id: Optional[str] = None
    business_id: Optional[str] = None
    certificate_no: Optional[str] = None
    buyer_name: str = Field(..., min_length=1)
    part_name: str = Field(..., min_length=1)
    part_number: str = ""
    quantity: float = Field(..., gt=0)
    material_factor_id: str = Field(..., min_length=1)
    billet_weight_per_part_kg: float = Field(default=0, ge=0)
    material_weight_per_part_kg: float = Field(default=0, ge=0)
    freight_tonne_km: float = Field(default=0, ge=0)
    production_share_pct: float = Field(default=0, ge=0, le=100)
    material_co2e_kg: Optional[float] = Field(default=None, ge=0)
    electricity_co2e_kg: Optional[float] = Field(default=None, ge=0)
    fuel_co2e_kg: Optional[float] = Field(default=None, ge=0)
    freight_co2e_kg: Optional[float] = Field(default=None, ge=0)
    total_order_co2e_kg: Optional[float] = Field(default=None, ge=0)
    per_part_co2e_kg: Optional[float] = Field(default=None, ge=0)
    notes: str = ""


def _req_user(request: Request) -> dict:
    user = getattr(request.state, "user", None)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    return user


def _require_admin(request: Request) -> dict:
    user = _req_user(request)
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")
    return user


@app.post("/api/auth/signup")
def auth_signup(payload: SignupIn):
    email_norm = payload.email.strip().lower()
    if "@" not in email_norm or "." not in email_norm.split("@")[-1]:
        raise HTTPException(status_code=422, detail="Please enter a valid email address.")
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=422, detail="Password and Confirm Password do not match.")
    if len(payload.password) < 8:
        raise HTTPException(status_code=422, detail="Password must be at least 8 characters.")
    if storage.get_by_id("users", email_norm, id_field="email"):
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    now_iso = datetime.now(timezone.utc).isoformat()
    user_id = f"usr-{uuid.uuid4().hex[:10]}"
    biz_id = f"biz-{uuid.uuid4().hex[:10]}"

    # Public signup strictly creates 'owner' accounts (NEVER 'admin') with an EMPTY business
    user_rec = {
        "id": user_id,
        "email": email_norm,
        "name": payload.name.strip(),
        "password_hash": hash_password(payload.password),
        "role": "owner",
        "business_id": biz_id,
        "company_id": biz_id,
        "login_count": 1,
        "last_login_at": now_iso,
        "created_at": now_iso,
    }
    empty_biz = make_empty_business(biz_id, payload.name.strip(), email_norm, user_id=user_id)
    storage.insert_item("users", user_rec)
    storage.insert_item("businesses", empty_biz)
    token = create_session(storage, user_id, user_rec)
    return {
        "token": token,
        "user": public_user(user_rec),
        "business": empty_biz,
    }


@app.post("/api/auth/login")
def auth_login(payload: LoginIn):
    email_norm = payload.email.strip().lower()
    user = storage.get_by_id("users", email_norm, id_field="email")
    if not user or not verify_password(payload.password, user.get("password_hash", "")):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    now_iso = datetime.now(timezone.utc).isoformat()
    updated = dict(user)
    updated["login_count"] = int(user.get("login_count", 0)) + 1
    updated["last_login_at"] = now_iso
    storage.upsert_item("users", user["id"], updated)

    token = create_session(storage, user["id"], updated)
    biz = (
        storage.get_by_id("businesses", user["business_id"], id_field="business_id")
        if user.get("business_id")
        else None
    )
    return {
        "token": token,
        "user": public_user(updated),
        "business": biz,
    }


@app.post("/api/auth/change-password")
def auth_change_password(payload: ChangePasswordIn, request: Request):
    user = _req_user(request)
    if not verify_password(payload.current_password, user.get("password_hash", "")):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    if payload.new_password != payload.confirm_new_password:
        raise HTTPException(status_code=422, detail="New password and confirmation do not match.")
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=422, detail="New password must be at least 8 characters.")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=422, detail="New password must be different from current password.")
    updated = dict(user)
    updated["password_hash"] = hash_password(payload.new_password)
    storage.upsert_item("users", user["id"], updated)
    current_token = extract_bearer_token(request.headers.get("authorization"))
    delete_user_sessions(storage, user["id"], keep_token=current_token)
    return {"password_changed": True, "message": "Password updated and other sessions revoked."}


@app.post("/api/auth/logout")
def auth_logout(request: Request):
    raw_token = extract_bearer_token(request.headers.get("authorization"))
    if raw_token:
        delete_session(storage, raw_token)
    return {"logged_out": True}


@app.get("/api/auth/me")
def auth_me(request: Request):
    user = _req_user(request)
    biz = (
        storage.get_by_id("businesses", user["business_id"], id_field="business_id")
        if user.get("business_id")
        else None
    )
    return {"user": public_user(user), "business": biz}


@app.get("/api/admin/overview")
def admin_overview(request: Request):
    _require_admin(request)
    users = storage.list_items("users")
    businesses = storage.list_items("businesses")
    suppliers = storage.list_items("suppliers")
    documents = storage.list_items("documents")
    orders = storage.list_items("orders")
    trust_scores = storage.list_items("trust_scores")

    elec_ef = float((get_factor("ef-cea-v22") or {})["emission_factor_value"])
    diesel_ef = float((get_factor("ef-diesel") or {})["emission_factor_value"])
    petrol_ef = float((get_factor("ef-petrol") or {})["emission_factor_value"])
    lpg_ef = float((get_factor("ef-lpg") or {})["emission_factor_value"])
    png_ef = float((get_factor("ef-png") or {})["emission_factor_value"])

    total_users = len(users)
    total_logins = sum(int(u.get("login_count", 0)) for u in users)
    login_times = [u.get("last_login_at") for u in users if u.get("last_login_at")]
    last_login_at = max(login_times) if login_times else None

    users_by_biz = {u.get("business_id"): u for u in users if u.get("business_id")}
    sup_by_biz: dict[str, list[dict]] = {}
    for s in suppliers:
        bid = s.get("business_id") or s.get("company_id") or ""
        sup_by_biz.setdefault(bid, []).append(s)

    doc_by_biz: dict[str, list[dict]] = {}
    for d in documents:
        bid = d.get("business_id") or d.get("company_id") or ""
        doc_by_biz.setdefault(bid, []).append(d)

    ord_by_biz: dict[str, list[dict]] = {}
    for o in orders:
        bid = o.get("business_id") or o.get("company_id") or ""
        ord_by_biz.setdefault(bid, []).append(o)

    cts_by_biz = {t.get("id"): t for t in trust_scores}

    total_supplier_spend = 0.0
    total_monthly_emissions_kg = 0.0
    active_businesses = 0
    inactive_businesses = 0
    total_orders = 0
    total_docs_verified = 0
    biz_rows = []

    for b in businesses:
        bid = b.get("business_id") or b.get("company_id") or ""
        owner_u = users_by_biz.get(bid)
        b_sups = sup_by_biz.get(bid) if bid in sup_by_biz else (b.get("suppliers") or [])
        b_docs = doc_by_biz.get(bid, [])
        b_orders = ord_by_biz.get(bid, [])
        b_spend = sum(float(s.get("annual_spend_inr") or 0) for s in b_sups)
        total_supplier_spend += b_spend

        kwh = float(b.get("electricity_kwh") or 0)
        tariff = float(b.get("electricity_tariff_inr") or 0)
        diesel_l = float(b.get("diesel_litres") or 0)
        petrol_l = float(b.get("petrol_litres") or 0)
        lpg_kg = float(b.get("lpg_kg") or 0)
        png_scm = float(b.get("png_scm") or 0)
        prod_qty = float(b.get("production_quantity") or 0)

        elec_co2 = round(kwh * elec_ef, 2)
        fuel_co2 = round(diesel_l * diesel_ef + petrol_l * petrol_ef + lpg_kg * lpg_ef + png_scm * png_ef, 2)
        monthly_co2_kg = round(elec_co2 + fuel_co2, 2)
        total_monthly_emissions_kg += monthly_co2_kg
        energy_spend_inr = round(kwh * tariff, 2)

        is_active = bool(b.get("registration_completed")) or kwh > 0 or len(b_sups) > 0 or len(b_docs) > 0
        if is_active:
            active_businesses += 1
        else:
            inactive_businesses += 1

        verified_docs = sum(1 for d in b_docs if d.get("review_status") == "approved")
        total_docs_verified += verified_docs
        total_orders += len(b_orders)
        cts_entry = cts_by_biz.get(bid)
        cts_val = cts_entry.get("overall") if isinstance(cts_entry, dict) else None

        biz_rows.append({
            "business_id": bid,
            "company_id": bid,
            "business_name": b.get("business_name") or "(Incomplete Registration)",
            "owner_user_id": (owner_u or {}).get("id") or b.get("owner_user_id"),
            "owner_name": (owner_u or {}).get("name") or b.get("owner_name") or "",
            "owner_email": (owner_u or {}).get("email") or b.get("email") or "",
            "industry_type": b.get("industry_type") or "",
            "city": b.get("city") or "",
            "state": b.get("state") or "",
            "is_active": is_active,
            "electricity_kwh": kwh,
            "electricity_tariff_inr": tariff,
            "energy_spend_inr": energy_spend_inr,
            "diesel_litres": diesel_l,
            "petrol_litres": petrol_l,
            "lpg_kg": lpg_kg,
            "png_scm": png_scm,
            "monthly_emissions_kg": monthly_co2_kg,
            "electricity_emissions_kg": elec_co2,
            "fuel_emissions_kg": fuel_co2,
            "production_quantity": prod_qty,
            "production_unit": b.get("production_unit") or "units",
            "orders_count": len(b_orders),
            "suppliers_count": len(b_sups),
            "total_supplier_spend_inr": round(b_spend, 2),
            "documents_count": len(b_docs),
            "documents_verified_count": verified_docs,
            "cts_score": cts_val,
            "registration_completed": bool(b.get("registration_completed")),
            "created_at": b.get("created_at"),
            "login_count": int((owner_u or {}).get("login_count", 0)),
            "last_login_at": (owner_u or {}).get("last_login_at"),
        })

    recent_logins = [
        {
            "user_id": u.get("id"),
            "name": u.get("name") or "",
            "email": u.get("email") or "",
            "role": u.get("role") or "owner",
            "business_id": u.get("business_id"),
            "login_count": int(u.get("login_count", 0)),
            "last_login_at": u.get("last_login_at"),
        }
        for u in sorted(
            [x for x in users if x.get("last_login_at")],
            key=lambda x: str(x.get("last_login_at")),
            reverse=True,
        )[:10]
    ]

    recent_registrations = [
        {
            "business_id": r["business_id"],
            "business_name": r["business_name"],
            "owner_email": r["owner_email"],
            "registration_completed": r["registration_completed"],
            "created_at": r["created_at"],
        }
        for r in sorted(
            [x for x in biz_rows if x.get("created_at")],
            key=lambda x: str(x.get("created_at")),
            reverse=True,
        )[:10]
    ]

    return {
        "total_users": total_users,
        "total_logins": total_logins,
        "last_login_at": last_login_at,
        "registered_businesses": len(businesses),
        "active_businesses": active_businesses,
        "inactive_businesses": inactive_businesses,
        "total_monthly_emissions_kg": round(total_monthly_emissions_kg, 2),
        "total_supplier_spend_inr": round(total_supplier_spend, 2),
        "total_orders": total_orders,
        "total_documents": len(documents),
        "total_documents_verified": total_docs_verified,
        "recent_logins": recent_logins,
        "recent_registrations": recent_registrations,
        "diagnostics": {
            "storage": storage.get_status(),
            "ocr": get_ocr_status(),
        },
        "businesses": biz_rows,
    }


@app.get("/api/admin/businesses/{business_id}")
def admin_business_detail(business_id: str, request: Request):
    """Read-only deep inspection of a single company for Platform Admins."""
    _require_admin(request)
    biz = storage.get_by_id("businesses", business_id, id_field="business_id")
    if not biz:
        raise HTTPException(status_code=404, detail="Business not found.")
    owner_u = next(
        (u for u in storage.list_items("users") if u.get("business_id") == business_id),
        None,
    )
    suppliers = [
        s for s in storage.list_items("suppliers")
        if (s.get("business_id") or s.get("company_id")) == business_id
    ] or (biz.get("suppliers") or [])
    documents = [
        d for d in storage.list_items("documents")
        if (d.get("business_id") or d.get("company_id")) == business_id
    ]
    orders = [
        o for o in storage.list_items("orders")
        if (o.get("business_id") or o.get("company_id")) == business_id
    ]
    calculations = [
        c for c in storage.list_items("carbon_calculations")
        if (c.get("business_id") or c.get("company_id")) == business_id
    ]
    cts = storage.get_by_id("trust_scores", business_id)
    return {
        "read_only": True,
        "company_id": business_id,
        "business": biz,
        "owner": public_user(owner_u) if owner_u else None,
        "suppliers": suppliers,
        "documents": documents,
        "orders": orders,
        "calculations": calculations,
        "trust_score": cts,
    }


# ---------------------------------------------------------------------------
# MODULE 1 — BUSINESS REGISTRATION & SUPPLIERS
# ---------------------------------------------------------------------------
def _recalculate_and_persist_cts(business_id: Optional[str] = None) -> dict:
    """Single authoritative recalculation & persistence trigger for CTS."""
    docs = storage.list_items("documents")
    calcs = storage.list_items("carbon_calculations")
    biz_profile = (
        storage.get_by_id("businesses", business_id, id_field="business_id")
        if business_id
        else None
    )
    cts = compute_carbon_trust_score(
        documents=docs,
        calculations=calcs,
        business_id=business_id,
        business_profile=biz_profile,
    )
    persist_id = business_id or "__global__"
    cts_record = dict(cts)
    cts_record["id"] = persist_id
    storage.upsert_item("trust_scores", persist_id, cts_record)
    return cts


def _save_business(payload: BusinessProfileIn, is_new: bool = False) -> dict:
    existing = storage.list_items("businesses")
    biz_id = payload.business_id or (
        f"biz-{uuid.uuid4().hex[:8]}" if is_new or not existing else existing[0]["business_id"]
    )
    now_iso = datetime.now(timezone.utc).isoformat()
    prev_biz = storage.get_by_id("businesses", biz_id, id_field="business_id")
    record = payload.model_dump()
    record["business_id"] = biz_id
    record["company_id"] = biz_id
    record["registration_completed"] = True
    record["updated_at"] = now_iso
    if prev_biz:
        record["created_at"] = prev_biz.get("created_at") or now_iso
        if prev_biz.get("owner_user_id"):
            record["owner_user_id"] = prev_biz.get("owner_user_id")
    elif is_new or not existing:
        record["created_at"] = now_iso

    all_suppliers = storage.list_items("suppliers")
    if "suppliers" in payload.model_fields_set:
        supplier_dicts = []
        for s in payload.suppliers:
            sd = s.model_dump()
            sd["id"] = sd.get("id") or f"sup-{uuid.uuid4().hex[:8]}"
            sd["business_id"] = biz_id
            sd["company_id"] = biz_id
            supplier_dicts.append(sd)
        # Preserve suppliers of other businesses (strict per-business isolation!)
        other_suppliers = [s for s in all_suppliers if (s.get("business_id") or s.get("company_id")) != biz_id]
        storage.replace_collection("suppliers", other_suppliers + supplier_dicts)
    else:
        # Caller omitted `suppliers` — preserve existing suppliers for this company!
        supplier_dicts = [s for s in all_suppliers if (s.get("business_id") or s.get("company_id")) == biz_id]
        if not supplier_dicts and prev_biz:
            supplier_dicts = list(prev_biz.get("suppliers") or [])
    record["suppliers"] = supplier_dicts

    supplier_warnings = validate_suppliers(supplier_dicts)
    storage.upsert_item("businesses", biz_id, record, id_field="business_id")
    storage.ensure_reporting_period(biz_id, payload.reporting_period)
    cts = _recalculate_and_persist_cts(biz_id)

    return {
        "business": record,
        "trust_score": cts,
        "validation_warnings": [w.model_dump() for w in supplier_warnings],
    }


@app.post("/api/business/register")
def register_business(payload: BusinessProfileIn, request: Request):
    user = _req_user(request)
    if user.get("role") != "admin":
        payload.business_id = enforce_business_access(user, payload.business_id)
    return _save_business(payload, is_new=True)


@app.get("/api/businesses")
def list_businesses(request: Request):
    user = _req_user(request)
    items = storage.list_items("businesses")
    if user.get("role") != "admin":
        items = [b for b in items if b.get("business_id") == user.get("business_id")]
    return {"businesses": items}


@app.get("/api/business/profile")
def get_business_profile(request: Request, business_id: Optional[str] = None):
    user = _req_user(request)
    target = enforce_business_access(user, business_id) if (user.get("role") != "admin" or business_id) else None
    if target:
        biz = storage.get_by_id("businesses", target, id_field="business_id")
        if not biz:
            return {"business": None, "message": f"Business '{target}' not found."}
        return {"business": biz}
    items = storage.list_items("businesses")
    if not items:
        return {"business": None, "message": "No business registered yet."}
    return {"business": items[0]}


@app.put("/api/business/profile")
def update_business_profile(payload: BusinessProfileIn, request: Request):
    user = _req_user(request)
    if user.get("role") != "admin":
        payload.business_id = enforce_business_access(user, payload.business_id)
    return _save_business(payload, is_new=False)


@app.get("/api/suppliers")
def list_suppliers(request: Request):
    user = _req_user(request)
    items = storage.list_items("suppliers")
    if user.get("role") != "admin":
        items = [s for s in items if s.get("business_id") == user.get("business_id")]
    return {"suppliers": items}


@app.post("/api/suppliers")
def add_supplier(supplier: SupplierIn, request: Request):
    user = _req_user(request)
    biz_id = enforce_business_access(user, supplier.business_id)
    item = supplier.model_dump()
    item["id"] = item.get("id") or f"sup-{uuid.uuid4().hex[:8]}"
    item["business_id"] = biz_id
    item["company_id"] = biz_id
    warnings = validate_suppliers([item])
    storage.upsert_item("suppliers", item["id"], item)
    # Mirror into business.suppliers for consistency
    biz = storage.get_by_id("businesses", biz_id, id_field="business_id")
    if biz:
        b_sups = [s for s in (biz.get("suppliers") or []) if s.get("id") != item["id"]]
        b_sups.append(item)
        biz["suppliers"] = b_sups
        storage.upsert_item("businesses", biz_id, biz, id_field="business_id")
    return {"supplier": item, "validation_warnings": [w.model_dump() for w in warnings]}


@app.put("/api/suppliers/{supplier_id}")
def update_supplier(supplier_id: str, supplier: SupplierIn, request: Request):
    user = _req_user(request)
    existing = storage.get_by_id("suppliers", supplier_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Supplier not found.")
    biz_id = enforce_business_access(user, existing.get("business_id") or existing.get("company_id"))
    item = supplier.model_dump()
    item["id"] = supplier_id
    item["business_id"] = biz_id
    item["company_id"] = biz_id
    warnings = validate_suppliers([item])
    storage.upsert_item("suppliers", supplier_id, item)
    biz = storage.get_by_id("businesses", biz_id, id_field="business_id")
    if biz:
        b_sups = [s for s in (biz.get("suppliers") or []) if s.get("id") != supplier_id]
        b_sups.append(item)
        biz["suppliers"] = b_sups
        storage.upsert_item("businesses", biz_id, biz, id_field="business_id")
    return {"supplier": item, "validation_warnings": [w.model_dump() for w in warnings]}


@app.delete("/api/suppliers/{supplier_id}")
def delete_supplier(supplier_id: str, request: Request):
    user = _req_user(request)
    existing = storage.get_by_id("suppliers", supplier_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Supplier not found.")
    biz_id = enforce_business_access(user, existing.get("business_id") or existing.get("company_id"))
    remaining = [s for s in storage.list_items("suppliers") if s.get("id") != supplier_id]
    storage.replace_collection("suppliers", remaining)
    biz = storage.get_by_id("businesses", biz_id, id_field="business_id")
    if biz:
        biz["suppliers"] = [s for s in (biz.get("suppliers") or []) if s.get("id") != supplier_id]
        storage.upsert_item("businesses", biz_id, biz, id_field="business_id")
    return {"deleted": True, "id": supplier_id}


@app.get("/api/orders")
def list_orders(request: Request, business_id: Optional[str] = None):
    user = _req_user(request)
    target = enforce_business_access(user, business_id) if (user.get("role") != "admin" or business_id) else None
    items = storage.list_items("orders")
    if target:
        items = [o for o in items if (o.get("business_id") or o.get("company_id")) == target]
    return {"orders": items}


def _recalculate_order_emissions(payload: OrderCarbonIn, biz: dict) -> dict:
    """Authoritative server-side order CO2e calculation mirroring src/utils/calculations.ts."""
    mat_f = get_factor(payload.material_factor_id.strip())
    if not mat_f:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid material_factor_id '{payload.material_factor_id}'. Must exist in emission factor registry.",
        )
    if mat_f.get("scope") != "Scope 3" or mat_f.get("unit") != "kg":
        raise HTTPException(
            status_code=422,
            detail=(
                f"Emission factor '{payload.material_factor_id}' (scope={mat_f.get('scope')}, "
                f"unit={mat_f.get('unit')}) cannot be used as a Scope 3 material mass (kg) factor."
            ),
        )

    def _req_factor(fid: str) -> dict:
        f = get_factor(fid)
        if not f:
            raise HTTPException(status_code=500, detail=f"Required emission factor '{fid}' missing on server.")
        return f

    elec_f = _req_factor("ef-cea-v22")
    diesel_f = _req_factor("ef-diesel")
    png_f = _req_factor("ef-png")
    lpg_f = _req_factor("ef-lpg")
    petrol_f = _req_factor("ef-petrol")
    freight_f = _req_factor("ef-freight-road")

    qty = max(1, round(float(payload.quantity)))
    billet_wt = (
        float(payload.billet_weight_per_part_kg)
        if payload.billet_weight_per_part_kg > 0
        else float(payload.material_weight_per_part_kg)
    )
    finished_wt = float(payload.material_weight_per_part_kg) if payload.material_weight_per_part_kg > 0 else billet_wt
    share_pct = round(min(100.0, max(0.0, float(payload.production_share_pct))), 1)
    share = share_pct / 100.0
    freight_tkm = float(payload.freight_tonne_km)

    elec_kwh = float(biz.get("electricity_kwh") or 0)
    diesel_l = float(biz.get("diesel_litres") or 0)
    png_scm = float(biz.get("png_scm") or 0)
    lpg_kg = float(biz.get("lpg_kg") or 0)
    petrol_l = float(biz.get("petrol_litres") or 0)

    material_co2e_kg = round(qty * billet_wt * float(mat_f["emission_factor_value"]), 4)
    electricity_co2e_kg = round(elec_kwh * share * float(elec_f["emission_factor_value"]), 4)
    fuel_co2e_kg = round(
        (
            diesel_l * float(diesel_f["emission_factor_value"])
            + png_scm * float(png_f["emission_factor_value"])
            + lpg_kg * float(lpg_f["emission_factor_value"])
            + petrol_l * float(petrol_f["emission_factor_value"])
        )
        * share,
        4,
    )
    freight_co2e_kg = round(freight_tkm * float(freight_f["emission_factor_value"]), 4)
    total_order_co2e_kg = round(material_co2e_kg + electricity_co2e_kg + fuel_co2e_kg + freight_co2e_kg, 4)
    per_part_co2e_kg = round(total_order_co2e_kg / qty, 4)

    return {
        "quantity": qty,
        "billet_weight_per_part_kg": billet_wt,
        "material_weight_per_part_kg": finished_wt,
        "production_share_pct": share_pct,
        "freight_tonne_km": freight_tkm,
        "material_co2e_kg": material_co2e_kg,
        "electricity_co2e_kg": electricity_co2e_kg,
        "fuel_co2e_kg": fuel_co2e_kg,
        "freight_co2e_kg": freight_co2e_kg,
        "total_order_co2e_kg": total_order_co2e_kg,
        "per_part_co2e_kg": per_part_co2e_kg,
        "calculation_source": "server_recalculated",
        "business_energy_snapshot": {
            "electricity_kwh": elec_kwh,
            "diesel_litres": diesel_l,
            "png_scm": png_scm,
            "lpg_kg": lpg_kg,
            "petrol_litres": petrol_l,
            "reporting_period": biz.get("reporting_period") or "",
        },
        "emission_factors_used": {
            "material": {"id": mat_f["factor_id"], "value": mat_f["emission_factor_value"], "unit": mat_f["unit"], "version": mat_f.get("version"), "verification_status": mat_f.get("verification_status")},
            "electricity": {"id": elec_f["factor_id"], "value": elec_f["emission_factor_value"], "unit": elec_f["unit"], "version": elec_f.get("version")},
            "diesel": {"id": diesel_f["factor_id"], "value": diesel_f["emission_factor_value"], "unit": diesel_f["unit"], "version": diesel_f.get("version")},
            "png": {"id": png_f["factor_id"], "value": png_f["emission_factor_value"], "unit": png_f["unit"], "version": png_f.get("version")},
            "lpg": {"id": lpg_f["factor_id"], "value": lpg_f["emission_factor_value"], "unit": lpg_f["unit"], "version": lpg_f.get("version")},
            "petrol": {"id": petrol_f["factor_id"], "value": petrol_f["emission_factor_value"], "unit": petrol_f["unit"], "version": petrol_f.get("version")},
            "freight": {"id": freight_f["factor_id"], "value": freight_f["emission_factor_value"], "unit": freight_f["unit"], "version": freight_f.get("version")},
        },
    }


@app.post("/api/orders")
def create_order(payload: OrderCarbonIn, request: Request):
    user = _req_user(request)
    biz_id = enforce_business_access(user, payload.business_id)
    biz = storage.get_by_id("businesses", biz_id, id_field="business_id")
    if not biz:
        raise HTTPException(
            status_code=404,
            detail=f"Business '{biz_id}' not found. Complete business registration before creating orders.",
        )

    calc = _recalculate_order_emissions(payload, biz)

    year = datetime.now(timezone.utc).year
    now_iso = datetime.now(timezone.utc).isoformat()

    # Never trust client-supplied `id` or `certificate_no`; generate unique IDs server-side
    # and persist with atomic insert-only semantics (cannot overwrite existing orders).
    for _attempt in range(5):
        oid = f"ord-{uuid.uuid4().hex[:16]}"
        cert_no = f"CL-ORD-{year}-{uuid.uuid4().hex[:8].upper()}"
        rec = {
            "id": oid,
            "business_id": biz_id,
            "company_id": biz_id,
            "owner_user_id": user.get("id"),
            "certificate_no": cert_no,
            "buyer_name": payload.buyer_name.strip(),
            "part_name": payload.part_name.strip(),
            "part_number": payload.part_number.strip(),
            "material_factor_id": payload.material_factor_id.strip(),
            "notes": payload.notes.strip(),
            "created_at": now_iso,
            **calc,
        }
        try:
            storage.insert_unique("orders", oid, rec)
            return {"order": rec}
        except ValueError:
            continue
    raise HTTPException(status_code=500, detail="Unable to allocate a unique order ID. Please retry.")


@app.delete("/api/orders/{order_id}")
def delete_order_endpoint(order_id: str, request: Request):
    user = _req_user(request)
    existing = storage.get_by_id("orders", order_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Order not found.")
    enforce_business_access(user, existing.get("business_id") or existing.get("company_id"))
    remaining = [o for o in storage.list_items("orders") if o.get("id") != order_id]
    storage.replace_collection("orders", remaining)
    return {"deleted": True, "id": order_id}


# ---------------------------------------------------------------------------
# MODULE 2 — DOCUMENT INTELLIGENCE (UPLOAD, OCR/EXTRACTION, REVIEW, STORAGE)
# ---------------------------------------------------------------------------
@app.post("/api/documents/upload")
async def upload_document(
    request: Request,
    file: UploadFile = File(...),
    category: str = Form("electricity_bill"),
    business_id: str = Form(""),
):
    user = _req_user(request)
    business_id = enforce_business_access(user, business_id or None)
    filename = file.filename or "upload.bin"
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}.",
        )

    # Bounded read prevents unbounded memory allocation on oversized uploads
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds {MAX_UPLOAD_MB} MB limit.",
        )

    doc_id = f"doc-{uuid.uuid4().hex[:10]}"
    clean_base = re.sub(r"[^A-Za-z0-9._-]", "_", Path(filename).name)[:100]
    safe_name = f"{doc_id}_{clean_base}"
    file_path = UPLOAD_DIR / safe_name
    file_path.write_bytes(data)

    extracted = extract_from_bytes(data, filename, category)

    # Duplicate invoice detection scoped STRICTLY to the same business_id!
    existing_docs = [d for d in storage.list_items("documents") if d.get("business_id") == business_id]
    dup_of: Optional[str] = None
    inv_no = extracted.get("invoice_number")
    if inv_no:
        for d in existing_docs:
            if d.get("invoice_number") and d["invoice_number"].strip().upper() == inv_no.strip().upper():
                dup_of = d["id"]
                break

    if dup_of:
        review_status = "duplicate_flagged"
    elif extracted["missing_fields"] or extracted["extraction_warning"]:
        review_status = "needs_manual_review"
    else:
        review_status = "pending_review"

    now_iso = datetime.now(timezone.utc).isoformat()
    doc_record = {
        "id": doc_id,
        "business_id": business_id,
        "company_id": business_id,
        "file_name": filename,
        "stored_file_name": safe_name,
        "file_size_bytes": len(data),
        "content_type": file.content_type or "application/octet-stream",
        "category": category,
        "uploaded_at": now_iso,
        "vendor_name": extracted["vendor_name"],
        "invoice_number": inv_no,
        "invoice_date": extracted["invoice_date"],
        "reporting_period": extracted["reporting_period"],
        "quantity": extracted["quantity"],
        "unit": extracted["unit"],
        "amount_inr": extracted["amount_inr"],
        "tariff_inr_per_kwh": extracted.get("tariff_inr_per_kwh"),
        "power_factor": extracted.get("power_factor"),
        "consumer_number": extracted.get("consumer_number", ""),
        "meter_number": extracted.get("meter_number", ""),
        "fuel_type": extracted.get("fuel_type", ""),
        "confidence": extracted.get("confidence", 0),
        "hsn_code": extracted["hsn_code"],
        "emission_factor_id": extracted["suggested_factor_id"],
        "extraction_method": extracted["extraction_method"],
        "extraction_warning": extracted["extraction_warning"],
        "completeness_pct": extracted["completeness_pct"],
        "missing_fields": extracted["missing_fields"],
        "ocr_confidence_note": extracted["ocr_confidence_note"],
        "duplicate_of_id": dup_of,
        "review_status": review_status,
        "reviewer_note": "",
    }

    extracted_record = {
        "id": f"ext-{doc_id}",
        "document_id": doc_id,
        "extracted_at": now_iso,
        "extraction_method": extracted["extraction_method"],
        "raw_text_snippet": extracted["raw_text_snippet"],
        "fields": extracted["extracted_fields"],
        "completeness_pct": extracted["completeness_pct"],
        "ocr_confidence_note": extracted["ocr_confidence_note"],
    }

    storage.insert_item("documents", doc_record)
    storage.insert_item("extracted_records", extracted_record)
    if extracted["reporting_period"]:
        storage.ensure_reporting_period(business_id, extracted["reporting_period"])
    cts = _recalculate_and_persist_cts(business_id)

    return {
        "document": doc_record,
        "extracted_record": extracted_record,
        "duplicate_detected": bool(dup_of),
        "trust_score": cts,
    }


@app.get("/api/documents")
def list_documents(request: Request, business_id: Optional[str] = None):
    user = _req_user(request)
    docs = storage.list_items("documents")
    if user.get("role") != "admin":
        own = enforce_business_access(user, business_id)
        docs = [d for d in docs if d.get("business_id") == own]
    elif business_id:
        docs = [d for d in docs if d.get("business_id") == business_id]
    exts = {e["document_id"]: e for e in storage.list_items("extracted_records")}
    enriched = []
    for d in docs:
        merged = dict(d)
        merged["extracted_record"] = exts.get(d["id"])
        enriched.append(merged)
    return {"documents": enriched, "count": len(enriched)}


@app.get("/api/documents/{doc_id}")
def get_document(doc_id: str, request: Request):
    doc = storage.get_by_id("documents", doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    enforce_business_access(_req_user(request), doc.get("business_id"))
    ext = storage.get_by_id("extracted_records", doc_id, id_field="document_id")
    return {"document": doc, "extracted_record": ext}


@app.get("/api/documents/{doc_id}/file")
def download_document_file(doc_id: str, request: Request):
    doc = storage.get_by_id("documents", doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    enforce_business_access(_req_user(request), doc.get("business_id"))
    path = (UPLOAD_DIR / Path(doc["stored_file_name"]).name).resolve()
    if not path.is_relative_to(UPLOAD_DIR.resolve()):
        raise HTTPException(status_code=403, detail="Invalid stored document path.")
    if not path.exists():
        raise HTTPException(status_code=404, detail="Stored file not found on disk.")
    return FileResponse(path, media_type=doc.get("content_type"), filename=doc["file_name"])


@app.put("/api/documents/{doc_id}/review")
def review_document(doc_id: str, payload: DocumentReviewIn, request: Request):
    doc = storage.get_by_id("documents", doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    enforce_business_access(_req_user(request), doc.get("business_id"))

    updated = dict(doc)
    updated["review_status"] = payload.review_status
    updated["reviewer_note"] = payload.reviewer_note or ""
    updated["reviewed_at"] = datetime.now(timezone.utc).isoformat()

    for key in [
        "vendor_name",
        "invoice_number",
        "invoice_date",
        "reporting_period",
        "amount_inr",
        "quantity",
        "unit",
        "hsn_code",
        "line_item_description",
        "emission_factor_id",
    ]:
        val = getattr(payload, key)
        if val is not None:
            updated[key] = val

    # Recompute completeness after manual edits
    missing = []
    if not (updated.get("vendor_name") or "").strip():
        missing.append("Supplier / Utility")
    if not (updated.get("invoice_number") or "").strip():
        missing.append("Invoice / Bill No.")
    if not (updated.get("reporting_period") or "").strip():
        missing.append("Reporting Period (YYYY-MM)")
    if updated.get("quantity") is None:
        missing.append("Quantity / Units")
    if not (updated.get("unit") or "").strip():
        missing.append("Unit of Measurement")

    updated["missing_fields"] = missing
    updated["completeness_pct"] = round(((5 - len(missing)) / 5) * 100)

    if payload.extracted_fields is not None:
        ext = storage.get_by_id("extracted_records", doc_id, id_field="document_id") or {
            "id": f"ext-{doc_id}",
            "document_id": doc_id,
        }
        ext["fields"] = [f.model_dump() for f in payload.extracted_fields]
        ext["completeness_pct"] = updated["completeness_pct"]
        storage.upsert_item("extracted_records", ext["id"], ext)

    storage.upsert_item("documents", doc_id, updated)
    cts = _recalculate_and_persist_cts(updated.get("business_id"))
    return {
        "document": updated,
        "ready_for_calculator": payload.review_status == "approved" and not missing,
        "trust_score": cts,
    }


@app.delete("/api/documents/{doc_id}")
def delete_document(doc_id: str, request: Request):
    doc = storage.get_by_id("documents", doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    enforce_business_access(_req_user(request), doc.get("business_id"))
    biz_id = doc.get("business_id")
    remaining = [d for d in storage.list_items("documents") if d.get("id") != doc_id]
    storage.replace_collection("documents", remaining)
    cts = _recalculate_and_persist_cts(biz_id)
    return {"deleted": True, "document_id": doc_id, "trust_score": cts}


# ---------------------------------------------------------------------------
# MODULE 3 — EMISSION FACTORS, VALIDATION & CARBON CALCULATOR
# ---------------------------------------------------------------------------
@app.get("/api/emission-factors")
def list_emission_factors(scope: Optional[str] = None):
    factors = storage.list_items("emission_factors") or EMISSION_FACTORS
    if scope:
        factors = [f for f in factors if f["scope"].lower() == scope.lower()]
    return {
        "emission_factors": factors,
        "count": len(factors),
        "covered_scope_3_categories": COVERED_SCOPE3_CATEGORIES,
    }


@app.post("/api/carbon/validate")
def validate_carbon_request(req: CalculationRequest):
    factor = get_factor(req.emission_factor_id)
    existing_refs = {
        (c.get("document_reference") or "").strip().upper()
        for c in storage.list_items("carbon_calculations")
        if c.get("document_reference")
    }
    issues, norm_qty, norm_unit, conv_note = validate_calculation_input(
        activity_quantity=req.activity_quantity,
        activity_unit=req.activity_unit,
        reporting_period=req.reporting_period,
        factor=factor,
        document_reference=req.document_reference,
        existing_doc_refs=existing_refs,
    )
    return {
        "valid": not any(i.severity == "error" for i in issues),
        "normalized_quantity": norm_qty,
        "normalized_unit": norm_unit,
        "conversion_note": conv_note,
        "issues": [i.model_dump() for i in issues],
    }


@app.post("/api/carbon/calculate")
def create_carbon_calculation(req: CalculationRequest, request: Request):
    user = _req_user(request)
    req.business_id = enforce_business_access(user, req.business_id if req.business_id != "biz-default" else None)
    # Prevent unapproved / duplicate documents from silently entering calculations
    if req.document_id:
        doc = storage.get_by_id("documents", req.document_id)
        if doc:
            enforce_business_access(user, doc.get("business_id"))
            if doc.get("review_status") == "duplicate_flagged":
                raise HTTPException(
                    status_code=409,
                    detail="Cannot calculate from a duplicate-flagged document. Resolve the duplicate first.",
                )
            if doc.get("review_status") == "rejected":
                raise HTTPException(
                    status_code=400,
                    detail="Cannot calculate from a rejected document.",
                )

    existing_refs = {
        (c.get("document_reference") or "").strip().upper()
        for c in storage.list_items("carbon_calculations")
        if c.get("document_reference") and c.get("business_id") == (req.business_id or "biz-default")
    }

    record = calculate_emissions(req, existing_doc_refs=existing_refs)
    storage.insert_item("carbon_calculations", record.model_dump())
    if record.status == "completed":
        storage.ensure_reporting_period(record.business_id, record.reporting_period)
    cts = _recalculate_and_persist_cts(record.business_id)
    return {"calculation": record.model_dump(), "trust_score": cts}


@app.get("/api/carbon/summary")
def get_carbon_summary(request: Request, business_id: Optional[str] = None):
    user = _req_user(request)
    records = storage.list_items("carbon_calculations")
    if user.get("role") != "admin":
        own = enforce_business_access(user, business_id)
        records = [r for r in records if r.get("business_id") == own]
    elif business_id:
        records = [r for r in records if r.get("business_id") == business_id]
    return summarize_calculations(records)


@app.get("/api/carbon/history")
def get_carbon_history(request: Request, scope: Optional[str] = None, business_id: Optional[str] = None):
    user = _req_user(request)
    records = storage.list_items("carbon_calculations")
    if user.get("role") != "admin":
        own = enforce_business_access(user, business_id)
        records = [r for r in records if r.get("business_id") == own]
    elif business_id:
        records = [r for r in records if r.get("business_id") == business_id]
    if scope:
        records = [r for r in records if r.get("emission_scope", "").lower() == scope.lower()]
    return {"history": records, "count": len(records)}


# ---------------------------------------------------------------------------
# PROMPT 3 — AI/ML INTELLIGENCE ENDPOINTS (DO NOT ALTER PROMPT 2 ENDPOINTS)
# ---------------------------------------------------------------------------
class AnomalyRecordIn(BaseModel):
    label: Optional[str] = None
    business_id: Optional[str] = None
    reporting_period: Optional[str] = None
    electricity_kwh: Optional[float] = Field(default=None, ge=0)
    monthly_electricity_kwh: Optional[float] = Field(default=None, ge=0)
    diesel_litres: float = Field(default=0, ge=0)
    production_quantity: float = Field(..., gt=0)
    previous_production_quantity: Optional[float] = Field(default=None, gt=0)
    prev_month_electricity_kwh: Optional[float] = Field(default=None, ge=0)
    previous_month_kwh: Optional[float] = Field(default=None, ge=0)
    industry_category: Optional[str] = None
    industry: Optional[str] = None


class AnomalyRequestIn(BaseModel):
    records: Optional[list[AnomalyRecordIn]] = None
    # Single flat record support (for direct API testing)
    business_id: Optional[str] = None
    industry: Optional[str] = None
    industry_category: Optional[str] = None
    reporting_period: Optional[str] = None
    electricity_kwh: Optional[float] = Field(default=None, ge=0)
    monthly_electricity_kwh: Optional[float] = Field(default=None, ge=0)
    previous_month_kwh: Optional[float] = Field(default=None, ge=0)
    prev_month_electricity_kwh: Optional[float] = Field(default=None, ge=0)
    diesel_litres: float = Field(default=0, ge=0)
    production_quantity: Optional[float] = Field(default=None, gt=0)
    previous_production_quantity: Optional[float] = Field(default=None, gt=0)


class ForecastRequestIn(BaseModel):
    business_id: Optional[str] = None
    industry: Optional[str] = None
    daily_history_kwh: list[float] = Field(default_factory=list)
    monthly_history_kwh: list[float] = Field(default_factory=list)
    forecast_months: int = Field(default=3, ge=1, le=12)
    start_month: int = Field(default=12, ge=1, le=12)
    start_day_of_week: int = Field(default=4, ge=0, le=6)


class RecordsPayloadIn(BaseModel):
    records: Optional[list[dict]] = None
    transactions: Optional[list[dict]] = None
    # Single flat record support for /api/ml/data-quality
    business_id: Optional[str] = None
    supplier_name: Optional[str] = None
    vendor_name: Optional[str] = None
    invoice_number: Optional[str] = None
    purchase_quantity: Optional[float] = None
    quantity: Optional[float] = None
    unit: Optional[str] = None
    purchase_unit: Optional[str] = None
    invoice_amount: Optional[float] = None
    amount_inr: Optional[float] = None
    reporting_period: Optional[str] = None


class TrustScoreInputIn(BaseModel):
    business_id: str = "MSME"
    document_reliability: float = Field(..., ge=0, le=100)
    data_completeness: float = Field(..., ge=0, le=100)
    emission_factor_reliability: float = Field(..., ge=0, le=100)
    duplicate_check: float = Field(..., ge=0, le=100)


def _normalize_anom_dict(d: dict) -> dict:
    return {
        "label": d.get("label") or d.get("reporting_period") or d.get("business_id") or "period",
        "electricity_kwh": d.get("electricity_kwh") if d.get("electricity_kwh") is not None else d.get("monthly_electricity_kwh", 0),
        "diesel_litres": d.get("diesel_litres", 0),
        "production_quantity": d.get("production_quantity") or 1,
        "prev_month_electricity_kwh": (
            d.get("prev_month_electricity_kwh")
            if d.get("prev_month_electricity_kwh") is not None
            else d.get("previous_month_kwh")
        ),
        "industry_category": d.get("industry_category") or d.get("industry") or "Auto Components & Metal Forging",
    }


@app.post("/api/ml/anomaly-detection")
def run_anomaly_detection(payload: AnomalyRequestIn):
    try:
        if payload.records:
            recs = [_normalize_anom_dict(r.model_dump()) for r in payload.records]
        elif payload.electricity_kwh is not None or payload.monthly_electricity_kwh is not None:
            recs = [_normalize_anom_dict(payload.model_dump())]
        else:
            raise HTTPException(status_code=422, detail="Provide either 'records' list or a single electricity/production object.")
        return predict_anomaly(recs)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


@app.post("/api/ml/forecast")
def run_energy_forecast(payload: ForecastRequestIn):
    try:
        if payload.monthly_history_kwh:
            out = predict_monthly_forecast(
                monthly_history_kwh=payload.monthly_history_kwh,
                forecast_months=payload.forecast_months,
            )
            if payload.business_id:
                out["business_id"] = payload.business_id
            return out
        return predict_forecast(
            daily_history_kwh=payload.daily_history_kwh,
            start_month=payload.start_month,
            start_day_of_week=payload.start_day_of_week,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


@app.post("/api/ml/data-quality")
def run_data_quality_check(payload: RecordsPayloadIn):
    if payload.records is not None:
        records = payload.records
    elif payload.invoice_number is not None or payload.supplier_name is not None or payload.purchase_quantity is not None:
        records = [payload.model_dump(exclude={"records", "transactions"})]
    else:
        records = storage.list_items("documents")
    return analyze_data_quality(records)


@app.post("/api/ml/duplicate-detection")
def run_duplicate_detection(payload: RecordsPayloadIn):
    if payload.transactions is not None:
        records = payload.transactions
    elif payload.records is not None:
        records = payload.records
    else:
        records = storage.list_items("documents")
    return detect_duplicate_transactions(records)


@app.get("/api/ml/model-performance")
def get_model_performance():
    reg = get_model_registry()
    if "error" in reg:
        raise HTTPException(status_code=503, detail=reg["error"])
    return reg


@app.get("/api/carbon/trust-score")
def get_carbon_trust_score(request: Request, business_id: Optional[str] = None):
    user = _req_user(request)
    target = enforce_business_access(user, business_id) if (user.get("role") != "admin" or business_id) else None
    return _recalculate_and_persist_cts(target)


@app.post("/api/carbon/trust-score")
def compute_carbon_trust_score_from_input(payload: TrustScoreInputIn):
    return score_from_dimensions(
        business_id=payload.business_id,
        document_reliability=payload.document_reliability,
        data_completeness=payload.data_completeness,
        emission_factor_reliability=payload.emission_factor_reliability,
        duplicate_check=payload.duplicate_check,
    )


# ---------------------------------------------------------------------------
# MODULES 1–5: RECOMMENDATIONS, ROI ENGINE, CARBONTWIN & ACTION TRACKER
# ---------------------------------------------------------------------------
class RecommendationGenerateIn(BaseModel):
    business_id: Optional[str] = None
    business_data: Optional[dict] = None


class RoiCalculateIn(BaseModel):
    initial_investment_inr: Optional[float] = None
    electricity_savings_inr: float = 0.0
    fuel_savings_inr: float = 0.0
    other_gross_savings_inr: float = 0.0
    maintenance_cost_inr: float = 0.0
    period: Literal["annual", "monthly", "quarterly"] = "annual"


class CarbonTwinSimulateIn(BaseModel):
    business_id: Optional[str] = "biz-default"
    scenario_name: Optional[str] = "Custom CarbonTwin Scenario"
    baseline_annual_kwh: float = Field(default=0.0, ge=0)
    electricity_tariff_inr: float = Field(default=10.0, gt=0)
    solar_capacity_kw: float = Field(default=0.0, ge=0)
    solar_generation_kwh_yr: Optional[float] = Field(default=None, ge=0)
    solar_self_consumption_pct: float = Field(default=85.0, ge=0, le=100)
    solar_investment_inr: Optional[float] = Field(default=None, ge=0)
    led_count: int = Field(default=0, ge=0)
    led_existing_watts: float = Field(default=0.0, ge=0)
    led_proposed_watts: float = Field(default=0.0, ge=0)
    led_daily_hours: float = Field(default=0.0, ge=0, le=24)
    led_operating_days: int = Field(default=300, ge=0, le=366)
    led_investment_inr: float = Field(default=0.0, ge=0)
    mach_existing_kwh: float = Field(default=0.0, ge=0)
    mach_proposed_kwh: float = Field(default=0.0, ge=0)
    mach_investment_inr: float = Field(default=0.0, ge=0)
    fuel_type: str = "diesel"
    fuel_existing_annual: float = Field(default=0.0, ge=0)
    fuel_proposed_annual: float = Field(default=0.0, ge=0)
    fuel_price_inr: Optional[float] = Field(default=None, ge=0)
    fuel_investment_inr: float = Field(default=0.0, ge=0)


class ActionCreateIn(BaseModel):
    business_id: str = "biz-default"
    recommendation_id: Optional[str] = None
    title: str = Field(..., min_length=2)
    responsible_person: str = "Plant Operations"
    implementation_date: str = ""
    investment_amount_inr: float = Field(default=0.0, ge=0)
    status: str = "Planned"
    estimated_co2e_reduction_kg: float = Field(default=0.0, ge=0)
    estimated_annual_savings_inr: float = 0.0
    notes: str = ""


class ActionUpdateIn(BaseModel):
    status: Optional[str] = None
    responsible_person: Optional[str] = None
    implementation_date: Optional[str] = None
    investment_amount_inr: Optional[float] = Field(default=None, ge=0)
    actual_electricity_kwh_saved: Optional[float] = Field(default=None, ge=0)
    actual_fuel_saved_litres: Optional[float] = Field(default=None, ge=0)
    actual_expense_inr: Optional[float] = Field(default=None, ge=0)
    actual_gross_savings_inr: Optional[float] = Field(default=None, ge=0)
    actual_supporting_doc_ref: Optional[str] = None
    notes: Optional[str] = None


def _compute_and_store_recs(business_id: str, override_data: Optional[dict] = None) -> dict:
    biz = override_data or storage.get_by_id("businesses", business_id, id_field="business_id")
    if not biz:
        raise HTTPException(status_code=404, detail=f"Business '{business_id}' not found. Register it first or pass business_data.")
    biz_copy = dict(biz)
    biz_copy["business_id"] = business_id
    docs = [d for d in storage.list_items("documents") if d.get("business_id") == business_id]
    calcs = [c for c in storage.list_items("carbon_calculations") if c.get("business_id") == business_id]
    try:
        result = generate_recommendations(biz_copy, docs, calcs)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    rec_record = dict(result)
    rec_record["id"] = business_id
    storage.upsert_item("recommendations", business_id, rec_record)
    return result


@app.get("/api/recommendations/{business_id}")
def get_recommendations_for_business(business_id: str, request: Request):
    target = enforce_business_access(_req_user(request), business_id)
    return _compute_and_store_recs(target)


@app.post("/api/recommendations/generate")
def generate_recommendations_endpoint(payload: RecommendationGenerateIn, request: Request):
    user = _req_user(request)
    raw_bid = payload.business_id or (payload.business_data or {}).get("business_id")
    bid = enforce_business_access(user, raw_bid)
    return _compute_and_store_recs(bid, override_data=payload.business_data)


@app.post("/api/roi/calculate")
def roi_calculate_endpoint(payload: RoiCalculateIn):
    return calculate_financial_roi(
        initial_investment_inr=payload.initial_investment_inr,
        electricity_savings_inr=payload.electricity_savings_inr,
        fuel_savings_inr=payload.fuel_savings_inr,
        other_gross_savings_inr=payload.other_gross_savings_inr,
        maintenance_cost_inr=payload.maintenance_cost_inr,
        period=payload.period,
    )


class RoiReportItemIn(BaseModel):
    id: str = ""
    name: str = Field(..., min_length=1)
    category: str = ""
    initial_investment_inr: float = Field(default=0, ge=0)
    annual_net_savings_inr: float = 0
    annual_reduction_kg: float = Field(default=0, ge=0)
    roi_percent: Optional[float] = None
    payback_months: Optional[float] = None
    enabled: bool = True


class RoiReportCreateIn(BaseModel):
    business_id: Optional[str] = None
    title: str = Field(..., min_length=2)
    source: str = "portfolio"
    initial_investment_inr: float = Field(default=0, ge=0)
    annual_net_savings_inr: float = 0
    annual_electricity_savings_inr: float = 0
    annual_fuel_savings_inr: float = 0
    annual_maintenance_cost_inr: float = 0
    roi_percent: Optional[float] = None
    payback_months: Optional[float] = None
    payback_years: Optional[float] = None
    five_year_cumulative_savings_inr: float = 0
    annual_reduction_kg: float = Field(default=0, ge=0)
    items: list[RoiReportItemIn] = Field(default_factory=list)
    notes: str = ""


@app.get("/api/roi/reports")
def list_roi_reports(request: Request, business_id: Optional[str] = None):
    user = _req_user(request)
    target = enforce_business_access(user, business_id) if (user.get("role") != "admin" or business_id) else None
    items = storage.list_items("roi_reports")
    if target:
        items = [r for r in items if (r.get("business_id") or r.get("company_id")) == target]
    items.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
    return {"reports": items}


@app.post("/api/roi/reports")
def create_roi_report(payload: RoiReportCreateIn, request: Request):
    user = _req_user(request)
    biz_id = enforce_business_access(user, payload.business_id)
    import hashlib as _hl

    fp_raw = (
        f"{biz_id}|{payload.title.strip().lower()}|{round(payload.initial_investment_inr, 2)}|"
        f"{round(payload.annual_net_savings_inr, 2)}|{round(payload.annual_reduction_kg, 2)}|"
        f"{len(payload.items)}"
    )
    fingerprint = _hl.sha256(fp_raw.encode("utf-8")).hexdigest()[:20]

    existing = [
        r for r in storage.list_items("roi_reports")
        if (r.get("business_id") or r.get("company_id")) == biz_id and r.get("fingerprint") == fingerprint
    ]
    if existing:
        raise HTTPException(
            status_code=409,
            detail="An identical ROI report with the same title, investment, savings, and emission reduction is already saved.",
        )

    rid = f"roi-{uuid.uuid4().hex[:10]}"
    now_iso = datetime.now(timezone.utc).isoformat()
    rec = payload.model_dump()
    rec["id"] = rid
    rec["business_id"] = biz_id
    rec["company_id"] = biz_id
    rec["owner_user_id"] = user.get("id")
    rec["fingerprint"] = fingerprint
    rec["created_at"] = now_iso
    storage.upsert_item("roi_reports", rid, rec)
    return {"report": rec}


@app.delete("/api/roi/reports/{report_id}")
def delete_roi_report(report_id: str, request: Request):
    user = _req_user(request)
    existing = storage.get_by_id("roi_reports", report_id)
    if not existing:
        raise HTTPException(status_code=404, detail="ROI report not found.")
    enforce_business_access(user, existing.get("business_id") or existing.get("company_id"))
    remaining = [r for r in storage.list_items("roi_reports") if r.get("id") != report_id]
    storage.replace_collection("roi_reports", remaining)
    return {"deleted": True, "id": report_id}


@app.post("/api/carbontwin/simulate")
def carbontwin_simulate_endpoint(payload: CarbonTwinSimulateIn):
    try:
        return simulate_carbontwin(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@app.get("/api/carbontwin/scenarios/{business_id}")
def list_carbontwin_scenarios(business_id: str, request: Request):
    target = enforce_business_access(_req_user(request), business_id)
    items = [s for s in storage.list_items("carbontwin_scenarios") if s.get("business_id") == target]
    return {"business_id": target, "count": len(items), "scenarios": items}


@app.post("/api/carbontwin/scenarios/save")
def save_carbontwin_scenario(payload: CarbonTwinSimulateIn, request: Request):
    target = enforce_business_access(_req_user(request), payload.business_id if payload.business_id != "biz-default" else None)
    try:
        sim = simulate_carbontwin(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    sc_id = f"scn-{uuid.uuid4().hex[:8]}"
    record = {
        "id": sc_id,
        "business_id": target,
        "saved_at": datetime.now(timezone.utc).isoformat(),
        "inputs": payload.model_dump(),
        "result": sim,
    }
    storage.insert_item("carbontwin_scenarios", record)
    return {"scenario": record}


ALLOWED_ACTION_STATUSES = {"Recommended", "Planned", "In Progress", "Completed", "On Hold"}


@app.get("/api/actions/{business_id}")
def list_actions_for_business(business_id: str, request: Request):
    target = enforce_business_access(_req_user(request), business_id)
    items = [a for a in storage.list_items("action_items") if a.get("business_id") == target]
    return {"business_id": target, "count": len(items), "actions": items}


@app.post("/api/actions/create")
def create_action_item(payload: ActionCreateIn, request: Request):
    target = enforce_business_access(_req_user(request), payload.business_id if payload.business_id != "biz-default" else None)
    if payload.status not in ALLOWED_ACTION_STATUSES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid status '{payload.status}'. Allowed: {', '.join(sorted(ALLOWED_ACTION_STATUSES))}.",
        )
    st_val = payload.status
    action_id = f"act-{uuid.uuid4().hex[:8]}"
    record = {
        "id": action_id,
        "business_id": target,
        "recommendation_id": payload.recommendation_id,
        "title": payload.title,
        "responsible_person": payload.responsible_person,
        "implementation_date": payload.implementation_date,
        "investment_amount_inr": payload.investment_amount_inr,
        "status": st_val,
        "estimated_co2e_reduction_kg": payload.estimated_co2e_reduction_kg,
        "estimated_annual_savings_inr": payload.estimated_annual_savings_inr,
        # Achieved metrics stay strictly NULL until actual supporting measurements are entered!
        "actual_electricity_kwh_saved": None,
        "actual_fuel_saved_litres": None,
        "actual_expense_inr": None,
        "actual_gross_savings_inr": None,
        "actual_co2e_reduction_kg": None,
        "actual_net_savings_inr": None,
        "actual_supporting_doc_ref": None,
        "has_verified_actuals": False,
        "notes": payload.notes,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    storage.insert_item("action_items", record)
    return {"action": record}


@app.put("/api/actions/{action_id}")
def update_action_item(action_id: str, payload: ActionUpdateIn, request: Request):
    existing = storage.get_by_id("action_items", action_id)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Action '{action_id}' not found.")
    enforce_business_access(_req_user(request), existing.get("business_id"))
    updated = dict(existing)

    for k in [
        "responsible_person",
        "implementation_date",
        "investment_amount_inr",
        "actual_electricity_kwh_saved",
        "actual_fuel_saved_litres",
        "actual_expense_inr",
        "actual_gross_savings_inr",
        "actual_supporting_doc_ref",
        "notes",
    ]:
        val = getattr(payload, k)
        if val is not None:
            updated[k] = val

    if payload.status is not None:
        if payload.status not in ALLOWED_ACTION_STATUSES:
            raise HTTPException(status_code=400, detail=f"Invalid status '{payload.status}'.")
        updated["status"] = payload.status

    # Compute achieved CO2e & net savings ONLY from actual entered consumption/expense data
    elec_saved = updated.get("actual_electricity_kwh_saved")
    fuel_saved = updated.get("actual_fuel_saved_litres")
    actual_gross = updated.get("actual_gross_savings_inr")
    actual_exp = updated.get("actual_expense_inr") or 0.0

    if elec_saved is not None or fuel_saved is not None:
        from .factors import get_factor as _gf
        ef_e = _gf("ef-cea-v22")["emission_factor_value"]
        ef_d = _gf("ef-diesel")["emission_factor_value"]
        updated["actual_co2e_reduction_kg"] = round(
            float(elec_saved or 0.0) * ef_e + float(fuel_saved or 0.0) * ef_d, 2
        )
        updated["has_verified_actuals"] = True

    if actual_gross is not None:
        updated["actual_net_savings_inr"] = round(float(actual_gross) - float(actual_exp), 2)
        updated["has_verified_actuals"] = True

    updated["updated_at"] = datetime.now(timezone.utc).isoformat()
    storage.upsert_item("action_items", action_id, updated)
    return {"action": updated}


@app.delete("/api/actions/{action_id}")
def delete_action_item(action_id: str, request: Request):
    existing = storage.get_by_id("action_items", action_id)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Action '{action_id}' not found.")
    enforce_business_access(_req_user(request), existing.get("business_id"))
    remaining = [a for a in storage.list_items("action_items") if a.get("id") != action_id]
    storage.replace_collection("action_items", remaining)
    return {"deleted": True, "action_id": action_id}


# ---------------------------------------------------------------------------
# PROMPT 5 — ADVANCED CARBON INTELLIGENCE, GAP/OVERLAP ENGINES & PASSPORT
# ---------------------------------------------------------------------------
def _load_biz_bundle(business_id: str) -> tuple[dict, list[dict], list[dict], list[dict], list[dict]]:
    biz = storage.get_by_id("businesses", business_id, id_field="business_id")
    if not biz:
        raise HTTPException(status_code=404, detail=f"Business '{business_id}' not found.")
    docs = [d for d in storage.list_items("documents") if d.get("business_id") == business_id]
    calcs = [c for c in storage.list_items("carbon_calculations") if c.get("business_id") == business_id]
    acts = [a for a in storage.list_items("action_items") if a.get("business_id") == business_id]
    scns = [s for s in storage.list_items("carbontwin_scenarios") if s.get("business_id") == business_id]
    return biz, docs, calcs, acts, scns


@app.get("/api/intelligence/purchase-gaps/{business_id}")
def get_purchase_gaps(business_id: str, request: Request):
    target = enforce_business_access(_req_user(request), business_id)
    biz, docs, calcs, _acts, _scns = _load_biz_bundle(target)
    return analyze_purchase_gaps(biz, docs, calcs)


@app.get("/api/intelligence/double-counting/{business_id}")
def get_double_counting_report(business_id: str, request: Request):
    target = enforce_business_access(_req_user(request), business_id)
    _biz, docs, calcs, acts, scns = _load_biz_bundle(target)
    return analyze_double_counting(target, docs, calcs, acts, scns)


@app.get("/api/intelligence/history/{business_id}")
def get_historical_emissions(business_id: str, request: Request):
    target = enforce_business_access(_req_user(request), business_id)
    biz, _docs, calcs, _acts, _scns = _load_biz_bundle(target)
    return analyze_historical_trends(biz, calcs)


@app.get("/api/intelligence/{business_id}")
def get_carbon_intelligence(business_id: str, request: Request):
    target = enforce_business_access(_req_user(request), business_id)
    biz, docs, calcs, acts, scns = _load_biz_bundle(target)
    cts = _recalculate_and_persist_cts(target)
    try:
        rec_bundle = generate_recommendations(biz, docs, calcs)
    except ValueError:
        rec_bundle = None
    return build_carbon_intelligence(biz, docs, calcs, acts, scns, cts, rec_bundle)


class PassportShareCreateIn(BaseModel):
    business_id: str = Field(..., min_length=1)
    buyer_name: str = Field(..., min_length=2)
    buyer_sector: str = "Enterprise Buyer"
    access_level: Literal["Summary Only", "Full Disclosure", "Audit View"] = "Summary Only"
    shared_scopes: Optional[list[Literal["Scope 1", "Scope 2", "Scope 3"]]] = None
    include_documents: bool = False
    expires_at: str = "2027-12-31"


@app.get("/api/passport/{business_id}")
def get_business_passport(business_id: str, request: Request):
    target = enforce_business_access(_req_user(request), business_id)
    biz, docs, calcs, _acts, _scns = _load_biz_bundle(target)
    cts = _recalculate_and_persist_cts(target)
    try:
        rec_bundle = generate_recommendations(biz, docs, calcs)
    except ValueError:
        rec_bundle = None
    return build_carbon_passport(
        business=biz,
        documents=docs,
        calculations=calcs,
        trust_score=cts,
        recommendations_bundle=rec_bundle,
        include_documents=True,
    )


@app.post("/api/passport/share")
def create_passport_share(payload: PassportShareCreateIn, request: Request):
    target = enforce_business_access(_req_user(request), payload.business_id)
    _biz, _docs, _calcs, _acts, _scns = _load_biz_bundle(target)
    scopes = payload.shared_scopes or (
        ["Scope 1", "Scope 2"]
        if payload.access_level == "Summary Only"
        else ["Scope 1", "Scope 2", "Scope 3"]
    )
    include_docs = payload.include_documents or payload.access_level == "Audit View"
    share_id = f"shr-{uuid.uuid4().hex[:8]}"
    share_token = secrets.token_urlsafe(24)
    record = {
        "id": share_id,
        "business_id": target,
        "buyer_name": payload.buyer_name.strip(),
        "buyer_sector": payload.buyer_sector.strip() or "Enterprise Buyer",
        "access_level": payload.access_level,
        "shared_scopes": scopes,
        "include_documents": include_docs,
        "expires_at": payload.expires_at,
        "active": True,
        "share_token": share_token,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    storage.insert_item("passport_shares", record)
    return {"share": record}


@app.get("/api/passport/shares/{business_id}")
def list_passport_shares(business_id: str, request: Request):
    target = enforce_business_access(_req_user(request), business_id)
    items = [s for s in storage.list_items("passport_shares") if s.get("business_id") == target]
    return {"business_id": target, "count": len(items), "shares": items}


@app.get("/api/passport/shared/{share_token}")
def get_shared_passport_readonly(share_token: str):
    share = storage.get_by_id("passport_shares", share_token, id_field="share_token")
    if not share:
        raise HTTPException(status_code=404, detail="Shared Carbon Passport link not found.")
    if not share.get("active"):
        raise HTTPException(status_code=403, detail="This shared Carbon Passport link has been revoked.")
    biz_id = share["business_id"]
    biz, docs, calcs, _acts, _scns = _load_biz_bundle(biz_id)
    cts = _recalculate_and_persist_cts(biz_id)
    try:
        rec_bundle = generate_recommendations(biz, docs, calcs)
    except ValueError:
        rec_bundle = None
    return build_carbon_passport(
        business=biz,
        documents=docs,
        calculations=calcs,
        trust_score=cts,
        recommendations_bundle=rec_bundle,
        shared_scopes=share.get("shared_scopes"),
        include_documents=bool(share.get("include_documents")),
        share_meta={
            "share_id": share["id"],
            "buyer_name": share["buyer_name"],
            "access_level": share["access_level"],
            "expires_at": share["expires_at"],
            "read_only": True,
        },
    )


@app.put("/api/passport/shares/{share_id}/revoke")
def revoke_passport_share(share_id: str, request: Request):
    share = storage.get_by_id("passport_shares", share_id)
    if not share:
        raise HTTPException(status_code=404, detail=f"Share '{share_id}' not found.")
    enforce_business_access(_req_user(request), share.get("business_id"))
    updated = dict(share)
    updated["active"] = False
    updated["revoked_at"] = datetime.now(timezone.utc).isoformat()
    storage.upsert_item("passport_shares", share_id, updated)
    return {"share": updated}

