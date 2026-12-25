"""Reproducible Dataset Preprocessing Pipeline for CarbonLens (Prompt 3, Section 3).
Reads all 4 ORIGINAL datasets strictly READ-ONLY (never modifies originals) and writes
cleaned, documented copies into:
  - datasets/emission_factors/cea_v22_extracted.csv
  - datasets/emission_factors/ipcc_efdb_fuels_extracted.csv
  - datasets/ml_training/steel_cleaned_15min.csv
  - datasets/processed/steel_daily_aggregated.csv
  - datasets/scope3/ghg_protocol_scope3_reference.json
  - datasets/reports/preprocessing_report.json
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import openpyxl
import pandas as pd
from pypdf import PdfReader

PROJECT_ROOT = Path(__file__).resolve().parents[3]
DATASETS = PROJECT_ROOT / "datasets"

CEA_SRC = DATASETS / "1._Baseline_Carbon_Dioxide_Emission_Database_Version_22.0.xlsx"
EFDB_SRC = DATASETS / "EFDB_output.xlsx.xls"
STEEL_SRC = DATASETS / "Steel_industry_data.csv"
GHG_SRC = DATASETS / "Corporate-Value-Chain-Accounting-Reporing-Standard_041613_2.pdf"

OUT_EF = DATASETS / "emission_factors"
OUT_ML = DATASETS / "ml_training"
OUT_PROC = DATASETS / "processed"
OUT_S3 = DATASETS / "scope3"
OUT_REP = DATASETS / "reports"


def preprocess_cea() -> dict:
    wb = openpyxl.load_workbook(CEA_SRC, read_only=True, data_only=True)
    ws = wb["Results"]
    rows = list(ws.iter_rows(values_only=True))
    wb.close()

    header_row = rows[11]  # row 12 (0-indexed 11)
    years = [str(v).strip() for v in header_row[5:] if v is not None and str(v).strip()]
    n_years = len(years)

    metric_rows = {
        "weighted_avg_excl_res_import": rows[12],
        "weighted_avg_incl_res_import": rows[13],
        "simple_operating_margin": rows[14],
        "build_margin": rows[15],
        "combined_margin": rows[16],
    }

    # Both tables on Results sheet: left = excl. imports (col 5..14), right = incl. imports (col 17..26)
    records = []
    for i, fy in enumerate(years):
        if i >= 10:  # stop at the 10 FY columns of left table (2016-17 .. 2025-26)
            break
        rec = {
            "fiscal_year": fy,
            "unit": "tCO2/MWh (= kg CO2/kWh)",
            "source": "CEA CO2 Baseline Database v22.0",
            "date": "2026-08-01",
        }
        for key, mrow in metric_rows.items():
            val_excl = mrow[5 + i] if 5 + i < len(mrow) else None
            val_incl = mrow[17 + i] if 17 + i < len(mrow) else None
            rec[key] = round(float(val_excl), 6) if isinstance(val_excl, (int, float)) else None
            rec[f"{key}_with_imports"] = round(float(val_incl), 6) if isinstance(val_incl, (int, float)) else None
        records.append(rec)

    df = pd.DataFrame(records)
    out_csv = OUT_EF / "cea_v22_extracted.csv"
    df.to_csv(out_csv, index=False)

    latest = df.dropna(subset=["weighted_avg_incl_res_import"]).iloc[-1].to_dict()
    return {
        "source_file": CEA_SRC.name,
        "output_file": str(out_csv.relative_to(PROJECT_ROOT)),
        "rows_extracted": int(len(df)),
        "fiscal_years": years,
        "latest_fy_values": latest,
        "notes": "Verified directly from CEA v22.0 Results sheet (rows 12–17). Original workbook untouched.",
    }


def preprocess_ipcc_efdb() -> dict:
    # True container is xlsx (zip) even though filename ends in .xls
    df = pd.read_excel(EFDB_SRC, sheet_name=0, engine="openpyxl")
    raw_rows = len(df)
    dup_rows = int(df.duplicated().sum())
    df_clean = df.drop_duplicates().copy()

    # Keep numeric Value rows for CO2 stationary/mobile fuel combustion
    df_clean["Gas_str"] = df_clean["Gas"].fillna("").astype(str)
    df_clean["Cat2006"] = df_clean["IPCC 2006 Source/Sink Category"].fillna("").astype(str)
    df_clean["Fuel2006"] = df_clean["Fuel 2006"].fillna("").astype(str)
    df_clean["Value_num"] = pd.to_numeric(df_clean["Value"], errors="coerce")

    fuel_keywords = ["diesel", "gas/diesel", "motor gasoline", "petrol", "liquefied petroleum", "lpg", "natural gas", "bituminous coal"]
    mask_co2 = df_clean["Gas_str"].str.contains("CARBON DIOXIDE|^CO2$", case=False, na=False)
    mask_cat = df_clean["Cat2006"].str.contains("1\\.A\\.", case=False, na=False)
    mask_fuel = df_clean["Fuel2006"].str.lower().apply(lambda x: any(k in str(x) for k in fuel_keywords))
    mask_val = df_clean["Value_num"].notna()

    extracted = df_clean[mask_co2 & mask_cat & mask_fuel & mask_val][
        ["EF ID", "IPCC 2006 Source/Sink Category", "Gas", "Fuel 2006", "Type of parameter",
         "Description", "Region / Regional Conditions", "Value_num", "Unit", "Source of data", "Technical Reference"]
    ].rename(columns={"Value_num": "Value"})

    out_csv = OUT_EF / "ipcc_efdb_fuels_extracted.csv"
    extracted.to_csv(out_csv, index=False)

    return {
        "source_file": EFDB_SRC.name,
        "output_file": str(out_csv.relative_to(PROJECT_ROOT)),
        "raw_rows": int(raw_rows),
        "duplicates_found": dup_rows,
        "filtered_co2_fuel_rows": int(len(extracted)),
        "missing_value_counts_top": {k: int(v) for k, v in df_clean[["Gas", "Fuel 2006", "Value", "Unit"]].isna().sum().items()},
        "unique_units_sample": extracted["Unit"].dropna().astype(str).value_counts().head(8).to_dict(),
        "notes": "Read via openpyxl (true xlsx container). Filtered to IPCC 2006 1.A.* CO2 fuel combustion factors.",
    }


def preprocess_steel() -> dict:
    df = pd.read_csv(STEEL_SRC)
    raw_rows = len(df)
    dup_rows = int(df.duplicated().sum())
    missing_before = {k: int(v) for k, v in df.isna().sum().items()}

    # Parse datetime (dd/mm/YYYY HH:MM format in UCI Steel dataset)
    df["timestamp"] = pd.to_datetime(df["date"], format="%d/%m/%Y %H:%M", errors="coerce")
    bad_dates = int(df["timestamp"].isna().sum())
    df = df.sort_values("timestamp").reset_index(drop=True)

    # Outlier flagging via IQR — DO NOT delete outliers (they may be real peak furnace loads!)
    q1 = df["Usage_kWh"].quantile(0.25)
    q3 = df["Usage_kWh"].quantile(0.75)
    iqr = q3 - q1
    upper_fence = q3 + 1.5 * iqr
    df["is_usage_outlier_iqr"] = (df["Usage_kWh"] > upper_fence).astype(int)
    outlier_count = int(df["is_usage_outlier_iqr"].sum())

    # Engineer useful time features
    df["hour"] = df["timestamp"].dt.hour
    df["day_of_month"] = df["timestamp"].dt.day
    df["month"] = df["timestamp"].dt.month
    df["is_weekend"] = (df["WeekStatus"] == "Weekend").astype(int)
    df["usage_per_pf"] = df["Usage_kWh"] / np.clip(df["Lagging_Current_Power_Factor"], 1.0, 100.0)

    out_15min = OUT_ML / "steel_cleaned_15min.csv"
    df.to_csv(out_15min, index=False)

    # Daily aggregation for energy forecasting (365 days -> clean daily sequence)
    df["date_day"] = df["timestamp"].dt.date
    daily = (
        df.groupby("date_day", as_index=False)
        .agg(
            daily_kwh=("Usage_kWh", "sum"),
            peak_15m_kwh=("Usage_kWh", "max"),
            mean_lagging_kvarh=("Lagging_Current_Reactive.Power_kVarh", "mean"),
            mean_leading_kvarh=("Leading_Current_Reactive_Power_kVarh", "mean"),
            mean_lagging_pf=("Lagging_Current_Power_Factor", "mean"),
            max_load_intervals=("Load_Type", lambda s: int((s == "Maximum_Load").sum())),
            medium_load_intervals=("Load_Type", lambda s: int((s == "Medium_Load").sum())),
            is_weekend=("is_weekend", "max"),
            month=("month", "first"),
            day_of_week=("timestamp", lambda s: int(s.dt.dayofweek.iloc[0])),
            interval_count=("Usage_kWh", "count"),
        )
    )
    daily["date_day"] = pd.to_datetime(daily["date_day"])
    daily = daily.sort_values("date_day").reset_index(drop=True)
    # Time-series lag features (computed strictly from past days — no data leakage)
    daily["lag_1d_kwh"] = daily["daily_kwh"].shift(1)
    daily["lag_7d_kwh"] = daily["daily_kwh"].shift(7)
    daily["rolling_7d_mean_kwh"] = daily["daily_kwh"].shift(1).rolling(7).mean()
    daily["rolling_7d_std_kwh"] = daily["daily_kwh"].shift(1).rolling(7).std()

    out_daily = OUT_PROC / "steel_daily_aggregated.csv"
    daily.to_csv(out_daily, index=False)

    return {
        "source_file": STEEL_SRC.name,
        "output_15min": str(out_15min.relative_to(PROJECT_ROOT)),
        "output_daily": str(out_daily.relative_to(PROJECT_ROOT)),
        "raw_rows": int(raw_rows),
        "daily_rows": int(len(daily)),
        "duplicates_found": dup_rows,
        "missing_before": missing_before,
        "invalid_timestamps": bad_dates,
        "iqr_upper_fence_kwh": round(float(upper_fence), 3),
        "iqr_outliers_flagged_not_deleted": outlier_count,
        "warning": "Used ONLY for energy anomaly detection & forecasting ML. NOT an Indian emission factor source.",
    }


def preprocess_ghg_pdf() -> dict:
    reader = PdfReader(str(GHG_SRC))
    categories = [
        ("Category 1", "Purchased goods and services", "Upstream"),
        ("Category 2", "Capital goods", "Upstream"),
        ("Category 3", "Fuel- and energy-related activities (not in Scope 1 or 2)", "Upstream"),
        ("Category 4", "Upstream transportation and distribution", "Upstream"),
        ("Category 5", "Waste generated in operations", "Upstream"),
        ("Category 6", "Business travel", "Upstream"),
        ("Category 7", "Employee commuting", "Upstream"),
        ("Category 8", "Upstream leased assets", "Upstream"),
        ("Category 9", "Downstream transportation and distribution", "Downstream"),
        ("Category 10", "Processing of sold products", "Downstream"),
        ("Category 11", "Use of sold products", "Downstream"),
        ("Category 12", "End-of-life treatment of sold products", "Downstream"),
        ("Category 13", "Downstream leased assets", "Downstream"),
        ("Category 14", "Franchises", "Downstream"),
        ("Category 15", "Investments", "Downstream"),
    ]
    implemented_set = {"Category 1", "Category 4"}

    ref = {
        "source_file": GHG_SRC.name,
        "standard_title": "GHG Protocol Corporate Value Chain (Scope 3) Accounting and Reporting Standard",
        "publication_info": "April 2013 (PDF metadata 2013-04-16)",
        "total_pages": len(reader.pages),
        "extracted_at": datetime.now(timezone.utc).isoformat(),
        "scope_3_categories": [
            {
                "category": cat,
                "name": name,
                "direction": direction,
                "implemented_in_carbonlens": cat in implemented_set,
                "note": (
                    "Partially implemented using invoice quantities & spend proxies"
                    if cat == "Category 1"
                    else "Partially implemented for diesel road freight (tkm)"
                    if cat == "Category 4"
                    else "Not yet implemented in CarbonLens"
                ),
            }
            for cat, name, direction in categories
        ],
    }
    out_json = OUT_S3 / "ghg_protocol_scope3_reference.json"
    out_json.write_text(json.dumps(ref, indent=2, ensure_ascii=False), encoding="utf-8")
    return {
        "source_file": GHG_SRC.name,
        "output_file": str(out_json.relative_to(PROJECT_ROOT)),
        "total_pages": len(reader.pages),
        "implemented_categories": ["Category 1", "Category 4"],
        "not_yet_implemented_count": 13,
    }


def main() -> None:
    for d in [OUT_EF, OUT_ML, OUT_PROC, OUT_S3, OUT_REP]:
        d.mkdir(parents=True, exist_ok=True)

    report = {
        "processed_at": datetime.now(timezone.utc).isoformat(),
        "version": "1.0.0",
        "cea_v22": preprocess_cea(),
        "ipcc_efdb": preprocess_ipcc_efdb(),
        "uci_steel": preprocess_steel(),
        "ghg_protocol_scope3": preprocess_ghg_pdf(),
    }
    rep_path = OUT_REP / "preprocessing_report.json"
    rep_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print("Preprocessing complete! Saved datasets/reports/preprocessing_report.json")
    print(" - CEA latest FY:", report["cea_v22"]["latest_fy_values"])
    print(" - IPCC EFDB CO2 fuel rows:", report["ipcc_efdb"]["filtered_co2_fuel_rows"])
    print(" - Steel 15-min rows:", report["uci_steel"]["raw_rows"], "| Daily rows:", report["uci_steel"]["daily_rows"], "| Outliers flagged (retained):", report["uci_steel"]["iqr_outliers_flagged_not_deleted"])


if __name__ == "__main__":
    main()
