"""Tests for ROI Report persistence, deduplication, cross-tenant isolation,
empty new live accounts, and logout/re-login persistence.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT_ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import app.main as main_mod  # noqa: E402
import app.storage as st  # noqa: E402
from auth_helpers import signup_owner_headers  # noqa: E402

client = TestClient(main_mod.app)


@pytest.fixture(scope="module", autouse=True)
def _isolated_roi_env(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("roi_reports_suite")
    orig_st = main_mod.storage
    main_mod.storage = st.StorageManager(json_path=tmp / "db.json", mongo_uri="", env="development")
    try:
        yield
    finally:
        main_mod.storage = orig_st


def test_new_account_roi_reports_dedup_isolation_and_persistence():
    # Live User A starts completely empty (zero ROI reports, zero demo data)
    h_a, biz_a = signup_owner_headers(client, email="roi-owner-a@msme.test", password="OwnerAPassword1!", name="Owner A")
    bid_a = biz_a["business_id"]
    assert biz_a["electricity_kwh"] == 0
    assert biz_a["suppliers"] == []
    assert client.get("/api/roi/reports", headers=h_a).json()["reports"] == []
    cts_a0 = client.get("/api/carbon/trust-score", headers=h_a).json()
    score_a0 = cts_a0.get("overall_score", cts_a0.get("overall", 0))
    assert score_a0 != 83

    # Save real business activity for User A
    reg_a = client.post(
        "/api/business/register",
        headers=h_a,
        json={
            "business_name": "Alpha Precision LLP",
            "owner_name": "Owner A",
            "email": "roi-owner-a@msme.test",
            "industry_type": "General Engineering / Job Shop",
            "city": "Pune",
            "electricity_kwh": 6000,
            "electricity_tariff_inr": 9.5,
            "power_factor": 0.94,
            "diesel_litres": 200,
            "lpg_kg": 40,
            "production_quantity": 2500,
            "production_unit": "units",
        },
    )
    assert reg_a.status_code == 200

    # Save ROI Report #1 for User A
    r1_payload = {
        "business_id": bid_a,
        "title": "FY26 LED & Solar Plan",
        "source": "portfolio",
        "initial_investment_inr": 250000,
        "annual_net_savings_inr": 115000,
        "roi_percent": 46.0,
        "payback_months": 26.1,
        "payback_years": 2.17,
        "five_year_cumulative_savings_inr": 325000,
        "annual_reduction_kg": 14200,
        "items": [
            {
                "id": "rec-led",
                "name": "LED Retrofit",
                "category": "Lighting",
                "initial_investment_inr": 50000,
                "annual_net_savings_inr": 45000,
                "annual_reduction_kg": 4200,
                "roi_percent": 90.0,
                "payback_months": 13.3,
                "enabled": True,
            }
        ],
        "notes": "Based on vendor quotes",
    }
    s1 = client.post("/api/roi/reports", headers=h_a, json=r1_payload)
    assert s1.status_code == 200
    rep1_id = s1.json()["report"]["id"]
    assert s1.json()["report"]["company_id"] == bid_a

    # Duplicate identical report MUST be blocked with 409
    dup = client.post("/api/roi/reports", headers=h_a, json=r1_payload)
    assert dup.status_code == 409

    # Save a second distinct ROI Report
    r2_payload = dict(r1_payload, title="Quick DG Tune-Up", initial_investment_inr=40000, annual_net_savings_inr=18000, roi_percent=45.0)
    s2 = client.post("/api/roi/reports", headers=h_a, json=r2_payload)
    assert s2.status_code == 200
    assert len(client.get("/api/roi/reports", headers=h_a).json()["reports"]) == 2

    # User B starts empty and CANNOT view or delete User A's ROI reports
    h_b, _biz_b = signup_owner_headers(client, email="roi-owner-b@msme.test", password="OwnerBPassword1!", name="Owner B")
    assert client.get("/api/roi/reports", headers=h_b).json()["reports"] == []
    assert client.get(f"/api/roi/reports?business_id={bid_a}", headers=h_b).status_code == 403
    assert client.delete(f"/api/roi/reports/{rep1_id}", headers=h_b).status_code == 403

    # Logout & re-login User A — saved ROI reports and business energy MUST persist
    assert client.post("/api/auth/logout", headers=h_a).status_code == 200
    assert client.get("/api/roi/reports", headers=h_a).status_code == 401
    relogin = client.post("/api/auth/login", json={"email": "roi-owner-a@msme.test", "password": "OwnerAPassword1!"})
    assert relogin.status_code == 200
    h_a2 = {"Authorization": f"Bearer {relogin.json()['token']}"}
    assert relogin.json()["business"]["electricity_kwh"] == 6000
    persisted = client.get("/api/roi/reports", headers=h_a2).json()["reports"]
    assert len(persisted) == 2

    # Delete report #1 works for owner A
    assert client.delete(f"/api/roi/reports/{rep1_id}", headers=h_a2).status_code == 200
    assert len(client.get("/api/roi/reports", headers=h_a2).json()["reports"]) == 1
