"""Direct Dataset Inspector for CarbonLens (Prompt 3, Section 1).
Reads the 4 original downloaded resources in `datasets/` strictly read-only,
records SHA256 hashes, inspects sheets/columns/dtypes/units/missing/duplicates,
extracts PDF metadata & Scope 3 overview, and writes a structured inventory report
to `datasets/reports/dataset_inventory.json`.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import openpyxl
import pandas as pd
from pypdf import PdfReader

PROJECT_ROOT = Path(__file__).resolve().parents[3]
DATASETS_DIR = PROJECT_ROOT / "datasets"
REPORT_PATH = DATASETS_DIR / "reports" / "dataset_inventory.json"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_lf_normalized(path: Path) -> str:
    """Cross-platform content SHA256 for text/CSV files (normalizes CRLF/CR to LF)."""
    raw = path.read_bytes().replace(b"\r\n", b"\n").replace(b"\r", b"\n")
    return hashlib.sha256(raw).hexdigest()


def inspect_cea_xlsx(path: Path) -> dict:
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    sheet_summaries = []
    for name in wb.sheetnames:
        ws = wb[name]
        sample_rows = []
        row_count = 0
        for row in ws.iter_rows(values_only=True):
            row_count += 1
            if len(sample_rows) < 12 and any(v is not None for v in row):
                sample_rows.append([str(v)[:60] if v is not None else "" for v in row[:12]])
        sheet_summaries.append({
            "sheet_name": name,
            "approx_rows": row_count,
            "sample_non_empty_rows": sample_rows[:6],
        })
    wb.close()
    return {
        "sheets": sheet_summaries,
        "sheet_count": len(sheet_summaries),
    }


def inspect_efdb(path: Path) -> dict:
    # File is named EFDB_output.xlsx.xls — detect true container format by magic bytes
    magic = path.read_bytes()[:8]
    is_zip_xlsx = magic[:2] == b"PK"
    is_ole_xls = magic[:4] == b"\xd0\xcf\x11\xe0"

    info = {
        "true_container": "xlsx (zip)" if is_zip_xlsx else "xls (OLE2)" if is_ole_xls else f"unknown ({magic.hex()})",
        "sheets": [],
    }
    try:
        engine = "openpyxl" if is_zip_xlsx else "xlrd"
        xl = pd.ExcelFile(path, engine=engine)
        for sheet in xl.sheet_names:
            df = xl.parse(sheet, nrows=2000)
            info["sheets"].append({
                "sheet_name": sheet,
                "sampled_rows": int(len(df)),
                "columns": [str(c) for c in df.columns.tolist()],
                "dtypes": {str(k): str(v) for k, v in df.dtypes.items()},
                "missing_counts_sample": {str(k): int(v) for k, v in df.isna().sum().items()},
                "duplicate_rows_sample": int(df.duplicated().sum()),
                "head_3": df.head(3).fillna("").astype(str).to_dict(orient="records"),
            })
        # Count total rows quickly for first sheet
        full_df = xl.parse(xl.sheet_names[0])
        info["total_rows_sheet_0"] = int(len(full_df))
        info["total_duplicates_sheet_0"] = int(full_df.duplicated().sum())
    except Exception as exc:
        info["error"] = str(exc)
    return info


def inspect_steel_csv(path: Path) -> dict:
    df = pd.read_csv(path)
    return {
        "rows": int(len(df)),
        "columns": df.columns.tolist(),
        "dtypes": {k: str(v) for k, v in df.dtypes.items()},
        "missing_counts": {k: int(v) for k, v in df.isna().sum().items()},
        "duplicate_rows": int(df.duplicated().sum()),
        "date_range": {
            "first": str(df.iloc[0]["date"]) if "date" in df.columns else None,
            "last": str(df.iloc[-1]["date"]) if "date" in df.columns else None,
        },
        "numeric_summary": {
            col: {
                "min": round(float(df[col].min()), 4),
                "max": round(float(df[col].max()), 4),
                "mean": round(float(df[col].mean()), 4),
                "median": round(float(df[col].median()), 4),
            }
            for col in df.select_dtypes("number").columns
        },
        "categorical_values": {
            col: df[col].value_counts().head(10).to_dict()
            for col in df.select_dtypes(exclude="number").columns
            if col != "date"
        },
    }


def inspect_ghg_pdf(path: Path) -> dict:
    reader = PdfReader(str(path))
    num_pages = len(reader.pages)
    meta = {str(k): str(v) for k, v in (reader.metadata or {}).items()}
    toc_snippets = []
    scope3_categories_found = []

    for i in range(min(num_pages, 15)):
        txt = (reader.pages[i].extract_text() or "").strip()
        if i in {0, 1, 2, 4, 5, 6}:
            toc_snippets.append({"page": i + 1, "preview": " ".join(txt.split())[:500]})

    # Scan for Scope 3 category titles
    full_head = "\n".join((reader.pages[i].extract_text() or "") for i in range(min(num_pages, 60)))
    for cat_num in range(1, 16):
        if f"Category {cat_num}" in full_head:
            scope3_categories_found.append(f"Category {cat_num}")

    return {
        "pages": num_pages,
        "metadata": meta,
        "sample_pages": toc_snippets,
        "scope3_category_mentions_first_60_pages": scope3_categories_found,
    }


def main() -> None:
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    files = sorted([p for p in DATASETS_DIR.iterdir() if p.is_file()])
    inventory = {
        "inspected_at": datetime.now(timezone.utc).isoformat(),
        "datasets_dir": "datasets/",
        "total_files": len(files),
        "files": [],
    }

    for path in files:
        entry = {
            "file_name": path.name,
            "format": path.suffix.lower().lstrip("."),
            "size_bytes": path.stat().st_size,
            "size_mb": round(path.stat().st_size / (1024 * 1024), 2),
            "sha256": sha256_file(path),
            "inspection_status": "OK",
        }
        if path.suffix.lower() in {".csv", ".txt"}:
            entry["sha256_lf_normalized"] = sha256_lf_normalized(path)
        try:
            low = path.name.lower()
            if "baseline_carbon_dioxide" in low or "version_22" in low:
                entry["identified_resource"] = "CEA CO2 Baseline Database for the Indian Power Sector (Version 22.0)"
                entry["suitable_purpose"] = "Authoritative Indian Scope 2 grid electricity emission factors (tCO2/MWh = kg CO2/kWh)."
                entry["details"] = inspect_cea_xlsx(path)
            elif "efdb" in low:
                entry["identified_resource"] = "IPCC Emission Factor Database (EFDB Export)"
                entry["suitable_purpose"] = "Authoritative IPCC fuel combustion emission factor lookup & cross-verification (Scope 1)."
                entry["details"] = inspect_efdb(path)
            elif "steel_industry" in low:
                entry["identified_resource"] = "UCI Steel Industry Energy Consumption Dataset (15-min plant load telemetry)"
                entry["suitable_purpose"] = "ML training for energy anomaly detection & forecasting ONLY — NOT an Indian emission factor database."
                entry["details"] = inspect_steel_csv(path)
            elif "corporate-value-chain" in low or path.suffix.lower() == ".pdf":
                entry["identified_resource"] = "GHG Protocol Corporate Value Chain (Scope 3) Accounting & Reporting Standard"
                entry["suitable_purpose"] = "Scope 3 methodology guidance (category definitions, allocation, data quality, double-counting rules)."
                entry["details"] = inspect_ghg_pdf(path)
            else:
                entry["identified_resource"] = "Unclassified file"
                entry["suitable_purpose"] = "Manual inspection needed"
        except Exception as exc:
            entry["inspection_status"] = f"ERROR: {exc}"

        inventory["files"].append(entry)

    REPORT_PATH.write_text(json.dumps(inventory, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Inspected {len(files)} dataset files. Report saved to datasets/reports/dataset_inventory.json")
    for f in inventory["files"]:
        print(f" - {f['file_name']} | {f['size_mb']} MB | {f['inspection_status']} | {f.get('identified_resource')}")


if __name__ == "__main__":
    main()
