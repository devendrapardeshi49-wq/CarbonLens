"""Reusable Smart Data Validation & Unit Conversion Service.
Validates all 8 rules without silently discarding invalid inputs.
"""
from __future__ import annotations

from typing import Optional
from .schemas import ValidationIssue

# Safe unit conversion matrix -> (canonical_unit, multiplier_to_canonical)
UNIT_ALIASES: dict[str, tuple[str, float]] = {
    # Mass -> kg
    "kg": ("kg", 1.0),
    "kgs": ("kg", 1.0),
    "kilogram": ("kg", 1.0),
    "kilograms": ("kg", 1.0),
    "g": ("kg", 0.001),
    "gram": ("kg", 0.001),
    "t": ("kg", 1000.0),
    "mt": ("kg", 1000.0),
    "tonne": ("kg", 1000.0),
    "tonnes": ("kg", 1000.0),
    "ton": ("kg", 1000.0),
    "tons": ("kg", 1000.0),
    # Volume -> L
    "l": ("L", 1.0),
    "litre": ("L", 1.0),
    "litres": ("L", 1.0),
    "liter": ("L", 1.0),
    "liters": ("L", 1.0),
    "ltr": ("L", 1.0),
    "ltrs": ("L", 1.0),
    "kl": ("L", 1000.0),
    "kilolitre": ("L", 1000.0),
    "kilolitres": ("L", 1000.0),
    # Electricity -> kWh
    "kwh": ("kWh", 1.0),
    "unit": ("kWh", 1.0),
    "units": ("kWh", 1.0),
    "mwh": ("kWh", 1000.0),
    # Gas volume -> SCM
    "scm": ("SCM", 1.0),
    "sm3": ("SCM", 1.0),
    # Freight -> tkm
    "tkm": ("tkm", 1.0),
    "tonne-km": ("tkm", 1.0),
    "ton-km": ("tkm", 1.0),
    # Spend -> INR
    "inr": ("INR", 1.0),
    "rs": ("INR", 1.0),
    "₹": ("INR", 1.0),
}


def normalize_unit(quantity: float, unit: str) -> tuple[Optional[float], Optional[str], str]:
    """Converts common Indian industrial units to canonical emission factor units."""
    key = unit.strip().lower()
    if key not in UNIT_ALIASES:
        return None, None, f"Unrecognized unit '{unit}'."
    canonical, mult = UNIT_ALIASES[key]
    converted = quantity * mult
    note = ""
    if mult != 1.0 or unit.strip() != canonical:
        note = f"Converted {quantity:g} {unit} → {converted:g} {canonical} (×{mult:g})."
    return converted, canonical, note


