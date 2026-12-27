"""CarbonLens Prompt 3 — Model Training & Evaluation Pipeline.
Trains, compares, evaluates honestly (zero fabricated metrics), and saves versioned
model artifacts + metadata under `backend/ml/models/`.

Models:
  1. Energy Consumption Anomaly Detection (IsolationForest vs LocalOutlierFactor)
     - Evaluated on SYNTHETIC Indian MSME labelled test split (Precision, Recall, F1, CM)
     - Also fitted/scored on real UCI Steel daily series (unsupervised; limitations documented)
  2. Energy Consumption Forecasting (LinearRegression vs RandomForest vs GradientBoosting)
     - Trained on REAL UCI Steel daily series with strict chronological 80/20 split (no leakage)
     - Evaluated with MAE, RMSE, R2
"""
from __future__ import annotations

import json
import platform
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import scipy
import sklearn
from sklearn.ensemble import GradientBoostingRegressor, IsolationForest, RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.metrics import (
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    precision_score,
    r2_score,
    recall_score,
)
from sklearn.neighbors import LocalOutlierFactor
from sklearn.preprocessing import StandardScaler

PROJECT_ROOT = Path(__file__).resolve().parents[3]
SYN_CSV = PROJECT_ROOT / "datasets" / "synthetic_msme" / "synthetic_indian_msme_8000.csv"
STEEL_DAILY_CSV = PROJECT_ROOT / "datasets" / "processed" / "steel_daily_aggregated.csv"

MODELS_DIR = PROJECT_ROOT / "backend" / "ml" / "models"
ANOM_DIR = MODELS_DIR / "anomaly_detection"
FCST_DIR = MODELS_DIR / "energy_forecasting"
DUP_DIR = MODELS_DIR / "duplicate_detection"
META_DIR = MODELS_DIR / "model_metadata"
EVAL_DIR = PROJECT_ROOT / "backend" / "ml" / "evaluation"


