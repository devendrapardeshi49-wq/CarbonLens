"""MODEL 3 — Missing Purchase Data Detection (Deterministic Rules First).
Checks missing supplier names, invoice numbers, quantities, units,
reporting periods, and incomplete supplier fields.
"""
from __future__ import annotations

from typing import Optional


def assess_purchase_record(record: dict, idx: int = 1) -> dict:
    issues: list[dict] = []
    ref = record.get("invoice_number") or record.get("file_name") or f"Record #{idx}"

    def add_issue(code: str, field: str, severity: str, msg: str, fix: str):
        issues.append({
            "code": code,
            "field": field,
            "severity": severity,
            "message": msg,
            "suggested_fix": fix,
        })

    if not str(record.get("vendor_name") or record.get("supplier_name") or "").strip():
        add_issue("MISSING_SUPPLIER", "vendor_name", "high", f"{ref}: missing supplier name.", "Add verified vendor name & GSTIN.")

    if not str(record.get("invoice_number") or "").strip():
        add_issue("MISSING_INVOICE_NO", "invoice_number", "high", f"{ref}: missing invoice number.", "Enter invoice/bill number to enable duplicate checks.")

    qty = record.get("quantity") if record.get("quantity") is not None else record.get("purchase_quantity")
    if qty is None or str(qty).strip() == "":
        add_issue("MISSING_QUANTITY", "quantity", "high", f"{ref}: missing purchase quantity.", "Enter exact kg/L/tkm so physical factor applies instead of spend proxy.")
    else:
        try:
            q_num = float(qty)
            if q_num < 0:
                add_issue("NEGATIVE_QUANTITY", "quantity", "high", f"{ref}: negative quantity ({q_num}).", "Enter non-negative quantity.")
        except (TypeError, ValueError):
            add_issue("INVALID_QUANTITY", "quantity", "high", f"{ref}: non-numeric quantity '{qty}'.", "Enter a numeric value.")

    if not str(record.get("unit") or record.get("purchase_unit") or "").strip():
        add_issue("MISSING_UNIT", "unit", "high", f"{ref}: missing unit of measurement.", "Add unit (kg, tonnes, L, kL, kWh, SCM, tkm).")

    if not str(record.get("reporting_period") or "").strip():
        add_issue("MISSING_PERIOD", "reporting_period", "medium", f"{ref}: missing reporting period.", "Assign billing/invoice month (YYYY-MM).")

    if record.get("category") == "purchase_invoice" and not str(record.get("hsn_code") or "").strip():
        add_issue("MISSING_HSN", "hsn_code", "low", f"{ref}: missing HSN/SAC code.", "Add 4-digit HSN code for more reliable Scope 3 mapping.")

    if record.get("amount_inr") in (None, "", 0, 0.0) and record.get("category") == "purchase_invoice":
        add_issue("MISSING_AMOUNT", "amount_inr", "low", f"{ref}: invoice value is zero or missing.", "Confirm taxable value (INR) for audit reconciliation.")

    high_cnt = sum(1 for i in issues if i["severity"] == "high")
    completeness = max(0, round(((5 - min(5, high_cnt)) / 5) * 100))

    return {
        "record_ref": ref,
        "document_id": record.get("id"),
        "is_incomplete": len(issues) > 0,
        "completeness_pct": completeness,
        "issue_count": len(issues),
        "high_severity_count": high_cnt,
        "issues": issues,
    }


def analyze_data_quality(records: list[dict]) -> dict:
    results = [assess_purchase_record(r, idx=i + 1) for i, r in enumerate(records)]
    all_issues = [iss for r in results for iss in r["issues"]]
    avg_comp = round(sum(r["completeness_pct"] for r in results) / len(results), 1) if results else 100.0
    return {
        "method": "deterministic_rules_v1",
        "note": "Uses transparent rule-based validation first (no speculative ML over missing-field rules).",
        "total_records_checked": len(records),
        "incomplete_records": sum(1 for r in results if r["is_incomplete"]),
        "average_completeness_pct": avg_comp,
        "total_issues": len(all_issues),
        "high_severity_issues": sum(1 for i in all_issues if i["severity"] == "high"),
        "records": results,
    }
