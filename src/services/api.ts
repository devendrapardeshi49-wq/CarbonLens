/**
 * CarbonLens REST API Client — Connected to FastAPI Backend (Prompt 2)
 * Uses `/api` (proxied to http://127.0.0.1:8000 in Vite dev server) or `VITE_API_BASE_URL`.
 * Transparently reports backend availability — never pretends MongoDB or backend saved
 * data when the FastAPI server is offline.
 */

export const API_CONFIG = {
  baseUrl: (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, ''),
  endpoints: {
    health: '/health',
    businessRegister: '/business/register',
    businessProfile: '/business/profile',
    suppliers: '/suppliers',
    documentsUpload: '/documents/upload',
    documentsList: '/documents',
    documentDetail: (id: string) => `/documents/${id}`,
    documentReview: (id: string) => `/documents/${id}/review`,
    emissionFactors: '/emission-factors',
    carbonValidate: '/carbon/validate',
    carbonCalculate: '/carbon/calculate',
    carbonSummary: '/carbon/summary',
    carbonHistory: '/carbon/history',
    carbonTrustScore: '/carbon/trust-score',
    mlAnomaly: '/ml/anomaly-detection',
    mlForecast: '/ml/forecast',
    mlDataQuality: '/ml/data-quality',
    mlDuplicates: '/ml/duplicate-detection',
    mlPerformance: '/ml/model-performance',
  },
};

export interface BackendHealth {
  status: string;
  version: string;
  storage: {
    storage_mode: 'mongodb' | 'local_json_dev';
    is_production_mongodb: boolean;
    local_db_path?: string | null;
    note: string;
  };
  ocr: {
    pypdf_available: boolean;
    tesseract_binary_found: boolean;
    vision_api_configured?: boolean;
    vision_provider?: string | null;
    status_note: string;
  };
}

export interface ValidationIssueDto {
  code: string;
  severity: 'error' | 'warning';
  field: string;
  message: string;
  suggested_fix: string;
}

export interface CarbonCalculationDto {
  id: string;
  business_id: string;
  reporting_period: string;
  emission_scope: 'Scope 1' | 'Scope 2' | 'Scope 3';
  activity_category: string;
  source_name: string;
  activity_quantity: number;
  activity_unit: string;
  normalized_quantity: number;
  normalized_unit: string;
  conversion_note: string;
  emission_factor_id?: string | null;
  emission_factor?: number | null;
  emission_factor_unit?: string | null;
  emission_factor_source?: string | null;
  emission_factor_version?: string | null;
  emission_factor_year?: string | null;
  verification_status: 'VERIFIED' | 'UNVERIFIED';
  calculated_co2e_kg?: number | null;
  calculated_co2e_tonnes?: number | null;
  status: 'completed' | 'incomplete';
  cost_inr: number;
  document_id?: string | null;
  document_reference?: string | null;
  calculation_timestamp: string;
  warnings: ValidationIssueDto[];
  notes: string;
}

const AUTH_TOKEN_KEY = 'carbonlens_auth_token';

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export interface AuthUserDto {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'admin';
  business_id: string | null;
  login_count: number;
  last_login_at: string | null;
  created_at: string | null;
}

