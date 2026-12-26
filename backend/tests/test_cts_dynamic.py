"""Comprehensive Automated Verification Suite — Carbon Trust Score (CTS) Engine.

Covers ALL required items:
  - Formula unit tests (weights sum to 100%, rounding, boundaries 0 & 100, zero/missing values)
  - Fuel regression tests (Case A > Case B > Case C, N/A exclusion, high diesel != lower CTS)
  - 8 independent test scenarios
  - 3 isolated registered test businesses (CTS-TEST-001, CTS-TEST-002, CTS-TEST-003)
  - End-to-end live recalculation & persistence via FastAPI endpoints (isolated temp DB)
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parents[2]
TEST_DATA_DIR = Path(__file__).resolve().parent / ".tmp_cts_test_data"
TEST_DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_FILE = TEST_DATA_DIR / "cts_test_db.json"
UPLOAD_TEST_DIR = TEST_DATA_DIR / "uploads"
UPLOAD_TEST_DIR.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(PROJECT_ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import app.storage as st  # noqa: E402
import app.main as main_mod  # noqa: E402
from auth_helpers import bootstrap_admin_headers  # noqa: E402
from ml.services.trust_score import (  # noqa: E402
    WEIGHTS,
    compute_carbon_trust_score,
    score_from_dimensions,
)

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
    client.headers.update(bootstrap_admin_headers(client, main_mod.storage))
    try:
        yield
    finally:
        client.headers.clear()
        main_mod.storage = orig_storage
        main_mod.UPLOAD_DIR = orig_upload


def _doc(
    doc_id: str,
    biz_id: str,
    category: str,
    vendor: str,
    inv_no: str,
    qty: float | None,
    unit: str,
    amount: float = 10000,
    file_name: str = "",
    status: str = "approved",
    completeness: int = 100,
    warning: str = "",
    period: str = "2026-11",
) -> dict:
    return {
        "id": doc_id,
        "business_id": biz_id,
        "category": category,
        "vendor_name": vendor,
        "invoice_number": inv_no,
        "reporting_period": period,
        "quantity": qty,
        "unit": unit,
        "amount_inr": amount,
        "file_name": file_name or f"{category}_{doc_id}.pdf",
        "review_status": status,
        "completeness_pct": completeness,
        "extraction_warning": warning,
    }


def _calc(
    biz_id: str,
    ef_id: str,
    scope: str,
    qty: float,
    unit: str,
    ef_val: float,
    source: str,
    year: str,
    ver: str = "VERIFIED",
    status: str = "completed",
    geo: str = "India",
) -> dict:
    return {
        "business_id": biz_id,
        "emission_factor_id": ef_id,
        "emission_scope": scope,
        "activity_category": scope,
        "source_name": f"{ef_id} entry",
        "activity_quantity": qty,
        "normalized_quantity": qty,
        "activity_unit": unit,
        "normalized_unit": unit,
        "emission_factor": ef_val if status == "completed" else None,
        "emission_factor_unit": unit if status == "completed" else None,
        "emission_factor_source": source,
        "emission_factor_year": year,
        "applicable_geography": geo,
        "verification_status": ver,
        "calculated_co2e_kg": qty * ef_val if status == "completed" else None,
        "status": status,
    }


def _full_profile(biz_id: str, diesel: float = 500, petrol: float = 100, lpg: float = 150, png: float = 400, elec: float = 10000, na: dict | None = None) -> dict:
    return {
        "business_id": biz_id,
        "reporting_period": "2026-11",
        "electricity_kwh": elec,
        "diesel_litres": diesel,
        "petrol_litres": petrol,
        "lpg_kg": lpg,
        "png_scm": png,
        "suppliers": [{"name": "Bharat Steel"}] if elec > 0 else [],
        "not_applicable_categories": na or {},
    }


# ---------------------------------------------------------------------------
# INDEPENDENT FORMULA UNIT TESTS
# ---------------------------------------------------------------------------
def test_formula_weights_boundaries_and_rounding():
    # Weights must total exactly 100%
    assert abs(sum(WEIGHTS.values()) - 1.0) < 1e-9
    assert WEIGHTS["document_reliability"] == 0.30
    assert WEIGHTS["data_completeness"] == 0.30
    assert WEIGHTS["emission_factor_reliability"] == 0.25
    assert WEIGHTS["duplicate_data_quality"] == 0.15

    # Exact weighted sum + rounding to whole integer:
    # (80*0.30) + (70*0.30) + (90*0.25) + (100*0.15) = 24 + 21 + 22.5 + 15 = 82.5 -> round() = 82 (banker's rounding)
    r = score_from_dimensions("F-TEST", 80, 70, 90, 100)
    assert r["exact_unrounded_score"] == 82.5
    assert isinstance(r["overall_score"], int)
    assert r["overall_score"] == round(82.5)

    # Boundaries strictly clamped to [0, 100]
    assert score_from_dimensions("HI", 150, 120, 200, 110)["overall_score"] == 100
    assert score_from_dimensions("LO", -20, -1, -50, -5)["overall_score"] == 0
    assert score_from_dimensions("ZERO", 0, 0, 0, 0)["overall_score"] == 0
    assert score_from_dimensions("MAX", 100, 100, 100, 100)["overall_score"] == 100

    # Zero-input empty business gets 0 (no hardcoded 83/84 floor)
    empty = compute_carbon_trust_score([], [], business_id="EMPTY")
    assert empty["overall_score"] == 0
    assert empty["grade"] == "Low Confidence"


# ---------------------------------------------------------------------------
# 8 REQUIRED TEST SCENARIOS
# ---------------------------------------------------------------------------
def test_scenario_1_complete_business_with_supporting_docs():
    bid = "SCEN-1"
    bp = _full_profile(bid)
    docs = [
        _doc("s1-e", bid, "electricity_bill", "MSEDCL", "E-1", 10000, "kWh", 92000),
        _doc("s1-d", bid, "diesel_receipt", "BPCL", "D-1", 500, "L", 47000),
        _doc("s1-p", bid, "petrol_receipt", "IOCL", "P-1", 100, "L", 10500),
        _doc("s1-l", bid, "lpg_invoice", "Indane", "L-1", 150, "kg", 14000),
        _doc("s1-g", bid, "fuel_receipt", "MNGL", "G-1", 400, "SCM", 21200, file_name="mngl_png.pdf"),
        _doc("s1-s", bid, "purchase_invoice", "Bharat Steel", "S-1", 2000, "kg", 136000),
    ]
    calcs = [
        _calc(bid, "ef-cea-v22", "Scope 2", 10000, "kWh", 0.675, "Central Electricity Authority (India)", "FY 2025-26", "VERIFIED"),
        _calc(bid, "ef-diesel", "Scope 1", 500, "L", 2.68, "IPCC 2006 / UK DEFRA", "2025", "VERIFIED"),
        _calc(bid, "ef-petrol", "Scope 1", 100, "L", 2.27, "IPCC 2006 / UK DEFRA", "2025", "VERIFIED"),
        _calc(bid, "ef-lpg", "Scope 1", 150, "kg", 2.95, "UK DEFRA / IPCC 2006", "2025", "VERIFIED"),
        _calc(bid, "ef-png", "Scope 1", 400, "SCM", 2.02, "UK DEFRA / IPCC 2006", "2025", "VERIFIED"),
    ]
    res = compute_carbon_trust_score(docs, calcs, business_id=bid, business_profile=bp)
    assert res["overall_score"] == 100
    assert res["grade"] == "High Confidence"


def test_scenario_2_electricity_records_only():
    bid = "SCEN-2"
    bp = _full_profile(bid, diesel=0, petrol=0, lpg=0, png=0, elec=10000)
    bp["suppliers"] = []
    docs = [_doc("s2-e", bid, "electricity_bill", "MSEDCL", "E-2", 10000, "kWh", 92000)]
    calcs = [_calc(bid, "ef-cea-v22", "Scope 2", 10000, "kWh", 0.675, "Central Electricity Authority (India)", "FY 2025-26", "VERIFIED")]
    res = compute_carbon_trust_score(docs, calcs, business_id=bid, business_profile=bp)
    dc = next(d for d in res["dimensions"] if d["id"] == "data_completeness")
    assert dc["raw_score"] < 60
    assert len(res["missing_records"]) >= 4


def test_scenario_3_fuel_records_missing_vs_na():
    bid = "SCEN-3"
    # Applicable diesel missing -> penalized
    bp_missing = _full_profile(bid, diesel=0, petrol=0, lpg=0, png=0, elec=10000)
    bp_missing["suppliers"] = []
    docs = [_doc("s3-e", bid, "electricity_bill", "MSEDCL", "E-3", 10000, "kWh", 92000)]
    calcs = [_calc(bid, "ef-cea-v22", "Scope 2", 10000, "kWh", 0.675, "Central Electricity Authority (India)", "FY 2025-26", "VERIFIED")]
    res_missing = compute_carbon_trust_score(docs, calcs, business_id=bid, business_profile=bp_missing)

    # Same business, unused fuel categories explicitly marked Not Applicable with reason -> NOT penalized
    bp_na = _full_profile(
        bid, diesel=0, petrol=0, lpg=0, png=0, elec=10000,
        na={
            "diesel": "No DG set on site",
            "petrol": "No company vehicles",
            "lpg": "Electric canteen & heating only",
            "png": "No gas pipeline connection",
            "purchases": "Service unit with zero material purchases",
        },
    )
    bp_na["suppliers"] = []
    res_na = compute_carbon_trust_score(docs, calcs, business_id=bid, business_profile=bp_na)
    assert res_na["overall_score"] > res_missing["overall_score"]
    assert res_na["overall_score"] == 100


def test_scenarios_4_5_fuel_case_a_b_c_and_volume_neutrality():
    na_rest = {
        "petrol": "Not used",
        "lpg": "Not used",
        "png": "Not used",
        "purchases": "Not applicable for fuel regression test",
    }
    elec_doc = _doc("f-e", "FUEL", "electricity_bill", "MSEDCL", "FE-1", 10000, "kWh", 92000)
    elec_calc = _calc("FUEL", "ef-cea-v22", "Scope 2", 10000, "kWh", 0.675, "Central Electricity Authority (India)", "FY 2025-26", "VERIFIED")
    diesel_doc = _doc("f-d", "FUEL", "diesel_receipt", "BPCL", "FD-1", 500, "L", 47000)
    diesel_calc = _calc("FUEL", "ef-diesel", "Scope 1", 500, "L", 2.68, "IPCC 2006 / UK DEFRA", "2025", "VERIFIED")
    high_diesel_calc = _calc("FUEL", "ef-diesel", "Scope 1", 5000, "L", 2.68, "IPCC 2006 / UK DEFRA", "2025", "VERIFIED")

    # Case A: Diesel entered + readable matched invoice
    res_a = compute_carbon_trust_score([elec_doc, diesel_doc], [elec_calc, diesel_calc], "FUEL", _full_profile("FUEL", diesel=500, petrol=0, lpg=0, png=0, na=na_rest))
    # Case A (10x higher diesel volume) -> MUST NOT lower CTS!
    res_a_high = compute_carbon_trust_score([elec_doc, _doc("f-d", "FUEL", "diesel_receipt", "BPCL", "FD-1", 5000, "L", 470000)], [elec_calc, high_diesel_calc], "FUEL", _full_profile("FUEL", diesel=5000, petrol=0, lpg=0, png=0, na=na_rest))
    # Case B (Scenario 4): Diesel entered WITHOUT supporting invoice
    res_b = compute_carbon_trust_score([elec_doc], [elec_calc, diesel_calc], "FUEL", _full_profile("FUEL", diesel=500, petrol=0, lpg=0, png=0, na=na_rest))
    # Case C (Scenario 3): Diesel missing while applicable
    res_c = compute_carbon_trust_score([elec_doc], [elec_calc], "FUEL", _full_profile("FUEL", diesel=0, petrol=0, lpg=0, png=0, na=na_rest))

    # Strict ordering: Case A > Case B > Case C
    dr_a = next(d for d in res_a["dimensions"] if d["id"] == "document_reliability")["raw_score"]
    dr_b = next(d for d in res_b["dimensions"] if d["id"] == "document_reliability")["raw_score"]
    dc_b = next(d for d in res_b["dimensions"] if d["id"] == "data_completeness")["raw_score"]
    dc_c = next(d for d in res_c["dimensions"] if d["id"] == "data_completeness")["raw_score"]

    assert dr_a > dr_b
    assert dc_b > dc_c
    assert res_a["overall_score"] > res_b["overall_score"] > res_c["overall_score"]
    assert res_a_high["overall_score"] == res_a["overall_score"]


def test_scenario_6_duplicate_invoices_detected():
    bid = "SCEN-6"
    bp = _full_profile(bid, diesel=0, petrol=0, lpg=0, png=0, na={"diesel": "N/A", "petrol": "N/A", "lpg": "N/A", "png": "N/A"})
    docs = [
        _doc("d1", bid, "electricity_bill", "MSEDCL", "DUP-1", 10000, "kWh", 92000),
        _doc("d2", bid, "purchase_invoice", "ABC Steel", "INV-900", 5000, "kg", 340000),
        _doc("d3", bid, "purchase_invoice", "ABC Steel", "INV-900", 5000, "kg", 340000, status="duplicate_flagged"),
    ]
    calcs = [_calc(bid, "ef-cea-v22", "Scope 2", 10000, "kWh", 0.675, "Central Electricity Authority (India)", "FY 2025-26", "VERIFIED")]
    res = compute_carbon_trust_score(docs, calcs, bid, bp)
    dq = next(d for d in res["dimensions"] if d["id"] == "duplicate_data_quality")
    assert dq["raw_score"] < 80
    assert res["suspected_duplicate_pairs"] == 1


def test_scenario_7_incorrect_or_missing_emission_factors():
    bid = "SCEN-7"
    bp = _full_profile(bid, diesel=0, petrol=0, lpg=0, png=0, na={"diesel": "N/A", "petrol": "N/A", "lpg": "N/A", "png": "N/A", "purchases": "N/A"})
    docs = [_doc("s7-e", bid, "electricity_bill", "MSEDCL", "E-7", 10000, "kWh", 92000)]
    calcs_bad = [
        _calc(bid, "ef-missing", "Scope 2", 10000, "kWh", 0.0, "", "", ver="UNVERIFIED", status="incomplete"),
    ]
    res_bad = compute_carbon_trust_score(docs, calcs_bad, bid, bp)
    ef_bad = next(d for d in res_bad["dimensions"] if d["id"] == "emission_factor_reliability")
    assert ef_bad["raw_score"] == 0

    calcs_proxy = [
        _calc(bid, "ef-spend-metals", "Scope 3", 100000, "INR", 0.0112, "EXIOBASE proxy", "2024", ver="UNVERIFIED", geo="Generic"),
    ]
    res_proxy = compute_carbon_trust_score(docs, calcs_proxy, bid, bp)
    ef_proxy = next(d for d in res_proxy["dimensions"] if d["id"] == "emission_factor_reliability")
    assert 0 < ef_proxy["raw_score"] < 70


def test_scenario_8_and_three_businesses_isolation_and_live_recalc():
    # Register CTS-TEST-001 (complete), CTS-TEST-002 (missing fuel/docs), CTS-TEST-003 (missing + dup)
    for bid, elec, diesel, petrol, lpg, png, na in [
        ("CTS-TEST-001", 12000, 500, 0, 0, 0, {"petrol": "No petrol vehicles", "lpg": "No LPG", "png": "No PNG"}),
        ("CTS-TEST-002", 8000, 0, 0, 0, 0, {}),
        ("CTS-TEST-003", 0, 0, 0, 0, 0, {}),
    ]:
        r = client.post("/api/business/register", json={
            "business_id": bid,
            "business_name": f"Business {bid}",
            "industry_type": "Manufacturing",
            "msme_category": "Small",
            "city": "Pune",
            "state": "Maharashtra",
            "employees": 25,
            "reporting_period": "2026-11",
            "electricity_kwh": elec,
            "diesel_litres": diesel,
            "petrol_litres": petrol,
            "lpg_kg": lpg,
            "png_scm": png,
            "not_applicable_categories": na,
        })
        assert r.status_code == 200

    # Upload verified electricity + diesel + purchase invoices for CTS-TEST-001
    for fname, text, cat in [
        ("e1.txt", "MSEDCL\nBill No: E1-001\nBilling Period: 2026-11\nUnits Consumed: 12000 kWh\nTotal Amount: Rs. 110400", "electricity_bill"),
        ("d1.txt", "BPCL\nReceipt No: D1-001\nBilling Period: 2026-11\nQty: 500 L\nTotal Amount: Rs. 47000", "diesel_receipt"),
        ("p1.txt", "Vendor: Bharat Steel\nInvoice No: P1-001\nBilling Period: 2026-11\nQty: 2000 kg\nTotal Amount: Rs. 136000", "purchase_invoice"),
    ]:
        up = client.post("/api/documents/upload", files={"file": (fname, text.encode(), "text/plain")}, data={"category": cat, "business_id": "CTS-TEST-001"})
        assert up.status_code == 200
        doc_id = up.json()["document"]["id"]
        assert client.put(f"/api/documents/{doc_id}/review", json={"review_status": "approved"}).status_code == 200

    # Add verified calculations for CTS-TEST-001
    assert client.post("/api/carbon/calculate", json={"business_id": "CTS-TEST-001", "activity_category": "Grid Electricity", "activity_quantity": 12000, "activity_unit": "kWh", "emission_factor_id": "ef-cea-v22", "reporting_period": "2026-11"}).status_code == 200
    assert client.post("/api/carbon/calculate", json={"business_id": "CTS-TEST-001", "activity_category": "Stationary Combustion", "activity_quantity": 500, "activity_unit": "L", "emission_factor_id": "ef-diesel", "reporting_period": "2026-11"}).status_code == 200

    # Upload only electricity bill (unapproved) for CTS-TEST-002
    client.post("/api/documents/upload", files={"file": ("e2.txt", b"MSEDCL\nBill No: E2-001\nBilling Period: 2026-11\nUnits Consumed: 8000 kWh\nTotal Amount: Rs. 73600", "text/plain")}, data={"category": "electricity_bill", "business_id": "CTS-TEST-002"})
    client.post("/api/carbon/calculate", json={"business_id": "CTS-TEST-002", "activity_category": "Grid Electricity", "activity_quantity": 8000, "activity_unit": "kWh", "emission_factor_id": "ef-cea-v22", "reporting_period": "2026-11"})

    # Upload duplicate purchase invoices for CTS-TEST-003 (and missing elec/fuel)
    dup_txt = b"Vendor: XYZ\nInvoice No: DUP-300\nBilling Period: 2026-11\nTotal Amount: Rs. 25000"
    client.post("/api/documents/upload", files={"file": ("dup_a.txt", dup_txt, "text/plain")}, data={"category": "purchase_invoice", "business_id": "CTS-TEST-003"})
    dup_res = client.post("/api/documents/upload", files={"file": ("dup_b.txt", dup_txt, "text/plain")}, data={"category": "purchase_invoice", "business_id": "CTS-TEST-003"})
    assert dup_res.json()["duplicate_detected"] is True
    dup_doc_id = dup_res.json()["document"]["id"]

    # Fetch isolated CTS scores
    s1 = client.get("/api/carbon/trust-score?business_id=CTS-TEST-001").json()
    s2 = client.get("/api/carbon/trust-score?business_id=CTS-TEST-002").json()
    s3 = client.get("/api/carbon/trust-score?business_id=CTS-TEST-003").json()

    assert s1["overall_score"] > s2["overall_score"] > s3["overall_score"]
    assert s1["suspected_duplicate_pairs"] == 0
    assert s3["suspected_duplicate_pairs"] == 1
    assert s1["calculated_at"]

    # Verify live recalculation: deleting duplicate doc on CTS-TEST-003 MUST raise its CTS
    del_res = client.delete(f"/api/documents/{dup_doc_id}")
    assert del_res.status_code == 200
    s3_after = client.get("/api/carbon/trust-score?business_id=CTS-TEST-003").json()
    assert s3_after["overall_score"] > s3["overall_score"]
    # And CTS-TEST-001 must remain untouched
    s1_after = client.get("/api/carbon/trust-score?business_id=CTS-TEST-001").json()
    assert s1_after["overall_score"] == s1["overall_score"]
    print(f"\n3-BUSINESS SCORES -> CTS-TEST-001: {s1['overall_score']} | CTS-TEST-002: {s2['overall_score']} | CTS-TEST-003 before dup fix: {s3['overall_score']} -> after: {s3_after['overall_score']}")
