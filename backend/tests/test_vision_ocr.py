"""Unit tests for server-side Vision/OCR electricity bill extraction adapter.
Uses monkeypatch to avoid calling live external APIs or requiring real API keys.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from unittest.mock import MagicMock

PROJECT_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT_ROOT / "backend"))
import app.ocr_service as ocr_mod  # noqa: E402


def test_ocr_status_never_exposes_api_key(monkeypatch):
    monkeypatch.setattr(ocr_mod, "GEMINI_API_KEY", "test-secret-never-leak")
    monkeypatch.setattr(ocr_mod, "OPENAI_API_KEY", "")
    st = ocr_mod.get_ocr_status()
    assert st["vision_api_configured"] is True
    assert st["vision_provider"] == "gemini"
    assert "test-secret-never-leak" not in json.dumps(st)


def test_vision_gemini_extracts_units_amount_billing_month(monkeypatch):
    monkeypatch.setattr(ocr_mod, "GEMINI_API_KEY", "mock-key")
    monkeypatch.setattr(ocr_mod, "OPENAI_API_KEY", "")

    mock_resp = MagicMock()
    mock_resp.read.return_value = json.dumps({
        "candidates": [
            {
                "content": {
                    "parts": [
                        {
                            "text": json.dumps({
                                "units_kwh": 28450,
                                "amount_inr": 261740,
                                "billing_month": "2026-12",
                                "utility_name": "MSEDCL",
                                "bill_number": "MH-EL-2026-99123",
                                "confidence": 94,
                            })
                        }
                    ]
                }
            }
        ]
    }).encode("utf-8")
    mock_resp.__enter__.return_value = mock_resp
    monkeypatch.setattr(ocr_mod.urllib.request, "urlopen", lambda *a, **kw: mock_resp)

    res = ocr_mod.extract_from_bytes(b"%PDF-1.4 fake", "MSEDCL_Dec2026.pdf", "electricity_bill")
    assert res["extraction_method"] == "vision_api_gemini"
    assert res["quantity"] == 28450.0
    assert res["unit"] == "kWh"
    assert res["amount_inr"] == 261740.0
    assert res["reporting_period"] == "2026-12"
    assert res["vendor_name"] == "MSEDCL"
    assert res["missing_fields"] == []


def test_vision_failure_falls_back_gracefully_without_leaking_key(monkeypatch):
    monkeypatch.setattr(ocr_mod, "GEMINI_API_KEY", "top-secret-key-xyz")
    monkeypatch.setattr(ocr_mod, "OPENAI_API_KEY", "")

    def _boom(*_a, **_kw):
        raise RuntimeError("network error containing top-secret-key-xyz")

    monkeypatch.setattr(ocr_mod.urllib.request, "urlopen", _boom)

    res = ocr_mod.extract_from_bytes(b"not-a-valid-pdf", "bad.pdf", "electricity_bill")
    assert "top-secret-key-xyz" not in json.dumps(res)
    assert res["quantity"] is None
    assert res["extraction_warning"]
