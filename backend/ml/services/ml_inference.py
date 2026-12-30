"""Reusable Model-Loading & Inference Service for CarbonLens ML Models (Prompt 3, Section 8)."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Optional

import joblib
import numpy as np
import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[3]
ANOM_V2_PATH = PROJECT_ROOT / "backend" / "ml" / "models" / "anomaly_detection" / "anomaly_model_v2.joblib"
ANOM_PATH = PROJECT_ROOT / "backend" / "ml" / "models" / "anomaly_detection" / "anomaly_model_v1.joblib"
FCST_V2_PATH = PROJECT_ROOT / "backend" / "ml" / "models" / "energy_forecasting" / "forecast_model_v2.joblib"
FCST_PATH = PROJECT_ROOT / "backend" / "ml" / "models" / "energy_forecasting" / "forecast_model_v1.joblib"
REGISTRY_PATH = PROJECT_ROOT / "backend" / "ml" / "models" / "model_metadata" / "registry.json"

_anom_cache = None
_fcst_cache = None


def _load_anom():
    global _anom_cache
    if _anom_cache is None:
        if ANOM_V2_PATH.exists():
            _anom_cache = joblib.load(ANOM_V2_PATH)
        elif ANOM_PATH.exists():
            _anom_cache = joblib.load(ANOM_PATH)
    return _anom_cache


def _load_fcst():
    global _fcst_cache
    if _fcst_cache is None:
        if FCST_V2_PATH.exists():
            _fcst_cache = joblib.load(FCST_V2_PATH)
        elif FCST_PATH.exists():
            _fcst_cache = joblib.load(FCST_PATH)
    return _fcst_cache


def get_model_registry() -> dict:
    if REGISTRY_PATH.exists():
        return json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
    return {"error": "Model registry not found. Run backend/ml/training/train_models.py."}


def predict_anomaly(records: list[dict]) -> dict:
    bundle = _load_anom()
    if bundle is None:
        raise FileNotFoundError("Anomaly model not trained yet.")

    model = bundle["model"]
    scaler = bundle["scaler"]
    ind_medians = bundle["industry_medians_kwh_per_t"]
    default_med = bundle["default_median_kwh_per_t"]
    feature_cols = bundle["feature_cols"]

    rows = []
    meta = []
    for r in records:
        elec = float(r.get("electricity_kwh") or 0)
        diesel = float(r.get("diesel_litres") or 0)
        prod = max(0.5, float(r.get("production_quantity") or 1))
        prev_elec = max(1.0, float(r.get("prev_month_electricity_kwh") or elec or 1))
        ind = str(r.get("industry_category") or "")
        med = float(ind_medians.get(ind, default_med))

        kwh_per_t = elec / prod
        diesel_per_t = diesel / prod
        ratio_prev = elec / prev_elec
        int_ratio = kwh_per_t / max(1.0, med)

        rows.append([kwh_per_t, diesel_per_t, ratio_prev, int_ratio])
        meta.append({
            "label": r.get("label") or r.get("month") or "record",
            "electricity_kwh": elec,
            "diesel_litres": diesel,
            "production_quantity": prod,
            "kwh_per_tonne": round(kwh_per_t, 1),
            "ratio_vs_prev": round(ratio_prev, 2),
            "intensity_ratio": round(int_ratio, 2),
        })

    X_df = pd.DataFrame(rows, columns=feature_cols)
    X_s = scaler.transform(X_df)
    preds = model.predict(X_s)
    # decision_function: negative = more anomalous; convert to 0..100 risk score
    raw_scores = model.decision_function(X_s)

    results = []
    for m, p, s in zip(meta, preds, raw_scores):
        is_anom = bool(p == -1)
        anomaly_score = round(float(np.clip((0.15 - s) * 200, 0, 100)), 1)
        reasons = []
        if m["ratio_vs_prev"] >= 1.25:
            reasons.append(f"Electricity rose {round((m['ratio_vs_prev'] - 1) * 100)}% vs previous period")
        if m["intensity_ratio"] >= 1.35:
            reasons.append(f"Energy intensity ({m['kwh_per_tonne']} kWh/t) is {m['intensity_ratio']}× industry median")
        if m["diesel_litres"] / m["production_quantity"] >= 45:
            reasons.append("Elevated diesel usage per tonne of production")
        if not reasons:
            reasons.append(
                "Unusual multi-feature combination detected relative to training distribution"
                if is_anom
                else "Within expected operating band relative to production & history"
            )

        results.append({
            "label": m["label"],
            "status": "anomalous" if is_anom else "normal",
            "anomaly_score": anomaly_score,
            "kwh_per_tonne": m["kwh_per_tonne"],
            "explanation": "; ".join(reasons) + ".",
            "recommended_action": (
                "Perform manual engineering review (do NOT assume inefficiency without checking production/outage logs)."
                if is_anom
                else "No immediate anomaly action required."
            ),
        })

    return {
        "model_algorithm": bundle["algorithm"],
        "model_version": bundle["version"],
        "is_ml_prediction": True,
        "training_note": "Trained on SYNTHETIC Indian MSME activity records; review flagged periods manually.",
        "total_checked": len(results),
        "anomaly_count": sum(1 for r in results if r["status"] == "anomalous"),
        "results": results,
    }


def predict_forecast(daily_history_kwh: list[float], start_month: int = 12, start_day_of_week: int = 4) -> dict:
    bundle = _load_fcst()
    if bundle is None:
        raise FileNotFoundError("Forecast model not trained yet.")

    if len(daily_history_kwh) < 7:
        return {
            "status": "insufficient_history",
            "message": "At least 7 prior observations are required for lag-based forecasting. Do not rely on forecasts with sparse data.",
            "forecast_kwh": None,
            "predictions": [],
            "model_algorithm": bundle["algorithm"],
            "limitations": "Insufficient historical records (< 7 points).",
        }

    model = bundle["model"]
    feature_cols = bundle["feature_cols"]
    series = [float(x) for x in daily_history_kwh]

    predictions = []
    for step in range(1, 8):
        dow = (start_day_of_week + step) % 7
        prev_dow = (start_day_of_week + step - 1) % 7
        is_wknd = 1 if dow >= 5 else 0
        prev_is_wknd = 1 if prev_dow >= 5 else 0
        lag_1 = series[-1]
        lag_7 = series[-7]
        roll_mean = float(np.mean(series[-7:]))
        roll_std = float(np.std(series[-7:]))

        row_map = {
            "lag_1d_kwh": lag_1,
            "lag_7d_kwh": lag_7,
            "rolling_7d_mean_kwh": roll_mean,
            "rolling_7d_std_kwh": roll_std,
            "is_weekend": is_wknd,
            "prev_is_weekend": prev_is_wknd,
            "day_of_week": dow,
            "month": start_month,
        }
        X_row = pd.DataFrame([[row_map[c] for c in feature_cols]], columns=feature_cols)
        pred_kwh = max(0.0, float(model.predict(X_row)[0]))
        series.append(pred_kwh)
        predictions.append({
            "step_day": step,
            "predicted_kwh": round(pred_kwh, 2),
            "is_weekend": bool(is_wknd),
        })

    return {
        "status": "ok",
        "model_algorithm": bundle["algorithm"],
        "model_version": bundle["version"],
        "is_ml_prediction": True,
        "test_mae_kwh": bundle["test_mae_kwh"],
        "test_rmse_kwh": bundle["test_rmse_kwh"],
        "test_r2": bundle["test_r2"],
        "input_features": feature_cols,
        "predictions": predictions,
        "limitations": (
            "Trained on REAL 2018 UCI Steel daily plant load (NOT Indian MSME seasonal tariffs). "
            "Treat as an indicative ML forecast, never as metered utility data for Scope 2 reporting."
        ),
    }


def predict_monthly_forecast(monthly_history_kwh: list[float], forecast_months: int = 3) -> dict:
    """Fits a transparent Linear Regression trend model directly on the business's
    monthly kWh history when sufficient points (>= 6 months) are provided.
    Evaluates holdout error honestly using last 2 months when >= 8 months exist.
    """
    from sklearn.linear_model import LinearRegression
    from sklearn.metrics import mean_absolute_error, mean_squared_error

    n = len(monthly_history_kwh)
    if n < 6:
        return {
            "status": "insufficient_history",
            "message": f"Only {n} monthly points provided. At least 6 months are required for a monthly trend forecast.",
            "predictions": [],
            "model_algorithm": "LinearRegression (monthly trend)",
        }

    y = np.array([float(v) for v in monthly_history_kwh], dtype=float)
    X = np.arange(n).reshape(-1, 1)

    # Honest chronological holdout evaluation on last 2 months when n >= 8
    holdout_mae = None
    holdout_rmse = None
    if n >= 8:
        split = n - 2
        eval_mdl = LinearRegression().fit(X[:split], y[:split])
        eval_pred = eval_mdl.predict(X[split:])
        holdout_mae = round(float(mean_absolute_error(y[split:], eval_pred)), 2)
        holdout_rmse = round(float(np.sqrt(mean_squared_error(y[split:], eval_pred))), 2)

    final_mdl = LinearRegression().fit(X, y)
    future_X = np.arange(n, n + forecast_months).reshape(-1, 1)
    future_preds = final_mdl.predict(future_X)

    # Also compute in-sample R² for transparency
    in_sample_pred = final_mdl.predict(X)
    ss_res = float(np.sum((y - in_sample_pred) ** 2))
    ss_tot = float(np.sum((y - np.mean(y)) ** 2))
    r2_trend = round(1.0 - ss_res / ss_tot, 4) if ss_tot > 0 else 0.0

    predictions = [
        {
            "month_ahead": i + 1,
            "predicted_kwh": round(max(0.0, float(val)), 2),
        }
        for i, val in enumerate(future_preds)
    ]

    return {
        "status": "ok",
        "model_algorithm": "LinearRegression (per-business monthly trend)",
        "model_version": "1.0.0",
        "is_ml_prediction": True,
        "history_months_used": n,
        "forecast_months": forecast_months,
        "monthly_slope_kwh": round(float(final_mdl.coef_[0]), 2),
        "in_sample_r2": r2_trend,
        "holdout_last_2_months_mae_kwh": holdout_mae,
        "holdout_last_2_months_rmse_kwh": holdout_rmse,
        "input_features": ["month_index (0..N-1)"],
        "predictions": predictions,
        "limitations": (
            "Simple linear trend fit on short monthly series (does not model Indian summer/monsoon seasonality, "
            "production order swings, or tariff changes). Never substitute forecasts for metered utility bills."
        ),
    }
