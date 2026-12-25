"""CarbonTwin What-If Simulator (Module 3).
Supports 4 scenarios simultaneously WITH strict overlap / double-counting prevention:
  1. LED + Efficient Machinery reduce active electricity demand FIRST.
  2. Solar self-consumption applies ONLY against the REMAINING grid electricity.
  3. Fuel optimization applies strictly to baseline fuel of the selected type.
"""
from __future__ import annotations

from .factors import get_factor
from .roi_engine import calculate_financial_roi


def simulate_carbontwin(payload: dict) -> dict:
    warnings: list[str] = []
    tariff = float(payload.get("electricity_tariff_inr") if payload.get("electricity_tariff_inr") is not None else 10.0)
    if tariff <= 0:
        raise ValueError("electricity_tariff_inr must be greater than 0.")
    baseline_annual_kwh = max(0.0, float(payload.get("baseline_annual_kwh") or 0.0))

    ef_elec = get_factor("ef-cea-v22")
    ef_elec_val = ef_elec["emission_factor_value"]

    # Scenario B: LED Replacement
    led_count = max(0, int(payload.get("led_count") or 0))
    led_old_w = max(0.0, float(payload.get("led_existing_watts") or 0.0))
    led_new_w = max(0.0, float(payload.get("led_proposed_watts") or 0.0))
    led_hours = max(0.0, float(payload.get("led_daily_hours") or 0.0))
    led_days = max(0, int(payload.get("led_operating_days") or 300))
    led_capex = max(0.0, float(payload.get("led_investment_inr") or 0.0))
    if led_count > 0 and led_new_w > led_old_w:
        warnings.append("LED proposed wattage exceeds existing wattage; LED reduction set to 0 kWh.")
    led_raw_kwh_cut = max(0.0, led_count * max(0.0, led_old_w - led_new_w) * led_hours * led_days / 1000.0)
    led_kwh_cut = min(baseline_annual_kwh, led_raw_kwh_cut)

    # Scenario C: Efficient Machinery (clamped against remaining post-LED grid kWh)
    mach_old_kwh = max(0.0, float(payload.get("mach_existing_kwh") or 0.0))
    mach_new_kwh = max(0.0, float(payload.get("mach_proposed_kwh") or 0.0))
    mach_capex = max(0.0, float(payload.get("mach_investment_inr") or 0.0))
    if mach_new_kwh > mach_old_kwh:
        warnings.append("Machinery proposed kWh exceeds existing kWh; machinery reduction set to 0 kWh.")
    rem_after_led = max(0.0, baseline_annual_kwh - led_kwh_cut)
    mach_raw_kwh_cut = max(0.0, mach_old_kwh - mach_new_kwh)
    mach_kwh_cut = min(rem_after_led, mach_raw_kwh_cut)

    # Scenario A: Solar Installation (applies strictly to REMAINING post-efficiency grid load — NO double count!)
    solar_kw = max(0.0, float(payload.get("solar_capacity_kw") or 0.0))
    solar_gen_kwh = max(
        0.0,
        float(payload.get("solar_generation_kwh_yr") or (solar_kw * 1460.0)),
    )
    self_cons_pct = min(100.0, max(0.0, float(payload.get("solar_self_consumption_pct") if payload.get("solar_self_consumption_pct") is not None else 85.0)))
    solar_capex = max(0.0, float(payload.get("solar_investment_inr") or (solar_kw * 45000.0)))
    rem_after_eff = max(0.0, rem_after_led - mach_kwh_cut)
    solar_usable_kwh = solar_gen_kwh * (self_cons_pct / 100.0)
    solar_kwh_cut = min(rem_after_eff, solar_usable_kwh)

    overlap_prevented_kwh = max(0.0, (led_raw_kwh_cut + mach_raw_kwh_cut + solar_usable_kwh) - (led_kwh_cut + mach_kwh_cut + solar_kwh_cut))

    # Scenario D: Fuel Optimisation
    fuel_type = str(payload.get("fuel_type") or "diesel").strip().lower()
    fuel_ef_map = {
        "diesel": ("ef-diesel", 94.0),
        "petrol": ("ef-petrol", 104.0),
        "lpg": ("ef-lpg", 93.0),
        "png": ("ef-png", 53.0),
    }
    if fuel_type not in fuel_ef_map:
        raise ValueError(
            f"Unsupported fuel_type '{fuel_type}'. Allowed values: {', '.join(sorted(fuel_ef_map))}."
        )
    ef_id, default_price = fuel_ef_map[fuel_type]
    ef_fuel = get_factor(ef_id)
    fuel_old = max(0.0, float(payload.get("fuel_existing_annual") or 0.0))
    raw_fuel_new = max(0.0, float(payload.get("fuel_proposed_annual") or 0.0))
    if raw_fuel_new > fuel_old:
        warnings.append(f"Proposed {fuel_type.upper()} use exceeds baseline; fuel reduction set to 0.")
    fuel_new = min(fuel_old, raw_fuel_new)
    fuel_price = float(payload.get("fuel_price_inr") or default_price)
    fuel_capex = max(0.0, float(payload.get("fuel_investment_inr") or 0.0))
    fuel_cut_units = max(0.0, fuel_old - fuel_new)

    # Totals
    base_elec_co2 = baseline_annual_kwh * ef_elec_val
    base_fuel_co2 = fuel_old * ef_fuel["emission_factor_value"]
    baseline_total_co2 = base_elec_co2 + base_fuel_co2

    led_co2_cut = led_kwh_cut * ef_elec_val
    mach_co2_cut = mach_kwh_cut * ef_elec_val
    solar_co2_cut = solar_kwh_cut * ef_elec_val
    fuel_co2_cut = fuel_cut_units * ef_fuel["emission_factor_value"]

    total_co2_cut = led_co2_cut + mach_co2_cut + solar_co2_cut + fuel_co2_cut
    proposed_total_co2 = max(0.0, baseline_total_co2 - total_co2_cut)
    pct_reduction = (total_co2_cut / baseline_total_co2 * 100.0) if baseline_total_co2 > 0 else 0.0

    elec_savings = (led_kwh_cut + mach_kwh_cut + solar_kwh_cut) * tariff
    fuel_savings = fuel_cut_units * fuel_price
    total_capex = led_capex + mach_capex + solar_capex + fuel_capex
    maint_annual = solar_kw * 600.0 + (led_capex + mach_capex + fuel_capex) * 0.02

    fin = calculate_financial_roi(
        initial_investment_inr=total_capex,
        electricity_savings_inr=elec_savings,
        fuel_savings_inr=fuel_savings,
        maintenance_cost_inr=maint_annual,
        period="annual",
    )

    return {
        "scenario_name": payload.get("scenario_name") or "Custom CarbonTwin Scenario",
        "baseline_annual_co2e_kg": round(baseline_total_co2, 2),
        "proposed_annual_co2e_kg": round(proposed_total_co2, 2),
        "estimated_co2e_reduction_kg": round(total_co2_cut, 2),
        "percentage_reduction": round(pct_reduction, 2),
        "overlap_prevented_kwh": round(overlap_prevented_kwh, 2),
        "overlap_note": (
            f"Prevented {overlap_prevented_kwh:,.0f} kWh/yr double counting via waterfall allocation (LED/Machinery → Solar)."
            if overlap_prevented_kwh > 0
            else "No overlap detected between active interventions (waterfall order: LED → Machinery → Solar)."
        ),
        "breakdown": [
            {"id": "led", "label": "LED Replacement", "kwh_cut": round(led_kwh_cut, 1), "co2e_cut_kg": round(led_co2_cut, 1), "annual_savings_inr": round(led_kwh_cut * tariff, 2), "capex_inr": round(led_capex, 2)},
            {"id": "machinery", "label": "Efficient Machinery", "kwh_cut": round(mach_kwh_cut, 1), "co2e_cut_kg": round(mach_co2_cut, 1), "annual_savings_inr": round(mach_kwh_cut * tariff, 2), "capex_inr": round(mach_capex, 2)},
            {"id": "solar", "label": f"Rooftop Solar ({solar_kw:g} kW)", "kwh_cut": round(solar_kwh_cut, 1), "co2e_cut_kg": round(solar_co2_cut, 1), "annual_savings_inr": round(solar_kwh_cut * tariff, 2), "capex_inr": round(solar_capex, 2)},
            {"id": "fuel", "label": f"Fuel Optimisation ({fuel_type.upper()})", "units_cut": round(fuel_cut_units, 1), "unit": ef_fuel["unit"], "co2e_cut_kg": round(fuel_co2_cut, 1), "annual_savings_inr": round(fuel_savings, 2), "capex_inr": round(fuel_capex, 2)},
        ],
        "financials": fin,
        "emission_factors_used": {
            "electricity": f"{ef_elec['source']} {ef_elec['version']} ({ef_elec_val} kg/kWh)",
            "fuel": f"{ef_fuel['source']} {ef_fuel['version']} ({ef_fuel['emission_factor_value']} kg/{ef_fuel['unit']})",
        },
        "warnings": warnings,
        "is_estimate": True,
    }
