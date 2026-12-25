"""Prompt 5 — Advanced Carbon Intelligence, Purchase Gap Detector,
Extended Double-Counting Prevention Engine & Historical Trends.

Reuses existing:
  - `ml.services.ml_inference.predict_anomaly` (IsolationForest when applicable)
  - `ml.services.duplicate_detector.analyze_data_quality`
  - `ml.services.duplicate_engine.detect_duplicate_transactions`
  - `app.calculator.summarize_calculations`
  - `app.factors.EMISSION_FACTORS` / `get_factor`

Never invents emission factors or supplier emissions. Never deletes original records.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
import statistics
from typing import Optional

from .calculator import summarize_calculations
from .factors import get_factor
from ml.services.duplicate_detector import analyze_data_quality
from ml.services.duplicate_engine import detect_duplicate_transactions
from ml.services.ml_inference import predict_anomaly


def analyze_purchase_gaps(
    business: dict,
    documents: list[dict],
    calculations: list[dict],
) -> dict:
    purchase_docs = [
        d for d in documents if d.get("category") in {"purchase_invoice", "supplier_document"}
    ]
    suppliers = business.get("suppliers") or []
    gaps: list[dict] = []

    # 1. Deterministic missing-field audit on purchase documents
    if purchase_docs:
        dq = analyze_data_quality(purchase_docs)
        for item in dq.get("issues", []):
            gaps.append({
                "type": "document_field_gap",
                "severity": item.get("severity", "medium"),
                "source_id": item.get("record_id"),
                "title": f"Incomplete purchase record ({item.get('file_name') or item.get('invoice_number') or 'unnamed'})",
                "detail": f"Missing: {', '.join(item.get('missing_fields', []))}.",
                "suggestion": "Edit and approve the missing fields before Scope 3 calculation.",
            })
        # Duplicate purchase entries
        dup = detect_duplicate_transactions(purchase_docs)
        for alert in dup.get("alerts", []):
            gaps.append({
                "type": "duplicate_purchase",
                "severity": alert["severity"],
                "source_id": ",".join(alert["pair_ids"]),
                "title": f"Suspected duplicate purchase invoice ({alert['confidence_score']}% match)",
                "detail": "; ".join(alert["matching_reasons"]),
                "suggestion": alert["recommended_action"],
            })

    # 2. Supplier master gaps
    for idx, s in enumerate(suppliers, start=1):
        name = (s.get("name") or "").strip()
        if not name:
            gaps.append({
                "type": "missing_supplier",
                "severity": "high",
                "source_id": s.get("id") or f"sup-{idx}",
                "title": f"Supplier #{idx} missing name",
                "detail": "Purchase record cannot be attributed for Scope 3 tracking.",
                "suggestion": "Enter legal/trade supplier name in Business Profile.",
            })
        if s.get("purchase_quantity") is None:
            gaps.append({
                "type": "missing_quantity",
                "severity": "medium",
                "source_id": s.get("id") or f"sup-{idx}",
                "title": f"Missing purchase quantity for {name or f'Supplier #{idx}'}",
                "detail": "Physical-unit emission calculation unavailable; spend proxy cannot substitute without spend.",
                "suggestion": "Add kg, tonnes, or L quantity from supplier invoice.",
            })
        elif not (s.get("purchase_unit") or "").strip():
            gaps.append({
                "type": "missing_unit",
                "severity": "high",
                "source_id": s.get("id") or f"sup-{idx}",
                "title": f"Missing unit for {name or f'Supplier #{idx}'}",
                "detail": f"Quantity ({s.get('purchase_quantity')}) entered without unit of measurement.",
                "suggestion": "Specify kg, tonnes, L, or tkm.",
            })

    # 3. Materials without suitable / verified emission factors
    for c in calculations:
        if c.get("emission_scope") != "Scope 3":
            continue
        if c.get("status") == "incomplete":
            gaps.append({
                "type": "missing_or_incompatible_factor",
                "severity": "high",
                "source_id": c.get("id"),
                "title": f"No valid factor calculation for '{c.get('source_name') or c.get('activity_category')}'",
                "detail": "; ".join(w.get("message", "") for w in c.get("warnings", [])) or "Incomplete Scope 3 entry.",
                "suggestion": "Select a unit-compatible emission factor or record verified supplier PCF/EPD.",
            })
        elif str(c.get("verification_status") or "").upper() == "UNVERIFIED":
            gaps.append({
                "type": "unverified_factor_proxy",
                "severity": "low",
                "source_id": c.get("id"),
                "title": f"UNVERIFIED proxy factor used on '{c.get('source_name') or c.get('activity_category')}'",
                "detail": f"{c.get('emission_factor_source')} ({c.get('emission_factor_version')}).",
                "suggestion": "Request mill/vendor EPD to upgrade Scope 3 accuracy.",
            })

    # 4. Unusual purchase quantity changes (>40% vs median per vendor/category)
    by_vendor: dict[str, list[float]] = defaultdict(list)
    for d in purchase_docs:
        v = (d.get("vendor_name") or "").strip().lower()
        q = d.get("quantity")
        if v and isinstance(q, (int, float)) and q > 0:
            by_vendor[v].append(float(q))
    for v, qtys in by_vendor.items():
        if len(qtys) >= 3:
            med = statistics.median(qtys)
            for q in qtys:
                if med > 0 and abs(q - med) / med > 0.40:
                    gaps.append({
                        "type": "unusual_purchase_swing",
                        "severity": "medium",
                        "source_id": v,
                        "title": f"Unusual purchase quantity swing for '{v.title()}'",
                        "detail": f"Observed {q:g} vs median {med:g} ({((q - med) / med) * 100:+.0f}%).",
                        "suggestion": "Confirm unit conversion (e.g., tonnes vs kg) or bulk stocking order.",
                    })

    return {
        "business_id": business.get("business_id"),
        "purchase_documents_scanned": len(purchase_docs),
        "suppliers_scanned": len(suppliers),
        "gap_count": len(gaps),
        "high_severity_count": sum(1 for g in gaps if g["severity"] == "high"),
        "gaps": gaps,
        "note": "No supplier emissions are fabricated when quantity, unit, or verified factor data is missing.",
    }


def analyze_double_counting(
    business_id: str,
    documents: list[dict],
    calculations: list[dict],
    actions: list[dict],
    scenarios: list[dict],
) -> dict:
    alerts: list[dict] = []

    # 1. Existing hybrid exact + fuzzy document/invoice duplicate engine (covers elec, fuel, purchase)
    dup_res = detect_duplicate_transactions(documents)
    for a in dup_res["alerts"]:
        alerts.append({
            "check_type": "duplicate_document_or_invoice",
            "severity": a["severity"],
            "confidence_score": a["confidence_score"],
            "record_ids": a["pair_ids"],
            "title": f"Potential duplicate document/invoice ({a['confidence_score']}% match)",
            "reason": "; ".join(a["matching_reasons"]),
            "auto_deleted": False,
            "recommended_action": a["recommended_action"],
        })

    # 2. Repeated file uploads (same exact filename + byte size)
    file_sig: dict[tuple[str, int], list[str]] = defaultdict(list)
    for d in documents:
        fn = (d.get("file_name") or "").strip().lower()
        sz = int(d.get("file_size_bytes") or 0)
        if fn and sz > 0:
            file_sig[(fn, sz)].append(d.get("id", "unknown"))
    for (fn, sz), ids in file_sig.items():
        if len(ids) > 1:
            alerts.append({
                "check_type": "repeated_upload",
                "severity": "high",
                "confidence_score": 95.0,
                "record_ids": ids,
                "title": f"Repeated upload of '{fn}' ({len(ids)} copies)",
                "reason": f"Identical filename and file size ({sz} bytes) uploaded multiple times.",
                "auto_deleted": False,
                "recommended_action": "Mark redundant uploads as duplicate_flagged; originals are preserved.",
            })

    # 3. Overlapping reporting period calculations (same scope + category + period + source)
    period_key: dict[tuple[str, str, str, str], list[str]] = defaultdict(list)
    for c in calculations:
        if c.get("status") != "completed":
            continue
        key = (
            str(c.get("reporting_period") or ""),
            str(c.get("emission_scope") or ""),
            str(c.get("activity_category") or "").lower(),
            str(c.get("source_name") or "").lower(),
        )
        if key[0]:
            period_key[key].append(c.get("id", "unknown"))
    for (period, scope, cat, src), ids in period_key.items():
        if len(ids) > 1:
            alerts.append({
                "check_type": "overlapping_reporting_period",
                "severity": "medium",
                "confidence_score": 82.0,
                "record_ids": ids,
                "title": f"Overlapping {scope} entries in {period}",
                "reason": f"{len(ids)} completed calculations share period={period}, category='{cat}', source='{src}'.",
                "auto_deleted": False,
                "recommended_action": "Confirm whether entries represent separate meters/bills or an accidental re-entry.",
            })

    # 4. Duplicate reduction claims across Action Tracker
    rec_claims: dict[str, list[str]] = defaultdict(list)
    for act in actions:
        rid = (act.get("recommendation_id") or "").strip().lower()
        if rid:
            rec_claims[rid].append(act.get("id", "unknown"))
    for rid, ids in rec_claims.items():
        if len(ids) > 1:
            alerts.append({
                "check_type": "duplicate_reduction_claim",
                "severity": "medium",
                "confidence_score": 90.0,
                "record_ids": ids,
                "title": f"Duplicate reduction action linked to '{rid}'",
                "reason": f"{len(ids)} actions claim the same recommendation ID ({rid}).",
                "auto_deleted": False,
                "recommended_action": "Merge or archive duplicate tracker entries to avoid double-counting savings.",
            })

    # 5. Overlapping CarbonTwin scenarios (where waterfall guard intervened)
    for sc in scenarios:
        res = sc.get("result") or {}
        ov = float(res.get("overlap_prevented_kwh") or 0.0)
        if ov > 0:
            alerts.append({
                "check_type": "carbontwin_overlap_prevented",
                "severity": "low",
                "confidence_score": 100.0,
                "record_ids": [sc.get("id", "unknown")],
                "title": f"Overlap prevented in scenario '{res.get('scenario_name')}'",
                "reason": f"Waterfall allocation prevented {ov:,.0f} kWh/yr double-counting across LED/Machinery/Solar.",
                "auto_deleted": False,
                "recommended_action": "No action needed — double-counting already blocked automatically.",
            })

    return {
        "business_id": business_id,
        "alert_count": len(alerts),
        "high_severity_count": sum(1 for a in alerts if a["severity"] == "high"),
        "auto_deleted_count": 0,
        "alerts": alerts,
        "note": "All suspected duplicates are flagged for human review; original records are never auto-deleted.",
    }


def analyze_historical_trends(business: dict, calculations: list[dict]) -> dict:
    monthly: dict[str, dict] = defaultdict(
        lambda: {"period": "", "scope_1_kg": 0.0, "scope_2_kg": 0.0, "scope_3_kg": 0.0, "total_kg": 0.0, "electricity_kwh": 0.0}
    )
    hotspots: dict[str, float] = defaultdict(float)

    for c in calculations:
        if c.get("status") != "completed" or c.get("calculated_co2e_kg") is None:
            continue
        p = str(c.get("reporting_period") or "unknown")
        kg = float(c["calculated_co2e_kg"])
        row = monthly[p]
        row["period"] = p
        row["total_kg"] += kg
        sc = c.get("emission_scope")
        if sc == "Scope 1":
            row["scope_1_kg"] += kg
        elif sc == "Scope 2":
            row["scope_2_kg"] += kg
            if str(c.get("normalized_unit") or "").lower() == "kwh":
                row["electricity_kwh"] += float(c.get("normalized_quantity") or 0)
        elif sc == "Scope 3":
            row["scope_3_kg"] += kg
        hotspots[str(c.get("activity_category") or c.get("source_name") or "Other")] += kg

    prod_mo = float(business.get("production_quantity") or business.get("production_output_monthly") or 0)
    series = []
    spikes = []
    prev_total: Optional[float] = None
    for p in sorted(monthly.keys()):
        r = monthly[p]
        intensity = round(r["electricity_kwh"] / prod_mo, 3) if prod_mo > 0 and r["electricity_kwh"] > 0 else None
        if prev_total and prev_total > 0:
            pct = ((r["total_kg"] - prev_total) / prev_total) * 100.0
            if pct > 25.0:
                spikes.append({
                    "period": p,
                    "change_pct": round(pct, 1),
                    "total_kg": round(r["total_kg"], 1),
                    "previous_kg": round(prev_total, 1),
                    "explanation": f"Total CO₂e jumped +{pct:.1f}% vs prior period; review meter logs & production mix.",
                })
        prev_total = r["total_kg"]
        series.append({
            "period": p,
            "scope_1_kg": round(r["scope_1_kg"], 2),
            "scope_2_kg": round(r["scope_2_kg"], 2),
            "scope_3_kg": round(r["scope_3_kg"], 2),
            "total_kg": round(r["total_kg"], 2),
            "electricity_kwh": round(r["electricity_kwh"], 2),
            "energy_intensity_kwh_per_unit": intensity,
        })

    grand = sum(hotspots.values())
    hotspot_list = [
        {
            "category": k,
            "co2e_kg": round(v, 2),
            "share_pct": round((v / grand) * 100.0, 1) if grand > 0 else 0.0,
        }
        for k, v in sorted(hotspots.items(), key=lambda x: x[1], reverse=True)
    ]
    return {
        "business_id": business.get("business_id"),
        "periods_count": len(series),
        "monthly_trends": series,
        "emission_spikes": spikes,
        "carbon_hotspots": hotspot_list,
    }


def build_carbon_intelligence(
    business: dict,
    documents: list[dict],
    calculations: list[dict],
    actions: list[dict],
    scenarios: list[dict],
    trust_score: dict,
    recommendations_bundle: Optional[dict] = None,
) -> dict:
    biz_id = business.get("business_id") or "biz-default"
    summary = summarize_calculations(calculations)
    purchase_gaps = analyze_purchase_gaps(business, documents, calculations)
    double_counting = analyze_double_counting(biz_id, documents, calculations, actions, scenarios)
    history = analyze_historical_trends(business, calculations)

    # Emission factor warnings
    ef_warnings = []
    for c in calculations:
        if c.get("status") == "incomplete":
            ef_warnings.append({
                "calculation_id": c.get("id"),
                "source": c.get("source_name") or c.get("activity_category"),
                "status": "incomplete",
                "message": "Missing or incompatible emission factor — excluded from total CO₂e.",
            })
        elif str(c.get("verification_status") or "").upper() == "UNVERIFIED":
            ef_warnings.append({
                "calculation_id": c.get("id"),
                "source": c.get("source_name") or c.get("activity_category"),
                "status": "UNVERIFIED",
                "message": f"Uses UNVERIFIED proxy ({c.get('emission_factor_source')} {c.get('emission_factor_version')}).",
            })

    # Reuse existing IsolationForest anomaly detector when electricity & production are present
    anomaly_result = None
    elec = float(business.get("electricity_kwh") or business.get("monthly_electricity_kwh") or 0)
    prod = float(business.get("production_quantity") or business.get("production_output_monthly") or 0)
    if elec > 0 and prod > 0:
        try:
            anomaly_result = predict_anomaly([
                {
                    "label": business.get("reporting_period") or "current",
                    "electricity_kwh": elec,
                    "diesel_litres": float(business.get("diesel_litres") or 0),
                    "production_quantity": prod,
                    "industry_category": business.get("industry_type") or "Manufacturing",
                }
            ])
        except Exception:
            anomaly_result = None

    return {
        "business_id": biz_id,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "analysis_mode": "ml_plus_deterministic_rules" if anomaly_result else "deterministic_rules",
        "summary": summary,
        "trust_score_overview": {
            "overall_score": trust_score.get("overall_score"),
            "grade": trust_score.get("grade"),
            "formula": trust_score.get("formula"),
            "disclaimer": trust_score.get("disclaimer"),
        },
        "carbon_hotspots": history["carbon_hotspots"],
        "monthly_trends": history["monthly_trends"],
        "emission_spikes": history["emission_spikes"],
        "anomaly_check": anomaly_result,
        "purchase_gaps": purchase_gaps,
        "double_counting": double_counting,
        "emission_factor_warnings": ef_warnings,
        "top_opportunities": (recommendations_bundle or {}).get("recommendations", [])[:3],
    }
