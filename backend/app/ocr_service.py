"""Python Document Extraction & OCR Service.
- PDF text extraction via `pypdf`
- Image preprocessing via `Pillow` (grayscale, autocontrast, sharpen)
- Tesseract OCR via `pytesseract` (reports honestly when Tesseract binary is absent)
- Structured field parsing for Indian MSME bills & invoices
"""
from __future__ import annotations

import io
import re
import shutil
from pathlib import Path
from typing import Optional

from PIL import Image, ImageOps, ImageFilter
from pypdf import PdfReader

from .config import TESSERACT_CMD
from .factors import find_factor_by_hsn

try:
    import pytesseract

    if TESSERACT_CMD:
        pytesseract.pytesseract.tesseract_cmd = TESSERACT_CMD
    _PYTESSERACT_IMPORTED = True
except Exception:
    pytesseract = None
    _PYTESSERACT_IMPORTED = False


def get_ocr_status() -> dict:
    binary = TESSERACT_CMD if (TESSERACT_CMD and Path(TESSERACT_CMD).exists()) else shutil.which("tesseract")
    return {
        "pypdf_available": True,
        "pillow_preprocessing_available": True,
        "pytesseract_installed": _PYTESSERACT_IMPORTED,
        "tesseract_binary_found": bool(binary),
        "tesseract_path": binary or None,
        "status_note": (
            "Server-side PDF text extraction & Tesseract OCR are active."
            if binary
            else "Server-side PDF/CSV text extraction is active. Tesseract binary is not installed on host — image OCR runs in-browser via Tesseract.js or requires installing Tesseract-OCR and setting TESSERACT_CMD."
        ),
    }


def _preprocess_image(data: bytes) -> Image.Image:
    img = Image.open(io.BytesIO(data))
    gray = ImageOps.grayscale(img)
    boosted = ImageOps.autocontrast(gray)
    sharpened = boosted.filter(ImageFilter.SHARPEN)
    return sharpened


def _clean_num(val: Optional[str]) -> Optional[float]:
    if not val:
        return None
    try:
        return float(re.sub(r"[,₹\s]", "", val))
    except ValueError:
        return None


def extract_from_bytes(file_bytes: bytes, file_name: str, category: str) -> dict:
    ext = Path(file_name).suffix.lower()
    raw_text = ""
    method = "manual"
    base_conf = 0
    extraction_warning = ""

    if ext == ".pdf":
        method = "pypdf_text"
        try:
            reader = PdfReader(io.BytesIO(file_bytes))
            pages = [(p.extract_text() or "") for p in reader.pages[:5]]
            raw_text = re.sub(r"\s+", " ", "\n".join(pages)).strip()
            base_conf = 90 if raw_text else 0
            if not raw_text:
                extraction_warning = "No embedded text layer found (possibly a scanned PDF). Enter fields manually or upload a clear JPG/PNG for OCR."
        except Exception as exc:
            extraction_warning = f"PDF parsing failed: {exc}"
            base_conf = 0

    elif ext in {".jpg", ".jpeg", ".png", ".webp"}:
        ocr_status = get_ocr_status()
        if ocr_status["tesseract_binary_found"] and pytesseract is not None:
            method = "pytesseract_ocr"
            try:
                processed = _preprocess_image(file_bytes)
                raw_text = re.sub(r"\s+", " ", pytesseract.image_to_string(processed)).strip()
                base_conf = 78 if raw_text else 0
                if not raw_text:
                    extraction_warning = "Tesseract OCR returned empty text; please enter fields manually."
            except Exception as exc:
                extraction_warning = f"Tesseract OCR failed: {exc}"
                base_conf = 0
        else:
            method = "image_preprocessing_only"
            try:
                _preprocess_image(file_bytes)  # verify valid image & preprocess readiness
                extraction_warning = (
                    "Image saved & preprocessed, but Tesseract binary is not installed on the Python host. "
                    "Use the frontend Tesseract.js OCR preview or install Tesseract-OCR for server-side OCR."
                )
            except Exception as exc:
                extraction_warning = f"Invalid image file: {exc}"
            base_conf = 0

    else:
        method = "plain_text"
        try:
            raw_text = re.sub(r"\s+", " ", file_bytes.decode("utf-8", errors="replace")).strip()
            base_conf = 92 if raw_text else 0
        except Exception as exc:
            extraction_warning = f"Text read failed: {exc}"

    return parse_structured_fields(raw_text, file_name, category, method, base_conf, extraction_warning)


