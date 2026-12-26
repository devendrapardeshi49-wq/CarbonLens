"""Automated End-to-End Tests covering Prompt 2 Tests 1–9."""
from __future__ import annotations

import sys
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

# Isolate test database & uploads into a temp directory inside backend/tests/.tmp_test_data
TEST_DATA_DIR = Path(__file__).resolve().parent / ".tmp_test_data"
TEST_DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_FILE = TEST_DATA_DIR / "test_carbonlens.json"
UPLOAD_TEST_DIR = TEST_DATA_DIR / "uploads"
UPLOAD_TEST_DIR.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import app.storage as st  # noqa: E402
import app.main as main_mod  # noqa: E402
from auth_helpers import signup_owner_headers  # noqa: E402

client = TestClient(main_mod.app)


@pytest.fixture(scope="module", autouse=True)
def _isolate_storage():
    if DB_FILE.exists():
        DB_FILE.unlink()
    orig_storage = main_mod.storage
    orig_upload = main_mod.UPLOAD_DIR
    main_mod.storage = st.StorageManager(json_path=DB_FILE, mongo_uri="")
    main_mod.UPLOAD_DIR = UPLOAD_TEST_DIR
    client.headers.clear()
    owner_headers, _owner_biz = signup_owner_headers(
        client,
        email="api-owner@carbonlens.test",
        name="API Test Owner",
    )
    client.headers.update(owner_headers)
    try:
        yield
    finally:
        client.headers.clear()
        main_mod.storage = orig_storage
        main_mod.UPLOAD_DIR = orig_upload


