"""Automated security tests for POST /api/orders:
- Prevents cross-tenant order hijacking/overwriting via client-supplied IDs
- Enforces server-generated unique order IDs & certificate numbers
- Enforces atomic insert-only persistence (storage.insert_unique)
- Independently recalculates all 6 CO2e fields from authoritative emission factors
- Rejects invalid or non-mass material_factor_id values with 422
- Preserves 401 (unauthenticated) and 403 (cross-business) enforcement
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
def _isolated_env(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("orders_sec")
    orig_st = main_mod.storage
    main_mod.storage = st.StorageManager(json_path=tmp / "db.json", mongo_uri="", env="development")
    try:
        yield
    finally:
        main_mod.storage = orig_st


def _setup_business(email: str, name: str, kwh: float, diesel: float, lpg: float, png: float = 0, petrol: float = 0):
    headers, biz = signup_owner_headers(client, email=email, password="StrongPassword!1", name=name)
    bid = biz["business_id"]
    reg = client.post(
        "/api/business/register",
        headers=headers,
        json={
            "business_id": bid,
            "business_name": f"{name} Works",
            "owner_name": name,
            "email": email,
            "industry_type": "General Engineering / Job Shop",
            "city": "Pune",
            "electricity_kwh": kwh,
            "electricity_tariff_inr": 9.2,
            "power_factor": 0.96,
            "diesel_litres": diesel,
            "lpg_kg": lpg,
            "png_scm": png,
            "petrol_litres": petrol,
            "production_quantity": 1000,
            "production_unit": "units",
        },
    )
    assert reg.status_code == 200
    return headers, bid, reg.json()["business"]


def test_1_unauthenticated_orders_return_401():
    assert client.get("/api/orders").status_code == 401
    assert client.post("/api/orders", json={"buyer_name": "X", "part_name": "P", "quantity": 1, "material_factor_id": "ef-steel-virgin"}).status_code == 401
    assert client.delete("/api/orders/ord-nonexistent").status_code == 401


def test_2_server_recalculates_co2e_and_ignores_tampered_values():
    h_a, bid_a, _ = _setup_business("ordsec-a@msme.test", "Alpha Forge", kwh=12000, diesel=450, lpg=120)

    # Expected using authoritative backend factors (10% production share):
    # material:    500 * 2.0 * 2.15  = 2150.0
    # electricity: 12000 * 0.10 * 0.675 = 810.0
    # fuel:        (450 * 2.68 + 120 * 2.95) * 0.10 = (1206 + 354) * 0.10 = 156.0
    # freight:     1000 * 0.115 = 115.0
    # total:       3231.0  |  per_part: 3231.0 / 500 = 6.462
    for fake_val in (0.0, 999999.0):
        resp = client.post(
            "/api/orders",
            headers=h_a,
            json={
                "id": "client-forged-id-123",
                "certificate_no": "FAKE-CERT-0001",
                "buyer_name": "Buyer One",
                "part_name": "Gear Shaft",
                "quantity": 500,
                "material_factor_id": "ef-steel-virgin",
                "billet_weight_per_part_kg": 2.0,
                "material_weight_per_part_kg": 1.8,
                "freight_tonne_km": 1000,
                "production_share_pct": 10.0,
                "material_co2e_kg": fake_val,
                "electricity_co2e_kg": fake_val,
                "fuel_co2e_kg": fake_val,
                "freight_co2e_kg": fake_val,
                "total_order_co2e_kg": fake_val,
                "per_part_co2e_kg": fake_val,
            },
        )
        assert resp.status_code == 200
        ord_rec = resp.json()["order"]
        assert ord_rec["id"] != "client-forged-id-123"
        assert ord_rec["id"].startswith("ord-")
        assert ord_rec["certificate_no"] != "FAKE-CERT-0001"
        assert ord_rec["certificate_no"].startswith("CL-ORD-")
        assert ord_rec["business_id"] == bid_a
        assert ord_rec["company_id"] == bid_a
        assert ord_rec["owner_user_id"]
        assert ord_rec["calculation_source"] == "server_recalculated"
        assert ord_rec["material_co2e_kg"] == 2150.0
        assert ord_rec["electricity_co2e_kg"] == 810.0
        assert ord_rec["fuel_co2e_kg"] == 156.0
        assert ord_rec["freight_co2e_kg"] == 115.0
        assert ord_rec["total_order_co2e_kg"] == 3231.0
        assert ord_rec["per_part_co2e_kg"] == 6.462
        assert ord_rec["emission_factors_used"]["material"]["id"] == "ef-steel-virgin"
        assert ord_rec["emission_factors_used"]["electricity"]["id"] == "ef-cea-v22"

    # Both requests created DISTINCT server-generated IDs & cert numbers (never overwritten)
    orders_a = client.get("/api/orders", headers=h_a).json()["orders"]
    assert len(orders_a) == 2
    assert len({o["id"] for o in orders_a}) == 2
    assert len({o["certificate_no"] for o in orders_a}) == 2


def test_3_cross_tenant_overwrite_and_access_blocked():
    h_a, bid_a, _ = _setup_business("ordsec-iso-a@msme.test", "Tenant A", kwh=1000, diesel=0, lpg=0)
    h_b, bid_b, _ = _setup_business("ordsec-iso-b@msme.test", "Tenant B", kwh=2000, diesel=0, lpg=0)

    r_a = client.post(
        "/api/orders",
        headers=h_a,
        json={
            "buyer_name": "Original Buyer",
            "part_name": "Original Part",
            "quantity": 100,
            "material_factor_id": "ef-steel-virgin",
            "billet_weight_per_part_kg": 1.0,
            "production_share_pct": 10.0,
        },
    )
    assert r_a.status_code == 200
    orig = r_a.json()["order"]

    # Business B tries to hijack Business A's order by sending Business A's order ID & cert no
    r_hijack = client.post(
        "/api/orders",
        headers=h_b,
        json={
            "id": orig["id"],
            "certificate_no": orig["certificate_no"],
            "buyer_name": "Hijacker Buyer",
            "part_name": "Hijacked Part",
            "quantity": 1,
            "material_factor_id": "ef-steel-virgin",
            "billet_weight_per_part_kg": 0.1,
            "production_share_pct": 1.0,
        },
    )
    assert r_hijack.status_code == 200
    b_ord = r_hijack.json()["order"]
    assert b_ord["id"] != orig["id"]
    assert b_ord["business_id"] == bid_b

    # Verify Business A's original order is 100% untouched
    stored_a = main_mod.storage.get_by_id("orders", orig["id"])
    assert stored_a is not None
    assert stored_a["business_id"] == bid_a
    assert stored_a["buyer_name"] == "Original Buyer"
    assert stored_a["part_name"] == "Original Part"

    # Cross-business GET, POST with victim business_id, and DELETE MUST return 403
    assert client.get(f"/api/orders?business_id={bid_a}", headers=h_b).status_code == 403
    assert client.post(
        "/api/orders",
        headers=h_b,
        json={
            "business_id": bid_a,
            "buyer_name": "X",
            "part_name": "Y",
            "quantity": 1,
            "material_factor_id": "ef-steel-virgin",
        },
    ).status_code == 403
    assert client.delete(f"/api/orders/{orig['id']}", headers=h_b).status_code == 403


def test_4_invalid_material_factor_rejected_and_insert_unique_enforced():
    h_a, _bid_a, _ = _setup_business("ordsec-fac@msme.test", "Factor Co", kwh=500, diesel=0, lpg=0)

    # Unknown factor ID -> 422
    bad1 = client.post(
        "/api/orders",
        headers=h_a,
        json={"buyer_name": "B", "part_name": "P", "quantity": 10, "material_factor_id": "ef-does-not-exist"},
    )
    assert bad1.status_code == 422

    # Empty factor ID -> 422
    bad2 = client.post(
        "/api/orders",
        headers=h_a,
        json={"buyer_name": "B", "part_name": "P", "quantity": 10, "material_factor_id": ""},
    )
    assert bad2.status_code == 422

    # Wrong scope / unit factor (electricity kWh passed as material factor) -> 422
    bad3 = client.post(
        "/api/orders",
        headers=h_a,
        json={"buyer_name": "B", "part_name": "P", "quantity": 10, "material_factor_id": "ef-cea-v22"},
    )
    assert bad3.status_code == 422

    # Spend proxy (INR unit, not kg mass) -> 422
    bad4 = client.post(
        "/api/orders",
        headers=h_a,
        json={"buyer_name": "B", "part_name": "P", "quantity": 10, "material_factor_id": "ef-spend-metals"},
    )
    assert bad4.status_code == 422

    # Direct storage.insert_unique refuses duplicate ID overwrite
    main_mod.storage.insert_unique("orders", "ord-fixed-dup", {"id": "ord-fixed-dup", "business_id": "b1", "buyer_name": "First"})
    with pytest.raises(ValueError):
        main_mod.storage.insert_unique("orders", "ord-fixed-dup", {"id": "ord-fixed-dup", "business_id": "b2", "buyer_name": "Second"})
    assert main_mod.storage.get_by_id("orders", "ord-fixed-dup")["buyer_name"] == "First"
