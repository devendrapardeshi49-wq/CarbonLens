"""Synthetic Indian MSME Activity Dataset Generator (Prompt 3, Section 4).
Generates 8,000 realistic synthetic monthly Indian MSME records for controlled
ML experiments & development ONLY.

CRITICAL: Every single record is explicitly marked:
  - is_synthetic = True
  - data_label = "SYNTHETIC_DEMO"
NEVER present synthetic records as real MSME survey data or real-world accuracy.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = PROJECT_ROOT / "datasets" / "synthetic_msme"
OUT_CSV = OUT_DIR / "synthetic_indian_msme_8000.csv"
OUT_META = OUT_DIR / "dataset_metadata.json"

INDUSTRIES = [
    ("Auto Components & Metal Forging", 620, 22, 0.8, 34, 1.25),
    ("Textiles, Dyeing & Garments", 540, 14, 0.5, 45, 0.90),
    ("Corrugated & Plastic Packaging", 380, 10, 0.9, 12, 0.65),
    ("Food Processing & Dairy", 490, 26, 0.6, 28, 1.10),
    ("Ceramics, Glass & Foundries", 890, 32, 0.4, 58, 1.85),
    ("General Engineering / Job Shop", 420, 16, 1.1, 14, 0.72),
]

LOCATIONS = [
    ("Pune (Chakan MIDC)", "Maharashtra"),
    ("Aurangabad (Waluj MIDC)", "Maharashtra"),
    ("Rajkot / Morbi GIDC", "Gujarat"),
    ("Surat Textile Cluster", "Gujarat"),
    ("Tiruppur Cluster", "Tamil Nadu"),
    ("Coimbatore Foundry Cluster", "Tamil Nadu"),
    ("Ludhiana Engineering Hub", "Punjab"),
    ("Faridabad Industrial Area", "Haryana"),
    ("Peenya Industrial Estate", "Karnataka"),
]

SUPPLIER_CATEGORIES = [
    ("Primary Steel & Alloys", "kg", 68.0),
    ("Recycled Ferrous Scrap", "kg", 41.0),
    ("Aluminium Ingots", "kg", 230.0),
    ("Corrugated Packaging", "kg", 56.0),
    ("Industrial Polymers / HDPE", "kg", 118.0),
    ("Lubricants & Chemicals", "L", 215.0),
    ("Road Freight Services", "tkm", 4.8),
]


def main(n_businesses: int = 400, n_months: int = 20, seed: int = 42) -> None:
    rng = np.random.default_rng(seed)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    months = pd.date_range("2025-05-01", periods=n_months, freq="MS").strftime("%Y-%m").tolist()
    rows = []

    for b_idx in range(1, n_businesses + 1):
        biz_id = f"SYN-MSME-{b_idx:04d}"
        ind_name, kwh_per_t, diesel_per_t, petrol_per_t, lpg_per_t, scale_factor = INDUSTRIES[
            rng.integers(0, len(INDUSTRIES))
        ]
        msme_cat = rng.choice(["Micro", "Small", "Medium"], p=[0.35, 0.45, 0.20])
        cat_mult = 0.35 if msme_cat == "Micro" else 1.0 if msme_cat == "Small" else 2.8
        city, state = LOCATIONS[rng.integers(0, len(LOCATIONS))]

        base_prod = float(rng.uniform(12, 48) * cat_mult)
        sup_cat, sup_unit, sup_price = SUPPLIER_CATEGORIES[rng.integers(0, len(SUPPLIER_CATEGORIES))]
        vendor_name = f"Synthetic {sup_cat.split()[0]} Vendor {(b_idx % 35) + 1}"

        # Track business-level historical consumption for lag features
        prev_elec = None
        for m_idx, period in enumerate(months):
            month_num = int(period.split("-")[1])
            # Mild seasonal factor (higher cooling/load in Apr-Jun)
            season = 1.12 if month_num in {4, 5, 6} else 0.94 if month_num in {12, 1, 2} else 1.0
            prod_qty = max(1.0, round(base_prod * float(rng.normal(1.0, 0.12)) * season, 2))

            # Realistic energy linked to production quantity
            elec_kwh = max(50.0, round(prod_qty * kwh_per_t * float(rng.normal(1.0, 0.08)) * season, 1))
            diesel_l = max(0.0, round(prod_qty * diesel_per_t * float(rng.normal(1.0, 0.15)), 1))
            petrol_l = max(0.0, round(prod_qty * petrol_per_t * float(rng.normal(1.0, 0.20)), 1))
            lpg_kg = max(0.0, round(prod_qty * lpg_per_t * float(rng.normal(1.0, 0.14)), 1))

            # Inject synthetic anomalies (~6% of rows) — spikes, drops, or unlogged surge
            is_anomaly = 0
            anomaly_type = "none"
            if rng.random() < 0.06:
                is_anomaly = 1
                atype = rng.choice(["elec_spike", "diesel_surge", "idle_load_spike"])
                anomaly_type = str(atype)
                if atype == "elec_spike":
                    elec_kwh = round(elec_kwh * float(rng.uniform(1.45, 2.25)), 1)
                elif atype == "diesel_surge":
                    diesel_l = round(max(120.0, diesel_l * float(rng.uniform(2.0, 3.8))), 1)
                else:
                    # High electricity while production dropped sharply
                    prod_qty = round(max(1.0, prod_qty * 0.45), 2)
                    elec_kwh = round(elec_kwh * 1.35, 1)

            purchase_qty = max(10.0, round(prod_qty * 1150 * float(rng.normal(1.0, 0.10)), 1))
            if sup_unit == "tkm":
                purchase_qty = round(prod_qty * 1400 * float(rng.normal(1.0, 0.15)), 1)
            invoice_amt = round(purchase_qty * sup_price * float(rng.normal(1.0, 0.05)), 2)

            inv_no = f"SYN-{b_idx:04d}-{period.replace('-', '')}-{m_idx:02d}"

            # Inject missing-data indicators (~8%)
            has_missing_data = 0
            missing_field = ""
            p_qty_out = purchase_qty
            p_unit_out = sup_unit
            if rng.random() < 0.08:
                has_missing_data = 1
                mf = rng.choice(["purchase_quantity", "purchase_unit", "supplier_name"])
                missing_field = str(mf)
                if mf == "purchase_quantity":
                    p_qty_out = np.nan
                elif mf == "purchase_unit":
                    p_unit_out = ""

            # Inject potential duplicate indicator (~3%)
            is_duplicate_candidate = 1 if rng.random() < 0.03 else 0

            rows.append({
                "record_id": f"SYN-REC-{len(rows) + 1:05d}",
                "business_id": biz_id,
                "industry_category": ind_name,
                "msme_category": msme_cat,
                "city": city,
                "state": state,
                "reporting_period": period,
                "electricity_kwh": elec_kwh,
                "electricity_unit": "kWh",
                "prev_month_electricity_kwh": prev_elec if prev_elec is not None else elec_kwh,
                "diesel_litres": diesel_l,
                "petrol_litres": petrol_l,
                "lpg_kg": lpg_kg,
                "fuel_unit": "L (diesel/petrol), kg (LPG)",
                "production_quantity": prod_qty,
                "production_unit": "tonnes",
                "supplier_name": "" if missing_field == "supplier_name" else vendor_name,
                "supplier_category": sup_cat,
                "invoice_number": inv_no,
                "purchase_quantity": p_qty_out,
                "purchase_unit": p_unit_out,
                "invoice_amount_inr": invoice_amt,
                "has_missing_data": has_missing_data,
                "missing_field_label": missing_field,
                "is_duplicate_candidate": is_duplicate_candidate,
                "synthetic_anomaly_label": is_anomaly,
                "synthetic_anomaly_type": anomaly_type,
                "is_synthetic": True,
                "data_label": "SYNTHETIC_DEMO",
            })
            prev_elec = elec_kwh

    df = pd.DataFrame(rows)
    df.to_csv(OUT_CSV, index=False)

    meta = {
        "dataset_name": "Synthetic Indian MSME Activity Dataset",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "is_synthetic": True,
        "warning": "ALL 8,000 records are SYNTHETIC for development and controlled ML experiments only. Do NOT claim real-world survey accuracy.",
        "seed": seed,
        "total_records": int(len(df)),
        "businesses": n_businesses,
        "months_per_business": n_months,
        "anomaly_count": int(df["synthetic_anomaly_label"].sum()),
        "anomaly_rate_pct": round(float(df["synthetic_anomaly_label"].mean() * 100), 2),
        "missing_data_count": int(df["has_missing_data"].sum()),
        "duplicate_candidate_count": int(df["is_duplicate_candidate"].sum()),
        "output_path": str(OUT_CSV.relative_to(PROJECT_ROOT)),
        "columns": df.columns.tolist(),
    }
    OUT_META.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"Generated {len(df)} SYNTHETIC Indian MSME records -> {OUT_CSV.relative_to(PROJECT_ROOT)}")
    print(f"Anomalies: {meta['anomaly_count']} ({meta['anomaly_rate_pct']}%) | Missing: {meta['missing_data_count']} | Dup flags: {meta['duplicate_candidate_count']}")


if __name__ == "__main__":
    main()
