export type MSMECategory = 'Micro' | 'Small' | 'Medium';

export type ScopeType = 'Scope 1' | 'Scope 2' | 'Scope 3';

export type VerificationStatus = 'VERIFIED' | 'UNVERIFIED';

export type DocumentCategory =
  | 'electricity_bill'
  | 'fuel_receipt'
  | 'purchase_invoice'
  | 'supplier_document';

export type DocumentStatus =
  | 'processed'
  | 'needs_review'
  | 'duplicate_flagged'
  | 'processing';

export type DataQualityTier = 'primary' | 'hybrid' | 'spend_proxy';

export type LanguageCode = 'en' | 'hi' | 'mr';

export type DifficultyLevel = 'Low' | 'Medium' | 'High';

export type PriorityLevel = 'Critical' | 'High' | 'Medium' | 'Low';

export type TaskStatus = 'Not Started' | 'In Progress' | 'Completed';

export type ExtractionMethod =
  | 'pdf_text'
  | 'image_ocr'
  | 'csv_text'
  | 'demo_sample'
  | 'manual'
  | 'vision_api_gemini'
  | 'vision_api_openai'
  | 'pypdf_text'
  | 'pytesseract_ocr';

export interface SupplierSummary {
  id: string;
  name: string;
  gstin: string;
  supplierCategory?: string;
  purchaseCategory?: string;
  material: string;
  purchaseQuantity?: number;
  purchaseUnit?: string;
  annualSpendInr: number;
  hasCarbonData: boolean;
  ctsScore?: number;
}

export interface BusinessProfile {
  businessId?: string;
  businessName: string;
  businessType?: string;
  registrationNumber?: string;
  ownerName: string;
  email: string;
  gstin: string;
  udyamNumber: string;
  industryType: string;
  msmeCategory: MSMECategory;
  city: string;
  state: string;
  employees: number;
  turnoverRange: string;
  annualTurnoverInr: number;
  reportingPeriod?: string;
  monthlyElectricityKwh: number;
  electricityTariffInr: number;
  powerFactor: number;
  monthlyDieselLitres: number;
  monthlyPetrolLitres?: number;
  monthlyLpgKg: number;
  monthlyPngScm: number;
  notApplicableCategories?: Record<string, string>;
  productionOutputMonthly: number;
  productionUnit: string;
  monthlyOrders?: number;
  roofAreaSqFt: number;
  suppliers: SupplierSummary[];
  registrationCompleted: boolean;
  updatedAt: string;
}

export interface ExtractedField {
  key: string;
  label: string;
  value: string;
  confidence: number; // 0-100
  required: boolean;
  missing?: boolean;
}

export interface DocumentRecord {
  id: string;
  fileName: string;
  fileSizeKb: number;
  fileType: string;
  category: DocumentCategory;
  uploadedAt: string;
  reportingPeriod: string; // e.g., "2026-11"
  vendorName: string;
  invoiceNumber?: string;
  amountInr: number;
  quantity?: number;
  unit?: string;
  hsnCode?: string;
  lineItemDescription?: string;
  classifiedFactorId?: string;
  classifierConfidence?: number; // 0-100
  classifierNeedsReview?: boolean;
  extractionMethod?: ExtractionMethod;
  rawTextSnippet?: string;
  status: DocumentStatus;
  qualityTier: DataQualityTier;
  duplicateOfId?: string;
  overlapWarning?: string;
  ocrNote: string;
  extractedFields: ExtractedField[];
  linkedEmissionId?: string;
  previewUrl?: string;
}

export interface EmissionFactor {
  id: string;
  name: string;
  category: string;
  scope: ScopeType;
  unit: string;
  factorKgCo2e: number;
  source: string;
  version: string;
  year: string;
  region: string;
  verificationStatus: VerificationStatus;
  tier: DataQualityTier;
  hsnCodes?: string[];
  notes: string;
}

export interface EmissionEntry {
  id: string;
  date: string; // YYYY-MM-DD
  month: string; // YYYY-MM
  scope: ScopeType;
  category: string;
  sourceName: string;
  activityData: number;
  unit: string;
  emissionFactorId: string;
  factorKgCo2e: number;
  factorSource: string;
  factorVersion: string;
  factorYear: string;
  verificationStatus: VerificationStatus;
  co2eKg: number;
  costInr: number;
  qualityTier: DataQualityTier;
  documentId?: string;
  derivedFromInvoice?: boolean;
  excludedDuplicate?: boolean;
  notes?: string;
}

export interface MonthlyMetric {
  month: string; // "Jan 26"
  monthKey: string; // "2026-01"
  electricityKwh: number;
  dieselLitres: number;
  pngScm: number;
  scope1Kg: number;
  scope2Kg: number;
  scope3Kg: number;
  totalKg: number;
  energySpendInr: number;
}

export interface Recommendation {
  id: string;
  title: string;
  category: 'Solar' | 'Lighting' | 'Machinery' | 'Fuel' | 'Procurement' | 'Power Quality';
  whySuggested: string;
  expectedReductionKgPerYear: number;
  estimatedInvestmentInr: number;
  expectedAnnualSavingsInr: number; // energy / material savings + tariff savings
  tariffOrPenaltySavingsInr?: number; // separated for APFC / demand charges
  co2ClaimNote?: string;
  implementationDifficulty: DifficultyLevel;
  priority: PriorityLevel;
  paybackMonths: number;
  roiPercent: number;
  sourceBenchmark: string;
  confidenceNote: string;
}

