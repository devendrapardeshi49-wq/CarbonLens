"""Automated Tests for Recommendations, Financial ROI, CarbonTwin & Action Tracker.
Uses demo business: Shree Ganesh Engineering Works
  - Electricity: 80,000 kWh/month @ ₹10/kWh (₹8,00,000/month)
  - Production:  10,000 units/month
Covers ALL 10 required verification scenarios + edge cases & business isolation.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parents[2]
TEST_DATA_DIR = Path(__file__).resolve().parent / ".tmp_rec_test_data"
TEST_DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_FILE = TEST_DATA_DIR / "rec_test_db.json"

sys.path.insert(0, str(PROJECT_ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import app.storage as st  # noqa: E402
import app.main as main_mod  # noqa: E402
from auth_helpers import bootstrap_admin_headers  # noqa: E402
from app.roi_engine import calculate_financial_roi  # noqa: E402

client = TestClient(main_mod.app)


@pytest.fixture(scope="module", autouse=True)
def _isolate_storage():
    if DB_FILE.exists():
        DB_FILE.unlink()
    orig = main_mod.storage
    main_mod.storage = st.StorageManager(json_path=DB_FILE, mongo_uri="")
    client.headers.clear()
    client.headers.update(bootstrap_admin_headers(client, main_mod.storage))
    try:
        yield
    finally:
        client.headers.clear()
        main_mod.storage = orig


def _register_sgew(bid="SGEW-001", elec=80000, tariff=10.0, diesel=600, pf=0.94):
    res = client.post(
        "/api/business/register",
        json={
            "business_id": bid,
            "business_name": "Shree Ganesh Engineering Works",
            "industry_type": "Auto Components & Metal Forging",
            "msme_category": "Small",
            "city": "Pune",
            "state": "Maharashtra",
            "employees": 85,
            "reporting_period": "2026-12",
            "electricity_kwh": elec,
            "electricity_tariff_inr": tariff,
            "power_factor": pf,
            "diesel_litres": diesel,
            "petrol_litres": 250,
            "lpg_kg": 180,
            "production_quantity": 10000,
            "production_unit": "units",
            "roof_area_sq_ft": 18000,
        },
    )
    assert res.status_code == 200
    return res.json()["business"]


def test_1_recommendations_from_actual_records():
    _register_sgew()
    res = client.get("/api/recommendations/SGEW-001")
    assert res.status_code == 200
    body = res.json()
    assert body["engine_type"] == "rule_based_activity_engine"
    assert body["count"] >= 7
    assert body["baseline_summary"]["monthly_electricity_kwh"] == 80000
    assert body["baseline_summary"]["annual_electricity_bill_inr"] == 9600000.0
    assert body["baseline_summary"]["energy_intensity_kwh_per_unit"] == 8.0
    # Smart rankings present
    assert len(body["rankings"]["best_financial_return"]) > 0
    assert len(body["rankings"]["highest_carbon_reduction"]) > 0
    assert len(body["rankings"]["fastest_payback"]) > 0
    # APFC separates tariff penalty savings from CO2
    apfc = next(r for r in body["recommendations"] if r["id"] == "rec-apfc")
    assert apfc["tariff_penalty_savings_inr"] > 0
    assert apfc["estimated_reduction_kg_per_year"] < 2000  # negligible line-loss only


def test_2_roi_engine_solar_and_edge_cases():
    # Solar ROI check
    r_solar = client.post(
        "/api/roi/calculate",
        json={
            "initial_investment_inr": 2250000,
            "electricity_savings_inr": 730000,
            "maintenance_cost_inr": 30000,
            "period": "annual",
        },
    ).json()
    assert r_solar["annual_net_savings_inr"] == 700000.0
    assert abs(r_solar["roi_percent"] - 31.11) < 0.05
    assert abs(r_solar["payback_years"] - 3.21) < 0.05
    assert r_solar["five_year_cumulative_savings_inr"] == 3500000.0

    # Zero investment -> ROI None
    z_inv = calculate_financial_roi(initial_investment_inr=0, electricity_savings_inr=50000)
    assert z_inv["roi_percent"] is None

    # Zero savings -> Payback None (never positive!)
    z_sav = calculate_financial_roi(initial_investment_inr=500000, electricity_savings_inr=0)
    assert z_sav["payback_years"] is None
    assert z_sav["roi_percent"] == 0.0

    # Negative net savings -> Payback None, negative ROI
    neg = calculate_financial_roi(initial_investment_inr=500000, electricity_savings_inr=20000, maintenance_cost_inr=50000)
    assert neg["annual_net_savings_inr"] == -30000.0
    assert neg["payback_years"] is None
    assert neg["roi_percent"] < 0

    # Monthly period normalization (₹10,000/mo = ₹1,20,000/yr)
    mo = calculate_financial_roi(initial_investment_inr=240000, electricity_savings_inr=10000, period="monthly")
    assert mo["annual_net_savings_inr"] == 120000.0
    assert mo["payback_years"] == 2.0


def test_3_4_5_led_and_dynamic_elec_tariff_updates():
    # Base recommendations at 80,000 kWh/mo @ ₹10
    base = client.get("/api/recommendations/SGEW-001").json()
    solar_base = next(r for r in base["recommendations"] if r["id"] == "rec-solar")

    # Change tariff from ₹10 -> ₹12 -> financial savings MUST rise
    _register_sgew(bid="SGEW-T12", elec=80000, tariff=12.0)
    hi_t = client.get("/api/recommendations/SGEW-T12").json()
    solar_t12 = next(r for r in hi_t["recommendations"] if r["id"] == "rec-solar")
    assert solar_t12["annual_electricity_savings_inr"] > solar_base["annual_electricity_savings_inr"]

    # Change electricity consumption down to 20,000 kWh/mo -> CO2 cut MUST update
    _register_sgew(bid="SGEW-LOW", elec=20000, tariff=10.0)
    low_e = client.get("/api/recommendations/SGEW-LOW").json()
    solar_low = next(r for r in low_e["recommendations"] if r["id"] == "rec-solar")
    assert solar_low["estimated_reduction_kg_per_year"] < solar_base["estimated_reduction_kg_per_year"]

    # LED simulation via CarbonTwin
    led_sim = client.post(
        "/api/carbontwin/simulate",
        json={
            "baseline_annual_kwh": 960000,
            "electricity_tariff_inr": 10.0,
            "led_count": 100,
            "led_existing_watts": 150,
            "led_proposed_watts": 50,
            "led_daily_hours": 12,
            "led_operating_days": 300,
            "led_investment_inr": 180000,
        },
    ).json()
    # 100 * 100W * 12 * 300 / 1000 = 36,000 kWh cut -> 24,300 kg CO2e & ₹3,60,000 gross savings
    assert abs(led_sim["breakdown"][0]["kwh_cut"] - 36000.0) < 0.1
    assert abs(led_sim["estimated_co2e_reduction_kg"] - 24300.0) < 0.1


def test_6_7_carbontwin_overlap_prevention_and_save():
    # Extreme combined scenario to prove NO double counting past baseline_annual_kwh
    sim_save = client.post(
        "/api/carbontwin/scenarios/save",
        json={
            "business_id": "SGEW-001",
            "scenario_name": "Solar + LED + Machinery + Diesel",
            "baseline_annual_kwh": 100000,
            "electricity_tariff_inr": 10.0,
            "led_count": 100,
            "led_existing_watts": 150,
            "led_proposed_watts": 50,
            "led_daily_hours": 10,
            "led_operating_days": 300,
            "led_investment_inr": 150000,
            "mach_existing_kwh": 60000,
            "mach_proposed_kwh": 20000,
            "mach_investment_inr": 350000,
            "solar_capacity_kw": 80,
            "solar_self_consumption_pct": 90,
            "fuel_type": "diesel",
            "fuel_existing_annual": 7200,
            "fuel_proposed_annual": 6000,
            "fuel_investment_inr": 60000,
        },
    )
    assert sim_save.status_code == 200
    scn = sim_save.json()["scenario"]
    res = scn["result"]
    assert res["overlap_prevented_kwh"] > 0  # Waterfall prevented double count!
    assert res["proposed_annual_co2e_kg"] >= 0
    assert res["percentage_reduction"] <= 100.0

    listed = client.get("/api/carbontwin/scenarios/SGEW-001").json()
    assert listed["count"] >= 1


def test_8_9_10_action_tracker_actuals_and_business_isolation():
    # Create action for SGEW-001
    created = client.post(
        "/api/actions/create",
        json={
            "business_id": "SGEW-001",
            "recommendation_id": "rec-led",
            "title": "Replace Bay A & B Lights with LEDs",
            "responsible_person": "R. Deshmukh",
            "implementation_date": "2027-02-15",
            "investment_amount_inr": 180000,
            "status": "Planned",
            "estimated_co2e_reduction_kg": 24300,
            "estimated_annual_savings_inr": 356400,
        },
    )
    assert created.status_code == 200
    act = created.json()["action"]
    # Before completion with actuals -> achieved MUST remain None / False
    assert act["has_verified_actuals"] is False
    assert act["actual_co2e_reduction_kg"] is None

    # Complete with actual measured savings
    upd = client.put(
        f"/api/actions/{act['id']}",
        json={
            "status": "Completed",
            "actual_electricity_kwh_saved": 31000,
            "actual_gross_savings_inr": 310000,
            "actual_expense_inr": 5000,
            "actual_supporting_doc_ref": "MSEDCL_Compare_Q1",
        },
    )
    assert upd.status_code == 200
    u = upd.json()["action"]
    assert u["has_verified_actuals"] is True
    assert abs(u["actual_co2e_reduction_kg"] - (31000 * 0.675)) < 0.1
    assert u["actual_net_savings_inr"] == 305000.0

    # Strict business isolation: SGEW-LOW must NOT see SGEW-001 actions or scenarios
    assert client.get("/api/actions/SGEW-LOW").json()["count"] == 0
    assert client.get("/api/carbontwin/scenarios/SGEW-LOW").json()["count"] == 0


def test_audit_regressions_roi_validation_statuses_and_persistence():
    # Prompt 4 Required ROI Case 1: ₹40,000 / ₹18,000 -> 45% ROI, 2.22 yr payback
    c1 = client.post(
        "/api/roi/calculate",
        json={"initial_investment_inr": 40000, "electricity_savings_inr": 18000},
    )
    assert c1.status_code == 200
    assert c1.json()["roi_percent"] == 45.0
    assert c1.json()["payback_years"] == 2.22

    # Prompt 4 Required ROI Case 2: ₹4,00,000 / ₹60,000 -> 15% ROI, 6.67 yr payback
    c2 = client.post(
        "/api/roi/calculate",
        json={"initial_investment_inr": 400000, "electricity_savings_inr": 60000},
    )
    assert c2.status_code == 200
    assert c2.json()["roi_percent"] == 15.0
    assert c2.json()["payback_years"] == 6.67

    # Missing / negative investment MUST return payback_years=None (NOT 0.0!)
    miss_inv = calculate_financial_roi(initial_investment_inr=None, electricity_savings_inr=10000)
    assert miss_inv["payback_years"] is None
    neg_inv = calculate_financial_roi(initial_investment_inr=-50000, electricity_savings_inr=10000)
    assert neg_inv["payback_years"] is None
    neg_maint = calculate_financial_roi(initial_investment_inr=100000, electricity_savings_inr=20000, maintenance_cost_inr=-5000)
    assert neg_maint["annual_maintenance_cost_inr"] == 0.0
    assert any("maintenance" in w.lower() for w in neg_maint["warnings"])

    # Invalid ROI period -> HTTP 422
    assert client.post(
        "/api/roi/calculate",
        json={"initial_investment_inr": 100000, "electricity_savings_inr": 20000, "period": "weekly"},
    ).status_code == 422

    # Recommendations invalid / negative / zero tariff -> HTTP 422 (NOT HTTP 500!)
    assert client.post(
        "/api/recommendations/generate",
        json={"business_id": "BAD", "business_data": {"electricity_kwh": "not_a_number"}},
    ).status_code == 422
    assert client.post(
        "/api/recommendations/generate",
        json={"business_id": "NEG", "business_data": {"electricity_kwh": -5000}},
    ).status_code == 422
    assert client.post(
        "/api/recommendations/generate",
        json={"business_id": "TZ", "business_data": {"electricity_kwh": 10000, "electricity_tariff_inr": 0}},
    ).status_code == 422

    # CarbonTwin invalid fuel_type -> HTTP 422 & proposed > existing warning
    assert client.post(
        "/api/carbontwin/simulate",
        json={"baseline_annual_kwh": 10000, "fuel_type": "nuclear", "fuel_existing_annual": 100, "fuel_proposed_annual": 50},
    ).status_code == 422
    warn_sim = client.post(
        "/api/carbontwin/simulate",
        json={
            "baseline_annual_kwh": 10000,
            "led_count": 10,
            "led_existing_watts": 40,
            "led_proposed_watts": 60,
            "led_daily_hours": 8,
            "led_operating_days": 300,
            "fuel_type": "diesel",
            "fuel_existing_annual": 100,
            "fuel_proposed_annual": 200,
        },
    )
    assert warn_sim.status_code == 200
    assert len(warn_sim.json()["warnings"]) >= 2

    # Action Tracker: reject invalid status on create, verify all 5 valid statuses, persistence & delete
    assert client.post(
        "/api/actions/create",
        json={"business_id": "ISO-B", "title": "Invalid Status", "status": "BogusStatus"},
    ).status_code == 400

    a = client.post(
        "/api/actions/create",
        json={"business_id": "ISO-B", "title": "Test 5 Status Lifecycle", "status": "Recommended"},
    ).json()["action"]
    for st_name in ["Planned", "In Progress", "On Hold", "Completed"]:
        u = client.put(f"/api/actions/{a['id']}", json={"status": st_name})
        assert u.status_code == 200
        assert u.json()["action"]["status"] == st_name

    # Persistence check across fresh StorageManager instance (simulated restart)
    reloaded = st.StorageManager(json_path=DB_FILE, mongo_uri="")
    persisted = [x for x in reloaded.list_items("action_items") if x.get("id") == a["id"]]
    assert len(persisted) == 1
    assert persisted[0]["status"] == "Completed"
    assert persisted[0]["has_verified_actuals"] is False

    # Business isolation between SGEW-001 and ISO-B
    assert all(x["business_id"] == "ISO-B" for x in client.get("/api/actions/ISO-B").json()["actions"])
    assert all(x["business_id"] == "SGEW-001" for x in client.get("/api/actions/SGEW-001").json()["actions"])

    # Delete action
    assert client.delete(f"/api/actions/{a['id']}").status_code == 200
    assert client.delete(f"/api/actions/{a['id']}").status_code == 404
