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
    record = payload.model_dump()
    record["business_id"] = biz_id
    record["registration_completed"] = True
    record["updated_at"] = now_iso
    if is_new or not existing:
        record["created_at"] = now_iso

    supplier_dicts = []
    for s in payload.suppliers:
        sd = s.model_dump()
        sd["id"] = sd.get("id") or f"sup-{uuid.uuid4().hex[:8]}"
        sd["business_id"] = biz_id
        supplier_dicts.append(sd)
    record["suppliers"] = supplier_dicts

    supplier_warnings = validate_suppliers(supplier_dicts)
    storage.upsert_item("businesses", biz_id, record, id_field="business_id")
    # Preserve suppliers of other businesses (strict per-business isolation!)
    other_suppliers = [s for s in storage.list_items("suppliers") if s.get("business_id") != biz_id]
    storage.replace_collection("suppliers", other_suppliers + supplier_dicts)
    storage.ensure_reporting_period(biz_id, payload.reporting_period)
    cts = _recalculate_and_persist_cts(biz_id)

    return {
        "business": record,
        "trust_score": cts,
        "validation_warnings": [w.model_dump() for w in supplier_warnings],
    }


@app.post("/api/business/register")
def register_business(payload: BusinessProfileIn):
    return _save_business(payload, is_new=True)


@app.get("/api/businesses")
def list_businesses():
    return {"businesses": storage.list_items("businesses")}


@app.get("/api/business/profile")
def get_business_profile(business_id: Optional[str] = None):
    if business_id:
        biz = storage.get_by_id("businesses", business_id, id_field="business_id")
        if not biz:
            return {"business": None, "message": f"Business '{business_id}' not found."}
        return {"business": biz}
    items = storage.list_items("businesses")
    if not items:
        return {"business": None, "message": "No business registered yet."}
    return {"business": items[0]}


@app.put("/api/business/profile")
def update_business_profile(payload: BusinessProfileIn):
    return _save_business(payload, is_new=False)


@app.get("/api/suppliers")
def list_suppliers():
    return {"suppliers": storage.list_items("suppliers")}


@app.post("/api/suppliers")
def add_supplier(supplier: SupplierIn):
    biz_list = storage.list_items("businesses")
    biz_id = supplier.business_id or (biz_list[0]["business_id"] if biz_list else "biz-default")
    item = supplier.model_dump()
    item["id"] = item.get("id") or f"sup-{uuid.uuid4().hex[:8]}"
    item["business_id"] = biz_id
    warnings = validate_suppliers([item])
    storage.upsert_item("suppliers", item["id"], item)
    return {"supplier": item, "validation_warnings": [w.model_dump() for w in warnings]}


# ---------------------------------------------------------------------------
# MODULE 2 — DOCUMENT INTELLIGENCE (UPLOAD, OCR/EXTRACTION, REVIEW, STORAGE)
# ---------------------------------------------------------------------------
@app.post("/api/documents/upload")
async def upload_document(
    file: UploadFile = File(...),
    category: str = Form("electricity_bill"),
    business_id: str = Form("biz-default"),
):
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
def list_documents(business_id: Optional[str] = None):
    docs = storage.list_items("documents")
    if business_id:
        docs = [d for d in docs if d.get("business_id") == business_id]
    exts = {e["document_id"]: e for e in storage.list_items("extracted_records")}
    enriched = []
    for d in docs:
        merged = dict(d)
        merged["extracted_record"] = exts.get(d["id"])
        enriched.append(merged)
    return {"documents": enriched, "count": len(enriched)}