def train_anomaly_models() -> dict:
    df = pd.read_csv(SYN_CSV)
    # Engineer energy-intensity & deviation features (business-relative, avoids penalizing big plants!)
    df["kwh_per_tonne"] = df["electricity_kwh"] / np.clip(df["production_quantity"], 0.5, None)
    df["diesel_per_tonne"] = df["diesel_litres"] / np.clip(df["production_quantity"], 0.5, None)
    df["elec_ratio_vs_prev"] = df["electricity_kwh"] / np.clip(df["prev_month_electricity_kwh"], 1.0, None)

    ind_stats = df.groupby("industry_category")["kwh_per_tonne"].median().to_dict()
    df["ind_median_kwh_per_t"] = df["industry_category"].map(ind_stats)
    df["kwh_intensity_ratio"] = df["kwh_per_tonne"] / np.clip(df["ind_median_kwh_per_t"], 1.0, None)

    feature_cols = [
        "kwh_per_tonne",
        "diesel_per_tonne",
        "elec_ratio_vs_prev",
        "kwh_intensity_ratio",
    ]
    y = df["synthetic_anomaly_label"].astype(int).values
    X = df[feature_cols].replace([np.inf, -np.inf], np.nan).fillna(0.0)

    # Split by business_id (prevents leakage across months of the same business!)
    biz_ids = sorted(df["business_id"].unique())
    split_idx = int(len(biz_ids) * 0.75)
    train_biz = set(biz_ids[:split_idx])
    train_mask = df["business_id"].isin(train_biz)

    X_train, y_train = X[train_mask], y[train_mask]
    X_test, y_test = X[~train_mask], y[~train_mask]

    scaler = StandardScaler()
    X_train_s = scaler.fit_transform(X_train)
    X_test_s = scaler.transform(X_test)

    contamination = float(np.clip(y_train.mean(), 0.02, 0.15))

    # Candidate A: Isolation Forest (unsupervised fit on train features)
    iso = IsolationForest(
        n_estimators=200,
        contamination=contamination,
        random_state=42,
    )
    iso.fit(X_train_s)
    iso_pred = (iso.predict(X_test_s) == -1).astype(int)

    # Candidate B: Local Outlier Factor (novelty=True for unseen test businesses)
    lof = LocalOutlierFactor(
        n_neighbors=25,
        contamination=contamination,
        novelty=True,
    )
    lof.fit(X_train_s)
    lof_pred = (lof.predict(X_test_s) == -1).astype(int)

    def eval_bin(y_true, y_pred):
        cm = confusion_matrix(y_true, y_pred).tolist()
        return {
            "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
            "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
            "f1_score": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
            "confusion_matrix": cm,  # [[TN, FP], [FN, TP]]
        }

    iso_metrics = eval_bin(y_test, iso_pred)
    lof_metrics = eval_bin(y_test, lof_pred)

    best_name = "IsolationForest" if iso_metrics["f1_score"] >= lof_metrics["f1_score"] else "LocalOutlierFactor"
    best_model = iso if best_name == "IsolationForest" else lof
    best_metrics = iso_metrics if best_name == "IsolationForest" else lof_metrics

    ANOM_DIR.mkdir(parents=True, exist_ok=True)
    bundle = {
        "model": best_model,
        "scaler": scaler,
        "feature_cols": feature_cols,
        "industry_medians_kwh_per_t": ind_stats,
        "default_median_kwh_per_t": float(np.median(list(ind_stats.values()))),
        "algorithm": best_name,
        "version": "1.0.0",
    }
    joblib.dump(bundle, ANOM_DIR / "anomaly_model_v1.joblib")

    # Also score real UCI Steel daily series (unsupervised — no ground truth labels!)
    steel_daily = pd.read_csv(STEEL_DAILY_CSV)
    steel_feat = steel_daily[["daily_kwh", "peak_15m_kwh", "mean_lagging_pf", "max_load_intervals"]].fillna(0.0)
    s_scaler = StandardScaler()
    steel_s = s_scaler.fit_transform(steel_feat)
    s_iso = IsolationForest(n_estimators=150, contamination=0.05, random_state=42).fit(steel_s)
    s_flags = int((s_iso.predict(steel_s) == -1).sum())

    return {
        "model_name": "Energy Consumption Anomaly Detector",
        "version": "1.0.0",
        "selected_algorithm": best_name,
        "saved_path": "backend/ml/models/anomaly_detection/anomaly_model_v1.joblib",
        "training_dataset": "datasets/synthetic_msme/synthetic_indian_msme_8000.csv (SYNTHETIC)",
        "is_synthetic_evaluation": True,
        "split_strategy": "Group split by business_id (75% train / 25% test — prevents leakage)",
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "feature_cols": feature_cols,
        "comparison": {
            "IsolationForest": iso_metrics,
            "LocalOutlierFactor": lof_metrics,
        },
        "selected_metrics": best_metrics,
        "unsupervised_uci_steel_check": {
            "dataset": "datasets/processed/steel_daily_aggregated.csv (REAL)",
            "days_analyzed": int(len(steel_daily)),
            "flagged_days_at_5pct": s_flags,
            "limitation": "UCI Steel has NO ground-truth anomaly labels, so Precision/Recall/F1 cannot be computed on it; flagged days require engineer review.",
        },
        "limitations": [
            "Precision/Recall/F1 are computed on SYNTHETIC injected anomalies — NOT real MSME audit logs.",
            "Uses intensity features (kWh/tonne, ratio vs prev month) so large efficient factories are not blindly flagged.",
            "Anomalies always recommend manual review rather than automatic inefficiency labels.",
        ],
    }


