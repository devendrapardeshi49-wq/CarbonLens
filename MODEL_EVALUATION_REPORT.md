# CarbonLens — Model Accuracy Audit & Evaluation Report

**Evaluation Date:** `2026-12-30`  
**Runtime:** Python `3.13.15` · `scikit-learn 1.10.0` · `numpy 2.5.5` · `scipy 1.18.1` · `joblib 1.6.0`  
**Integrity Rule:** Zero fabricated metrics, zero random splitting on time-series data, zero deleted legacy artifacts (`v1` `.joblib` files preserved alongside `v2`).

---

## Executive Summary Table

| Model | Old Score | New Score (Production) | Evaluation Metric | Dataset / Split |
|---|---|---|---|---|
| **Line-Item Classification** *(Naive Bayes)* | **94%** | **94%** *(preserved unchanged)* | Accuracy (`47/50`), Macro-F1 (`94%`) | `172` **SYNTHETIC** invoice lines (`122` train / `50` test, 10 classes) |
| **Energy Anomaly Detection** *(Unsupervised `IsolationForest`)* | **F1 = 0.8084** *(~81%, leaked medians)* | **F1 = 0.8112** (`P = 0.8227`, `R = 0.8000`) | Precision, Recall, F1, Confusion Matrix | `8,000` **SYNTHETIC** MSME rows (`6,000` train+val / `2,000` unseen `business_id` test) |
| **Energy Forecasting** *(Next-Day Plant Load)* | **R² = 0.5191** *(RF)* / **0.5816** *(LinReg v1)* · **CV R² = 0.3042** | **R² = 0.5891** · **MAE = 601.96 kWh** · **RMSE = 799.45 kWh** · **sMAPE = 35.18%** · **CV R² = 0.5129** | MAE, RMSE, MAPE, sMAPE, R², 5-fold chronological CV | `358` **REAL** UCI Steel 2018 daily rows (`286` train / `72` chronological holdout) |

> **Transparency Note on Synthetic Supervised Anomaly Benchmarks:**  
> On the same `business_id` holdout test set (with threshold tuned strictly on a separate 15% validation split of businesses), class-weighted supervised models achieved **F1 = 0.9609–0.9763**. They are **NOT** deployed as the production anomaly detector because they memorize the synthetic dataset's injection rules (`diesel_surge`, `elec_spike`, `idle_load_spike`) rather than generalising to real unlabelled MSME audit anomalies. Production intentionally remains **unsupervised `IsolationForest` (`v2.0.0`)**.

---

## 1. Line-Item Classification (94% — Verified & Preserved)
- **Script / Artifact:** `ml/train_classifier.mjs` → `src/data/lineItemModel.json`
- **Algorithm:** Multinomial Naive Bayes (word unigrams + bigrams, Laplace smoothing `α = 0.5`), vocabulary `944` tokens, `10` emission-factor classes.
- **Metrics:** `47 / 50` correct (`94%` test accuracy, `94%` macro-F1). Low-confidence predictions (`< 65%`) route to manual review.
- **Status:** Preserved unchanged (per audit rule: do not alter the working 94% pipeline unnecessarily).
- **Limitation:** Trained & tested on synthetic Indian MSME line-item text; expand with real anonymized vendor invoice lines post-hackathon.

---

## 2. Energy Anomaly Detection (Leakage Fixed — F1 `0.8084` → `0.8112`)
- **Confirmed Data-Leakage Bug Fixed:** In `v1`, `industry_category` median `kwh_per_tonne` was computed across the **entire 8,000-row dataset** (train + test). `v2` (`backend/ml/training/train_models.py`) computes medians **strictly on training businesses**.
- **Artifact:** `backend/ml/models/anomaly_detection/anomaly_model_v2.joblib` (`v1` retained).
- **Production Unsupervised Model Comparison (`2,000` unseen `business_id` test rows):**

| Algorithm | Precision | Recall | F1 | Confusion Matrix `[[TN, FP], [FN, TP]]` |
|---|---:|---:|---:|---|
| **IsolationForest (v2, leak-fixed)** | **0.8227** | **0.8000** | **0.8112** | `[[1830, 25], [29, 116]]` |
| LocalOutlierFactor (`novelty=True`) | 0.3438 | 0.3034 | 0.3223 | `[[1771, 84], [101, 44]]` |

- **Supervised Synthetic-Label Benchmarks (Reported Only — NOT Deployed):**

| Algorithm (Val-Tuned Threshold) | Thr | Precision | Recall | F1 | Confusion Matrix `[[TN, FP], [FN, TP]]` |
|---|---:|---:|---:|---:|---|
| LogisticRegression (`balanced`) | 0.93 | 0.9926 | 0.9310 | 0.9609 | `[[1854, 1], [10, 135]]` |
| RandomForest (`balanced_subsample`) | 0.40 | 0.9600 | 0.9931 | 0.9763 | `[[1849, 6], [1, 144]]` |
| HistGradientBoosting (`balanced`) | 0.21 | 0.9477 | 1.0000 | 0.9732 | `[[1847, 8], [0, 145]]` |