def validate_calculation_input(
    *,
    activity_quantity: Optional[float],
    activity_unit: Optional[str],
    reporting_period: Optional[str],
    factor: Optional[dict],
    document_reference: Optional[str] = None,
    existing_doc_refs: Optional[set[str]] = None,
) -> tuple[list[ValidationIssue], Optional[float], Optional[str], str]:
    """Runs Smart Data Validation rules 1–7 on a calculation request."""
    issues: list[ValidationIssue] = []
    conv_qty: Optional[float] = None
    conv_unit: Optional[str] = None
    conv_note = ""

    # 1. Missing activity quantity
    if activity_quantity is None:
        issues.append(
            ValidationIssue(
                code="MISSING_QUANTITY",
                severity="error",
                field="activity_quantity",
                message="Activity quantity is missing.",
                suggested_fix="Provide a numeric quantity from the utility bill or invoice.",
            )
        )
    # 3. Negative quantity check
    elif activity_quantity < 0:
        issues.append(
            ValidationIssue(
                code="NEGATIVE_QUANTITY",
                severity="error",
                field="activity_quantity",
                message=f"Negative quantity ({activity_quantity}) is invalid for emission calculations.",
                suggested_fix="Enter a non-negative consumption or purchase value.",
            )
        )

    # 2. Missing unit check
    if not activity_unit or not activity_unit.strip():
        issues.append(
            ValidationIssue(
                code="MISSING_UNIT",
                severity="error",
                field="activity_unit",
                message="Activity unit of measurement is missing.",
                suggested_fix="Specify unit (e.g., kWh, L, kL, kg, tonnes, SCM, tkm, or INR).",
            )
        )

    # 6. Missing reporting period
    if not reporting_period or not reporting_period.strip():
        issues.append(
            ValidationIssue(
                code="MISSING_PERIOD",
                severity="warning",
                field="reporting_period",
                message="Reporting period is missing (expected YYYY-MM).",
                suggested_fix="Assign the billing or invoice month (e.g., 2026-12).",
            )
        )

    # 5. Missing emission factor
    if factor is None:
        issues.append(
            ValidationIssue(
                code="MISSING_FACTOR",
                severity="error",
                field="emission_factor_id",
                message="No authoritative emission factor matched. Calculation marked INCOMPLETE.",
                suggested_fix="Select a valid factor ID from /api/emission-factors. CarbonLens will never fabricate a factor.",
            )
        )
    elif factor.get("verification_status") == "UNVERIFIED":
        issues.append(
            ValidationIssue(
                code="UNVERIFIED_FACTOR",
                severity="warning",
                field="emission_factor_id",
                message=f"Factor '{factor['factor_id']}' is marked UNVERIFIED ({factor['source']}).",
                suggested_fix="Replace with a supplier EPD or audited primary factor when available.",
            )
        )

    # 4. Unit conversion & compatibility check
    if activity_quantity is not None and activity_quantity >= 0 and activity_unit and activity_unit.strip():
        c_qty, c_unit, c_note = normalize_unit(activity_quantity, activity_unit)
        if c_unit is None:
            issues.append(
                ValidationIssue(
                    code="UNKNOWN_UNIT",
                    severity="error",
                    field="activity_unit",
                    message=c_note,
                    suggested_fix="Use one of: kWh, MWh, L, kL, kg, tonnes (t/MT), SCM, tkm, or INR.",
                )
            )
        else:
            conv_qty, conv_unit, conv_note = c_qty, c_unit, c_note
            if factor is not None and c_unit != factor["unit"]:
                issues.append(
                    ValidationIssue(
                        code="INCOMPATIBLE_UNIT",
                        severity="error",
                        field="activity_unit",
                        message=f"Incompatible unit: got '{activity_unit}' (normalized '{c_unit}'), but factor '{factor['factor_id']}' requires '{factor['unit']}'.",
                        suggested_fix=f"Provide activity quantity compatible with '{factor['unit']}' or select a matching factor.",
                    )
                )

    # 7. Duplicate document reference warning
    if document_reference and existing_doc_refs:
        if document_reference.strip().upper() in existing_doc_refs:
            issues.append(
                ValidationIssue(
                    code="DUPLICATE_REFERENCE",
                    severity="warning",
                    field="document_reference",
                    message=f"Document reference '{document_reference}' already exists in calculations.",
                    suggested_fix="Verify this is not a duplicate entry to avoid double counting.",
                )
            )

    return issues, conv_qty, conv_unit, conv_note


def validate_suppliers(suppliers: list[dict]) -> list[ValidationIssue]:
    """Rule 8: Check incomplete supplier records."""
    issues: list[ValidationIssue] = []
    for idx, sup in enumerate(suppliers, start=1):
        name = (sup.get("name") or "").strip()
        if not name:
            issues.append(
                ValidationIssue(
                    code="INCOMPLETE_SUPPLIER",
                    severity="warning",
                    field=f"suppliers[{idx}].name",
                    message=f"Supplier #{idx} is missing a name.",
                    suggested_fix="Enter supplier legal/trade name.",
                )
            )
        if not (sup.get("purchase_category") or "").strip():
            issues.append(
                ValidationIssue(
                    code="INCOMPLETE_SUPPLIER",
                    severity="warning",
                    field=f"suppliers[{idx}].purchase_category",
                    message=f"Supplier '{name or idx}' is missing purchase category.",
                    suggested_fix="Select material/service category for Scope 3 mapping.",
                )
            )
        if sup.get("purchase_quantity") is not None and not (sup.get("purchase_unit") or "").strip():
            issues.append(
                ValidationIssue(
                    code="MISSING_UNIT",
                    severity="warning",
                    field=f"suppliers[{idx}].purchase_unit",
                    message=f"Supplier '{name or idx}' has quantity without a unit.",
                    suggested_fix="Add unit (kg, tonnes, L, tkm, etc.).",
                )
            )
    return issues
