"""Python Document Extraction & OCR Service.
- PDF text extraction via `pypdf`
- Image preprocessing via `Pillow` (grayscale, autocontrast, sharpen)
- Tesseract OCR via `pytesseract` (reports honestly when Tesseract binary is absent)
- Structured field parsing for Indian MSME bills & invoices
"""
from __future__ import annotations

import base64
import io
import json
import mimetypes
import re
import shutil
import urllib.error
import urllib.request
from pathlib import Path
from typing import Optional

from PIL import Image, ImageOps, ImageFilter
from pypdf import PdfReader

from .config import GEMINI_API_KEY, OPENAI_API_KEY, TESSERACT_CMD, VISION_OCR_MODEL
from .factors import find_factor_by_hsn

try:
    import pytesseract

    if TESSERACT_CMD:
        pytesseract.pytesseract.tesseract_cmd = TESSERACT_CMD
    _PYTESSERACT_IMPORTED = True
except Exception:
    pytesseract = None
    _PYTESSERACT_IMPORTED = False


def _get_vision_provider() -> Optional[str]:
    if GEMINI_API_KEY:
        return "gemini"
    if OPENAI_API_KEY:
        return "openai"
    return None


def get_ocr_status() -> dict:
    binary = TESSERACT_CMD if (TESSERACT_CMD and Path(TESSERACT_CMD).exists()) else shutil.which("tesseract")
    vision_provider = _get_vision_provider()
    return {
        "pypdf_available": True,
        "pillow_preprocessing_available": True,
        "pytesseract_installed": _PYTESSERACT_IMPORTED,
        "tesseract_binary_found": bool(binary),
        "tesseract_path": binary or None,
        "vision_api_configured": bool(vision_provider),
        "vision_provider": vision_provider,
        "status_note": (
            f"Server-side Vision API ({vision_provider}) is active for PDF/JPG electricity bill extraction."
            if vision_provider
            else "Server-side PDF/CSV text extraction is active. Set GEMINI_API_KEY or OPENAI_API_KEY in backend/.env for Vision API extraction on PDF/JPG electricity bills."
        ),
    }


def _extract_json_object(text: str) -> Optional[dict]:
    cleaned = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, re.S | re.I)
    if fence:
        cleaned = fence.group(1)
    else:
        brace = re.search(r"(\{.*\})", cleaned, re.S)
        if brace:
            cleaned = brace.group(1)
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


def _call_vision_electricity_ocr(file_bytes: bytes, file_name: str) -> tuple[Optional[dict], str]:
    """Server-side Vision API call for Indian electricity bills (PDF/JPG/PNG/WEBP).
    Returns (parsed_dict_or_none, warning_message). Never exposes API keys in errors.
    """
    provider = _get_vision_provider()
    if not provider:
        return None, ""

    ext = Path(file_name).suffix.lower()
    mime = mimetypes.guess_type(file_name)[0] or (
        "application/pdf" if ext == ".pdf" else "image/jpeg"
    )
    b64 = base64.b64encode(file_bytes).decode("ascii")
    prompt = (
        "Extract electricity bill details from this Indian utility bill. "
        "Respond with ONLY a single JSON object (no markdown, no explanation) with keys: "
        '{"units_kwh": number or null, "amount_inr": number or null, '
        '"tariff_inr_per_kwh": number or null, "power_factor": number or null, '
        '"consumer_number": string, "meter_number": string, '
        '"billing_month": "YYYY-MM" or "", "utility_name": string, '
        '"bill_number": string, "confidence": integer 0-100}. '
        "Do not guess missing numbers; use null or empty string if unreadable."
    )

    try:
        if provider == "gemini":
            model = VISION_OCR_MODEL or "gemini-2.0-flash"
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={GEMINI_API_KEY}"
            body = {
                "contents": [
                    {
                        "parts": [
                            {"text": prompt},
                            {"inline_data": {"mime_type": mime, "data": b64}},
                        ]
                    }
                ],
                "generationConfig": {"temperature": 0.0, "responseMimeType": "application/json"},
            }
            req = urllib.request.Request(
                url,
                data=json.dumps(body).encode("utf-8"),
                method="POST",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=25) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
            text_out = (
                raw.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
            )
            parsed = _extract_json_object(text_out)
            if not parsed:
                return None, "Gemini Vision returned unreadable output; enter fields manually."
            parsed["_provider"] = "vision_api_gemini"
            return parsed, ""

        # OpenAI Vision (images only; PDFs fall back to pypdf)
        if ext == ".pdf":
            return None, "OpenAI Vision image OCR skips raw PDF binary; falling back to PDF text parser."
        model = VISION_OCR_MODEL or "gpt-4o-mini"
        body = {
            "model": model,
            "temperature": 0,
            "response_format": {"type": "json_object"},
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}},
                    ],
                }
            ],
        }
        req = urllib.request.Request(
            "https://api.openai.com/v1/chat/completions",
            data=json.dumps(body).encode("utf-8"),
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {OPENAI_API_KEY}",
            },
        )
        with urllib.request.urlopen(req, timeout=25) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        text_out = raw.get("choices", [{}])[0].get("message", {}).get("content", "")
        parsed = _extract_json_object(text_out)
        if not parsed:
            return None, "OpenAI Vision returned unreadable output; enter fields manually."
        parsed["_provider"] = "vision_api_openai"
        return parsed, ""
    except urllib.error.HTTPError as exc:
        return None, f"Vision OCR API error (HTTP {exc.code}); enter fields manually."
    except Exception:
        return None, "Vision OCR API request failed; enter fields manually."


