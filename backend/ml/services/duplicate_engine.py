"""MODEL 4 — Duplicate Transaction & Document Detection.
Uses exact matching, normalized invoice numbers, supplier fuzzy matching
(difflib SequenceMatcher), date proximity, and amount tolerance.
NEVER automatically deletes suspected duplicate records — only flags them.
"""
from __future__ import annotations

import re
from difflib import SequenceMatcher


def _norm_inv(val: str | None) -> str:
    if not val:
        return ""
    return re.sub(r"[^A-Z0-9]", "", val.upper())


def _norm_vendor(val: str | None) -> str:
    if not val:
        return ""
    cleaned = re.sub(r"\b(pvt|ltd|private|limited|inc|llp|co|company|corp|solutions|ind)\b\.?", "", val.lower())
    return re.sub(r"[^a-z0-9]", " ", cleaned).strip()


def _sim(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    return SequenceMatcher(None, a, b).ratio()


def detect_duplicate_transactions(records: list[dict], amount_tolerance_pct: float = 2.0) -> dict:
    alerts: list[dict] = []
    n = len(records)

    for i in range(n):
        for j in range(i + 1, n):
            a = records[i]
            b = records[j]

            inv_a = _norm_inv(a.get("invoice_number"))
            inv_b = _norm_inv(b.get("invoice_number"))
            v_a = _norm_vendor(a.get("vendor_name") or a.get("supplier_name") or a.get("supplier"))
            v_b = _norm_vendor(b.get("vendor_name") or b.get("supplier_name") or b.get("supplier"))
            amt_a = float(a.get("amount_inr") or a.get("invoice_amount_inr") or a.get("invoice_amount") or a.get("amount") or 0)
            amt_b = float(b.get("amount_inr") or b.get("invoice_amount_inr") or b.get("invoice_amount") or b.get("amount") or 0)
            p_a = str(a.get("reporting_period") or a.get("invoice_date") or a.get("date") or "")[:7]
            p_b = str(b.get("reporting_period") or b.get("invoice_date") or b.get("date") or "")[:7]

            reasons: list[str] = []
            score = 0.0

            # 1. Exact / normalized invoice number match
            if inv_a and inv_b and inv_a == inv_b:
                reasons.append(f"Normalized invoice number matches exactly ({a.get('invoice_number')})")
                score = max(score, 0.98)
            elif inv_a and inv_b and _sim(inv_a, inv_b) >= 0.88:
                reasons.append(f"Very similar invoice number ({a.get('invoice_number')} vs {b.get('invoice_number')})")
                score = max(score, 0.72)

            # 2. Vendor fuzzy similarity
            v_sim = _sim(v_a, v_b)
            same_vendor = v_sim >= 0.80

            # 3. Amount closeness
            amt_diff_pct = (
                abs(amt_a - amt_b) / max(amt_a, amt_b) * 100
                if max(amt_a, amt_b) > 0
                else 999.0
            )
            same_amount = amt_a > 0 and amt_b > 0 and amt_diff_pct <= amount_tolerance_pct

            # 4. Same billing period
            same_period = bool(p_a and p_b and p_a == p_b)

            if same_vendor and same_amount and same_period:
                reasons.append(
                    f"Same supplier (~{round(v_sim * 100)}% fuzzy match), period ({p_a}), and amount (~₹{round(amt_a):,})"
                )
                score = max(score, 0.88 if v_sim >= 0.95 else 0.78)
            elif same_vendor and same_amount and not reasons:
                reasons.append(f"Same supplier & nearly identical amount (diff {amt_diff_pct:.1f}%) across different period")
                score = max(score, 0.58)

            if score >= 0.58 and reasons:
                alerts.append({
                    "pair_ids": [a.get("id") or f"row-{i}", b.get("id") or f"row-{j}"],
                    "file_names": [
                        a.get("file_name") or a.get("invoice_number") or f"row-{i}",
                        b.get("file_name") or b.get("invoice_number") or f"row-{j}",
                    ],
                    "status": "suspected_duplicate",
                    "confidence_score": round(score * 100, 1),
                    "severity": "high" if score >= 0.85 else "medium",
                    "matching_reasons": reasons,
                    "auto_deleted": False,
                    "recommended_action": "Review both documents manually before excluding one from emission totals.",
                })

    alerts.sort(key=lambda x: x["confidence_score"], reverse=True)
    return {
        "method": "hybrid_exact_and_fuzzy_matching",
        "records_scanned": n,
        "suspected_duplicate_pairs": len(alerts),
        "auto_deleted_count": 0,
        "alerts": alerts,
    }
