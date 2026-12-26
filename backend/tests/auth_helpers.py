"""Reusable authenticated test fixtures for CarbonLens backend pytest suites.
- Issues REAL signed HS256 JWT tokens via /api/auth/login or /api/auth/signup.
- Never disables JWT middleware or bypasses RBAC.
"""
from __future__ import annotations

import uuid
from fastapi.testclient import TestClient

import app.auth as auth_mod
from app.storage import StorageManager


def bootstrap_admin_headers(client: TestClient, storage: StorageManager) -> dict[str, str]:
    """Ensure a test-only admin exists in the isolated test storage and return real Bearer JWT headers."""
    admin_email = f"test-admin-{uuid.uuid4().hex[:6]}@carbonlens.test"
    admin_password = f"TestAdmin!{uuid.uuid4().hex[:8]}"
    orig_email, orig_pwd = auth_mod.ADMIN_EMAIL, auth_mod.ADMIN_PASSWORD
    auth_mod.ADMIN_EMAIL = admin_email
    auth_mod.ADMIN_PASSWORD = admin_password
    try:
        auth_mod.ensure_admin_from_env(storage)
    finally:
        auth_mod.ADMIN_EMAIL, auth_mod.ADMIN_PASSWORD = orig_email, orig_pwd

    resp = client.post(
        "/api/auth/login",
        json={"email": admin_email, "password": admin_password},
    )
    assert resp.status_code == 200, f"Test admin login failed: {resp.status_code} {resp.text}"
    token = resp.json()["token"]
    assert token.count(".") == 2, "Expected signed HS256 JWT token"
    return {"Authorization": f"Bearer {token}"}


def signup_owner_headers(
    client: TestClient,
    email: str,
    password: str = "OwnerTestPass!1",
    name: str = "Test Owner",
) -> tuple[dict[str, str], dict]:
    """Create a real owner account via /api/auth/signup and return (Bearer headers, business)."""
    resp = client.post(
        "/api/auth/signup",
        json={
            "name": name,
            "email": email,
            "password": password,
            "confirm_password": password,
        },
    )
    assert resp.status_code == 200, f"Test owner signup failed: {resp.status_code} {resp.text}"
    body = resp.json()
    return {"Authorization": f"Bearer {body['token']}"}, body["business"]
