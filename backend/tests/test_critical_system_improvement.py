"""End-to-end tests covering all 8 checks for CarbonLens Critical System Improvement:
JWT auth, password change, two-level RBAC, Platform Admin overview + read-only detail,
multi-tenant company_id isolation, supplier CRUD, orders CRUD, 1,200 vs 12,000 kWh
exact 10x scaling, and electricity bill OCR field extraction.
"""
from __future__ import annotations

import io
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT_ROOT / "backend"))
import app.auth as auth_mod  # noqa: E402
import app.main as main_mod  # noqa: E402
import app.storage as st  # noqa: E402

client = TestClient(main_mod.app)


@pytest.fixture(scope="module", autouse=True)
def _isolated_env(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("csi_suite")
    orig_st = main_mod.storage
    orig_up = main_mod.UPLOAD_DIR
    orig_ae = auth_mod.ADMIN_EMAIL
    orig_ap = auth_mod.ADMIN_PASSWORD

    main_mod.storage = st.StorageManager(json_path=tmp / "db.json", mongo_uri="", env="development")
    main_mod.UPLOAD_DIR = tmp / "uploads"
    main_mod.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    auth_mod.ADMIN_EMAIL = "platform-admin@carbonlens.test"
    auth_mod.ADMIN_PASSWORD = "AdminStrongPassword!2026"
    auth_mod.ensure_admin_from_env(main_mod.storage)
    try:
        yield
    finally:
        main_mod.storage = orig_st
        main_mod.UPLOAD_DIR = orig_up
        auth_mod.ADMIN_EMAIL = orig_ae
        auth_mod.ADMIN_PASSWORD = orig_ap


def test_1_to_8_full_critical_system_flow():
    # TEST 1: Account creation + HS256 JWT + login + password change
    sa = client.post(
        "/api/auth/signup",
        json={
            "name": "Owner Alpha",
            "email": "alpha@msme.test",
            "password": "AlphaPassword1!",
            "confirm_password": "AlphaPassword1!",
            "role": "admin",  # MUST be ignored; role stays 'owner'
        },
    )
    assert sa.status_code == 200
    tok_a = sa.json()["token"]
    biz_a = sa.json()["business"]["business_id"]
    assert sa.json()["user"]["role"] == "owner"
    assert tok_a.count(".") == 2  # Signed HS256 JWT
    claims_a = auth_mod.decode_jwt(tok_a)
    assert claims_a["company_id"] == biz_a
    assert claims_a["role"] == "owner"
    h_a = {"Authorization": f"Bearer {tok_a}"}

    # Change password succeeds & old password fails
    cp = client.post(
        "/api/auth/change-password",
        headers=h_a,
        json={
            "current_password": "AlphaPassword1!",
            "new_password": "AlphaNewPassword2!",
            "confirm_new_password": "AlphaNewPassword2!",
        },
    )
    assert cp.status_code == 200
    assert client.post("/api/auth/login", json={"email": "alpha@msme.test", "password": "AlphaPassword1!"}).status_code == 401
    la = client.post("/api/auth/login", json={"email": "alpha@msme.test", "password": "AlphaNewPassword2!"})
    assert la.status_code == 200
    tok_a = la.json()["token"]
    h_a = {"Authorization": f"Bearer {tok_a}"}

    # TEST 2: Business B starts completely empty
    sb = client.post(
        "/api/auth/signup",
        json={
            "name": "Owner Beta",
            "email": "beta@msme.test",
            "password": "BetaPassword1!",
            "confirm_password": "BetaPassword1!",
        },
    )
    assert sb.status_code == 200
    tok_b = sb.json()["token"]
    biz_b = sb.json()["business"]["business_id"]
    assert sb.json()["business"]["suppliers"] == []
    assert sb.json()["business"]["production_quantity"] == 0
    assert sb.json()["business"]["electricity_kwh"] == 0
    assert biz_a != biz_b
    h_b = {"Authorization": f"Bearer {tok_b}"}
    assert client.get("/api/suppliers", headers=h_b).json()["suppliers"] == []
    assert client.get("/api/orders", headers=h_b).json()["orders"] == []

    # TEST 3: Add 4 suppliers to Business A; verify strict isolation from Business B
    sup_ids_a = []
    for i in range(4):
        sr = client.post(
            "/api/suppliers",
            headers=h_a,
            json={
                "name": f"Alpha Supplier {i+1}",
                "gstin": f"27AAACA000{i}A1Z5",
                "material": "Steel Bars",
                "annual_spend_inr": 100000 * (i + 1),
            },
        )
        assert sr.status_code == 200
        assert sr.json()["supplier"]["company_id"] == biz_a
        sup_ids_a.append(sr.json()["supplier"]["id"])

    assert len(client.get("/api/suppliers", headers=h_a).json()["suppliers"]) == 4
    assert len(client.get("/api/suppliers", headers=h_b).json()["suppliers"]) == 0
    # Cross-tenant PUT / DELETE / GET MUST return 403
    assert client.put(f"/api/suppliers/{sup_ids_a[0]}", headers=h_b, json={"name": "Hacked"}).status_code == 403
    assert client.delete(f"/api/suppliers/{sup_ids_a[0]}", headers=h_b).status_code == 403
    assert client.get(f"/api/business/profile?business_id={biz_a}", headers=h_b).status_code == 403

    # Update Supplier on A works
    upd_s = client.put(
        f"/api/suppliers/{sup_ids_a[0]}",
        headers=h_a,
        json={"name": "Alpha Supplier 1 Updated", "material": "Alloy Steel", "annual_spend_inr": 150000},
    )
    assert upd_s.status_code == 200
    assert upd_s.json()["supplier"]["name"] == "Alpha Supplier 1 Updated"

    # TEST 4: Carbon calculation scaling — 1,200 kWh vs 12,000 kWh = EXACTLY 10x
    ra = client.post(
        "/api/business/register",
        headers=h_a,
        json={
            "business_name": "Alpha Engineering",
            "owner_name": "Owner Alpha",
            "email": "alpha@msme.test",
            "industry_type": "General Engineering / Job Shop",
            "city": "Pune",
            "electricity_kwh": 1200,
            "electricity_tariff_inr": 9.2,
            "power_factor": 0.96,
            "production_quantity": 100,
            "production_unit": "units",
        },
    )
    assert ra.status_code == 200
    rb = client.post(
        "/api/business/register",
        headers=h_b,
        json={
            "business_name": "Beta Plastics",
            "owner_name": "Owner Beta",
            "email": "beta@msme.test",
            "industry_type": "Corrugated & Plastic Packaging",
            "city": "Nashik",
            "electricity_kwh": 12000,
            "electricity_tariff_inr": 9.2,
            "power_factor": 0.96,
            "production_quantity": 100,
            "production_unit": "units",
        },
    )
    assert rb.status_code == 200

    # TEST 5: Orders CRUD isolated per company (server-recalculated CO2e & server-generated IDs)
    oa = client.post(
        "/api/orders",
        headers=h_a,
        json={
            "buyer_name": "Buyer One",
            "part_name": "Bracket",
            "quantity": 250,
            "material_factor_id": "ef-steel-virgin",
            "billet_weight_per_part_kg": 1.0,
            "production_share_pct": 100.0,
            "freight_tonne_km": 0,
        },
    )
    assert oa.status_code == 200
    oid_a = oa.json()["order"]["id"]
    assert oa.json()["order"]["company_id"] == biz_a
    assert oa.json()["order"]["calculation_source"] == "server_recalculated"
    # 250*1.0*2.15 = 537.5 material + 1200*0.675 = 810.0 electricity = 1347.5 kg
    assert oa.json()["order"]["total_order_co2e_kg"] == 1347.5
    assert len(client.get("/api/orders", headers=h_a).json()["orders"]) == 1
    assert len(client.get("/api/orders", headers=h_b).json()["orders"]) == 0
    assert client.delete(f"/api/orders/{oid_a}", headers=h_b).status_code == 403

    # TEST 6: Electricity bill Document Intelligence extraction & isolation
    bill_txt = (
        "MSEDCL Electricity Bill\n"
        "Consumer No: CON99887766\n"
        "Meter No: MTR445566\n"
        "Billing Month: 2026-12\n"
        "Units Consumed: 1200 kWh\n"
        "Rate per Unit: Rs. 9.20/kWh\n"
        "Power Factor: 0.97\n"
        "Net Amount: Rs. 11040\n"
    ).encode("utf-8")
    up = client.post(
        "/api/documents/upload",
        headers=h_a,
        data={"category": "electricity_bill", "business_id": biz_a},
        files={"file": ("msedcl_dec2026.txt", io.BytesIO(bill_txt), "text/plain")},
    )
    assert up.status_code == 200
    doc = up.json()["document"]
    assert doc["company_id"] == biz_a
    assert doc["quantity"] == 1200.0
    assert doc["consumer_number"] == "CON99887766"
    assert doc["meter_number"] == "MTR445566"
    assert doc["power_factor"] == 0.97
    assert client.get(f"/api/documents/{doc['id']}", headers=h_b).status_code == 403

    # TEST 7: Platform Admin overview & read-only detail (and 403 for owners)
    assert client.get("/api/admin/overview", headers=h_a).status_code == 403
    assert client.get(f"/api/admin/businesses/{biz_b}", headers=h_a).status_code == 403

    l_adm = client.post(
        "/api/auth/login",
        json={"email": "platform-admin@carbonlens.test", "password": "AdminStrongPassword!2026"},
    )
    assert l_adm.status_code == 200
    h_adm = {"Authorization": f"Bearer {l_adm.json()['token']}"}
    ov = client.get("/api/admin/overview", headers=h_adm)
    assert ov.status_code == 200
    od = ov.json()
    assert od["registered_businesses"] == 2
    assert od["active_businesses"] == 2
    assert od["total_orders"] == 1
    assert od["total_documents"] == 1
    by_id = {b["business_id"]: b for b in od["businesses"]}
    assert by_id[biz_a]["electricity_emissions_kg"] == 810.0
    assert by_id[biz_b]["electricity_emissions_kg"] == 8100.0
    assert by_id[biz_b]["electricity_emissions_kg"] == 10 * by_id[biz_a]["electricity_emissions_kg"]

    det = client.get(f"/api/admin/businesses/{biz_a}", headers=h_adm)
    assert det.status_code == 200
    assert det.json()["read_only"] is True
    assert det.json()["company_id"] == biz_a
    assert len(det.json()["suppliers"]) == 4
    assert len(det.json()["orders"]) == 1
    assert len(det.json()["documents"]) == 1

    # TEST 8: Logout revokes JWT immediately
    assert client.post("/api/auth/logout", headers=h_a).status_code == 200
    assert client.get("/api/auth/me", headers=h_a).status_code == 401
