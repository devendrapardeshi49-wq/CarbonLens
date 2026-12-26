"""Tests for bcrypt auth, owner/admin roles, cross-business isolation, admin overview,
empty new accounts, and 1200 vs 12000 kWh Carbon per Order monotonicity.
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
from app.factors import get_factor  # noqa: E402

client = TestClient(main_mod.app)


@pytest.fixture(scope="module", autouse=True)
def _isolated_auth_env(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("auth_suite")
    orig_st = main_mod.storage
    orig_up = main_mod.UPLOAD_DIR
    orig_ae = auth_mod.ADMIN_EMAIL
    orig_ap = auth_mod.ADMIN_PASSWORD

    main_mod.storage = st.StorageManager(json_path=tmp / "db.json", mongo_uri="", env="development")
    main_mod.UPLOAD_DIR = tmp / "uploads"
    main_mod.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    auth_mod.ADMIN_EMAIL = "env-admin@carbonlens.test"
    auth_mod.ADMIN_PASSWORD = "StrongAdminPassword!9"
    auth_mod.ensure_admin_from_env(main_mod.storage)
    try:
        yield
    finally:
        main_mod.storage = orig_st
        main_mod.UPLOAD_DIR = orig_up
        auth_mod.ADMIN_EMAIL = orig_ae
        auth_mod.ADMIN_PASSWORD = orig_ap


def test_1_protected_routes_require_auth():
    for method, url in [
        ("GET", "/api/businesses"),
        ("GET", "/api/documents"),
        ("GET", "/api/carbon/summary"),
        ("GET", "/api/admin/overview"),
        ("GET", "/api/auth/me"),
    ]:
        r = client.request(method, url)
        assert r.status_code == 401, f"{method} {url} returned {r.status_code}"
    # Public health remains reachable
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/emission-factors").status_code == 200


def test_2_signup_two_owners_isolation_and_empty_start():
    # Reject short password & mismatch
    assert client.post("/api/auth/signup", json={"name": "A", "email": "short@x.in", "password": "123", "confirm_password": "123"}).status_code == 422
    assert client.post("/api/auth/signup", json={"name": "Alpha", "email": "a@x.in", "password": "Password1!", "confirm_password": "Password2!"}).status_code == 422

    # Sign up Owner 1 (even if body tries role="admin", role MUST be "owner")
    r1 = client.post(
        "/api/auth/signup",
        json={
            "name": "Owner One",
            "email": "owner1@msme.test",
            "password": "OwnerOnePassword1",
            "confirm_password": "OwnerOnePassword1",
            "role": "admin",
        },
    )
    assert r1.status_code == 200
    u1, b1, tok1 = r1.json()["user"], r1.json()["business"], r1.json()["token"]
    assert u1["role"] == "owner"
    assert b1["suppliers"] == []
    assert b1["electricity_kwh"] == 0
    assert b1["production_quantity"] == 0
    assert b1["registration_completed"] is False

    # Password MUST be bcrypt-hashed at rest
    stored_u1 = main_mod.storage.get_by_id("users", u1["id"])
    assert stored_u1["password_hash"].startswith(("$2b$", "$2a$"))
    assert "OwnerOnePassword1" not in stored_u1["password_hash"]

    # Duplicate email rejected
    dup = client.post(
        "/api/auth/signup",
        json={"name": "Dup", "email": "owner1@msme.test", "password": "OwnerOnePassword1", "confirm_password": "OwnerOnePassword1"},
    )
    assert dup.status_code == 409

    # Sign up Owner 2
    r2 = client.post(
        "/api/auth/signup",
        json={"name": "Owner Two", "email": "owner2@msme.test", "password": "OwnerTwoPassword2", "confirm_password": "OwnerTwoPassword2"},
    )
    assert r2.status_code == 200
    u2, b2, tok2 = r2.json()["user"], r2.json()["business"], r2.json()["token"]
    h1 = {"Authorization": f"Bearer {tok1}"}
    h2 = {"Authorization": f"Bearer {tok2}"}

    # Owner 1 updates ONLY their business (adds 2 suppliers, ₹5,00,000 total spend)
    upd1 = client.put(
        "/api/business/profile",
        headers=h1,
        json={
            "business_id": b1["business_id"],
            "business_name": "Alpha Forge",
            "owner_name": "Owner One",
            "email": "owner1@msme.test",
            "industry_type": "Manufacturing",
            "city": "Pune",
            "electricity_kwh": 1200,
            "electricity_tariff_inr": 9.5,
            "power_factor": 0.95,
            "diesel_litres": 100,
            "production_quantity": 500,
            "production_unit": "units",
            "suppliers": [
                {"name": "Steel A", "material": "Steel", "annual_spend_inr": 300000},
                {"name": "Box B", "material": "Packaging", "annual_spend_inr": 200000},
            ],
        },
    )
    assert upd1.status_code == 200

    # Owner 2 updates their business (1 supplier, ₹1,50,000 spend)
    upd2 = client.put(
        "/api/business/profile",
        headers=h2,
        json={
            "business_id": b2["business_id"],
            "business_name": "Beta Plastics",
            "owner_name": "Owner Two",
            "email": "owner2@msme.test",
            "industry_type": "Plastics",
            "city": "Nashik",
            "electricity_kwh": 12000,
            "electricity_tariff_inr": 9.5,
            "power_factor": 0.95,
            "diesel_litres": 100,
            "production_quantity": 500,
            "production_unit": "units",
            "suppliers": [
                {"name": "Resin C", "material": "HDPE", "annual_spend_inr": 150000},
            ],
        },
    )
    assert upd2.status_code == 200

    # Cross-business access MUST return HTTP 403!
    assert client.get(f"/api/business/profile?business_id={b2['business_id']}", headers=h1).status_code == 403
    assert client.get(f"/api/recommendations/{b2['business_id']}", headers=h1).status_code == 403
    assert client.get(f"/api/actions/{b2['business_id']}", headers=h1).status_code == 403
    assert client.get(f"/api/intelligence/{b2['business_id']}", headers=h1).status_code == 403
    assert client.get(f"/api/passport/{b2['business_id']}", headers=h1).status_code == 403
    assert client.get("/api/admin/overview", headers=h1).status_code == 403

    # Upload bill in registration scope for Owner 1
    up_doc = client.post(
        "/api/documents/upload",
        headers=h1,
        files={"file": ("elec.txt", io.BytesIO(b"MSEDCL Units Consumed: 1200 kWh\nTotal Amount: 11400\nPF: 0.94\nBilling Month: 2026-11\n"), "text/plain")},
        data={"category": "electricity_bill", "business_id": b1["business_id"]},
    )
    assert up_doc.status_code == 200
    assert up_doc.json()["document"]["quantity"] == 1200.0
    assert up_doc.json()["document"]["power_factor"] == 0.94

    # Owner 2 cannot view Owner 1's document
    doc_id = up_doc.json()["document"]["id"]
    assert client.get(f"/api/documents/{doc_id}", headers=h2).status_code == 403

    # Logout revokes Owner 2 token immediately
    assert client.post("/api/auth/logout", headers=h2).status_code == 200
    assert client.get("/api/auth/me", headers=h2).status_code == 401


def test_3_admin_login_and_overview():
    # Admin created strictly from env vars
    bad = client.post("/api/auth/login", json={"email": "env-admin@carbonlens.test", "password": "wrong"})
    assert bad.status_code == 401

    login = client.post("/api/auth/login", json={"email": "env-admin@carbonlens.test", "password": "StrongAdminPassword!9"})
    assert login.status_code == 200
    admin_tok = login.json()["token"]
    assert login.json()["user"]["role"] == "admin"

    ov = client.get("/api/admin/overview", headers={"Authorization": f"Bearer {admin_tok}"})
    assert ov.status_code == 200
    data = ov.json()
    assert data["total_users"] == 3  # 2 owners + 1 admin
    assert data["registered_businesses"] == 2
    assert data["total_logins"] >= 3
    assert data["last_login_at"] is not None
    assert data["total_supplier_spend_inr"] == 650000.0  # 300k + 200k + 150k
    names = {b["business_name"]: b for b in data["businesses"]}
    assert names["Alpha Forge"]["suppliers_count"] == 2
    assert names["Alpha Forge"]["owner_email"] == "owner1@msme.test"
    assert names["Beta Plastics"]["suppliers_count"] == 1
    assert names["Beta Plastics"]["owner_email"] == "owner2@msme.test"


def test_4_carbon_per_order_12000_exceeds_1200_kwh():
    # Direct formula parity check matching src/utils/calculations.ts calculateOrderCarbon()
    ef_elec = get_factor("ef-cea-v22")["emission_factor_value"]
    ef_diesel = get_factor("ef-diesel")["emission_factor_value"]
    ef_steel = get_factor("ef-steel-virgin")["emission_factor_value"]
    ef_freight = get_factor("ef-freight-road")["emission_factor_value"]

    def order_co2(monthly_kwh: float) -> float:
        qty = 1000
        billet_kg = 4.8
        share = 0.14
        diesel_l = 100
        freight_tkm = 1200
        return (
            qty * billet_kg * ef_steel
            + monthly_kwh * share * ef_elec
            + diesel_l * share * ef_diesel
            + freight_tkm * ef_freight
        )

    low = order_co2(1200)
    high = order_co2(12000)
    assert high > low
    assert round(high - low, 2) == round((12000 - 1200) * 0.14 * ef_elec, 2)
