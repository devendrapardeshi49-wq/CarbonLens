# CarbonLens — AI / ML & Scoring Model Documentation

Source Registry: `backend/ml/models/model_metadata/registry.json` (`carbonlens_ml_version: 1.0.0`, trained `2026-12-25`).  
**Carbon Accounting Rule:** Emission factors NEVER come from ML models. All CO₂e calculations use deterministic `Activity Data × Sourced Emission Factor`.

## 1. Energy Consumption Anomaly Detector
- **Algorithm Selected:** `IsolationForest` (`backend/ml/models/anomaly_detection/anomaly_model_v1.joblib`)
- **Dataset:** `datasets/synthetic_msme/synthetic_indian_msme_8000.csv` (**SYNTHETIC**, 6,000 train / 2,000 test split grouped by `business_id`)
- **Features:** `kwh_per_tonne`, `diesel_per_tonne`, `elec_ratio_vs_prev`, `kwh_intensity_ratio`
- **Test Comparison (SYNTHETIC injected anomalies):**
  - `IsolationForest`: Precision **`0.8169`**, Recall **`0.8000`**, F1 **`0.8084`**, Confusion Matrix `[[1829, 26], [29, 116]]`
  - `LocalOutlierFactor`: Precision `0.3462`, Recall `0.3103`, F1 `0.3273`
- **Real Unsupervised Check:** UCI Steel daily data (`365` days) — `19` days flagged at 5% contamination (no ground-truth anomaly labels, so Precision/Recall/F1 are intentionally NOT reported on it).
- **Limitations:** Metrics reflect synthetic anomalies, not audited MSME fault logs. Always triggers manual review rather than declaring inefficiency.

## 2. Energy Consumption Forecaster (Next-Day Plant Load)
- **Algorithm Selected:** `LinearRegression` (`backend/ml/models/energy_forecasting/forecast_model_v1.joblib`)
- **Dataset:** `datasets/processed/steel_daily_aggregated.csv` (**REAL UCI Steel 2018**, chronological 286 train / 72 test split)
- **Features:** `lag_1d_kwh`, `lag_7d_kwh`, `rolling_7d_mean_kwh`, `rolling_7d_std_kwh`, `is_weekend`, `day_of_week`, `month`
- **Test Comparison (REAL UCI Steel 2018):**
  - `LinearRegression`: MAE **`611.39 kWh`**, RMSE **`806.74 kWh`**, R² **`0.5816`**
  - `RandomForestRegressor`: MAE `651.61 kWh`, RMSE `864.87 kWh`, R² `0.5191`
  - `GradientBoostingRegressor`: MAE `770.85 kWh`, RMSE `1017.49 kWh`, R² `0.3344`
- **Limitations:** Trained on 2018 Korean steel-plant load, not Indian MSME seasonal tariffs. Requires ≥ 7 historical records for lag features.

## 3. Invoice Line-Item Classifier (Frontend Browser Model)
- **Artifact:** `src/data/lineItemModel.json` (trained by `ml/train_classifier.mjs` on synthetic labelled Indian MSME invoice lines).
- **Evaluation:** `94.0%` accuracy on 50 held-out **SYNTHETIC** test items; low-confidence predictions are routed to manual review.

## 4. Deterministic Engines (Not ML)
- **Missing Purchase Data Detector:** Rule-based required-field validation.
- **Duplicate Transaction Detector:** Exact normalized invoice match + `difflib.SequenceMatcher` fuzzy supplier matching + amount/period checks (never auto-deletes).
- **Carbon Trust Score (CTS):** Transparent deterministic formula `CTS = round((DR × 0.30) + (DC × 0.30) + (EFR × 0.25) + (DQ × 0.15))`. Measures **data quality and confidence only**, not certification or environmental friendliness.
- **Recommendation Engine:** Rule-based engineering heuristics across 10 decarbonization levers (`engine_type: "rule_based_activity_engine"`).