export interface RoiOption {
  id: string;
  name: string;
  category: string;
  initialInvestmentInr: number;
  annualNetSavingsInr: number;
  tariffSavingsInr?: number;
  annualReductionKg: number;
  co2ClaimNote?: string;
  lifespanYears: number;
  maintenanceAnnualInr: number;
  enabled: boolean;
}

export interface ActionTask {
  id: string;
  recommendationId?: string;
  title: string;
  owner: string;
  targetDate: string;
  status: TaskStatus;
  estimatedSavingsInr: number;
  actualSavingsInr: number;
  estimatedReductionKg: number;
  actualReductionKg: number;
  progressPercent: number;
  notes?: string;
}

export interface TrustCategoryScore {
  id: 'document_reliability' | 'data_completeness' | 'factor_reliability' | 'duplicate_checks';
  label: string;
  rawScore: number; // 0-100 independently calculated
  score: number; // weighted contribution (rawScore * weight)
  maxScore: number; // 30, 30, 25, or 15
  weightPercent: number; // 30, 30, 25, or 15
  status: 'Strong' | 'Good' | 'Needs Attention' | 'Critical';
  summary: string;
  details: string[];
  deductions: string[];
}

export interface TrustScoreHistoryPoint {
  month: string;
  score: number;
  documentReliability: number;
  completeness: number;
  factorReliability: number;
  duplicateChecks: number;
}

export interface ActivityAuditItem {
  category: string;
  status: 'verified_with_evidence' | 'entered_unverified' | 'doc_only_pending_calc' | 'missing' | 'not_applicable';
  hasActivity: boolean;
  hasSupportingDoc: boolean;
  reason?: string;
}

export interface TrustScoreResult {
  overall: number;
  exactScore: number;
  formula: string;
  calculatedAt: string;
  grade: 'High Confidence' | 'Moderate Confidence' | 'Low Confidence';
  uncertaintyBandPercent: number;
  categories: TrustCategoryScore[];
  activityAudit: ActivityAuditItem[];
  missingAlerts: GapAlert[];
  duplicateAlerts: DuplicateAlert[];
  improvements: string[];
}

export interface GapAlert {
  id: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  documentId?: string;
  category: 'missing_invoice' | 'missing_quantity' | 'missing_supplier' | 'incomplete_fields';
  suggestedFix: string;
}

export interface DuplicateAlert {
  id: string;
  severity: 'high' | 'medium';
  type: 'duplicate_invoice' | 'duplicate_transaction' | 'period_overlap' | 'buyer_supplier_overlap';
  title: string;
  description: string;
  documentIds: string[];
  potentialDoubleCountKg: number;
}

export interface LeakAlert {
  id: string;
  month: string;
  metric: string;
  observedValue: number;
  baselineValue: number;
  variancePercent: number;
  estimatedExcessKg: number;
  estimatedExcessInr: number;
  severity: 'high' | 'medium';
  areaToInvestigate: string;
}

export interface PassportPermission {
  id: string;
  buyerName: string;
  buyerSector: string;
  accessLevel: 'Summary Only' | 'Full Disclosure' | 'Audit View';
  sharedScopes: ScopeType[];
  shareDocuments: boolean;
  expiresAt: string;
  active: boolean;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
}

export interface SimulationConfig {
  solarKw: number; // 0 to 100
  ledReplacementPct: number; // 0 to 100
  machineryUpgradePct: number; // 0 to 35
  fuelEfficiencyPct: number; // 0 to 30
  powerFactorCorrection: boolean;
  recycledSteelPct: number; // 0 to 50
}

export interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  language: LanguageCode;
  timestamp: string;
}

export interface OrderCarbonRecord {
  id: string;
  certificateNo: string;
  createdAt: string;
  buyerName: string;
  partName: string;
  partNumber: string;
  quantity: number;
  materialFactorId: string;
  materialWeightPerPartKg: number; // Finished part weight (kg)
  billetInputWeightPerPartKg?: number; // Gross billet input weight per part (used for material CO2e)
  freightTonneKm?: number; // Total order freight (tonnes × km)
  productionSharePct: number; // % of monthly plant energy allocated to this order (rounded to 1 decimal)
  materialCo2eKg: number;
  electricityCo2eKg: number;
  fuelCo2eKg: number;
  freightCo2eKg?: number;
  totalOrderCo2eKg: number;
  perPartCo2eKg: number;
  trustScoreSnapshot: number;
  hasUnverifiedFactor: boolean;
  linkedDocumentIds: string[];
  notes?: string;
}

export interface CalcBreakdownLine {
  label: string;
  formula: string;
  quantityText: string;
  factorText: string;
  factorSource: string;
  factorVersion: string;
  factorYear: string;
  verificationStatus: VerificationStatus;
  resultKg: number;
  documentRefs: string[];
  note?: string;
}

export interface CalcBreakdownPayload {
  title: string;
  subtitle: string;
  totalKg: number;
  displayUnit?: 't' | 'kg';
  lines: CalcBreakdownLine[];
  disclaimer?: string;
}
