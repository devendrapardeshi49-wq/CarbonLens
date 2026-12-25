"""Prompt 5 — Business-Specific Supplier Carbon Passport & Read-Only Buyer Sharing.
Never describes a passport as certified unless independent certification exists.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from .calculator import summarize_calculations


CERTIFICATION_DISCLAIMER = (
    "This Supplier Carbon Passport is self-reported using CarbonLens and is NOT independently "
    "verified, audited, or government certified. Carbon Trust Score reflects data quality and "
    "completeness only."
)


def build_carbon_passport(
    *,
    business: dict,
    documents: list[dict],
    calculations: list[dict],
    trust_score: dict,
    recommendations_bundle: Optional[dict] = None,
    shared_scopes: Optional[list[str]] = None,
    include_documents: bool = False,
    share_meta: Optional[dict] = None,
) -> dict:
    allowed_scopes = set(shared_scopes or ["Scope 1", "Scope 2", "Scope 3"])
    filtered_calcs = [
        c for c in calculations if c.get("emission_scope") in allowed_scopes
    ]
    summ = summarize_calculations(filtered_calcs)

    # Unique factor traceability references strictly for included calculations
    factor_refs = []
    seen_fids: set[str] = set()
    for c in filtered_calcs:
        fid = c.get("emission_factor_id")
        if fid and fid not in seen_fids:
            seen_fids.add(fid)
            factor_refs.append({
                "factor_id": fid,
                "scope": c.get("emission_scope"),
                "source": c.get("emission_factor_source"),
                "version": c.get("emission_factor_version"),
                "year": c.get("emission_factor_year"),
                "unit": c.get("emission_factor_unit"),
                "value": c.get("emission_factor"),
                "verification_status": c.get("verification_status"),
            })

    doc_refs = []
    if include_documents:
        for d in documents:
            if str(d.get("review_status") or "").lower() in {"rejected", "duplicate_flagged"}:
                continue
            doc_refs.append({
                "id": d.get("id"),
                "file_name": d.get("file_name"),
                "category": d.get("category"),
                "reporting_period": d.get("reporting_period"),
                "vendor_name": d.get("vendor_name"),
                "review_status": d.get("review_status"),
                "completeness_pct": d.get("completeness_pct"),
            })

    recs = [
        {
            "id": r["id"],
            "title": r["title"],
            "category": r["category"],
            "estimated_reduction_kg_per_year": r["estimated_reduction_kg_per_year"],
            "estimated_annual_savings_inr": r["estimated_annual_savings_inr"],
            "initial_investment_inr": r["initial_investment_inr"],
            "roi_percent": r["roi_percent"],
            "payback_years": r["payback_years"],
            "is_estimate": True,
        }
        for r in (recommendations_bundle or {}).get("recommendations", [])[:5]
    ]

    return {
        "passport_id": f"CL-{business.get('business_id', 'UNKNOWN')}-{business.get('reporting_period', '2026')}",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "reporting_period": business.get("reporting_period") or "unspecified",
        "read_only": True,
        "is_certified": False,
        "certification_disclaimer": CERTIFICATION_DISCLAIMER,
        "business_profile": {
            "business_id": business.get("business_id"),
            "business_name": business.get("business_name"),
            "industry_type": business.get("industry_type"),
            "msme_category": business.get("msme_category"),
            "city": business.get("city"),
            "state": business.get("state"),
            "employees": business.get("employees"),
        },
        "shared_scopes": sorted(allowed_scopes),
        "emissions": {
            "scope_1_kg": summ["scope_1_kg"] if "Scope 1" in allowed_scopes else None,
            "scope_2_kg": summ["scope_2_kg"] if "Scope 2" in allowed_scopes else None,
            "scope_3_kg": summ["scope_3_kg"] if "Scope 3" in allowed_scopes else None,
            "total_kg_co2e": summ["total_kg_co2e"],
            "total_tonnes_co2e": summ["total_tonnes_co2e"],
            "unverified_share_pct": summ["unverified_share_pct"],
            "scope_3_coverage_note": summ["scope_3_coverage_note"],
        },
        "emission_factor_references": factor_refs,
        "trust_score": {
            "overall_score": trust_score.get("overall_score"),
            "grade": trust_score.get("grade"),
            "formula": trust_score.get("formula"),
            "dimensions": trust_score.get("dimensions", []),
            "disclaimer": trust_score.get("disclaimer"),
        },
        "supporting_documents_included": include_documents,
        "supporting_document_references": doc_refs,
        "estimated_reduction_actions": recs,
        "limitations": [
            "Scope 3 covers Category 1 (partial) and Category 4 (road freight tkm) only — not all 15 categories.",
            "Factors marked UNVERIFIED are secondary proxies pending supplier EPDs.",
            "All recommended reduction actions and savings are ESTIMATES, not verified achievements.",
            CERTIFICATION_DISCLAIMER,
        ],
        "share_metadata": share_meta,
    }
