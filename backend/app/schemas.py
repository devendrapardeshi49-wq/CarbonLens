"""Pydantic schemas aligned with the 7 MongoDB collections:
businesses, documents, extracted_records, suppliers,
emission_factors, carbon_calculations, reporting_periods.
"""
from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field

MSMECategory = Literal["Micro", "Small", "Medium"]
ScopeType = Literal["Scope 1", "Scope 2", "Scope 3"]
VerificationStatus = Literal["VERIFIED", "UNVERIFIED"]
DocumentCategory = Literal[
    "electricity_bill",
    "diesel_receipt",
    "petrol_receipt",
    "lpg_invoice",
    "fuel_receipt",
    "purchase_invoice",
    "supplier_document",
]
ReviewStatus = Literal["pending_review", "approved", "rejected", "needs_manual_review", "duplicate_flagged"]


class SupplierIn(BaseModel):
    id: Optional[str] = None
    business_id: Optional[str] = None
    name: str = Field(..., min_length=1)
    gstin: Optional[str] = None
    supplier_category: str = "Raw Material Supplier"
    purchase_category: str = "Purchased Goods (Cat 1)"
    material: str = ""
    purchase_quantity: Optional[float] = Field(default=None, ge=0)
    purchase_unit: Optional[str] = None
    annual_spend_inr: float = Field(default=0, ge=0)
    has_carbon_data: bool = False
    cts_score: Optional[int] = None


class BusinessProfileIn(BaseModel):
    business_id: Optional[str] = None
    business_name: str = Field(..., min_length=2)
    registration_number: Optional[str] = ""
    owner_name: str = ""
    email: str = ""
    gstin: Optional[str] = ""
    udyam_number: Optional[str] = ""
    industry_type: str = Field(..., min_length=2)
    msme_category: MSMECategory = "Small"
    city: str = Field(..., min_length=1)
    state: str = "Maharashtra"
    employees: int = Field(default=1, ge=1)
    turnover_range: str = "₹5 Cr – ₹25 Cr"
    annual_turnover_inr: float = Field(default=0, ge=0)
    reporting_period: str = "2026-12"
    # Operational energy & fuel
    electricity_kwh: float = Field(default=0, ge=0)
    electricity_unit: str = "kWh"
    electricity_tariff_inr: float = Field(default=9.2, gt=0)
    power_factor: float = Field(default=0.95, gt=0, le=1.0)
    diesel_litres: float = Field(default=0, ge=0)
    petrol_litres: float = Field(default=0, ge=0)
    lpg_kg: float = Field(default=0, ge=0)
    png_scm: float = Field(default=0, ge=0)
    production_quantity: float = Field(default=0, ge=0)
    production_unit: str = "tonnes"
    roof_area_sq_ft: float = Field(default=0, ge=0)
    not_applicable_categories: dict[str, str] = Field(default_factory=dict)
    suppliers: list[SupplierIn] = Field(default_factory=list)


class ExtractedFieldModel(BaseModel):
    key: str
    label: str
    value: str = ""
    confidence: int = Field(default=0, ge=0, le=100)
    required: bool = False
    missing: bool = False


class DocumentReviewIn(BaseModel):
    review_status: ReviewStatus
    reviewer_note: Optional[str] = ""
    vendor_name: Optional[str] = None
    invoice_number: Optional[str] = None
    invoice_date: Optional[str] = None
    reporting_period: Optional[str] = None
    amount_inr: Optional[float] = Field(default=None, ge=0)
    quantity: Optional[float] = None
    unit: Optional[str] = None
    hsn_code: Optional[str] = None
    line_item_description: Optional[str] = None
    emission_factor_id: Optional[str] = None
    extracted_fields: Optional[list[ExtractedFieldModel]] = None


class ValidationIssue(BaseModel):
    code: str
    severity: Literal["error", "warning"]
    field: str
    message: str
    suggested_fix: str


class CalculationRequest(BaseModel):
    business_id: Optional[str] = "biz-default"
    reporting_period: Optional[str] = ""
    emission_scope: Optional[ScopeType] = None
    activity_category: str = Field(..., min_length=1)
    source_name: Optional[str] = ""
    activity_quantity: Optional[float] = None
    activity_unit: Optional[str] = None
    emission_factor_id: Optional[str] = None
    cost_inr: float = Field(default=0, ge=0)
    document_id: Optional[str] = None
    document_reference: Optional[str] = None
    notes: Optional[str] = ""


class CalculationRecord(BaseModel):
    id: str
    business_id: str
    reporting_period: str
    emission_scope: ScopeType
    activity_category: str
    source_name: str
    activity_quantity: float
    activity_unit: str
    normalized_quantity: float
    normalized_unit: str
    conversion_note: str = ""
    emission_factor_id: Optional[str] = None
    emission_factor: Optional[float] = None
    emission_factor_unit: Optional[str] = None
    emission_factor_source: Optional[str] = None
    emission_factor_version: Optional[str] = None
    emission_factor_year: Optional[str] = None
    verification_status: VerificationStatus = "UNVERIFIED"
    calculated_co2e_kg: Optional[float] = None
    calculated_co2e_tonnes: Optional[float] = None
    status: Literal["completed", "incomplete"] = "completed"
    cost_inr: float = 0
    document_id: Optional[str] = None
    document_reference: Optional[str] = None
    calculation_timestamp: str
    warnings: list[ValidationIssue] = Field(default_factory=list)
    notes: str = ""
