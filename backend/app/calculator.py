"""Deterministic Carbon Calculator Engine.
Formula: CO2e (kg) = Normalized Activity Data × Emission Factor (kg CO2e / unit)
"""
from __future__ import annotations

from datetime import datetime, timezone
import uuid
from typing import Optional

from .factors import COVERED_SCOPE3_CATEGORIES, get_factor
from .schemas import CalculationRecord, CalculationRequest
from .validation import validate_calculation_input


def calculate_emissions(
    req: CalculationRequest,
    existing_doc_refs: Optional[set[str]] = None,
) -> CalculationRecord:
    factor = get_factor(req.emission_factor_id)
    issues, norm_qty, norm_unit, conv_note = validate_calculation_input(
        activity_quantity=req.activity_quantity,
        activity_unit=req.activity_unit,
        reporting_period=req.reporting_period,
        factor=factor,
        document_reference=req.document_reference,
        existing_doc_refs=existing_doc_refs,
    )

    has_blocking_error = any(i.severity == "error" for i in issues)
    now_iso = datetime.now(timezone.utc).isoformat()
    calc_id = f"calc-{uuid.uuid4().hex[:10]}"

    scope = req.emission_scope or (factor["scope"] if factor else "Scope 3")
    period = (req.reporting_period or datetime.now(timezone.utc).strftime("%Y-%m")).strip()

    if has_blocking_error or factor is None or norm_qty is None or norm_unit is None:
        return CalculationRecord(
            id=calc_id,
            business_id=req.business_id or "biz-default",
            reporting_period=period,
            emission_scope=scope,
            activity_category=req.activity_category,
            source_name=req.source_name or (factor["name"] if factor else req.activity_category),
            activity_quantity=req.activity_quantity if req.activity_quantity is not None else 0.0,
            activity_unit=req.activity_unit or "",
            normalized_quantity=norm_qty or 0.0,
            normalized_unit=norm_unit or "",
            conversion_note=conv_note,
            emission_factor_id=factor["factor_id"] if factor else req.emission_factor_id,
            emission_factor=factor["emission_factor_value"] if factor else None,
            emission_factor_unit=factor["unit"] if factor else None,
            emission_factor_source=factor["source"] if factor else None,
            emission_factor_version=factor["version"] if factor else None,
            emission_factor_year=factor["publication_year"] if factor else None,
            verification_status=factor["verification_status"] if factor else "UNVERIFIED",
            calculated_co2e_kg=None,
            calculated_co2e_tonnes=None,
            status="incomplete",
            cost_inr=req.cost_inr,
            document_id=req.document_id,
            document_reference=req.document_reference,
            calculation_timestamp=now_iso,
            warnings=issues,
            notes=(req.notes or "") + " [INCOMPLETE — resolve validation errors before including in totals.]",
        )

    co2e_kg = round(norm_qty * factor["emission_factor_value"], 4)
    co2e_tonnes = round(co2e_kg / 1000.0, 6)

    return CalculationRecord(
        id=calc_id,
        business_id=req.business_id or "biz-default",
        reporting_period=period,
        emission_scope=factor["scope"],
        activity_category=req.activity_category or factor["activity_category"],
        source_name=req.source_name or factor["name"],
        activity_quantity=req.activity_quantity if req.activity_quantity is not None else norm_qty,
        activity_unit=req.activity_unit or norm_unit,
        normalized_quantity=norm_qty,
        normalized_unit=norm_unit,
        conversion_note=conv_note,
        emission_factor_id=factor["factor_id"],
        emission_factor=factor["emission_factor_value"],
        emission_factor_unit=factor["unit"],
        emission_factor_source=factor["source"],
        emission_factor_version=factor["version"],
        emission_factor_year=factor["publication_year"],
        verification_status=factor["verification_status"],
        calculated_co2e_kg=co2e_kg,
        calculated_co2e_tonnes=co2e_tonnes,
        status="completed",
        cost_inr=req.cost_inr,
        document_id=req.document_id,
        document_reference=req.document_reference,
        calculation_timestamp=now_iso,
        warnings=issues,
        notes=req.notes or "",
    )


def summarize_calculations(records: list[dict]) -> dict:
    """Computes scope-wise, monthly, annual & source-wise summary strictly from completed records."""
    completed = [r for r in records if r.get("status") == "completed" and r.get("calculated_co2e_kg") is not None]
    incomplete_count = len(records) - len(completed)

    scope_kg = {"Scope 1": 0.0, "Scope 2": 0.0, "Scope 3": 0.0}
    monthly_map: dict[str, dict] = {}
    source_map: dict[str, float] = {}
    unverified_kg = 0.0

    for r in completed:
        kg = float(r["calculated_co2e_kg"])
        sc = r.get("emission_scope", "Scope 3")
        scope_kg[sc] = scope_kg.get(sc, 0.0) + kg

        if r.get("verification_status") == "UNVERIFIED":
            unverified_kg += kg

        period = r.get("reporting_period") or "unknown"
        if period not in monthly_map:
            monthly_map[period] = {
                "reporting_period": period,
                "scope1_kg": 0.0,
                "scope2_kg": 0.0,
                "scope3_kg": 0.0,
                "total_kg": 0.0,
                "total_tonnes": 0.0,
            }
        if sc == "Scope 1":
            monthly_map[period]["scope1_kg"] += kg
        elif sc == "Scope 2":
            monthly_map[period]["scope2_kg"] += kg
        else:
            monthly_map[period]["scope3_kg"] += kg
        monthly_map[period]["total_kg"] += kg
        monthly_map[period]["total_tonnes"] = round(monthly_map[period]["total_kg"] / 1000.0, 4)

        src = r.get("activity_category") or r.get("source_name") or "Other"
        source_map[src] = source_map.get(src, 0.0) + kg

    total_kg = sum(scope_kg.values())
    return {
        "total_kg_co2e": round(total_kg, 2),
        "total_tonnes_co2e": round(total_kg / 1000.0, 4),
        "scope_1_kg": round(scope_kg["Scope 1"], 2),
        "scope_2_kg": round(scope_kg["Scope 2"], 2),
        "scope_3_kg": round(scope_kg["Scope 3"], 2),
        "scope_1_tonnes": round(scope_kg["Scope 1"] / 1000.0, 4),
        "scope_2_tonnes": round(scope_kg["Scope 2"] / 1000.0, 4),
        "scope_3_tonnes": round(scope_kg["Scope 3"] / 1000.0, 4),
        "completed_calculations": len(completed),
        "incomplete_calculations": incomplete_count,
        "unverified_share_pct": round((unverified_kg / total_kg) * 100, 1) if total_kg > 0 else 0.0,
        "monthly_breakdown": [monthly_map[k] for k in sorted(monthly_map.keys())],
        "source_breakdown": [
            {"category": k, "co2e_kg": round(v, 2), "co2e_tonnes": round(v / 1000.0, 4)}
            for k, v in sorted(source_map.items(), key=lambda x: x[1], reverse=True)
        ],
        "scope_3_coverage_note": "Only implemented categories are calculated (NOT all 15 GHG Protocol Scope 3 categories).",
        "covered_scope_3_categories": COVERED_SCOPE3_CATEGORIES,
    }