export interface AdminOverviewDto {
  total_users: number;
  total_logins: number;
  last_login_at: string | null;
  registered_businesses: number;
  active_businesses: number;
  inactive_businesses: number;
  total_monthly_emissions_kg: number;
  total_supplier_spend_inr: number;
  total_orders: number;
  total_documents: number;
  total_documents_verified: number;
  recent_logins: {
    user_id: string;
    name: string;
    email: string;
    role: string;
    business_id: string | null;
    login_count: number;
    last_login_at: string | null;
  }[];
  recent_registrations: {
    business_id: string;
    business_name: string;
    owner_email: string;
    registration_completed: boolean;
    created_at: string | null;
  }[];
  diagnostics?: {
    storage: BackendHealth['storage'];
    ocr: BackendHealth['ocr'];
  };
  businesses: {
    business_id: string;
    company_id: string;
    business_name: string;
    owner_user_id: string | null;
    owner_name: string;
    owner_email: string;
    industry_type: string;
    city: string;
    state: string;
    is_active: boolean;
    electricity_kwh: number;
    electricity_tariff_inr: number;
    energy_spend_inr: number;
    diesel_litres: number;
    petrol_litres: number;
    lpg_kg: number;
    png_scm: number;
    monthly_emissions_kg: number;
    electricity_emissions_kg: number;
    fuel_emissions_kg: number;
    production_quantity: number;
    production_unit: string;
    orders_count: number;
    suppliers_count: number;
    total_supplier_spend_inr: number;
    documents_count: number;
    documents_verified_count: number;
    cts_score: number | null;
    registration_completed: boolean;
    created_at: string | null;
    login_count: number;
    last_login_at: string | null;
  }[];
}

