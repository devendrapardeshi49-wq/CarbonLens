"""Automated Tests for Prompt 3 (Tests 1–12):
Dataset discovery, SHA256 integrity, preprocessing outputs, synthetic dataset,
ML anomaly detection, forecasting, missing purchase data, duplicate fuzzy engine,
explainable Carbon Trust Score, single-source factors, and FastAPI endpoints.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
import pandas as pd
from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT_ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import app.main as main_mod  # noqa: E402
import app.storage as st  # noqa: E402
from auth_helpers import bootstrap_admin_headers  # noqa: E402

client = TestClient(main_mod.app)


@pytest.fixture(scope="module", autouse=True)
def _isolate_storage(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("p3_suite")
    orig_storage = main_mod.storage
    main_mod.storage = st.StorageManager(json_path=tmp / "p3_db.json", mongo_uri="", env="development")
    client.headers.clear()
    client.headers.update(bootstrap_admin_headers(client, main_mod.storage))
    try:
        yield
    finally:
        client.headers.clear()
        main_mod.storage = orig_storage


def test_1_all_datasets_discovered_and_inspected():
    inv_path = PROJECT_ROOT / "datasets" / "reports" / "dataset_inventory.json"
    assert inv_path.exists()
    inv = json.loads(inv_path.read_text(encoding="utf-8"))
    assert inv["total_files"] == 4
    assert all(f["inspection_status"] == "OK" for f in inv["files"])


def test_2_original_datasets_unchanged():
    import hashlib

    inv = json.loads((PROJECT_ROOT / "datasets" / "reports" / "dataset_inventory.json").read_text(encoding="utf-8"))
    for f in inv["files"]:
        p = PROJECT_ROOT / "datasets" / f["file_name"]
        assert p.exists()
        raw = p.read_bytes()
        if "sha256_lf_normalized" in f:
            # Cross-platform integrity check for text/CSV: normalizes CRLF/CR -> LF only.
            # Any actual byte, BOM, header, row, or numeric edit still fails immediately.
            normalized = raw.replace(b"\r\n", b"\n").replace(b"\r", b"\n")
            h = hashlib.sha256(normalized).hexdigest()
            assert h == f["sha256_lf_normalized"], f"Original dataset content altered: {f['file_name']}"
        else:
            h = hashlib.sha256(raw).hexdigest()
            assert h == f["sha256"], f"Original dataset altered: {f['file_name']}"


def test_3_preprocessing_outputs_exist():
    assert (PROJECT_ROOT / "datasets" / "emission_factors" / "cea_v22_extracted.csv").exists()
    assert (PROJECT_ROOT / "datasets" / "emission_factors" / "ipcc_efdb_fuels_extracted.csv").exists()
    assert (PROJECT_ROOT / "datasets" / "ml_training" / "steel_cleaned_15min.csv").exists()
    assert (PROJECT_ROOT / "datasets" / "processed" / "steel_daily_aggregated.csv").exists()
    assert (PROJECT_ROOT / "datasets" / "scope3" / "ghg_protocol_scope3_reference.json").exists()

    cea = pd.read_csv(PROJECT_ROOT / "datasets" / "emission_factors" / "cea_v22_extracted.csv")
    row_2526 = cea[cea["fiscal_year"] == "2025-26"].iloc[0]
    assert abs(float(row_2526["weighted_avg_incl_res_import_with_imports"]) - 0.675099) < 0.001


def test_4_synthetic_msme_dataset_labelled():
    syn = pd.read_csv(PROJECT_ROOT / "datasets" / "synthetic_msme" / "synthetic_indian_msme_8000.csv")
    assert 5000 <= len(syn) <= 10000
    assert (syn["is_synthetic"] == True).all()  # noqa: E712
    assert (syn["data_label"] == "SYNTHETIC_DEMO").all()
    assert syn["synthetic_anomaly_label"].sum() > 100


def test_5_anomaly_detection_api():
    res = client.post(
        "/api/ml/anomaly-detection",
        json={
            "records": [
                {
                    "label": "Nov 26 (Normal)",
                    "electricity_kwh": 26100,
                    "diesel_litres": 870,
                    "production_quantity": 42,
                    "prev_month_electricity_kwh": 25800,
                    "industry_category": "Auto Components & Metal Forging",
                },
                {
                    "label": "Aug 26 (Spike)",
                    "electricity_kwh": 52000,
                    "diesel_litres": 2400,
                    "production_quantity": 28,
                    "prev_month_electricity_kwh": 26000,
                    "industry_category": "Auto Components & Metal Forging",
                },
            ]
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["anomaly_count"] >= 1
    assert body["results"][1]["status"] == "anomalous"
    assert "SYNTHETIC" in body["training_note"]


def test_6_forecast_api_sufficient_and_insufficient():
    short = client.post("/api/ml/forecast", json={"daily_history_kwh": [1000, 1200, 1100]})
    assert short.status_code == 200
    assert short.json()["status"] == "insufficient_history"

    good = client.post(
        "/api/ml/forecast",
        json={"daily_history_kwh": [3200, 3400, 3100, 3500, 3300, 2100, 1900, 3350, 3420]},
    )
    assert good.status_code == 200
    body = good.json()
    assert body["status"] == "ok"
    assert len(body["predictions"]) == 7
    assert body["test_rmse_kwh"] > 0


def test_7_missing_purchase_data_detection():
    res = client.post(
        "/api/ml/data-quality",
        json={
            "records": [
                {"id": "d1", "vendor_name": "", "invoice_number": "", "quantity": None, "unit": "", "category": "purchase_invoice"}
            ]
        },
    )
    assert res.status_code == 200
    assert res.json()["incomplete_records"] == 1
    assert res.json()["high_severity_issues"] >= 4


def test_8_duplicate_detection_fuzzy():
    res = client.post(
        "/api/ml/duplicate-detection",
        json={
            "records": [
                {"id": "1", "vendor_name": "Bharat Specialty Steels Pvt Ltd", "invoice_number": "BSS/26/8841", "amount_inr": 3480000, "reporting_period": "2026-11"},
                {"id": "2", "vendor_name": "Bharat Specialty Steels Limited", "invoice_number": "BSS-26-8841", "amount_inr": 3480000, "reporting_period": "2026-11"},
            ]
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["suspected_duplicate_pairs"] == 1
    assert body["auto_deleted_count"] == 0
    assert body["alerts"][0]["confidence_score"] >= 90


def test_9_explainable_carbon_trust_score():
    res = client.get("/api/carbon/trust-score")
    assert res.status_code == 200
    body = res.json()
    assert 0 <= body["overall_score"] <= 100
    assert len(body["dimensions"]) == 4
    assert "not an independent audit" in body["disclaimer"]


def test_10_and_11_model_performance_and_factors():
    perf = client.get("/api/ml/model-performance")
    assert perf.status_code == 200
    models = perf.json()["models"]
    assert "anomaly_detection" in models
    assert "energy_forecasting" in models

    ef = client.get("/api/emission-factors")
    assert ef.status_code == 200
    cea = [f for f in ef.json()["emission_factors"] if f["factor_id"] == "ef-cea-v22"][0]
    assert cea["emission_factor_value"] == 0.675
    assert cea["verification_status"] == "VERIFIED"