- **Unsupervised Check on Real UCI Steel (365 days):** Flagged `19 / 365` days at `5%` contamination (no ground-truth anomaly labels exist, so Precision/Recall/F1 cannot be computed on real UCI Steel).

---

## 3. Energy Forecasting (REAL UCI Steel 2018 — `CV R² 0.3042 → 0.5129`)
- **Artifact:** `backend/ml/models/energy_forecasting/forecast_model_v2.joblib` (`v1` retained).
- **Split:** Strict chronological `286` train / `72` holdout test (`>= 2018-10-21`), zero shuffling; model selection performed strictly via **5-fold chronological `TimeSeriesSplit` CV on train only**.
- **Key Discovery:** Collapsing Saturday (`1,593.6 kWh` avg) and Sunday (`711.1 kWh` avg) into a single `is_weekend` flag and encoding `day_of_week` linearly hurt generalization. One-hot encoding `day_of_week` + `prev_is_weekend` with regularized `Ridge(alpha=15.0)` improved **5-fold chronological CV R² by `+0.2087`** (`0.3042 → 0.5129`) and reduced **CV RMSE by `-149.36 kWh`** (`1000.30 → 850.94 kWh`).

### Baselines vs. ML Models (Same 72-Day Chronological Holdout)

| Model | CV RMSE (5-fold) | CV R² (5-fold) | Test MAE (kWh) | Test RMSE (kWh) | Test MAPE % | Test sMAPE % | Test R² |
|---|---:|---:|---:|---:|---:|---:|---:|
| Baseline: Historical Mean | — | — | 996.70 | 1274.38 | 154.46% | 49.56% | -0.0442 |
| Baseline: Moving Avg (7d) | — | — | 943.24 | 1188.19 | 133.36% | 48.82% | 0.0923 |
| Baseline: Naive (`lag_1d`) | — | — | 1051.39 | 1409.94 | 107.01% | 56.24% | -0.2781 |
| Baseline: Seasonal Naive (`lag_7d`) | — | — | 824.28 | 1096.19 | 80.21% | 40.63% | 0.2274 |
| GradientBoostingRegressor | 1205.56 | -0.2689 | 770.85 | 1017.49 | 99.14% | 42.06% | 0.3344 |
| RandomForestRegressor (old "51%") | 920.96 | 0.4226 | 651.61 | 864.87 | 77.65% | 36.88% | 0.5191 |
| LinearRegression (`v1`) | 1000.30 | 0.3042 | 609.05 | 805.51 | 52.26% | 37.22% | 0.5828 |
| **Ridge + OHE Day-of-Week (`v2`, selected)** | **850.94** | **0.5129** | **601.96** | **799.45** | **61.47%** | **35.18%** | **0.5891** |

### Sample Actual vs. Predicted (First 14 Days of Holdout Test Set)

| Date | Day | Actual (kWh) | Predicted (kWh) | Error (kWh) |
|---|---|---:|---:|---:|
| 2018-10-21 | Sun | 362.57 | 1228.68 | +866.11 |
| 2018-10-22 | Mon | 3109.09 | 3102.92 | -6.17 |
| 2018-10-23 | Tue | 3710.86 | 3158.63 | -552.23 |
| 2018-10-24 | Wed | 2412.29 | 3168.02 | +755.73 |
| 2018-10-25 | Thu | 3005.51 | 2997.75 | -7.76 |
| 2018-10-26 | Fri | 3206.45 | 3054.43 | -152.02 |
| 2018-10-27 | Sat | 1575.63 | 1494.44 | -81.19 |
| 2018-10-28 | Sun | 292.97 | 761.29 | +468.32 |
| 2018-10-29 | Mon | 3918.15 | 2861.03 | -1057.12 |
| 2018-10-30 | Tue | 3023.80 | 3534.92 | +511.12 |
| 2018-10-31 | Wed | 3980.83 | 2876.68 | -1104.15 |
| 2018-11-01 | Thu | 2867.08 | 3621.89 | +754.81 |
| 2018-11-02 | Fri | 3029.44 | 3049.59 | +20.15 |
| 2018-11-03 | Sat | 1906.57 | 1489.02 | -417.55 |

### Why Forecasting R² Caps Around ~0.59 on Real Holdout Data
Error analysis on the 72-day holdout showed the largest misses occur on **unannounced holidays** (`2018-12-25`: `350.5 kWh` vs `2,808.9` predicted; `2018-12-31`: `339.1 kWh` vs `2,266.5`) and **unscheduled weekend overtime shifts** (`2018-11-17` Sat: `3,401.5 kWh`; `2018-11-04` Sun: `2,398.7 kWh`). No univariate lag-only model can predict an unplanned shutdown or overtime shift without a holiday calendar and production-order schedule. Forecasts are **never** substituted for metered utility bills in Scope 2 accounting.