def train_forecasting_models() -> dict:
    df = pd.read_csv(STEEL_DAILY_CSV)
    df = df.dropna(subset=["lag_1d_kwh", "lag_7d_kwh", "rolling_7d_mean_kwh", "rolling_7d_std_kwh"]).reset_index(drop=True)

    feature_cols = [
        "lag_1d_kwh",
        "lag_7d_kwh",
        "rolling_7d_mean_kwh",
        "rolling_7d_std_kwh",
        "is_weekend",
        "day_of_week",
        "month",
    ]
    X = df[feature_cols]
    y = df["daily_kwh"].values

    # STRICT chronological 80/20 split (no random shuffle — prevents future-to-past data leakage!)
    split_idx = int(len(df) * 0.80)
    X_train, y_train = X.iloc[:split_idx], y[:split_idx]
    X_test, y_test = X.iloc[split_idx:], y[split_idx:]

    candidates = {
        "LinearRegression": LinearRegression(),
        "RandomForestRegressor": RandomForestRegressor(n_estimators=200, max_depth=8, random_state=42),
        "GradientBoostingRegressor": GradientBoostingRegressor(n_estimators=150, max_depth=3, learning_rate=0.06, random_state=42),
    }

    comparison = {}
    fitted = {}
    for name, mdl in candidates.items():
        mdl.fit(X_train, y_train)
        pred = mdl.predict(X_test)
        mae = float(mean_absolute_error(y_test, pred))
        rmse = float(np.sqrt(mean_squared_error(y_test, pred)))
        r2 = float(r2_score(y_test, pred))
        comparison[name] = {
            "MAE_kwh": round(mae, 2),
            "RMSE_kwh": round(rmse, 2),
            "R2": round(r2, 4),
        }
        fitted[name] = mdl

    # Select lowest RMSE
    best_name = min(comparison.keys(), key=lambda k: comparison[k]["RMSE_kwh"])
    best_model = fitted[best_name]
    best_metrics = comparison[best_name]

    FCST_DIR.mkdir(parents=True, exist_ok=True)
    bundle = {
        "model": best_model,
        "feature_cols": feature_cols,
        "algorithm": best_name,
        "version": "1.0.0",
        "test_mae_kwh": best_metrics["MAE_kwh"],
        "test_rmse_kwh": best_metrics["RMSE_kwh"],
        "test_r2": best_metrics["R2"],
    }
    joblib.dump(bundle, FCST_DIR / "forecast_model_v1.joblib")

    return {
        "model_name": "Energy Consumption Forecaster (Next-Day Plant Load)",
        "version": "1.0.0",
        "selected_algorithm": best_name,
        "saved_path": "backend/ml/models/energy_forecasting/forecast_model_v1.joblib",
        "training_dataset": "datasets/processed/steel_daily_aggregated.csv (REAL UCI Steel 2018)",
        "is_synthetic_evaluation": False,
        "split_strategy": "Strict chronological 80% train / 20% test (no random shuffle)",
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "feature_cols": feature_cols,
        "comparison": comparison,
        "selected_metrics": best_metrics,
        "limitations": [
            "Trained on 2018 Korean steel-plant daily load (358 usable days) — NOT Indian MSME tariff/seasonal data.",
            "Requires >= 7 prior periods for lag features; forecasts degrade when historical data is sparse.",
            "Does NOT substitute for metered utility bills in Scope 2 carbon accounting.",
        ],
    }


def main() -> None:
    for d in [ANOM_DIR, FCST_DIR, DUP_DIR, META_DIR, EVAL_DIR]:
        d.mkdir(parents=True, exist_ok=True)

    trained_at = datetime.now(timezone.utc).isoformat()
    anom_report = train_anomaly_models()
    fcst_report = train_forecasting_models()

    runtime_versions = {
        "python": platform.python_version(),
        "scikit_learn": sklearn.__version__,
        "numpy": np.__version__,
        "scipy": scipy.__version__,
        "joblib": joblib.__version__,
    }

    registry = {
        "trained_at": trained_at,
        "carbonlens_ml_version": "1.0.0",
        "runtime_versions": runtime_versions,
        "models": {
            "anomaly_detection": anom_report,
            "energy_forecasting": fcst_report,
            "missing_purchase_data": {
                "model_name": "Missing Purchase Data Detector",
                "version": "1.0.0",
                "selected_algorithm": "Deterministic Validation Rules (no speculative ML)",
                "status": "active",
            },
            "duplicate_detection": {
                "model_name": "Duplicate Transaction Detector",
                "version": "1.0.0",
                "selected_algorithm": "Hybrid Exact Invoice Normalization + Difflib Fuzzy Matching",
                "status": "active",
            },
            "carbon_trust_score": {
                "model_name": "Carbon Trust Score (CTS)",
                "version": "1.0.0",
                "selected_algorithm": "Explainable 4-pillar Deterministic Scoring (0–100)",
                "disclaimer": "Measures data quality & confidence ONLY, not third-party certification.",
                "status": "active",
            },
        },
    }

    (META_DIR / "registry.json").write_text(json.dumps(registry, indent=2), encoding="utf-8")
    (EVAL_DIR / "evaluation_report.json").write_text(json.dumps(registry, indent=2), encoding="utf-8")

    print("=== ANOMALY DETECTION (SYNTHETIC MSME TEST SET) ===")
    print("Selected:", anom_report["selected_algorithm"], "|", anom_report["selected_metrics"])
    print("Comparison:", json.dumps(anom_report["comparison"]))
    print("Real UCI Steel unsupervised check:", anom_report["unsupervised_uci_steel_check"]["flagged_days_at_5pct"], "flagged /", anom_report["unsupervised_uci_steel_check"]["days_analyzed"], "days")
    print("\n=== ENERGY FORECASTING (REAL UCI STEEL DAILY CHRONOLOGICAL 80/20) ===")
    print("Selected:", fcst_report["selected_algorithm"], "|", fcst_report["selected_metrics"])
    print("Comparison:", json.dumps(fcst_report["comparison"]))


if __name__ == "__main__":
    main()