export interface AdminBusinessDetailDto {
  read_only: boolean;
  company_id: string;
  business: Record<string, unknown>;
  owner: AuthUserDto | null;
  suppliers: Record<string, unknown>[];
  documents: Record<string, unknown>[];
  orders: Record<string, unknown>[];
  calculations: Record<string, unknown>[];
  trust_score: Record<string, unknown> | null;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(init?.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(`${API_CONFIG.baseUrl}${url}`, { ...init, headers });
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) {
        if (typeof errBody.detail === 'string') {
          detail = errBody.detail;
        } else if (Array.isArray(errBody.detail)) {
          detail = errBody.detail
            .map((item: { loc?: unknown[]; msg?: string }) => {
              const field = Array.isArray(item.loc)
                ? String(item.loc.filter((x) => x !== 'body').join('.'))
                : '';
              return field ? `${field}: ${item.msg || 'invalid value'}` : String(item.msg || 'invalid value');
            })
            .join('; ');
        } else {
          detail = JSON.stringify(errBody.detail);
        }
      }
    } catch {
      // ignore non-json error
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export async function apiSignup(payload: {
  name: string;
  email: string;
  password: string;
  confirm_password: string;
}) {
  return fetchJson<{ token: string; user: AuthUserDto; business: Record<string, unknown> }>(
    '/auth/signup',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function apiLogin(email: string, password: string) {
  return fetchJson<{ token: string; user: AuthUserDto; business: Record<string, unknown> | null }>(
    '/auth/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }
  );
}

export async function apiLogout() {
  try {
    await fetchJson<{ logged_out: boolean }>('/auth/logout', { method: 'POST' });
  } catch {
    // always clear local session regardless
  }
}

export async function apiMe() {
  return fetchJson<{ user: AuthUserDto; business: Record<string, unknown> | null }>('/auth/me');
}

export async function apiAdminOverview() {
  return fetchJson<AdminOverviewDto>('/admin/overview');
}

export async function apiAdminBusinessDetail(businessId: string) {
  return fetchJson<AdminBusinessDetailDto>(`/admin/businesses/${encodeURIComponent(businessId)}`);
}

export async function apiChangePassword(payload: {
  current_password: string;
  new_password: string;
  confirm_new_password: string;
}) {
  return fetchJson<{ password_changed: boolean; message: string }>('/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function apiListOrders(businessId?: string) {
  const qs = businessId ? `?business_id=${encodeURIComponent(businessId)}` : '';
  return fetchJson<{ orders: Record<string, unknown>[] }>(`/orders${qs}`);
}

export async function apiCreateOrder(payload: Record<string, unknown>) {
  return fetchJson<{ order: Record<string, unknown> }>('/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function apiDeleteOrder(orderId: string) {
  return fetchJson<{ deleted: boolean; id: string }>(`/orders/${encodeURIComponent(orderId)}`, {
    method: 'DELETE',
  });
}

export async function apiAddSupplier(payload: Record<string, unknown>) {
  return fetchJson<{ supplier: Record<string, unknown>; validation_warnings: ValidationIssueDto[] }>(
    '/suppliers',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function apiUpdateSupplier(supplierId: string, payload: Record<string, unknown>) {
  return fetchJson<{ supplier: Record<string, unknown>; validation_warnings: ValidationIssueDto[] }>(
    `/suppliers/${encodeURIComponent(supplierId)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function apiDeleteSupplier(supplierId: string) {
  return fetchJson<{ deleted: boolean; id: string }>(`/suppliers/${encodeURIComponent(supplierId)}`, {
    method: 'DELETE',
  });
}

export interface RoiReportItemDto {
  id: string;
  name: string;
  category: string;
  initial_investment_inr: number;
  annual_net_savings_inr: number;
  annual_reduction_kg: number;
  roi_percent: number | null;
  payback_months: number | null;
  enabled: boolean;
}

export interface RoiReportDto {
  id: string;
  business_id: string;
  company_id?: string;
  owner_user_id?: string | null;
  title: string;
  source: string;
  initial_investment_inr: number;
  annual_net_savings_inr: number;
  annual_electricity_savings_inr: number;
  annual_fuel_savings_inr: number;
  annual_maintenance_cost_inr: number;
  roi_percent: number | null;
  payback_months: number | null;
  payback_years: number | null;
  five_year_cumulative_savings_inr: number;
  annual_reduction_kg: number;
  items: RoiReportItemDto[];
  notes: string;
  created_at: string;
  is_demo?: boolean;
}

export async function apiListRoiReports(businessId?: string) {
  const qs = businessId ? `?business_id=${encodeURIComponent(businessId)}` : '';
  return fetchJson<{ reports: RoiReportDto[] }>(`/roi/reports${qs}`);
}

export async function apiSaveRoiReport(payload: {
  business_id?: string;
  title: string;
  source: string;
  initial_investment_inr: number;
  annual_net_savings_inr: number;
  annual_electricity_savings_inr?: number;
  annual_fuel_savings_inr?: number;
  annual_maintenance_cost_inr?: number;
  roi_percent: number | null;
  payback_months: number | null;
  payback_years: number | null;
  five_year_cumulative_savings_inr: number;
  annual_reduction_kg: number;
  items: RoiReportItemDto[];
  notes?: string;
}) {
  return fetchJson<{ report: RoiReportDto }>('/roi/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function apiDeleteRoiReport(reportId: string) {
  return fetchJson<{ deleted: boolean; id: string }>(`/roi/reports/${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
  });
}

export async function checkBackendHealth(): Promise<BackendHealth | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const data = await fetchJson<BackendHealth>(API_CONFIG.endpoints.health, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    return data;
  } catch {
    return null;
  }
}

export async function apiSaveBusiness(payload: Record<string, unknown>, isRegister = false) {
  return fetchJson<{ business: Record<string, unknown>; validation_warnings: ValidationIssueDto[] }>(
    isRegister ? API_CONFIG.endpoints.businessRegister : API_CONFIG.endpoints.businessProfile,
    {
      method: isRegister ? 'POST' : 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function apiUploadDocument(file: File, category: string, businessId = '') {
  const form = new FormData();
  form.append('file', file);
  form.append('category', category);
  if (businessId) form.append('business_id', businessId);
  return fetchJson<{
    document: Record<string, unknown>;
    extracted_record: Record<string, unknown>;
    duplicate_detected: boolean;
  }>(API_CONFIG.endpoints.documentsUpload, {
    method: 'POST',
    body: form,
  });
}

export async function apiReviewDocument(docId: string, payload: Record<string, unknown>) {
  return fetchJson<{ document: Record<string, unknown>; ready_for_calculator: boolean }>(
    API_CONFIG.endpoints.documentReview(docId),
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function apiValidateCarbon(payload: Record<string, unknown>) {
  return fetchJson<{
    valid: boolean;
    normalized_quantity: number | null;
    normalized_unit: string | null;
    conversion_note: string;
    issues: ValidationIssueDto[];
  }>(API_CONFIG.endpoints.carbonValidate, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function apiCalculateCarbon(payload: Record<string, unknown>) {
  return fetchJson<{ calculation: CarbonCalculationDto }>(API_CONFIG.endpoints.carbonCalculate, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function apiGetCarbonSummary() {
  return fetchJson<Record<string, unknown>>(API_CONFIG.endpoints.carbonSummary);
}

export async function apiGetCarbonHistory() {
  return fetchJson<{ history: CarbonCalculationDto[]; count: number }>(
    API_CONFIG.endpoints.carbonHistory
  );
}

export async function apiGetEmissionFactors() {
  return fetchJson<{
    emission_factors: Record<string, unknown>[];
    count: number;
    covered_scope_3_categories: string[];
  }>(API_CONFIG.endpoints.emissionFactors);
}

// Prompt 3 — AI/ML Intelligence APIs
export interface MlAnomalyResult {
  label: string;
  status: 'normal' | 'anomalous';
  anomaly_score: number;
  kwh_per_tonne: number;
  explanation: string;
  recommended_action: string;
}

export interface MlAnomalyResponse {
  model_algorithm: string;
  model_version: string;
  is_ml_prediction: boolean;
  training_note: string;
  total_checked: number;
  anomaly_count: number;
  results: MlAnomalyResult[];
}

export interface MlForecastResponse {
  status: 'ok' | 'insufficient_history';
  message?: string;
  model_algorithm: string;
  model_version?: string;
  is_ml_prediction?: boolean;
  test_mae_kwh?: number;
  test_rmse_kwh?: number;
  test_r2?: number;
  predictions: { step_day: number; predicted_kwh: number; is_weekend: boolean }[];
  limitations: string;
}

export interface MlRegistryResponse {
  trained_at: string;
  carbonlens_ml_version: string;
  models: {
    anomaly_detection: {
      model_name: string;
      selected_algorithm: string;
      training_dataset: string;
      is_synthetic_evaluation: boolean;
      selected_metrics: { precision: number; recall: number; f1_score: number; confusion_matrix: number[][] };
      comparison: Record<string, { precision: number; recall: number; f1_score: number }>;
      unsupervised_uci_steel_check?: { days_analyzed: number; flagged_days_at_5pct: number; limitation: string };
      limitations: string[];
    };
    energy_forecasting: {
      model_name: string;
      selected_algorithm: string;
      training_dataset: string;
      is_synthetic_evaluation: boolean;
      selected_metrics: { MAE_kwh: number; RMSE_kwh: number; R2: number };
      comparison: Record<string, { MAE_kwh: number; RMSE_kwh: number; R2: number }>;
      limitations: string[];
    };
    missing_purchase_data: { model_name: string; selected_algorithm: string; status: string };
    duplicate_detection: { model_name: string; selected_algorithm: string; status: string };
    carbon_trust_score: { model_name: string; selected_algorithm: string; disclaimer: string; status: string };
  };
}

export async function apiRunAnomalyDetection(
  records: {
    label: string;
    electricity_kwh: number;
    diesel_litres: number;
    production_quantity: number;
    prev_month_electricity_kwh?: number;
    industry_category?: string;
  }[]
) {
  return fetchJson<MlAnomalyResponse>(API_CONFIG.endpoints.mlAnomaly, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ records }),
  });
}

export async function apiRunForecast(daily_history_kwh: number[], start_month = 12, start_day_of_week = 4) {
  return fetchJson<MlForecastResponse>(API_CONFIG.endpoints.mlForecast, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ daily_history_kwh, start_month, start_day_of_week }),
  });
}

export async function apiRunDuplicateDetection(records?: Record<string, unknown>[]) {
  return fetchJson<{
    method: string;
    records_scanned: number;
    suspected_duplicate_pairs: number;
    auto_deleted_count: number;
    alerts: {
      pair_ids: string[];
      file_names: string[];
      status: string;
      confidence_score: number;
      severity: 'high' | 'medium';
      matching_reasons: string[];
      auto_deleted: boolean;
      recommended_action: string;
    }[];
  }>(API_CONFIG.endpoints.mlDuplicates, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ records }),
  });
}

export async function apiGetModelPerformance() {
  return fetchJson<MlRegistryResponse>(API_CONFIG.endpoints.mlPerformance);
}

export async function apiGetCarbonTrustScore() {
  return fetchJson<Record<string, unknown>>(API_CONFIG.endpoints.carbonTrustScore);
}

// Modules 1–5: Recommendations, ROI Engine, CarbonTwin & Action Tracker
export interface DynamicRecommendationDto {
  id: string;
  title: string;
  category: string;
  problem_identified: string;
  why_recommended: string;
  current_baseline: string;
  estimated_reduction_kg_per_year: number;
  estimated_annual_savings_inr: number;
  estimated_gross_savings_inr: number;
  annual_electricity_savings_inr: number;
  annual_fuel_savings_inr: number;
  annual_maintenance_cost_inr: number;
  tariff_penalty_savings_inr: number;
  initial_investment_inr: number;
  roi_percent: number | null;
  payback_years: number | null;
  payback_months: number | null;
  five_year_cumulative_savings_inr: number;
  implementation_difficulty: string;
  confidence_level: string;
  assumptions_and_methodology: string;
  emission_factor_reference: string;
  engine_type: string;
  is_estimate: boolean;
  is_achieved: boolean;
  priority_label: string;
  ranking_reasons: string[];
}

export interface RecommendationsBundleDto {
  business_id: string;
  generated_at: string;
  engine_type: string;
  engine_note: string;
  baseline_summary: {
    monthly_electricity_kwh: number;
    annual_electricity_kwh: number;
    effective_tariff_inr_per_kwh: number;
    annual_electricity_bill_inr: number;
    power_factor: number;
    monthly_diesel_litres: number;
    monthly_petrol_litres: number;
    monthly_lpg_kg: number;
    monthly_production: number;
    production_unit: string;
    energy_intensity_kwh_per_unit: number | null;
  };
  missing_data_needed: string[];
  count: number;
  recommendations: DynamicRecommendationDto[];
  rankings: {
    best_financial_return: { id: string; title: string; metric: string; reason: string }[];
    highest_carbon_reduction: { id: string; title: string; metric: string; reason: string }[];
    fastest_payback: { id: string; title: string; metric: string; reason: string }[];
  };
}

export async function apiGenerateRecommendations(business_id: string, business_data?: Record<string, unknown>) {
  return fetchJson<RecommendationsBundleDto>('/recommendations/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ business_id, business_data }),
  });
}

export async function apiCalculateRoi(payload: {
  initial_investment_inr: number;
  electricity_savings_inr: number;
  fuel_savings_inr: number;
  other_gross_savings_inr?: number;
  maintenance_cost_inr: number;
  period: 'annual' | 'monthly' | 'quarterly';
}) {
  return fetchJson<{
    annual_gross_savings_inr: number;
    annual_maintenance_cost_inr: number;
    annual_net_savings_inr: number;
    roi_percent: number | null;
    payback_years: number | null;
    payback_months: number | null;
    five_year_cumulative_savings_inr: number;
    five_year_net_after_capex_inr: number;
    warnings: string[];
    methodology: string;
  }>('/roi/calculate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export interface CarbonTwinSimInput {
  business_id: string;
  scenario_name: string;
  baseline_annual_kwh: number;
  electricity_tariff_inr: number;
  solar_capacity_kw: number;
  solar_generation_kwh_yr?: number;
  solar_self_consumption_pct: number;
  solar_investment_inr?: number;
  led_count: number;
  led_existing_watts: number;
  led_proposed_watts: number;
  led_daily_hours: number;
  led_operating_days: number;
  led_investment_inr: number;
  mach_existing_kwh: number;
  mach_proposed_kwh: number;
  mach_investment_inr: number;
  fuel_type: 'diesel' | 'petrol' | 'lpg' | 'png';
  fuel_existing_annual: number;
  fuel_proposed_annual: number;
  fuel_investment_inr: number;
}

export interface CarbonTwinSimResult {
  scenario_name: string;
  baseline_annual_co2e_kg: number;
  proposed_annual_co2e_kg: number;
  estimated_co2e_reduction_kg: number;
  percentage_reduction: number;
  overlap_prevented_kwh: number;
  overlap_note: string;
  breakdown: {
    id: string;
    label: string;
    kwh_cut?: number;
    units_cut?: number;
    unit?: string;
    co2e_cut_kg: number;
    annual_savings_inr: number;
    capex_inr: number;
  }[];
  financials: {
    initial_investment_inr: number;
    annual_net_savings_inr: number;
    annual_gross_savings_inr: number;
    annual_maintenance_cost_inr: number;
    roi_percent: number | null;
    payback_years: number | null;
    payback_months: number | null;
    five_year_cumulative_savings_inr: number;
    warnings: string[];
  };
  emission_factors_used: { electricity: string; fuel: string };
  warnings?: string[];
}

export async function apiSimulateCarbonTwin(payload: CarbonTwinSimInput) {
  return fetchJson<CarbonTwinSimResult>('/carbontwin/simulate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function apiSaveCarbonTwinScenario(payload: CarbonTwinSimInput) {
  return fetchJson<{ scenario: { id: string; saved_at: string; inputs: CarbonTwinSimInput; result: CarbonTwinSimResult } }>(
    '/carbontwin/scenarios/save',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function apiListCarbonTwinScenarios(business_id: string) {
  return fetchJson<{
    business_id: string;
    count: number;
    scenarios: { id: string; saved_at: string; inputs: CarbonTwinSimInput; result: CarbonTwinSimResult }[];
  }>(`/carbontwin/scenarios/${encodeURIComponent(business_id)}`);
}

export type ActionStatus5 = 'Recommended' | 'Planned' | 'In Progress' | 'Completed' | 'On Hold';

export interface ActionItemDto {
  id: string;
  business_id: string;
  recommendation_id?: string | null;
  title: string;
  responsible_person: string;
  implementation_date: string;
  investment_amount_inr: number;
  status: ActionStatus5;
  estimated_co2e_reduction_kg: number;
  estimated_annual_savings_inr: number;
  actual_electricity_kwh_saved: number | null;
  actual_fuel_saved_litres: number | null;
  actual_expense_inr: number | null;
  actual_gross_savings_inr: number | null;
  actual_co2e_reduction_kg: number | null;
  actual_net_savings_inr: number | null;
  actual_supporting_doc_ref: string | null;
  has_verified_actuals: boolean;
  notes: string;
  created_at: string;
  updated_at: string;
}

export async function apiListActions(business_id: string) {
  return fetchJson<{ business_id: string; count: number; actions: ActionItemDto[] }>(
    `/actions/${encodeURIComponent(business_id)}`
  );
}

export async function apiCreateAction(payload: {
  business_id: string;
  recommendation_id?: string;
  title: string;
  responsible_person?: string;
  implementation_date?: string;
  investment_amount_inr?: number;
  status?: ActionStatus5;
  estimated_co2e_reduction_kg?: number;
  estimated_annual_savings_inr?: number;
  notes?: string;
}) {
  return fetchJson<{ action: ActionItemDto }>('/actions/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function apiUpdateAction(
  action_id: string,
  payload: {
    status?: ActionStatus5;
    responsible_person?: string;
    implementation_date?: string;
    investment_amount_inr?: number;
    actual_electricity_kwh_saved?: number;
    actual_fuel_saved_litres?: number;
    actual_expense_inr?: number;
    actual_gross_savings_inr?: number;
    actual_supporting_doc_ref?: string;
    notes?: string;
  }
) {
  return fetchJson<{ action: ActionItemDto }>(`/actions/${encodeURIComponent(action_id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function apiDeleteAction(action_id: string) {
  return fetchJson<{ deleted: boolean; action_id: string }>(
    `/actions/${encodeURIComponent(action_id)}`,
    { method: 'DELETE' }
  );
}

// Prompt 5 — Carbon Intelligence, Purchase Gaps, Double-Counting & Passport Sharing
export interface CarbonIntelligenceDto {
  business_id: string;
  generated_at: string;
  analysis_mode: string;
  carbon_hotspots: { category: string; co2e_kg: number; share_pct: number }[];
  monthly_trends: {
    period: string;
    scope_1_kg: number;
    scope_2_kg: number;
    scope_3_kg: number;
    total_kg: number;
    electricity_kwh: number;
    energy_intensity_kwh_per_unit: number | null;
  }[];
  emission_spikes: { period: string; change_pct: number; total_kg: number; previous_kg: number; explanation: string }[];
  purchase_gaps: {
    gap_count: number;
    high_severity_count: number;
    gaps: { type: string; severity: string; title: string; detail: string; suggestion: string }[];
    note: string;
  };
  double_counting: {
    alert_count: number;
    high_severity_count: number;
    auto_deleted_count: number;
    alerts: { check_type: string; severity: string; confidence_score: number; title: string; reason: string; recommended_action: string }[];
    note: string;
  };
  emission_factor_warnings: { calculation_id: string; source: string; status: string; message: string }[];
}

export interface PassportShareDto {
  id: string;
  business_id: string;
  buyer_name: string;
  buyer_sector: string;
  access_level: 'Summary Only' | 'Full Disclosure' | 'Audit View';
  shared_scopes: ('Scope 1' | 'Scope 2' | 'Scope 3')[];
  include_documents: boolean;
  expires_at: string;
  active: boolean;
  share_token: string;
  created_at: string;
}

export interface PassportPayloadDto {
  passport_id: string;
  generated_at: string;
  reporting_period: string;
  read_only: boolean;
  is_certified: boolean;
  certification_disclaimer: string;
  business_profile: {
    business_id: string;
    business_name: string;
    industry_type: string;
    msme_category: string;
    city: string;
    state: string;
    employees: number;
  };
  shared_scopes: string[];
  emissions: {
    scope_1_kg: number | null;
    scope_2_kg: number | null;
    scope_3_kg: number | null;
    total_kg_co2e: number;
    total_tonnes_co2e: number;
    unverified_share_pct: number;
    scope_3_coverage_note: string;
  };
  trust_score: { overall_score: number; grade: string; formula: string; disclaimer: string };
  supporting_documents_included: boolean;
  supporting_document_references: { id: string; file_name: string; vendor_name: string; reporting_period: string }[];
  limitations: string[];
}

export async function apiGetCarbonIntelligence(business_id: string) {
  return fetchJson<CarbonIntelligenceDto>(`/intelligence/${encodeURIComponent(business_id)}`);
}

export async function apiCreatePassportShare(payload: {
  business_id: string;
  buyer_name: string;
  buyer_sector: string;
  access_level: 'Summary Only' | 'Full Disclosure' | 'Audit View';
  include_documents?: boolean;
  expires_at?: string;
}) {
  return fetchJson<{ share: PassportShareDto }>('/passport/share', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function apiListPassportShares(business_id: string) {
  return fetchJson<{ business_id: string; count: number; shares: PassportShareDto[] }>(
    `/passport/shares/${encodeURIComponent(business_id)}`
  );
}

export async function apiGetSharedPassport(share_token: string) {
  return fetchJson<PassportPayloadDto>(`/passport/shared/${encodeURIComponent(share_token)}`);
}

export async function apiRevokePassportShare(share_id: string) {
  return fetchJson<{ share: PassportShareDto }>(
    `/passport/shares/${encodeURIComponent(share_id)}/revoke`,
    { method: 'PUT' }
  );
}
