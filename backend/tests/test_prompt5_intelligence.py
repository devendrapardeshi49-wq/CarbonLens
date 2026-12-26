"""Prompt 5 Automated Test Suite — Intelligence, Traceability, Purchase Gaps,
Double-Counting Prevention, Historical Trends & Carbon Passport Buyer Sharing.
"""
from __future__ import annotations

import io
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parents[2]
TEST_DATA_DIR = Path(__file__).resolve().parent / ".tmp_p5_test_data"
TEST_DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_FILE = TEST_DATA_DIR / "p5_db.json"
UPLOAD_DIR = TEST_DATA_DIR / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(PROJECT_ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import app.storage as st  # noqa: E402
import app.main as main_mod  # noqa: E402
from auth_helpers import bootstrap_admin_headers  # noqa: E402

client = TestClient(main_mod.app)


@pytest.fixture(scope="module", autouse=True)
def _isolate_storage():
    if DB_FILE.exists():
        DB_FILE.unlink()
    orig_st = main_mod.storage
    orig_up = main_mod.UPLOAD_DIR
    main_mod.storage = st.StorageManager(json_path=DB_FILE, mongo_uri="")
    main_mod.UPLOAD_DIR = UPLOAD_DIR
    client.headers.clear()
    client.headers.update(bootstrap_admin_headers(client, main_mod.storage))
    try:
        yield
    finally:
        client.headers.clear()
        main_mod.storage = orig_st
        main_mod.UPLOAD_DIR = orig_up


def test_1_emission_factor_traceability_fields():
    res = client.get("/api/emission-factors")
    assert res.status_code == 200
    factors = res.json()["emission_factors"]
    assert len(factors) >= 15
    for f in factors:
        assert f.get("source_document")
        assert f.get("last_updated")
        assert f.get("version")
        assert f.get("publication_year")
        assert f.get("verification_status") in {"VERIFIED", "UNVERIFIED"}


def test_2_two_businesses_isolation_and_cts_recalc():
    r_a = client.post(
        "/api/business/register",
        json={
            "business_id": "P5-BIZ-A",
            "business_name": "Alpha Forgings",
            "industry_type": "Manufacturing",
            "msme_category": "Small",
            "city": "Pune",
            "state": "Maharashtra",
            "employees": 40,
            "reporting_period": "2026-10",
            "electricity_kwh": 50000,
            "electricity_tariff_inr": 10.0,
            "diesel_litres": 400,
            "production_quantity": 5000,
            "production_unit": "units",
            "not_applicable_categories": {"petrol": "No vehicles", "lpg": "No LPG", "png": "No PNG"},
            "suppliers": [
                {"name": "Unnamed Vendor Test", "purchase_category": "Purchased Goods (Cat 1)", "purchase_quantity": 100, "purchase_unit": ""},
                {"name": "Steel Co", "purchase_category": "Purchased Goods (Cat 1)", "purchase_quantity": None},
            ],
        },
    )
    r_b = client.post(
        "/api/business/register",
        json={
            "business_id": "P5-BIZ-B",
            "business_name": "Beta Plastics",
            "industry_type": "Plastics",
            "msme_category": "Micro",
            "city": "Nashik",
            "state": "Maharashtra",
            "employees": 10,
            "reporting_period": "2026-10",
            "electricity_kwh": 12000,
            "electricity_tariff_inr": 9.0,
            "production_quantity": 2000,
            "production_unit": "kg",
        },
    )
    assert r_a.status_code == 200 and r_b.status_code == 200
    cts_b_before = client.get("/api/carbon/trust-score?business_id=P5-BIZ-B").json()["overall_score"]

    # Mutate ONLY P5-BIZ-A (add multi-period calcs + unsupported factor + duplicate uploads)
    client.post(
        "/api/carbon/calculate",
        json={
            "business_id": "P5-BIZ-A",
            "reporting_period": "2026-10",
            "activity_category": "Grid Electricity",
            "source_name": "MSEDCL Bill",
            "activity_quantity": 50000,
            "activity_unit": "kWh",
            "emission_factor_id": "ef-cea-v22",
        },
    )
    # Overlapping same period+source calc -> triggers overlapping_reporting_period
    client.post(
        "/api/carbon/calculate",
        json={
            "business_id": "P5-BIZ-A",
            "reporting_period": "2026-10",
            "activity_category": "Grid Electricity",
            "source_name": "MSEDCL Bill",
            "activity_quantity": 50000,
            "activity_unit": "kWh",
            "emission_factor_id": "ef-cea-v22",
        },
    )
    # Spike in next period (+50% jump)
    client.post(
        "/api/carbon/calculate",
        json={
            "business_id": "P5-BIZ-A",
            "reporting_period": "2026-11",
            "activity_category": "Grid Electricity",
            "source_name": "MSEDCL Bill",
            "activity_quantity": 160000,
            "activity_unit": "kWh",
            "emission_factor_id": "ef-cea-v22",
        },
    )
    # Incompatible Scope 3 factor
    client.post(
        "/api/carbon/calculate",
        json={
            "business_id": "P5-BIZ-A",
            "reporting_period": "2026-11",
            "activity_category": "Purchased Goods (Cat 1)",
            "source_name": "Parts Supplier",
            "activity_quantity": 500,
            "activity_unit": "kg",
            "emission_factor_id": "ef-spend-metals",
        },
    )
    # Verify P5-BIZ-B CTS is completely unaffected!
    cts_b_after = client.get("/api/carbon/trust-score?business_id=P5-BIZ-B").json()["overall_score"]
    assert cts_b_after == cts_b_before

    # CTS dimensions now carry explicit evidence & zero_vs_missing_note
    cts_a = client.get("/api/carbon/trust-score?business_id=P5-BIZ-A").json()
    assert cts_a["zero_vs_missing_note"]
    assert all(len(d.get("evidence", [])) > 0 for d in cts_a["dimensions"])


def test_3_purchase_gaps_double_counting_and_history():
    # Repeated identical uploads (exact same filename & size)
    bill_txt = b"MSEDCL Electricity Bill\nInvoice No: INV-P5-100\nSupplier: MSEDCL\nTotal Units: 50000 kWh\nAmount: 500000\nDate: 2026-10-15\n"
    client.post(
        "/api/documents/upload",
        files={"file": ("p5_bill.txt", io.BytesIO(bill_txt), "text/plain")},
        data={"category": "electricity_bill", "business_id": "P5-BIZ-A"},
    )
    client.post(
        "/api/documents/upload",
        files={"file": ("p5_bill.txt", io.BytesIO(bill_txt), "text/plain")},
        data={"category": "electricity_bill", "business_id": "P5-BIZ-A"},
    )

    # Duplicate reduction claims in Action Tracker
    client.post("/api/actions/create", json={"business_id": "P5-BIZ-A", "recommendation_id": "rec-solar", "title": "Solar 1"})
    client.post("/api/actions/create", json={"business_id": "P5-BIZ-A", "recommendation_id": "rec-solar", "title": "Solar 2"})

    # Overlapping CarbonTwin scenario
    client.post(
        "/api/carbontwin/scenarios/save",
        json={
            "business_id": "P5-BIZ-A",
            "scenario_name": "Heavy Overlap",
            "baseline_annual_kwh": 50000,
            "solar_capacity_kw": 60,
            "led_count": 50,
            "led_existing_watts": 150,
            "led_proposed_watts": 50,
            "led_daily_hours": 12,
            "led_operating_days": 300,
        },
    )

    intel = client.get("/api/intelligence/P5-BIZ-A")
    assert intel.status_code == 200
    body = intel.json()

    # Purchase gaps detected (missing unit, missing qty, incompatible factor)
    gap_types = {g["type"] for g in body["purchase_gaps"]["gaps"]}
    assert "missing_unit" in gap_types
    assert "missing_quantity" in gap_types
    assert "missing_or_incompatible_factor" in gap_types

    # Also verify direct service catches missing supplier name (bypassing HTTP min_length=1)
    from app.intelligence_service import analyze_purchase_gaps as _apg
    direct_gaps = _apg({"business_id": "X", "suppliers": [{"name": ""}]}, [], [])
    assert any(g["type"] == "missing_supplier" for g in direct_gaps["gaps"])

    # Double-counting checks cover all categories and NEVER auto-delete
    dc_types = {a["check_type"] for a in body["double_counting"]["alerts"]}
    assert body["double_counting"]["auto_deleted_count"] == 0
    assert "repeated_upload" in dc_types
    assert "overlapping_reporting_period" in dc_types
    assert "duplicate_reduction_claim" in dc_types
    assert "carbontwin_overlap_prevented" in dc_types

    # Historical spike detected
    assert len(body["monthly_trends"]) == 2
    assert len(body["emission_spikes"]) == 1

    # BIZ-B sees zero of A's alerts
    intel_b = client.get("/api/intelligence/P5-BIZ-B").json()
    assert intel_b["double_counting"]["alert_count"] == 0
    assert intel_b["purchase_gaps"]["gap_count"] == 0


def test_4_carbon_passport_buyer_sharing_and_revocation():
    # Summary Only share (Scope 1 & 2 only, no docs)
    sh = client.post(
        "/api/passport/share",
        json={
            "business_id": "P5-BIZ-A",
            "buyer_name": "Aditya Birla ESG Desk",
            "buyer_sector": "Conglomerate",
            "access_level": "Summary Only",
        },
    )
    assert sh.status_code == 200
    share_obj = sh.json()["share"]
    token = share_obj["share_token"]

    shared = client.get(f"/api/passport/shared/{token}")
    assert shared.status_code == 200
    p = shared.json()
    assert p["read_only"] is True
    assert p["is_certified"] is False
    assert p["business_profile"]["business_id"] == "P5-BIZ-A"
    assert p["emissions"]["scope_3_kg"] is None  # Restricted by Summary Only!
    assert p["supporting_documents_included"] is False
    assert p["supporting_document_references"] == []

    # Revoke access -> token returns HTTP 403
    rev = client.put(f"/api/passport/shares/{share_obj['id']}/revoke")
    assert rev.status_code == 200
    assert rev.json()["share"]["active"] is False
    assert client.get(f"/api/passport/shared/{token}").status_code == 403

    # Unknown token -> 404, unknown business -> 404
    assert client.get("/api/passport/shared/invalid-token-xyz").status_code == 404
    assert client.get("/api/intelligence/UNKNOWN_BIZ_999").status_code == 404
    assert client.get("/api/passport/UNKNOWN_BIZ_999").status_code == 404