def parse_structured_fields(
    raw_text: str,
    file_name: str,
    category: str,
    method: str,
    base_conf: int,
    extraction_warning: str = "",
) -> dict:
    t = raw_text.strip()

    inv_m = re.search(
        r"(?:invoice|bill|receipt|statement|inv)\s*(?:no\.?|number|#|ref\.?)\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-]*\d[A-Z0-9/\-]*)",
        t,
        re.I,
    ) or re.search(
        r"(?:invoice|bill|receipt|statement|inv)\s*[:\-]\s*([A-Z0-9][A-Z0-9/\-]*\d[A-Z0-9/\-]*)",
        t,
        re.I,
    )
    invoice_number = inv_m.group(1).strip() if inv_m else None

    date_m = re.search(r"(20\d{2}[\-/](?:0[1-9]|1[0-2])[\-/](?:0[1-9]|[12]\d|3[01]))", t)
    iso_period = re.search(r"(20\d{2})[\-/](0[1-9]|1[0-2])", t)
    month_m = re.search(r"(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s\-,]*(20\d{2})", t, re.I)
    cmap = {"jan": "01", "feb": "02", "mar": "03", "apr": "04", "may": "05", "jun": "06",
            "jul": "07", "aug": "08", "sep": "09", "oct": "10", "nov": "11", "dec": "12"}
    reporting_period = (
        f"{iso_period.group(1)}-{iso_period.group(2)}"
        if iso_period
        else f"{month_m.group(2)}-{cmap[month_m.group(1)[:3].lower()]}"
        if month_m
        else ""
    )
    invoice_date = date_m.group(1) if date_m else (f"{reporting_period}-01" if reporting_period else "")

    amt_m = re.search(
        r"(?:total|net\s*amount|amount\s*due|taxable\s*value|grand\s*total)[^0-9]{0,20}(?:rs\.?|inr|₹)?\s*([0-9][0-9,]{2,12}(?:\.\d{1,2})?)",
        t,
        re.I,
    ) or re.search(r"(?:₹|inr|rs\.?)\s*([0-9][0-9,]{2,12}(?:\.\d{1,2})?)", t, re.I)
    amount_inr = _clean_num(amt_m.group(1)) if amt_m else 0.0

    hsn_m = re.search(r"(?:hsn|sac)\s*(?:code|:)?\s*([0-9]{4,8})", t, re.I)
    hsn_code = hsn_m.group(1)[:4] if hsn_m else None

    qty: Optional[float] = None
    unit: Optional[str] = None
    if category == "electricity_bill":
        kwh_m = re.search(
            r"(?:units?\s*consumed|kwh\s*consumed|energy\s*units|consumption)[^0-9]{0,18}([0-9][0-9,]{1,9}(?:\.\d+)?)",
            t,
            re.I,
        ) or re.search(r"([0-9][0-9,]{2,9}(?:\.\d+)?)\s*kwh", t, re.I)
        if kwh_m:
            qty = _clean_num(kwh_m.group(1))
            unit = "kWh"
    else:
        q_m = re.search(
            r"(?:qty|quantity|net\s*wt|weight|volume|consumption)[^0-9]{0,15}([0-9][0-9,]{0,9}(?:\.\d+)?)\s*(kg|kgs|mt|tonnes?|tons?|litres?|ltrs?|kl|l|scm|sm3|tkm)?",
            t,
            re.I,
        ) or re.search(r"([0-9][0-9,]{1,8}(?:\.\d+)?)\s*(kg|kgs|mt|tonnes?|litres?|ltr|kl|scm|sm3|tkm)\b", t, re.I)
        if q_m:
            qty = _clean_num(q_m.group(1))
            raw_u = (q_m.group(2) or "").lower()
            if raw_u in {"mt", "tonne", "tonnes", "ton", "tons"}:
                unit = "tonnes"
            elif raw_u in {"kg", "kgs"}:
                unit = "kg"
            elif raw_u == "kl":
                unit = "kL"
            elif raw_u.startswith("ltr") or raw_u.startswith("lit") or raw_u == "l":
                unit = "L"
            elif raw_u in {"scm", "sm3"}:
                unit = "SCM"
            elif raw_u == "tkm":
                unit = "tkm"
            elif category in {"diesel_receipt", "petrol_receipt", "fuel_receipt"}:
                unit = "L"
            elif category == "lpg_invoice":
                unit = "kg"

    discom_m = re.search(
        r"\b(MSEDCL|Mahavitaran|BESCOM|TANGEDCO|TPDDL|Adani\s*Electricity|MGVCL|MNGL|BPCL|IOCL|HPCL|Indane|HP\s*Gas|Bharat\s*Gas)\b",
        t,
        re.I,
    )
    vendor_m = re.search(r"(?:vendor|supplier|seller|from)\s*[:\-]\s*([A-Za-z0-9 &.,()]{3,42})", t, re.I)
    vendor_name = (
        discom_m.group(1)
        if discom_m
        else vendor_m.group(1).strip()
        if vendor_m
        else ""
    )

    hsn_factor = find_factor_by_hsn(hsn_code)
    suggested_factor_id = None
    if category == "electricity_bill":
        suggested_factor_id = "ef-cea-v22"
    elif category == "diesel_receipt":
        suggested_factor_id = "ef-diesel"
    elif category == "petrol_receipt":
        suggested_factor_id = "ef-petrol"
    elif category == "lpg_invoice":
        suggested_factor_id = "ef-lpg"
    elif hsn_factor:
        suggested_factor_id = hsn_factor["factor_id"]

    def fld(key: str, label: str, val: Optional[str], required: bool) -> dict:
        sval = (val or "").strip()
        return {
            "key": key,
            "label": label,
            "value": sval,
            "confidence": min(98, max(0, base_conf)) if sval else 0,
            "required": required,
            "missing": required and not sval,
        }

    fields = [
        fld("vendor_name", "Supplier / Utility", vendor_name, True),
        fld("invoice_number", "Invoice / Bill No.", invoice_number, True),
        fld("invoice_date", "Invoice Date", invoice_date, False),
        fld("reporting_period", "Reporting Period (YYYY-MM)", reporting_period, True),
        fld("quantity", "Quantity / Units", str(qty) if qty is not None else "", True),
        fld("unit", "Unit of Measurement", unit, True),
        fld("amount_inr", "Amount (INR)", str(amount_inr) if amount_inr else "", False),
    ]
    if category == "purchase_invoice":
        fields.append(fld("hsn_code", "HSN / SAC Code", hsn_code, False))

    required_fields = [f for f in fields if f["required"]]
    present_req = sum(1 for f in required_fields if not f["missing"])
    completeness_pct = round((present_req / len(required_fields)) * 100) if required_fields else 100

    return {
        "extraction_method": method,
        "extraction_warning": extraction_warning,
        "raw_text_snippet": t[:400],
        "vendor_name": vendor_name,
        "invoice_number": invoice_number,
        "invoice_date": invoice_date,
        "reporting_period": reporting_period,
        "quantity": qty,
        "unit": unit,
        "amount_inr": amount_inr or 0.0,
        "hsn_code": hsn_code,
        "suggested_factor_id": suggested_factor_id,
        "extracted_fields": fields,
        "completeness_pct": completeness_pct,
        "missing_fields": [f["label"] for f in required_fields if f["missing"]],
        "ocr_confidence_note": (
            "Extraction confidence reflects text-parsing certainty only and does NOT prove the document is authentic or verified."
        ),
    }