def test_1_business_registration():
    payload = {
        "business_name": "Test Precision Works Pvt Ltd",
        "registration_number": "CIN-U28999MH2020PTC123456",
        "industry_type": "Auto Components & Metal Forging",
        "msme_category": "Small",
        "city": "Pune",
        "state": "Maharashtra",
        "employees": 45,
        "turnover_range": "₹5 Cr – ₹25 Cr",
        "reporting_period": "2026-12",
        "electricity_kwh": 20000,
        "electricity_unit": "kWh",
        "diesel_litres": 500,
        "petrol_litres": 120,
        "lpg_kg": 180,
        "production_quantity": 30,
        "production_unit": "tonnes",
        "suppliers": [
            {
                "name": "Bharat Steel",
                "supplier_category": "Raw Material",
                "purchase_category": "Purchased Goods (Cat 1)",
                "purchase_quantity": 10000,
                "purchase_unit": "kg",
                "annual_spend_inr": 650000,
            }
        ],
    }
    res = client.post("/api/business/register", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["business"]["business_name"] == "Test Precision Works Pvt Ltd"
    assert data["business"]["registration_completed"] is True

    get_res = client.get("/api/business/profile")
    assert get_res.status_code == 200
    assert get_res.json()["business"]["employees"] == 45
    assert get_res.json()["business"]["petrol_litres"] == 120


def test_2_upload_electricity_bill_and_extract():
    bill_text = (
        "MSEDCL Industrial Electricity Bill\n"
        "Bill No: MH-EL-2026-99001\n"
        "Billing Period: 2026-12\n"
        "Units Consumed: 15000 kWh\n"
        "Total Amount: Rs. 138000\n"
    ).encode("utf-8")

    res = client.post(
        "/api/documents/upload",
        files={"file": ("msedcl_dec2026.txt", bill_text, "text/plain")},
        data={"category": "electricity_bill"},
    )
    assert res.status_code == 200
    doc = res.json()["document"]
    assert doc["vendor_name"].upper() == "MSEDCL"
    assert doc["invoice_number"] == "MH-EL-2026-99001"
    assert doc["quantity"] == 15000.0
    assert doc["unit"] == "kWh"
    assert doc["completeness_pct"] == 100
    assert "does NOT prove" in doc["ocr_confidence_note"]


def test_3_edit_and_approve_extracted_data():
    docs = client.get("/api/documents").json()["documents"]
    doc_id = docs[0]["id"]
    rev = client.put(
        f"/api/documents/{doc_id}/review",
        json={
            "review_status": "approved",
            "quantity": 15250,
            "unit": "kWh",
            "reviewer_note": "Checked against hardcopy bill.",
        },
    )
    assert rev.status_code == 200
    body = rev.json()
    assert body["document"]["review_status"] == "approved"
    assert body["document"]["quantity"] == 15250
    assert body["ready_for_calculator"] is True


def test_4_calculate_electricity_emissions():
    res = client.post(
        "/api/carbon/calculate",
        json={
            "activity_category": "Grid Electricity",
            "source_name": "Dec 2026 MSEDCL Bill",
            "activity_quantity": 15250,
            "activity_unit": "kWh",
            "emission_factor_id": "ef-cea-v22",
            "reporting_period": "2026-12",
            "document_reference": "MH-EL-2026-99001",
        },
    )
    assert res.status_code == 200
    calc = res.json()["calculation"]
    assert calc["status"] == "completed"
    assert calc["emission_scope"] == "Scope 2"
    assert abs(calc["calculated_co2e_kg"] - (15250 * 0.675)) < 0.01
    assert calc["verification_status"] == "VERIFIED"


def test_5_calculate_fuel_emissions_with_unit_conversion():
    # 2 kL diesel -> converts to 2000 L × 2.68 kg/L = 5360 kg CO2e
    res = client.post(
        "/api/carbon/calculate",
        json={
            "activity_category": "Stationary Combustion",
            "source_name": "DG Diesel (2 kL)",
            "activity_quantity": 2,
            "activity_unit": "kL",
            "emission_factor_id": "ef-diesel",
            "reporting_period": "2026-12",
        },
    )
    assert res.status_code == 200
    calc = res.json()["calculation"]
    assert calc["status"] == "completed"
    assert calc["normalized_quantity"] == 2000.0
    assert calc["normalized_unit"] == "L"
    assert abs(calc["calculated_co2e_kg"] - 5360.0) < 0.01


def test_6_and_7_scope_summary_and_updates():
    summary = client.get("/api/carbon/summary").json()
    assert summary["scope_1_kg"] == 5360.0
    assert abs(summary["scope_2_kg"] - (15250 * 0.675)) < 0.01
    assert summary["completed_calculations"] == 2
    assert "NOT all 15" in summary["scope_3_coverage_note"]


def test_8_invalid_quantities_missing_units_and_missing_factors():
    # Negative quantity
    r1 = client.post(
        "/api/carbon/calculate",
        json={
            "activity_category": "Diesel",
            "activity_quantity": -50,
            "activity_unit": "L",
            "emission_factor_id": "ef-diesel",
        },
    ).json()["calculation"]
    assert r1["status"] == "incomplete"
    assert any(w["code"] == "NEGATIVE_QUANTITY" for w in r1["warnings"])

    # Missing unit
    r2 = client.post(
        "/api/carbon/calculate",
        json={
            "activity_category": "Diesel",
            "activity_quantity": 100,
            "activity_unit": "",
            "emission_factor_id": "ef-diesel",
        },
    ).json()["calculation"]
    assert r2["status"] == "incomplete"
    assert any(w["code"] == "MISSING_UNIT" for w in r2["warnings"])

    # Missing / unknown factor
    r3 = client.post(
        "/api/carbon/calculate",
        json={
            "activity_category": "Mystery Chemical",
            "activity_quantity": 100,
            "activity_unit": "kg",
            "emission_factor_id": "ef-does-not-exist",
        },
    ).json()["calculation"]
    assert r3["status"] == "incomplete"
    assert r3["calculated_co2e_kg"] is None
    assert any(w["code"] == "MISSING_FACTOR" for w in r3["warnings"])

    # Incompatible unit
    r4 = client.post(
        "/api/carbon/calculate",
        json={
            "activity_category": "Electricity",
            "activity_quantity": 100,
            "activity_unit": "kg",
            "emission_factor_id": "ef-cea-v22",
        },
    ).json()["calculation"]
    assert r4["status"] == "incomplete"
    assert any(w["code"] == "INCOMPATIBLE_UNIT" for w in r4["warnings"])


def test_9_persistence_across_restart():
    # Re-instantiate StorageManager against the same JSON file (simulates server restart)
    reloaded = st.StorageManager(json_path=DB_FILE, mongo_uri="")
    businesses = reloaded.list_items("businesses")
    calcs = reloaded.list_items("carbon_calculations")
    docs = reloaded.list_items("documents")
    assert len(businesses) == 1
    assert businesses[0]["business_name"] == "Test Precision Works Pvt Ltd"
    assert len(docs) == 1
    assert docs[0]["review_status"] == "approved"
    assert any(c["status"] == "completed" for c in calcs)