def _build_vision_electricity_result(parsed: dict, file_name: str) -> dict:
    units_raw = parsed.get("units_kwh")
    amt_raw = parsed.get("amount_inr")
    tariff_raw = parsed.get("tariff_inr_per_kwh")
    pf_raw = parsed.get("power_factor")
    qty = _clean_num(str(units_raw)) if units_raw is not None else None
    amount_inr = _clean_num(str(amt_raw)) if amt_raw is not None else 0.0
    tariff_val = _clean_num(str(tariff_raw)) if tariff_raw is not None else None
    if tariff_val is None and qty and qty > 0 and amount_inr and amount_inr > 0:
        tariff_val = round(amount_inr / qty, 2)
    pf_val = _clean_num(str(pf_raw)) if pf_raw is not None else None
    if pf_val is not None and not (0.1 <= pf_val <= 1.0):
        pf_val = None
    billing_month = str(parsed.get("billing_month") or "").strip()
    if billing_month and not re.match(r"^20\d{2}-(0[1-9]|1[0-2])$", billing_month):
        billing_month = ""
    vendor_name = str(parsed.get("utility_name") or "").strip()
    invoice_number = str(parsed.get("bill_number") or "").strip() or None
    consumer_number = str(parsed.get("consumer_number") or "").strip()
    meter_number = str(parsed.get("meter_number") or "").strip()
    conf = int(max(0, min(100, float(parsed.get("confidence") or 75))))
    method = str(parsed.get("_provider") or "vision_api")

    def fld(key: str, label: str, val: Optional[str], required: bool) -> dict:
        sval = (val or "").strip()
        return {
            "key": key,
            "label": label,
            "value": sval,
            "confidence": conf if sval else 0,
            "required": required,
            "missing": required and not sval,
        }

    fields = [
        fld("vendor_name", "Supplier / Utility", vendor_name, True),
        fld("invoice_number", "Invoice / Bill No.", invoice_number, True),
        fld("invoice_date", "Invoice Date", f"{billing_month}-01" if billing_month else "", False),
        fld("reporting_period", "Billing Month (YYYY-MM)", billing_month, True),
        fld("quantity", "Units Consumed (kWh)", str(qty) if qty is not None else "", True),
        fld("unit", "Unit of Measurement", "kWh" if qty is not None else "", True),
        fld("amount_inr", "Amount (INR)", str(amount_inr) if amount_inr else "", True),
        fld("tariff_inr_per_kwh", "Effective Tariff (INR/kWh)", str(tariff_val) if tariff_val is not None else "", False),
        fld("power_factor", "Power Factor (PF)", str(pf_val) if pf_val is not None else "", False),
        fld("consumer_number", "Consumer / Account No.", consumer_number, False),
        fld("meter_number", "Meter Number", meter_number, False),
    ]
    required_fields = [f for f in fields if f["required"]]
    missing = [f["label"] for f in required_fields if f["missing"]]
    completeness_pct = round(((len(required_fields) - len(missing)) / len(required_fields)) * 100)

    return {
        "extraction_method": method,
        "extraction_warning": (
            f"Verify extracted fields before confirming ({len(missing)} missing)." if missing else ""
        ),
        "raw_text_snippet": json.dumps(
            {k: v for k, v in parsed.items() if not k.startswith("_")},
            ensure_ascii=False,
        ),
        "vendor_name": vendor_name,
        "invoice_number": invoice_number,
        "invoice_date": f"{billing_month}-01" if billing_month else "",
        "reporting_period": billing_month,
        "quantity": qty,
        "unit": "kWh" if qty is not None else None,
        "amount_inr": amount_inr or 0.0,
        "tariff_inr_per_kwh": tariff_val,
        "power_factor": pf_val,
        "consumer_number": consumer_number,
        "meter_number": meter_number,
        "fuel_type": "",
        "confidence": conf,
        "hsn_code": None,
        "suggested_factor_id": "ef-cea-v22",
        "extracted_fields": fields,
        "completeness_pct": completeness_pct,
        "missing_fields": missing,
        "ocr_confidence_note": (
            "Extracted via server-side Vision API. Always review and confirm values — only confirmed bills feed Carbon per Order and Trust Score."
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

    # Try server-side Vision/OCR API FIRST for PDF/JPG/PNG electricity bills when configured
    if category == "electricity_bill" and ext in {".pdf", ".jpg", ".jpeg", ".png", ".webp"}:
        vision_parsed, vision_warn = _call_vision_electricity_ocr(file_bytes, file_name)
        if vision_parsed is not None:
            return _build_vision_electricity_result(vision_parsed, file_name)
        if vision_warn:
            extraction_warning = vision_warn

    if ext == ".pdf":
        method = "pypdf_text"
        try:
            reader = PdfReader(io.BytesIO(file_bytes))
            pages = [(p.extract_text() or "") for p in reader.pages[:5]]
            raw_text = re.sub(r"\s+", " ", "\n".join(pages)).strip()
            base_conf = 90 if raw_text else 0
            if not raw_text:
                extraction_warning = (
                    (extraction_warning + " ") if extraction_warning else ""
                ) + "No embedded text layer found (possibly a scanned PDF). Enter fields manually or set GEMINI_API_KEY on the server."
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

    pf_m = re.search(r"(?:power\s*factor|avg\.?\s*pf|\bpf\b)[^0-9]{0,12}(0\.\d{1,3}|1\.00?)", t, re.I)
    power_factor = _clean_num(pf_m.group(1)) if pf_m else None
    if power_factor is not None and not (0.1 <= power_factor <= 1.0):
        power_factor = None

    tariff_m = re.search(r"(?:tariff|rate\s*per\s*unit|energy\s*charge\s*rate)[^0-9]{0,15}(?:rs\.?|inr|₹)?\s*([0-9]{1,3}(?:\.\d{1,2})?)\s*(?:/\s*kwh|/unit)?", t, re.I)
    tariff_inr_per_kwh = _clean_num(tariff_m.group(1)) if tariff_m else None

    consumer_m = re.search(r"(?:consumer\s*(?:no|number|id)|account\s*(?:no|number|id)|ca\s*no\.?)[:#\s\-]*([A-Z0-9\-/]{5,24})", t, re.I)
    consumer_number = consumer_m.group(1).strip() if consumer_m else ""
    meter_m = re.search(r"(?:meter\s*(?:no|number|id)|mtr\.?\s*no\.?)[:#\s\-]*([A-Z0-9\-/]{4,24})", t, re.I)
    meter_number = meter_m.group(1).strip() if meter_m else ""
    fuel_type = ""
    if category == "diesel_receipt" or re.search(r"\b(hsd|diesel)\b", t, re.I):
        fuel_type = "diesel"
    elif category == "petrol_receipt" or re.search(r"\b(petrol|ms\s*fuel|motor\s*spirit)\b", t, re.I):
        fuel_type = "petrol"
    elif category == "lpg_invoice" or re.search(r"\blpg\b", t, re.I):
        fuel_type = "lpg"
    elif re.search(r"\b(png|natural\s*gas)\b", t, re.I):
        fuel_type = "png"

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
        "tariff_inr_per_kwh": tariff_inr_per_kwh,
        "power_factor": power_factor,
        "consumer_number": consumer_number,
        "meter_number": meter_number,
        "fuel_type": fuel_type,
        "confidence": min(98, max(0, base_conf)),
        "hsn_code": hsn_code,
        "suggested_factor_id": suggested_factor_id,
        "extracted_fields": fields,
        "completeness_pct": completeness_pct,
        "missing_fields": [f["label"] for f in required_fields if f["missing"]],
        "ocr_confidence_note": (
            "Extraction confidence reflects text-parsing certainty only and does NOT prove the document is authentic or verified."
        ),
    }
