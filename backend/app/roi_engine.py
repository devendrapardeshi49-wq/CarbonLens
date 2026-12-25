"""Reliable Financial ROI Calculation Engine (Module 2).

Formulas:
  Annual Net Savings = Annual Gross Savings - Annual Additional Operating Costs
  ROI (%)            = (Annual Net Savings / Initial Investment) × 100
  Payback (Years)    = Initial Investment / Annual Net Savings

Strict validations:
  - Zero or negative investment -> ROI is None (not infinite/fabricated)
  - Zero or negative annual net savings -> Payback is None (NEVER positive!)
  - Missing/None numeric fields default cleanly with explicit warnings
  - Period normalization (monthly ×12, quarterly ×4, annual ×1)
"""
from __future__ import annotations

from typing import Literal, Optional


PeriodType = Literal["annual", "monthly", "quarterly"]

PERIOD_MULTIPLIERS: dict[str, float] = {
    "annual": 1.0,
    "quarterly": 4.0,
    "monthly": 12.0,
}


def format_inr(amount: float) -> str:
    sign = "-" if amount < 0 else ""
    val = abs(round(amount))
    s = str(val)
    if len(s) <= 3:
        return f"{sign}₹{s}"
    last3 = s[-3:]
    rest = s[:-3]
    parts = []
    while len(rest) > 2:
        parts.insert(0, rest[-2:])
        rest = rest[:-2]
    if rest:
        parts.insert(0, rest)
    return f"{sign}₹{','.join(parts)},{last3}"


def calculate_financial_roi(
    *,
    initial_investment_inr: Optional[float],
    electricity_savings_inr: float = 0.0,
    fuel_savings_inr: float = 0.0,
    other_gross_savings_inr: float = 0.0,
    maintenance_cost_inr: float = 0.0,
    period: PeriodType = "annual",
) -> dict:
    warnings: list[str] = []
    mult = PERIOD_MULTIPLIERS.get(period, 1.0)
    if period not in PERIOD_MULTIPLIERS:
        warnings.append(f"Unknown period '{period}', treated as annual.")
        mult = 1.0

    inv_invalid = False
    if initial_investment_inr is None:
        warnings.append("Initial investment is missing; ROI and payback cannot be computed.")
        inv = 0.0
        inv_invalid = True
    elif initial_investment_inr < 0:
        warnings.append("Negative initial investment is invalid and was rejected.")
        inv = 0.0
        inv_invalid = True
    else:
        inv = float(initial_investment_inr)

    annual_elec = float(electricity_savings_inr or 0.0) * mult
    annual_fuel = float(fuel_savings_inr or 0.0) * mult
    annual_other = float(other_gross_savings_inr or 0.0) * mult
    raw_maint = float(maintenance_cost_inr or 0.0)
    if raw_maint < 0:
        warnings.append("Negative maintenance cost is invalid and was treated as 0.")
        raw_maint = 0.0
    annual_maint = raw_maint * mult

    annual_gross = round(annual_elec + annual_fuel + annual_other, 2)
    annual_net = round(annual_gross - annual_maint, 2)

    if inv_invalid or inv <= 0:
        roi_pct: Optional[float] = None
        if not inv_invalid:
            warnings.append("Initial investment is zero or missing; ROI (%) is undefined (N/A).")
    else:
        roi_pct = round((annual_net / inv) * 100.0, 2)

    if annual_net <= 0:
        payback_years: Optional[float] = None
        payback_months: Optional[float] = None
        warnings.append(
            "Annual net savings are zero or negative; project does NOT pay back (payback is N/A)."
        )
    elif inv_invalid:
        payback_years = None
        payback_months = None
    elif inv == 0:
        payback_years = 0.0
        payback_months = 0.0
    else:
        payback_years = round(inv / annual_net, 2)
        payback_months = round((inv / annual_net) * 12.0, 1)

    five_year_gross_cashflow = round(annual_net * 5.0, 2)
    five_year_net_gain = round(five_year_gross_cashflow - inv, 2)

    return {
        "is_estimate": True,
        "currency": "INR",
        "input_period": period,
        "period_multiplier": mult,
        "initial_investment_inr": round(inv, 2),
        "annual_electricity_savings_inr": round(annual_elec, 2),
        "annual_fuel_savings_inr": round(annual_fuel, 2),
        "annual_other_savings_inr": round(annual_other, 2),
        "annual_gross_savings_inr": annual_gross,
        "annual_maintenance_cost_inr": round(annual_maint, 2),
        "annual_net_savings_inr": annual_net,
        "roi_percent": roi_pct,
        "payback_years": payback_years,
        "payback_months": payback_months,
        "five_year_cumulative_savings_inr": five_year_gross_cashflow,
        "five_year_net_after_capex_inr": five_year_net_gain,
        "formatted": {
            "initial_investment": format_inr(inv),
            "annual_net_savings": format_inr(annual_net),
            "five_year_cumulative": format_inr(five_year_gross_cashflow),
        },
        "warnings": warnings,
        "methodology": (
            "Annual Net Savings = Annual Gross Savings − Annual Additional Operating Costs; "
            "ROI (%) = (Annual Net Savings ÷ Initial Investment) × 100; "
            "Payback (Years) = Initial Investment ÷ Annual Net Savings (suppressed when net savings ≤ 0)."
        ),
    }
