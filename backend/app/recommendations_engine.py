"""Intelligent Carbon Reduction Recommendation & Smart Ranking Engine (Modules 1 & 5).

Reads each MSME's ACTUAL business activity data, documents & calculations.
Uses transparent RULE-BASED engineering heuristics (never falsely claims ML prediction).
Sourced emission factors come strictly from `backend/app/factors.py`.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from .factors import get_factor
from .roi_engine import calculate_financial_roi


def _build_rec(
    *,
    rec_id: str,
    title: str,
    category: str,
    problem: str,
    why: str,
    baseline: str,
    co2_cut_kg: float,
    investment_inr: float,
    elec_savings_inr: float = 0.0,
    fuel_savings_inr: float = 0.0,
    other_savings_inr: float = 0.0,
    maintenance_inr: float = 0.0,
    difficulty: str,
    confidence: str,
    assumptions: str,
    factor_ref: str,
    tariff_only_savings_inr: float = 0.0,
) -> dict:
    fin = calculate_financial_roi(
        initial_investment_inr=investment_inr,
        electricity_savings_inr=elec_savings_inr,
        fuel_savings_inr=fuel_savings_inr,
        other_gross_savings_inr=other_savings_inr,
        maintenance_cost_inr=maintenance_inr,
        period="annual",
    )
    return {
        "id": rec_id,
        "title": title,
        "category": category,
        "problem_identified": problem,
        "why_recommended": why,
        "current_baseline": baseline,
        "estimated_reduction_kg_per_year": round(max(0.0, co2_cut_kg), 1),
        "estimated_annual_savings_inr": fin["annual_net_savings_inr"],
        "estimated_gross_savings_inr": fin["annual_gross_savings_inr"],
        "annual_electricity_savings_inr": fin["annual_electricity_savings_inr"],
        "annual_fuel_savings_inr": fin["annual_fuel_savings_inr"],
        "annual_maintenance_cost_inr": fin["annual_maintenance_cost_inr"],
        "tariff_penalty_savings_inr": round(tariff_only_savings_inr, 2),
        "initial_investment_inr": fin["initial_investment_inr"],
        "roi_percent": fin["roi_percent"],
        "payback_years": fin["payback_years"],
        "payback_months": fin["payback_months"],
        "five_year_cumulative_savings_inr": fin["five_year_cumulative_savings_inr"],
        "implementation_difficulty": difficulty,
        "confidence_level": confidence,
        "assumptions_and_methodology": assumptions,
        "emission_factor_reference": factor_ref,
        "engine_type": "rule_based_activity_engine",
        "is_estimate": True,
        "is_achieved": False,
        "priority_label": "Medium",
        "ranking_reasons": [],
    }


def _parse_nonneg(business: dict, *keys: str, default: float = 0.0, label: str = "field") -> float:
    for k in keys:
        if k in business and business[k] is not None and business[k] != "":
            try:
                val = float(business[k])
            except (TypeError, ValueError) as exc:
                raise ValueError(f"Invalid numeric value for '{k}' ({business[k]!r}).") from exc
            if val < 0:
                raise ValueError(f"{label or k} cannot be negative (got {val}).")
            return val
    return default


def generate_recommendations(
    business: dict,
    documents: Optional[list[dict]] = None,
    calculations: Optional[list[dict]] = None,
) -> dict:
    docs = documents or []
    calcs = calculations or []
    biz_id = business.get("business_id") or "biz-default"

    monthly_elec_kwh = _parse_nonneg(business, "electricity_kwh", "monthly_electricity_kwh", default=0.0, label="electricity_kwh")
    if "electricity_tariff_inr" in business and business["electricity_tariff_inr"] is not None and business["electricity_tariff_inr"] != "":
        try:
            tariff = float(business["electricity_tariff_inr"])
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Invalid numeric value for 'electricity_tariff_inr' ({business['electricity_tariff_inr']!r}).") from exc
        if tariff < 0:
            raise ValueError(f"electricity_tariff_inr must be greater than 0 (got {tariff}).")
        if tariff == 0:
            if monthly_elec_kwh > 0:
                raise ValueError(f"electricity_tariff_inr must be greater than 0 (got {tariff}).")
            tariff = 9.2
    else:
        tariff = 9.2

    if "power_factor" in business and business["power_factor"] is not None and business["power_factor"] != "":
        try:
            pf = float(business["power_factor"])
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Invalid numeric value for 'power_factor' ({business['power_factor']!r}).") from exc
        if pf < 0 or pf > 1.0:
            raise ValueError(f"power_factor must be between 0 (exclusive) and 1.0 (got {pf}).")
        if pf == 0:
            if monthly_elec_kwh > 0:
                raise ValueError(f"power_factor must be between 0 (exclusive) and 1.0 (got {pf}).")
            pf = 0.99
    else:
        pf = 0.99

    monthly_diesel_l = _parse_nonneg(business, "diesel_litres", "monthly_diesel_litres", default=0.0, label="diesel_litres")
    monthly_petrol_l = _parse_nonneg(business, "petrol_litres", "monthly_petrol_litres", default=0.0, label="petrol_litres")
    monthly_lpg_kg = _parse_nonneg(business, "lpg_kg", "monthly_lpg_kg", default=0.0, label="lpg_kg")
    prod_monthly = _parse_nonneg(business, "production_quantity", "production_output_monthly", default=0.0, label="production_quantity")
    prod_unit = business.get("production_unit") or "units"
    roof_sqft = _parse_nonneg(business, "roof_area_sq_ft", default=0.0, label="roof_area_sq_ft")

    annual_elec_kwh = monthly_elec_kwh * 12.0
    annual_elec_cost = annual_elec_kwh * tariff
    annual_diesel_l = monthly_diesel_l * 12.0
    annual_petrol_l = monthly_petrol_l * 12.0
    annual_lpg_kg = monthly_lpg_kg * 12.0
    annual_prod = prod_monthly * 12.0
    intensity_kwh_per_unit = (monthly_elec_kwh / prod_monthly) if prod_monthly > 0 else None

    ef_elec = get_factor("ef-cea-v22")
    ef_diesel = get_factor("ef-diesel")
    ef_petrol = get_factor("ef-petrol")
    ef_steel_p = get_factor("ef-steel-virgin")
    ef_steel_r = get_factor("ef-steel-recycled")
    ef_pack = get_factor("ef-packaging")

    elec_ref = f"{ef_elec['source']} {ef_elec['version']} ({ef_elec['publication_year']}): {ef_elec['emission_factor_value']} kg/kWh [VERIFIED]"
    diesel_ref = f"{ef_diesel['source']} {ef_diesel['version']}: {ef_diesel['emission_factor_value']} kg/L [VERIFIED]"
    petrol_ref = f"{ef_petrol['source']} {ef_petrol['version']}: {ef_petrol['emission_factor_value']} kg/L [VERIFIED]"

    missing_data_needed: list[str] = []
    if monthly_elec_kwh <= 0:
        missing_data_needed.append("Monthly electricity consumption (kWh) required for solar, LED, motor, VFD & green tariff recommendations.")
    if prod_monthly <= 0:
        missing_data_needed.append("Monthly production quantity required to compute energy intensity per unit.")
    if monthly_diesel_l <= 0 and monthly_petrol_l <= 0:
        missing_data_needed.append("Diesel/petrol logs not provided; fuel & transport optimisation skipped until data is entered.")

    recs: list[dict] = []

    # 1. Rooftop Solar Installation (when electricity > 1,000 kWh/mo)
    if monthly_elec_kwh >= 1000:
        # Target ~30% daytime offset capped by roof area (~100 sqft/kW) if provided
        desired_kw = (annual_elec_kwh * 0.30) / 1460.0
        roof_cap_kw = (roof_sqft / 100.0) if roof_sqft >= 100 else desired_kw
        solar_kw = max(5.0, round(min(desired_kw, roof_cap_kw), 0))
        gen_kwh = solar_kw * 1460.0  # illustrative Indian yield
        offset_kwh = min(annual_elec_kwh, gen_kwh * 0.85)  # 85% self-consumption
        capex = solar_kw * 45000.0
        maint = solar_kw * 600.0
        recs.append(_build_rec(
            rec_id="rec-solar",
            title=f"Install {int(solar_kw)} kWp Grid-Connected Rooftop Solar PV",
            category="Solar",
            problem=f"High grid electricity reliance ({annual_elec_kwh:,.0f} kWh/yr; ~₹{annual_elec_cost:,.0f}/yr at ₹{tariff:.2f}/kWh).",
            why="Offsetting daytime grid consumption cuts both Scope 2 emissions and monthly DISCOM bills.",
            baseline=f"{annual_elec_kwh:,.0f} kWh/yr ({annual_elec_kwh * ef_elec['emission_factor_value']:,.0f} kg CO₂e/yr)",
            co2_cut_kg=offset_kwh * ef_elec["emission_factor_value"],
            investment_inr=capex,
            elec_savings_inr=offset_kwh * tariff,
            maintenance_inr=maint,
            difficulty="Medium",
            confidence="Medium",
            assumptions=f"Illustrative 1,460 kWh/kWp/yr yield × 85% self-consumption ({offset_kwh:,.0f} kWh/yr offset) × ₹{tariff:.2f}/kWh; CapEx ₹45,000/kWp; O&M ₹600/kWp/yr. Verify shadow-free roof & net-metering.",
            factor_ref=elec_ref,
        ))

    # 2. LED Lighting Replacement
    if monthly_elec_kwh >= 500:
        lighting_share_kwh = annual_elec_kwh * 0.10
        saved_kwh = lighting_share_kwh * 0.50  # 50% reduction in lighting load
        capex = max(25000.0, round((saved_kwh / 1000.0) * 6500.0, -2))
        recs.append(_build_rec(
            rec_id="rec-led",
            title="Replace Conventional Industrial Lighting with LEDs",
            category="Lighting",
            problem=f"Legacy high-bay/fluorescent lighting estimated at ~10% of plant load ({lighting_share_kwh:,.0f} kWh/yr).",
            why="Fast, low-disruption retrofit with typical 40–60% lighting energy savings.",
            baseline=f"{lighting_share_kwh:,.0f} kWh/yr estimated lighting share",
            co2_cut_kg=saved_kwh * ef_elec["emission_factor_value"],
            investment_inr=capex,
            elec_savings_inr=saved_kwh * tariff,
            maintenance_inr=capex * 0.02,
            difficulty="Low",
            confidence="Medium",
            assumptions=f"Assumes 10% lighting share × 50% LED savings = {saved_kwh:,.0f} kWh/yr × ₹{tariff:.2f}/kWh. Audit fixture count in CarbonTwin for exact savings.",
            factor_ref=elec_ref,
        ))

    # 3. Energy-Efficient Motors (IE3 / IE4)
    if monthly_elec_kwh >= 5000:
        motor_kwh = annual_elec_kwh * 0.35
        saved_kwh = motor_kwh * 0.06  # ~6% realistic efficiency lift over rewound IE1/IE2 motors
        capex = max(90000.0, round((annual_elec_kwh / 10000.0) * 4200.0, -3))
        recs.append(_build_rec(
            rec_id="rec-motors",
            title="Upgrade Heavily Used Motors to IE3/IE4 High-Efficiency",
            category="Motors",
            problem=f"Estimated motor-driven load (~35% = {motor_kwh:,.0f} kWh/yr) suffers higher losses on aged/rewound motors.",
            why="Prioritizing highest-run-hour motors cuts continuous baseload electricity & heat losses.",
            baseline=f"{motor_kwh:,.0f} kWh/yr estimated motor load",
            co2_cut_kg=saved_kwh * ef_elec["emission_factor_value"],
            investment_inr=capex,
            elec_savings_inr=saved_kwh * tariff,
            maintenance_inr=capex * 0.015,
            difficulty="Medium",
            confidence="Low",
            assumptions=f"Rule-based estimate: 35% motor share × 6% efficiency gain = {saved_kwh:,.0f} kWh/yr. Confirm actual motor inventory & run hours before CapEx.",
            factor_ref=elec_ref,
        ))

    # 4. Power Factor Improvement (APFC) — Tariff penalty savings SEPARATED from negligible CO2!
    if monthly_elec_kwh >= 1000 and pf < 0.99:
        penalty_rate = (0.99 - pf) * 0.12  # illustrative conservative DISCOM PF surcharge ratio
        tariff_savings = annual_elec_cost * min(0.08, max(0.01, penalty_rate))
        line_loss_kwh = annual_elec_kwh * 0.002  # negligible ~0.2% real I²R loss reduction ONLY
        capex = max(65000.0, round((monthly_elec_kwh / 1000.0) * 4500.0, -3))
        recs.append(_build_rec(
            rec_id="rec-apfc",
            title=f"Install APFC Capacitor Bank (PF {pf:.2f} → 0.99)",
            category="Power Quality",
            problem=f"Measured power factor ({pf:.2f}) is below the 0.99 DISCOM threshold, triggering reactive/demand surcharges.",
            why="Fast financial payback from eliminating tariff penalties — NOTE: direct CO₂ reduction is negligible.",
            baseline=f"PF {pf:.2f} on ₹{annual_elec_cost:,.0f}/yr electricity spend",
            co2_cut_kg=line_loss_kwh * ef_elec["emission_factor_value"],
            investment_inr=capex,
            other_savings_inr=tariff_savings,
            tariff_only_savings_inr=tariff_savings,
            maintenance_inr=capex * 0.03,
            difficulty="Low",
            confidence="Medium",
            assumptions=f"Tariff penalty savings (₹{tariff_savings:,.0f}/yr) separated from active kWh. Claims only ~0.2% negligible I²R line-loss CO₂ reduction ({line_loss_kwh:,.0f} kWh/yr). Verify exact penalty line on DISCOM bill.",
            factor_ref=elec_ref,
        ))

    # 5. Efficient Machinery / VFD Retrofit
    if monthly_elec_kwh >= 3000:
        aux_kwh = annual_elec_kwh * 0.25
        saved_kwh = aux_kwh * 0.18
        capex = max(120000.0, round((saved_kwh / 1000.0) * 8500.0, -3))
        intensity_txt = f" ({intensity_kwh_per_unit:.2f} kWh/{prod_unit})" if intensity_kwh_per_unit else ""
        recs.append(_build_rec(
            rec_id="rec-vfd",
            title="Retrofit Compressors, Pumps & Blowers with VFD Drives",
            category="Machinery",
            problem=f"Variable-load auxiliaries consume ~25% of electricity ({aux_kwh:,.0f} kWh/yr{intensity_txt}).",
            why="Matching motor speed to real demand avoids constant throttling/unloaded energy waste.",
            baseline=f"{aux_kwh:,.0f} kWh/yr variable auxiliary load",
            co2_cut_kg=saved_kwh * ef_elec["emission_factor_value"],
            investment_inr=capex,
            elec_savings_inr=saved_kwh * tariff,
            maintenance_inr=capex * 0.02,
            difficulty="Medium",
            confidence="Medium",
            assumptions=f"Assumes 25% auxiliary load × 18% VFD savings = {saved_kwh:,.0f} kWh/yr × ₹{tariff:.2f}/kWh. Requires load-profile audit.",
            factor_ref=elec_ref,
        ))

    # 6. Diesel Consumption Optimisation
    if annual_diesel_l >= 300:
        saved_l = annual_diesel_l * 0.12
        capex = max(35000.0, round(saved_l * 55.0, -3))
        recs.append(_build_rec(
            rec_id="rec-diesel",
            title="Optimise DG Set Loading, Injector Tuning & Auto-Changeover",
            category="Fuel",
            problem=f"Direct diesel use of {annual_diesel_l:,.0f} L/yr emits {annual_diesel_l * ef_diesel['emission_factor_value']:,.0f} kg CO₂e/yr.",
            why="Eliminating low-load idle running & servicing injectors trims Scope 1 fuel burn and cost.",
            baseline=f"{annual_diesel_l:,.0f} L/yr diesel",
            co2_cut_kg=saved_l * ef_diesel["emission_factor_value"],
            investment_inr=capex,
            fuel_savings_inr=saved_l * 94.0,
            maintenance_inr=6000.0,
            difficulty="Low",
            confidence="Medium",
            assumptions=f"Assumes 12% DG diesel savings ({saved_l:,.0f} L/yr) at illustrative ₹94/L.",
            factor_ref=diesel_ref,
        ))

    # 7. Fuel-Efficient Transportation
    if annual_petrol_l >= 200 or any(d.get("hsn_code") == "9965" for d in docs):
        saved_p = max(120.0, annual_petrol_l * 0.15) if annual_petrol_l > 0 else 0.0
        recs.append(_build_rec(
            rec_id="rec-transport",
            title="Consolidate Trips, Route Optimization & EV/CNG Shift Assessment",
            category="Transport",
            problem="Mobile fuel/freight activity identified in vehicle logs or SAC 9965 transport invoices.",
            why="Reducing empty-return trips and switching local pickups lowers Scope 1/3 transport emissions.",
            baseline=f"{annual_petrol_l:,.0f} L/yr petrol" if annual_petrol_l > 0 else "Road freight invoices present",
            co2_cut_kg=saved_p * ef_petrol["emission_factor_value"] if saved_p > 0 else 1800.0,
            investment_inr=45000.0,
            fuel_savings_inr=saved_p * 104.0 if saved_p > 0 else 28000.0,
            maintenance_inr=4000.0,
            difficulty="Low",
            confidence="Low",
            assumptions="Estimated 15% fuel reduction via route consolidation; requires GPS/trip-log verification.",
            factor_ref=petrol_ref,
        ))

    # 8. Material Waste Reduction (metal/steel docs OR metal/manufacturing/engineering industries ONLY)
    industry_lc = str(business.get("industry_type") or "").lower()
    is_metal_or_mfg = any(
        k in industry_lc for k in ("steel", "metal", "forg", "machin", "engineer", "auto", "manufactur", "fabricat")
    )
    steel_docs = [d for d in docs if str(d.get("hsn_code") or "").startswith("72") and d.get("quantity")]
    if steel_docs or (is_metal_or_mfg and annual_prod >= 100):
        steel_kg = sum(float(d.get("quantity") or 0) for d in steel_docs) if steel_docs else min(annual_prod * 0.8, 40000.0)
        saved_kg = steel_kg * 0.04  # 4% conservative scrap/trim reduction
        recs.append(_build_rec(
            rec_id="rec-waste",
            title="Reduce Raw Material Scrap & Off-Cut Waste (4% Target)",
            category="Materials",
            problem=f"Estimated annual metal input ~{steel_kg:,.0f} kg carries high embodied Scope 3 emissions.",
            why="Tighter nesting/die maintenance reduces both purchased raw material cost and upstream CO₂e.",
            baseline=f"{steel_kg:,.0f} kg/yr {'invoice-backed' if steel_docs else 'conservative illustrative'} metal input",
            co2_cut_kg=saved_kg * ef_steel_p["emission_factor_value"],
            investment_inr=120000.0,
            other_savings_inr=saved_kg * 35.0,
            maintenance_inr=10000.0,
            difficulty="Medium",
            confidence="Low",
            assumptions=f"Conservative estimate (4% scrap cut at ₹35/kg net virgin-vs-scrap value) using UNVERIFIED primary steel proxy ({ef_steel_p['emission_factor_value']} kg CO₂e/kg). Replace with mill EPD & actual scrap register.",
            factor_ref=f"{ef_steel_p['source']} {ef_steel_p['version']} [UNVERIFIED]",
        ))

    # 9. Renewable Electricity Procurement (Green Tariff / Open Access)
    if monthly_elec_kwh >= 25000:
        procured_kwh = annual_elec_kwh * 0.40
        tariff_delta = 0.85  # illustrative ₹0.85/kWh savings vs HT industrial grid tariff
        recs.append(_build_rec(
            rec_id="rec-green-tariff",
            title="Procure 40% Renewable Power via Open Access / Green Tariff",
            category="Renewable Procurement",
            problem=f"Large annual grid load ({annual_elec_kwh:,.0f} kWh/yr) exceeds typical rooftop-only offset capacity.",
            why="Group-captive solar/wind PPA or DISCOM green tariff scales Scope 2 reduction without large upfront CapEx.",
            baseline=f"{annual_elec_kwh:,.0f} kWh/yr grid power",
            co2_cut_kg=procured_kwh * ef_elec["emission_factor_value"],
            investment_inr=150000.0,  # metering / legal / grid connectivity onboarding fee
            elec_savings_inr=procured_kwh * tariff_delta,
            maintenance_inr=15000.0,
            difficulty="High",
            confidence="Low",
            assumptions=f"Assumes eligible contract demand, ₹{tariff_delta}/kWh illustrative PPA saving, and valid RECs/green attributes for market-based Scope 2.",
            factor_ref=elec_ref,
        ))

    # 10. Packaging Material Optimisation
    pack_docs = [d for d in docs if str(d.get("hsn_code") or "").startswith("48") and d.get("quantity")]
    if pack_docs or annual_prod >= 500:
        pack_kg = sum(float(d.get("quantity") or 0) for d in pack_docs) if pack_docs else min(annual_prod * 0.25, 25000.0)
        saved_pack = pack_kg * 0.10
        recs.append(_build_rec(
            rec_id="rec-packaging",
            title="Optimise Corrugated Packaging Weight & Recycled Kraft Content",
            category="Packaging",
            problem=f"Packaging material footprint (~{pack_kg:,.0f} kg/yr) adds recurring Scope 3 & unit cost.",
            why="Right-sizing cartons & switching to higher recycled-content kraft trims freight weight and cost.",
            baseline=f"{pack_kg:,.0f} kg/yr {'invoice-backed' if pack_docs else 'conservative illustrative'} corrugated packaging",
            co2_cut_kg=saved_pack * ef_pack["emission_factor_value"],
            investment_inr=45000.0,
            other_savings_inr=saved_pack * 45.0,
            maintenance_inr=0.0,
            difficulty="Low",
            confidence="Low",
            assumptions=f"10% weight reduction using UNVERIFIED DEFRA cardboard proxy ({ef_pack['emission_factor_value']} kg CO₂e/kg) and ₹45/kg kraft cost.",
            factor_ref=f"{ef_pack['source']} {ef_pack['version']} [UNVERIFIED]",
        ))

    # SMART RANKING (Module 5) — deterministic, explainable, NO arbitrary scores
    best_roi = sorted(
        [r for r in recs if r["roi_percent"] is not None],
        key=lambda x: x["roi_percent"],
        reverse=True,
    )[:3]
    highest_co2 = sorted(
        recs,
        key=lambda x: x["estimated_reduction_kg_per_year"],
        reverse=True,
    )[:3]
    fastest_payback = sorted(
        [r for r in recs if r["payback_years"] is not None],
        key=lambda x: x["payback_years"],
    )[:3]

    top_roi_ids = {r["id"] for r in best_roi[:1]}
    top_co2_ids = {r["id"] for r in highest_co2[:1]}
    top_pb_ids = {r["id"] for r in fastest_payback[:1]}

    for r in recs:
        reasons = []
        if r["id"] in top_roi_ids:
            reasons.append(f"Highest annual ROI ({r['roi_percent']}%) among active opportunities.")
        if r["id"] in top_co2_ids:
            reasons.append(f"Largest annual CO₂e cut ({r['estimated_reduction_kg_per_year']:,.0f} kg/yr).")
        if r["id"] in top_pb_ids:
            reasons.append(f"Fastest payback ({r['payback_months']} months).")
        r["ranking_reasons"] = reasons
        if reasons or (r["payback_years"] is not None and r["payback_years"] <= 1.0):
            r["priority_label"] = "Critical"
        elif r["payback_years"] is not None and r["payback_years"] <= 2.5:
            r["priority_label"] = "High"
        else:
            r["priority_label"] = "Medium"

    # Sort default list by shortest positive payback first
    recs.sort(key=lambda x: (x["payback_years"] is None, x["payback_years"] if x["payback_years"] is not None else 9999))

    return {
        "business_id": biz_id,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "engine_type": "rule_based_activity_engine",
        "engine_note": (
            "Generated dynamically via rule-based engineering formulas tied to actual business activity data "
            "(NOT black-box ML predictions). All savings & reductions are ESTIMATES until verified post-implementation."
        ),
        "baseline_summary": {
            "monthly_electricity_kwh": monthly_elec_kwh,
            "annual_electricity_kwh": annual_elec_kwh,
            "effective_tariff_inr_per_kwh": tariff,
            "annual_electricity_bill_inr": round(annual_elec_cost, 2),
            "power_factor": pf,
            "monthly_diesel_litres": monthly_diesel_l,
            "monthly_petrol_litres": monthly_petrol_l,
            "monthly_lpg_kg": monthly_lpg_kg,
            "monthly_production": prod_monthly,
            "production_unit": prod_unit,
            "energy_intensity_kwh_per_unit": round(intensity_kwh_per_unit, 3) if intensity_kwh_per_unit is not None else None,
        },
        "missing_data_needed": missing_data_needed,
        "count": len(recs),
        "recommendations": recs,
        "rankings": {
            "best_financial_return": [
                {"id": r["id"], "title": r["title"], "metric": f"{r['roi_percent']}% ROI", "reason": f"Highest annual net return per ₹ invested ({r['roi_percent']}%)."}
                for r in best_roi
            ],
            "highest_carbon_reduction": [
                {"id": r["id"], "title": r["title"], "metric": f"{r['estimated_reduction_kg_per_year'] / 1000:.1f} tCO₂e/yr", "reason": f"Cuts {r['estimated_reduction_kg_per_year']:,.0f} kg CO₂e/yr based on sourced factor."}
                for r in highest_co2
            ],
            "fastest_payback": [
                {"id": r["id"], "title": r["title"], "metric": f"{r['payback_months']} mo ({r['payback_years']} yr)", "reason": f"Recovers CapEx in {r['payback_months']} months via annual net savings."}
                for r in fastest_payback
            ],
        },
    }
