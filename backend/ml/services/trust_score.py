"""AUTHORITATIVE Carbon Trust Score (CTS) Engine — Single Source of Truth.

Formula:
  CTS = round((DR × 0.30) + (DC × 0.30) + (EFR × 0.25) + (DQ × 0.15))

Where:
  - DR  (Document Reliability, 30%)       : 0–100 (doc readability/approval + activity-to-invoice match)
  - DC  (Data Completeness, 30%)          : 0–100 (applicable activity checklist + doc required fields)
  - EFR (Emission Factor Reliability, 25%): 0–100 (6-point factor quality rubric, NOT mere existence)
  - DQ  (Duplicate Data Quality, 15%)     : 0–100 (exact + fuzzy duplicate detection; never deletes)

Key rules:
  - Measures DATA QUALITY & REPORTING CONFIDENCE only — NEVER environmental friendliness.
  - Higher diesel volume increases CO2e, NOT decreases CTS.
  - Case A (fuel + matched readable invoice) > Case B (fuel, no invoice) > Case C (fuel missing & applicable).
  - Fuel marked Not Applicable (with reason) is excluded from completeness/evidence denominators.
  - ZERO hardcoded defaults (no 83/84), ZERO artificial floors, ZERO random values.
  - Final CTS rounded to nearest whole integer strictly in [0, 100].
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from .duplicate_detector import analyze_data_quality
from .duplicate_engine import detect_duplicate_transactions

WEIGHTS = {
    "document_reliability": 0.30,
    "data_completeness": 0.30,
    "emission_factor_reliability": 0.25,
    "duplicate_data_quality": 0.15,
}
assert abs(sum(WEIGHTS.values()) - 1.0) < 1e-9, "CTS weights must total 100%."

FORMULA_TEXT = (
    "CTS = round((DR × 0.30) + (DC × 0.30) + (EFR × 0.25) + (DQ × 0.15))"
)

DISCLAIMER_TEXT = (
    "Carbon Trust Score measures the completeness and reliability of the submitted carbon data. "
    "It is not an independent audit, government certification or environmental performance rating."
)

ACTIVITY_DOC_MAP = {
    "electricity": {"electricity_bill"},
    "diesel": {"diesel_receipt", "fuel_receipt"},
    "petrol": {"petrol_receipt", "fuel_receipt"},
    "lpg": {"lpg_invoice", "fuel_receipt"},
    "png": {"fuel_receipt", "png_statement"},
    "purchases": {"purchase_invoice", "supplier_document"},
}


def _clamp100(val: float) -> float:
    return round(max(0.0, min(100.0, float(val))), 2)


def _grade(score: int) -> str:
    if score >= 80:
        return "High Confidence"
    if score >= 60:
        return "Moderate Confidence"
    return "Low Confidence"


def _doc_matches_category(doc: dict, activity_key: str) -> bool:
    """Checks if a readable, non-duplicate, non-rejected document supports a given activity."""
    status = str(doc.get("review_status") or doc.get("status") or "").lower()
    if status in {"rejected", "duplicate_flagged"}:
        return False
    warn = str(doc.get("extraction_warning") or doc.get("ocr_note") or "").lower()
    if doc.get("completeness_pct") == 0 or ("failed" in warn and "extraction" in warn):
        return False

    cat = str(doc.get("category") or "").lower()
    if cat not in ACTIVITY_DOC_MAP.get(activity_key, set()):
        return False

    if cat == "fuel_receipt" and activity_key in {"diesel", "petrol", "lpg", "png"}:
        blob = " ".join([
            str(doc.get("file_name") or ""),
            str(doc.get("vendor_name") or ""),
            str(doc.get("line_item_description") or ""),
            str(doc.get("ocr_note") or ""),
            str(doc.get("unit") or ""),
        ]).lower()
        if activity_key == "diesel":
            return any(k in blob for k in ("diesel", "hsd", "bpcl", "iocl", "hpcl", "dg"))
        if activity_key == "petrol":
            return any(k in blob for k in ("petrol", "gasoline", "ms "))
        if activity_key == "lpg":
            return any(k in blob for k in ("lpg", "indane", "hp gas", "bharat gas", "cylinder"))
        if activity_key == "png":
            return any(k in blob for k in ("png", "mngl", "mgl", "igl", "gujarat gas", "natural gas", "scm"))
    return True


def _score_emission_factor_entry(calc: dict) -> tuple[float, list[str]]:
    """6-point rubric — never awards full 100 merely because a factor exists."""
    reasons: list[str] = []
    if calc.get("status") == "incomplete" or calc.get("emission_factor") is None:
        return 0.0, [f"{calc.get('source_name') or calc.get('activity_category')}: missing valid emission factor (0/100)."]

    pts = 0.0
    # 1. Factor exists (+15)
    pts += 15.0

    # 2. Source & reference (+20 official, +10 proxy)
    src = str(calc.get("emission_factor_source") or "").lower()
    if any(k in src for k in ("cea", "central electricity authority", "ipcc", "defra")) and "proxy" not in src and "uncalibrated" not in src:
        pts += 20.0
    elif src:
        pts += 10.0
        reasons.append(f"Secondary/proxy source used for '{calc.get('source_name') or calc.get('activity_category')}'.")
    else:
        reasons.append(f"Missing factor source reference for '{calc.get('source_name') or calc.get('activity_category')}'.")

    # 3. Publication or version year (+15)
    yr = str(calc.get("emission_factor_year") or "").strip()
    if yr and any(ch.isdigit() for ch in yr):
        pts += 15.0
    else:
        reasons.append(f"Missing publication/version year for '{calc.get('source_name') or calc.get('activity_category')}'.")

    # 4. Geographic applicability (+15 India/Global verified, +8 proxy)
    ver_status = str(calc.get("verification_status") or "UNVERIFIED").upper()
    is_spend = str(calc.get("emission_factor_unit") or "").upper() == "INR"
    geo = str(calc.get("applicable_geography") or "").lower()
    if ver_status == "VERIFIED":
        pts += 15.0
    elif "india" in geo:
        pts += 10.0
    else:
        pts += 8.0
        reasons.append(f"Generic/proxy geography for '{calc.get('source_name') or calc.get('activity_category')}'.")

    # 5. Unit compatibility (+15)
    norm_u = str(calc.get("normalized_unit") or calc.get("activity_unit") or "").strip().lower()
    ef_u = str(calc.get("emission_factor_unit") or "").strip().lower()
    if norm_u and ef_u and norm_u == ef_u:
        pts += 15.0
    else:
        reasons.append(f"Unit mismatch ({norm_u or '?'} vs {ef_u or '?'}) on '{calc.get('source_name') or calc.get('activity_category')}'.")

    # 6. Scope & activity applicability (+20 verified, +10 unverified physical proxy, +2 spend proxy)
    if ver_status == "VERIFIED":
        pts += 20.0
    elif is_spend:
        pts += 2.0
        reasons.append(f"Spend-based proxy (low applicability) used for '{calc.get('source_name') or calc.get('activity_category')}'.")
    else:
        pts += 10.0
        reasons.append(f"UNVERIFIED proxy factor used for '{calc.get('source_name') or calc.get('activity_category')}'.")

    return _clamp100(pts), reasons


def compute_carbon_trust_score(
    documents: list[dict],
    calculations: list[dict],
    business_id: Optional[str] = None,
    business_profile: Optional[dict] = None,
) -> dict:
    # Strict per-business isolation
    if business_id:
        biz_docs = [d for d in documents if d.get("business_id") == business_id]
        biz_calcs = [c for c in calculations if c.get("business_id") == business_id]
    else:
        biz_docs = list(documents)
        biz_calcs = list(calculations)

    bp = business_profile or {}
    not_applicable: dict[str, str] = bp.get("not_applicable_categories") or {}
    has_period = bool(str(bp.get("reporting_period") or "").strip()) or any(
        bool(str(d.get("reporting_period") or "").strip()) for d in biz_docs
    )

    activity_values: dict[str, float] = {
        "electricity": float(bp.get("electricity_kwh") or bp.get("monthly_electricity_kwh") or 0),
        "diesel": float(bp.get("diesel_litres") or bp.get("monthly_diesel_litres") or 0),
        "petrol": float(bp.get("petrol_litres") or bp.get("monthly_petrol_litres") or 0),
        "lpg": float(bp.get("lpg_kg") or bp.get("monthly_lpg_kg") or 0),
        "png": float(bp.get("png_scm") or bp.get("monthly_png_scm") or 0),
        "purchases": 1.0 if (
            any(d.get("category") == "purchase_invoice" for d in biz_docs)
            or any(c.get("emission_scope") == "Scope 3" for c in biz_calcs)
            or len(bp.get("suppliers") or []) > 0
        ) else 0.0,
    }
    for c in biz_calcs:
        if c.get("status") != "completed":
            continue
        ef_id = str(c.get("emission_factor_id") or "")
        qty = float(c.get("normalized_quantity") or c.get("activity_quantity") or 0)
        if qty <= 0:
            continue
        if "cea" in ef_id or c.get("emission_scope") == "Scope 2":
            activity_values["electricity"] = max(activity_values["electricity"], qty)
        elif "diesel" in ef_id:
            activity_values["diesel"] = max(activity_values["diesel"], qty)
        elif "petrol" in ef_id:
            activity_values["petrol"] = max(activity_values["petrol"], qty)
        elif "lpg" in ef_id:
            activity_values["lpg"] = max(activity_values["lpg"], qty)
        elif "png" in ef_id:
            activity_values["png"] = max(activity_values["png"], qty)

    activity_audit: list[dict] = []
    applicable_items = 0
    completeness_credits = 0.0
    evidence_credits = 0.0
    missing_records: list[str] = []
    unverified_evidence: list[str] = []

    for key in ("electricity", "diesel", "petrol", "lpg", "png", "purchases"):
        na_reason = str(not_applicable.get(key) or "").strip()
        if na_reason:
            activity_audit.append({
                "category": key,
                "status": "not_applicable",
                "reason": na_reason,
                "has_activity": False,
                "has_supporting_doc": False,
            })
            continue

        applicable_items += 1
        has_act = activity_values[key] > 0
        matched_docs = [d for d in biz_docs if _doc_matches_category(d, key)]
        has_doc = len(matched_docs) > 0

        if has_act and has_doc:
            # Case A: Activity entered WITH readable matched invoice
            completeness_credits += 1.0
            evidence_credits += 1.0
            st = "verified_with_evidence"
        elif has_act and not has_doc:
            # Case B: Activity entered WITHOUT supporting invoice
            completeness_credits += 1.0
            evidence_credits += 0.25
            st = "entered_unverified"
            unverified_evidence.append(f"{key.title()} entered without supporting invoice/log (unverified).")
        elif not has_act and has_doc:
            completeness_credits += 0.65
            evidence_credits += 0.85
            st = "doc_only_pending_calc"
            missing_records.append(f"{key.title()} document uploaded but consumption value not confirmed.")
        else:
            # Case C: Missing activity & missing document while applicable
            completeness_credits += 0.0
            evidence_credits += 0.0
            st = "missing"
            missing_records.append(f"{key.title()} record missing (mark Not Applicable with reason if unused).")

        activity_audit.append({
            "category": key,
            "status": st,
            "has_activity": has_act,
            "has_supporting_doc": has_doc,
            "matched_doc_count": len(matched_docs),
        })

    # 1. DOCUMENT RELIABILITY (DR — 30%)
    total_docs = len(biz_docs)
    doc_deductions: list[str] = []
    if total_docs == 0 and applicable_items > 0:
        evidence_ratio = (evidence_credits / applicable_items) * 100.0 if applicable_items else 0.0
        dr_raw = _clamp100(evidence_ratio * 0.60)
        doc_deductions.append("No supporting documents uploaded (unverified self-reported inputs only).")
    elif total_docs == 0:
        dr_raw = 0.0
        doc_deductions.append("No documents or applicable activity categories found.")
    else:
        credit = 0.0
        unreadable_cnt = 0
        pending_cnt = 0
        dup_cnt = 0
        rej_cnt = 0
        for d in biz_docs:
            status = str(d.get("review_status") or d.get("status") or "").lower()
            has_warn = bool(d.get("extraction_warning"))
            is_unreadable = (
                d.get("completeness_pct") == 0
                or ("failed" in str(d.get("extraction_warning") or "").lower())
                or ("empty" in str(d.get("extraction_warning") or "").lower())
            )
            if status == "rejected":
                rej_cnt += 1
                credit += 0.0
            elif status == "duplicate_flagged":
                dup_cnt += 1
                credit += 0.0
            elif is_unreadable:
                unreadable_cnt += 1
                credit += 0.10
            elif status in {"approved", "processed"}:
                credit += 0.85 if has_warn else 1.0
            elif status in {"pending_review", "needs_manual_review", "needs_review"}:
                pending_cnt += 1
                credit += 0.45 if has_warn else 0.55
            else:
                pending_cnt += 1
                credit += 0.35

        doc_quality_pct = (credit / total_docs) * 100.0
        evidence_match_pct = (evidence_credits / applicable_items) * 100.0 if applicable_items else doc_quality_pct
        dr_raw = _clamp100(0.55 * doc_quality_pct + 0.45 * evidence_match_pct)

        if unreadable_cnt:
            doc_deductions.append(f"{unreadable_cnt} unreadable/failed document(s) penalized.")
        if pending_cnt:
            doc_deductions.append(f"{pending_cnt} unverified document(s) pending approval.")
        if dup_cnt:
            doc_deductions.append(f"{dup_cnt} duplicate-flagged document(s) received 0 credit.")
        if rej_cnt:
            doc_deductions.append(f"{rej_cnt} rejected document(s) received 0 credit.")
        doc_deductions.extend(unverified_evidence)

    # 2. DATA COMPLETENESS (DC — 30%)
    comp_deductions: list[str] = []
    if applicable_items == 0 and total_docs == 0:
        dc_raw = 0.0
        missing_count = 0
        comp_deductions.append("No reporting data submitted.")
    else:
        checklist_pct = (completeness_credits / applicable_items) * 100.0 if applicable_items else 100.0
        if not has_period:
            checklist_pct = max(0.0, checklist_pct - 10.0)
            comp_deductions.append("Reporting period is missing (-10 pts).")

        if total_docs > 0:
            dq_res = analyze_data_quality(biz_docs)
            field_comp_pct = float(dq_res["average_completeness_pct"])
            missing_count = dq_res.get("high_severity_issues", 0) + len(missing_records)
            dc_raw = _clamp100(0.60 * checklist_pct + 0.40 * field_comp_pct)
            if dq_res.get("incomplete_records", 0) > 0:
                comp_deductions.append(f"{dq_res['incomplete_records']} document(s) missing mandatory fields.")
        else:
            missing_count = len(missing_records)
            dc_raw = _clamp100(checklist_pct)

        incomplete_calcs = sum(1 for c in biz_calcs if c.get("status") == "incomplete")
        if incomplete_calcs > 0:
            pen = min(25.0, incomplete_calcs * 10.0)
            dc_raw = _clamp100(dc_raw - pen)
            comp_deductions.append(f"{incomplete_calcs} incomplete calculation record(s) (-{pen:g} pts).")

        comp_deductions.extend(missing_records)

    # 3. EMISSION FACTOR RELIABILITY (EFR — 25%)
    ef_deductions: list[str] = []
    completed = [c for c in biz_calcs if c.get("status") == "completed" and c.get("calculated_co2e_kg") is not None]
    total_co2 = sum(float(c["calculated_co2e_kg"]) for c in completed)
    unverified_co2 = 0.0

    if len(biz_calcs) == 0:
        efr_raw = 0.0
        ef_deductions.append("No emission factor calculations recorded for this business.")
    elif total_co2 <= 0:
        efr_raw = 0.0
        ef_deductions.append("All calculations are incomplete or lack valid emission factors.")
    else:
        weighted_ef = 0.0
        seen_reasons: set[str] = set()
        for c in completed:
            kg = float(c["calculated_co2e_kg"])
            share = kg / total_co2
            ef_item_score, reasons = _score_emission_factor_entry(c)
            weighted_ef += share * ef_item_score
            if str(c.get("verification_status") or "").upper() != "VERIFIED":
                unverified_co2 += kg
            for r in reasons:
                if r not in seen_reasons:
                    seen_reasons.add(r)
                    ef_deductions.append(r)
        inc_count = len(biz_calcs) - len(completed)
        if inc_count > 0:
            weighted_ef *= len(completed) / len(biz_calcs)
            ef_deductions.append(f"{inc_count} calculation(s) missing valid factor/unit.")
        efr_raw = _clamp100(weighted_ef)

    unverified_pct = round((unverified_co2 / total_co2) * 100.0, 1) if total_co2 > 0 else 0.0

    # 4. DUPLICATE DATA QUALITY (DQ — 15%)
    dup_deductions: list[str] = []
    if total_docs == 0:
        dq_raw = 0.0
        dup_pairs_count = 0
        dup_deductions.append("No documents available to screen for duplicates.")
    else:
        dup = detect_duplicate_transactions(biz_docs)
        dup_pairs_count = len(dup["alerts"])
        high_dups = sum(1 for a in dup["alerts"] if a["severity"] == "high")
        med_dups = sum(1 for a in dup["alerts"] if a["severity"] == "medium")
        flagged_docs = sum(
            1 for d in biz_docs if str(d.get("review_status") or d.get("status") or "").lower() == "duplicate_flagged"
        )
        pair_penalty = high_dups * 28.0 + med_dups * 14.0
        ratio_penalty = (flagged_docs / max(1, total_docs)) * 45.0
        dq_raw = _clamp100(100.0 - max(pair_penalty, ratio_penalty))
        if dup_pairs_count > 0:
            dup_deductions.append(
                f"{high_dups} high-confidence and {med_dups} medium-confidence duplicate pair(s) detected."
            )
        elif flagged_docs > 0:
            dup_deductions.append(f"{flagged_docs} duplicate-flagged document(s) detected.")

    exact_sum = (
        dr_raw * WEIGHTS["document_reliability"]
        + dc_raw * WEIGHTS["data_completeness"]
        + efr_raw * WEIGHTS["emission_factor_reliability"]
        + dq_raw * WEIGHTS["duplicate_data_quality"]
    )
    overall = int(max(0, min(100, round(exact_sum))))

    actions: list[str] = []
    if total_docs == 0:
        actions.append("Upload readable electricity bills, fuel invoices, and purchase records.")
    if unverified_evidence:
        actions.append("Attach supporting fuel invoices/logs for self-reported fuel consumption.")
    if missing_records:
        actions.append("Enter missing applicable categories or mark unused fuels as Not Applicable (with reason).")
    if efr_raw < 90:
        actions.append("Use verified CEA/IPCC emission factors and replace UNVERIFIED Scope 3 proxies with supplier EPDs.")
    if dq_raw < 100 and total_docs > 0:
        actions.append("Manually review and resolve suspected duplicate invoices (never auto-deleted).")

    return {
        "business_id": business_id,
        "formula": FORMULA_TEXT,
        "weights": WEIGHTS,
        "overall_score": overall,
        "exact_unrounded_score": round(exact_sum, 2),
        "max_score": 100,
        "grade": _grade(overall),
        "calculated_at": datetime.now(timezone.utc).isoformat(),
        "disclaimer": DISCLAIMER_TEXT,
        "dimensions": [
            {
                "id": "document_reliability",
                "label": "Document Reliability",
                "raw_score": dr_raw,
                "weight": WEIGHTS["document_reliability"],
                "weight_pct": 30,
                "score": round(dr_raw * WEIGHTS["document_reliability"], 2),
                "max_score": 30,
                "deductions": doc_deductions,
                "evidence": [f"{total_docs} uploaded document(s) assessed; {sum(1 for a in activity_audit if a['status'] == 'verified_with_evidence')} activity categories backed by matched evidence."],
            },
            {
                "id": "data_completeness",
                "label": "Data Completeness",
                "raw_score": dc_raw,
                "weight": WEIGHTS["data_completeness"],
                "weight_pct": 30,
                "score": round(dc_raw * WEIGHTS["data_completeness"], 2),
                "max_score": 30,
                "deductions": comp_deductions,
                "evidence": [f"{applicable_items} applicable category(ies); {sum(1 for a in activity_audit if a['status'] == 'not_applicable')} marked Not Applicable with reason; reporting period {'present' if has_period else 'missing'}."],
            },
            {
                "id": "emission_factor_reliability",
                "label": "Emission Factor Reliability",
                "raw_score": efr_raw,
                "weight": WEIGHTS["emission_factor_reliability"],
                "weight_pct": 25,
                "score": round(efr_raw * WEIGHTS["emission_factor_reliability"], 2),
                "max_score": 25,
                "deductions": ef_deductions,
                "evidence": [f"{len(completed)}/{len(biz_calcs)} completed calculation(s); {unverified_pct}% of CO₂e uses UNVERIFIED proxy factors."],
            },
            {
                "id": "duplicate_data_quality",
                "label": "Duplicate Data Quality",
                "raw_score": dq_raw,
                "weight": WEIGHTS["duplicate_data_quality"],
                "weight_pct": 15,
                "score": round(dq_raw * WEIGHTS["duplicate_data_quality"], 2),
                "max_score": 15,
                "deductions": dup_deductions,
                "evidence": [f"{dup_pairs_count} suspected duplicate pair(s) flagged across {total_docs} document(s); zero records auto-deleted."],
            },
        ],
        "zero_vs_missing_note": (
            "Mark unused fuel categories in not_applicable_categories with a reason to distinguish "
            "intentional zero consumption from missing data."
        ),
        "activity_audit": activity_audit,
        "missing_records": missing_records,
        "unverified_evidence": unverified_evidence,
        "missing_evidence_count": missing_count,
        "suspected_duplicate_pairs": dup_pairs_count,
        "unverified_co2e_share_pct": unverified_pct,
        "document_count": total_docs,
        "calculation_count": len(biz_calcs),
        "improvement_actions": actions,
    }


def score_from_dimensions(
    business_id: str,
    document_reliability: float,
    data_completeness: float,
    emission_factor_reliability: float,
    duplicate_check: float,
) -> dict:
    """Computes CTS from explicit 0–100 dimension scores using exact 30/30/25/15 weights."""
    specs = [
        ("document_reliability", "Document Reliability", _clamp100(document_reliability), 0.30, 30),
        ("data_completeness", "Data Completeness", _clamp100(data_completeness), 0.30, 30),
        ("emission_factor_reliability", "Emission Factor Reliability", _clamp100(emission_factor_reliability), 0.25, 25),
        ("duplicate_data_quality", "Duplicate Data Quality", _clamp100(duplicate_check), 0.15, 15),
    ]

    dimensions = []
    actions = []
    exact_sum = 0.0
    for dim_id, label, raw, weight, max_pts in specs:
        weighted = round(raw * weight, 2)
        exact_sum += raw * weight
        deduction = round(max_pts - weighted, 2)
        deductions = [f"{deduction} weighted pts deducted ({round(100 - raw, 1)}% below 100)."] if deduction > 0 else []
        dimensions.append({
            "id": dim_id,
            "label": label,
            "raw_score": raw,
            "weight": weight,
            "weight_pct": int(weight * 100),
            "score": weighted,
            "max_score": max_pts,
            "deductions": deductions,
        })
        if raw < 85:
            actions.append(f"Improve {label} (currently {raw}/100, -{deduction} weighted pts).")

    overall = int(max(0, min(100, round(exact_sum))))
    return {
        "business_id": business_id,
        "formula": FORMULA_TEXT,
        "weights": WEIGHTS,
        "overall_score": overall,
        "exact_unrounded_score": round(exact_sum, 2),
        "max_score": 100,
        "grade": _grade(overall),
        "calculated_at": datetime.now(timezone.utc).isoformat(),
        "disclaimer": DISCLAIMER_TEXT,
        "dimensions": dimensions,
        "improvement_actions": actions,
    }