@app.get("/api/documents/{doc_id}")
def get_document(doc_id: str):
    doc = storage.get_by_id("documents", doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    ext = storage.get_by_id("extracted_records", doc_id, id_field="document_id")
    return {"document": doc, "extracted_record": ext}


@app.get("/api/documents/{doc_id}/file")
def download_document_file(doc_id: str):
    doc = storage.get_by_id("documents", doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    path = (UPLOAD_DIR / Path(doc["stored_file_name"]).name).resolve()
    if not path.is_relative_to(UPLOAD_DIR.resolve()):
        raise HTTPException(status_code=403, detail="Invalid stored document path.")
    if not path.exists():
        raise HTTPException(status_code=404, detail="Stored file not found on disk.")
    return FileResponse(path, media_type=doc.get("content_type"), filename=doc["file_name"])


@app.put("/api/documents/{doc_id}/review")
def review_document(doc_id: str, payload: DocumentReviewIn):
    doc = storage.get_by_id("documents", doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")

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
def delete_document(doc_id: str):
    doc = storage.get_by_id("documents", doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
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
def create_carbon_calculation(req: CalculationRequest):
    # Prevent unapproved / duplicate documents from silently entering calculations
    if req.document_id:
        doc = storage.get_by_id("documents", req.document_id)
        if doc:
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
def get_carbon_summary(business_id: Optional[str] = None):
    records = storage.list_items("carbon_calculations")
    if business_id:
        records = [r for r in records if r.get("business_id") == business_id]
    return summarize_calculations(records)


@app.get("/api/carbon/history")
def get_carbon_history(scope: Optional[str] = None, business_id: Optional[str] = None):
    records = storage.list_items("carbon_calculations")
    if business_id:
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
def get_carbon_trust_score(business_id: Optional[str] = None):
    return _recalculate_and_persist_cts(business_id)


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
def get_recommendations_for_business(business_id: str):
    return _compute_and_store_recs(business_id)


@app.post("/api/recommendations/generate")
def generate_recommendations_endpoint(payload: RecommendationGenerateIn):
    bid = payload.business_id or (payload.business_data or {}).get("business_id") or "biz-default"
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


@app.post("/api/carbontwin/simulate")
def carbontwin_simulate_endpoint(payload: CarbonTwinSimulateIn):
    try:
        return simulate_carbontwin(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@app.get("/api/carbontwin/scenarios/{business_id}")
def list_carbontwin_scenarios(business_id: str):
    items = [s for s in storage.list_items("carbontwin_scenarios") if s.get("business_id") == business_id]
    return {"business_id": business_id, "count": len(items), "scenarios": items}


@app.post("/api/carbontwin/scenarios/save")
def save_carbontwin_scenario(payload: CarbonTwinSimulateIn):
    try:
        sim = simulate_carbontwin(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    sc_id = f"scn-{uuid.uuid4().hex[:8]}"
    record = {
        "id": sc_id,
        "business_id": payload.business_id or "biz-default",
        "saved_at": datetime.now(timezone.utc).isoformat(),
        "inputs": payload.model_dump(),
        "result": sim,
    }
    storage.insert_item("carbontwin_scenarios", record)
    return {"scenario": record}


ALLOWED_ACTION_STATUSES = {"Recommended", "Planned", "In Progress", "Completed", "On Hold"}


@app.get("/api/actions/{business_id}")
def list_actions_for_business(business_id: str):
    items = [a for a in storage.list_items("action_items") if a.get("business_id") == business_id]
    return {"business_id": business_id, "count": len(items), "actions": items}


@app.post("/api/actions/create")
def create_action_item(payload: ActionCreateIn):
    if payload.status not in ALLOWED_ACTION_STATUSES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid status '{payload.status}'. Allowed: {', '.join(sorted(ALLOWED_ACTION_STATUSES))}.",
        )
    st_val = payload.status
    action_id = f"act-{uuid.uuid4().hex[:8]}"
    record = {
        "id": action_id,
        "business_id": payload.business_id,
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
def update_action_item(action_id: str, payload: ActionUpdateIn):
    existing = storage.get_by_id("action_items", action_id)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Action '{action_id}' not found.")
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
def delete_action_item(action_id: str):
    existing = storage.get_by_id("action_items", action_id)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Action '{action_id}' not found.")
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
def get_purchase_gaps(business_id: str):
    biz, docs, calcs, _acts, _scns = _load_biz_bundle(business_id)
    return analyze_purchase_gaps(biz, docs, calcs)


@app.get("/api/intelligence/double-counting/{business_id}")
def get_double_counting_report(business_id: str):
    _biz, docs, calcs, acts, scns = _load_biz_bundle(business_id)
    return analyze_double_counting(business_id, docs, calcs, acts, scns)


@app.get("/api/intelligence/history/{business_id}")
def get_historical_emissions(business_id: str):
    biz, _docs, calcs, _acts, _scns = _load_biz_bundle(business_id)
    return analyze_historical_trends(biz, calcs)


@app.get("/api/intelligence/{business_id}")
def get_carbon_intelligence(business_id: str):
    biz, docs, calcs, acts, scns = _load_biz_bundle(business_id)
    cts = _recalculate_and_persist_cts(business_id)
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
def get_business_passport(business_id: str):
    biz, docs, calcs, _acts, _scns = _load_biz_bundle(business_id)
    cts = _recalculate_and_persist_cts(business_id)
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
def create_passport_share(payload: PassportShareCreateIn):
    _biz, _docs, _calcs, _acts, _scns = _load_biz_bundle(payload.business_id)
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
        "business_id": payload.business_id,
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
def list_passport_shares(business_id: str):
    items = [s for s in storage.list_items("passport_shares") if s.get("business_id") == business_id]
    return {"business_id": business_id, "count": len(items), "shares": items}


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
def revoke_passport_share(share_id: str):
    share = storage.get_by_id("passport_shares", share_id)
    if not share:
        raise HTTPException(status_code=404, detail=f"Share '{share_id}' not found.")
    updated = dict(share)
    updated["active"] = False
    updated["revoked_at"] = datetime.now(timezone.utc).isoformat()
    storage.upsert_item("passport_shares", share_id, updated)
    return {"share": updated}

