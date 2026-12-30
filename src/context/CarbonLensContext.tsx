import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  ActionTask,
  BusinessProfile,
  CalcBreakdownPayload,
  DocumentRecord,
  EmissionEntry,
  LanguageCode,
  LeakAlert,
  MonthlyMetric,
  OrderCarbonRecord,
  PassportPermission,
  Recommendation,
  RoiOption,
  ToastMessage,
  TrustScoreHistoryPoint,
  TrustScoreResult,
} from '../types';
import {
  INITIAL_BASE_EMISSIONS,
  INITIAL_BUSINESS_PROFILE,
  INITIAL_DOCUMENTS,
  INITIAL_MONTHLY_METRICS,
  INITIAL_ORDERS,
  INITIAL_PASSPORT_PERMISSIONS,
  INITIAL_RECOMMENDATIONS,
  INITIAL_ROI_OPTIONS,
  INITIAL_TASKS,
  INITIAL_TRUST_HISTORY,
  createEmptyBusinessProfile,
} from '../data/mockData';
import {
  calculateCarbonTrustScore,
  deriveScope3FromDocuments,
  detectCarbonLeaks,
} from '../utils/calculations';
import {
  AuthUserDto,
  BackendHealth,
  apiCreateOrder,
  apiDeleteOrder,
  apiListOrders,
  apiLogin,
  apiLogout,
  apiMe,
  apiSignup,
  checkBackendHealth,
  getAuthToken,
  setAuthToken,
} from '../services/api';
import { FACTOR_IDS, getFactorById } from '../data/emissionFactors';

const STORAGE_PREFIX = 'carbonlens_state_v5_';
const DEMO_FLAG_KEY = 'carbonlens_demo_mode';

function mapBackendBusiness(raw: Record<string, unknown> | null, fallbackName = '', fallbackEmail = ''): BusinessProfile {
  if (!raw) return createEmptyBusinessProfile(fallbackName, fallbackEmail);
  const supRaw = Array.isArray(raw.suppliers) ? raw.suppliers : [];
  return {
    businessId: String(raw.business_id || ''),
    businessName: String(raw.business_name || ''),
    registrationNumber: String(raw.registration_number || ''),
    ownerName: String(raw.owner_name || fallbackName || ''),
    email: String(raw.email || fallbackEmail || ''),
    gstin: String(raw.gstin || ''),
    udyamNumber: String(raw.udyam_number || ''),
    industryType: String(raw.industry_type || ''),
    msmeCategory: (raw.msme_category as BusinessProfile['msmeCategory']) || 'Small',
    city: String(raw.city || ''),
    state: String(raw.state || 'Maharashtra'),
    employees: Number(raw.employees || 1),
    turnoverRange: String(raw.turnover_range || ''),
    annualTurnoverInr: Number(raw.annual_turnover_inr || 0),
    reportingPeriod: String(raw.reporting_period || new Date().toISOString().slice(0, 7)),
    monthlyElectricityKwh: Number(raw.electricity_kwh || 0),
    electricityTariffInr: Number(raw.electricity_tariff_inr || 0),
    powerFactor: Number(raw.power_factor || 0),
    monthlyDieselLitres: Number(raw.diesel_litres || 0),
    monthlyPetrolLitres: Number(raw.petrol_litres || 0),
    monthlyLpgKg: Number(raw.lpg_kg || 0),
    monthlyPngScm: Number(raw.png_scm || 0),
    notApplicableCategories: (raw.not_applicable_categories as Record<string, string>) || {},
    productionOutputMonthly: Number(raw.production_quantity || 0),
    productionUnit: String(raw.production_unit || 'units'),
    roofAreaSqFt: Number(raw.roof_area_sq_ft || 0),
    suppliers: supRaw.map((s: Record<string, unknown>) => ({
      id: String(s.id || `sup-${Date.now()}`),
      name: String(s.name || ''),
      gstin: String(s.gstin || ''),
      supplierCategory: String(s.supplier_category || 'Raw Material Supplier'),
      purchaseCategory: String(s.purchase_category || 'Purchased Goods (Cat 1)'),
      material: String(s.material || ''),
      purchaseQuantity: s.purchase_quantity !== null && s.purchase_quantity !== undefined ? Number(s.purchase_quantity) : undefined,
      purchaseUnit: s.purchase_unit ? String(s.purchase_unit) : undefined,
      annualSpendInr: Number(s.annual_spend_inr || 0),
      hasCarbonData: Boolean(s.has_carbon_data),
      ctsScore: typeof s.cts_score === 'number' ? s.cts_score : undefined,
    })),
    registrationCompleted: Boolean(raw.registration_completed),
    updatedAt: String(raw.updated_at || new Date().toISOString().slice(0, 10)).slice(0, 10),
  };
}

function buildBaseEmissionsFromBusiness(biz: BusinessProfile, existing: EmissionEntry[] = []): EmissionEntry[] {
  const findDoc = (id: string) => existing.find((e) => e.id === id)?.documentId;
  const make = (id: string, qty: number, factorId: string, label: string, cost: number): EmissionEntry | null => {
    if (!qty || qty <= 0) return null;
    const f = getFactorById(factorId);
    if (!f) return null;
    return {
      id,
      date: biz.updatedAt || new Date().toISOString().slice(0, 10),
      month: biz.reportingPeriod || new Date().toISOString().slice(0, 7),
      scope: f.scope,
      category: f.category,
      sourceName: label,
      activityData: qty,
      unit: f.unit,
      emissionFactorId: f.id,
      factorKgCo2e: f.factorKgCo2e,
      factorSource: f.source,
      factorVersion: f.version,
      factorYear: f.year,
      verificationStatus: f.verificationStatus,
      co2eKg: Math.round(qty * f.factorKgCo2e * 100) / 100,
      costInr: Math.round(cost),
      qualityTier: f.tier,
      documentId: findDoc(id),
      notes: `Live-synced from Business Profile (${qty} ${f.unit} × ${f.factorKgCo2e} kg/${f.unit}).`,
    };
  };
  return [
    make('em-elec', biz.monthlyElectricityKwh, FACTOR_IDS.ELECTRICITY_CEA_V22, 'MSEDCL Plant Grid Electricity (Monthly)', biz.monthlyElectricityKwh * (biz.electricityTariffInr || 0)),
    make('em-diesel', biz.monthlyDieselLitres, FACTOR_IDS.DIESEL, 'DG Set Diesel Consumption (Monthly)', biz.monthlyDieselLitres * 94),
    make('em-lpg', biz.monthlyLpgKg, FACTOR_IDS.LPG, 'LPG Cylinders — Pre-heating & Process (Monthly)', biz.monthlyLpgKg * 93),
    make('em-petrol', biz.monthlyPetrolLitres ?? 0, FACTOR_IDS.PETROL, 'Petrol Vehicles (Monthly)', (biz.monthlyPetrolLitres ?? 0) * 105),
    make('em-png', biz.monthlyPngScm, FACTOR_IDS.PNG, 'PNG Natural Gas (Monthly)', biz.monthlyPngScm * 53),
  ].filter((x): x is EmissionEntry => x !== null);
}

function mapBackendOrder(raw: Record<string, unknown>): OrderCarbonRecord {
  return {
    id: String(raw.id || `ord-${Date.now()}`),
    certificateNo: String(raw.certificate_no || ''),
    createdAt: String(raw.created_at || '').slice(0, 10),
    buyerName: String(raw.buyer_name || ''),
    partName: String(raw.part_name || ''),
    partNumber: String(raw.part_number || ''),
    quantity: Number(raw.quantity || 1),
    materialFactorId: String(raw.material_factor_id || FACTOR_IDS.STEEL_PRIMARY),
    materialWeightPerPartKg: Number(raw.material_weight_per_part_kg || 0),
    billetInputWeightPerPartKg: Number(raw.billet_weight_per_part_kg || raw.material_weight_per_part_kg || 0),
    freightTonneKm: Number(raw.freight_tonne_km || 0),
    productionSharePct: Number(raw.production_share_pct || 0),
    materialCo2eKg: Number(raw.material_co2e_kg || 0),
    electricityCo2eKg: Number(raw.electricity_co2e_kg || 0),
    fuelCo2eKg: Number(raw.fuel_co2e_kg || 0),
    freightCo2eKg: Number(raw.freight_co2e_kg || 0),
    totalOrderCo2eKg: Number(raw.total_order_co2e_kg || 0),
    perPartCo2eKg: Number(raw.per_part_co2e_kg || 0),
    trustScoreSnapshot: 0,
    hasUnverifiedFactor: true,
    linkedDocumentIds: [],
    notes: String(raw.notes || ''),
  };
}

function clearAllCarbonLensStorage() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('carbonlens_')) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

interface StoredState {
  business: BusinessProfile;
  documents: DocumentRecord[];
  baseEmissions: EmissionEntry[];
  roiOptions: RoiOption[];
  tasks: ActionTask[];
  orders: OrderCarbonRecord[];
  passportPermissions: PassportPermission[];
  language: LanguageCode;
}

interface CarbonLensContextValue {
  user: AuthUserDto | null;
  isDemoAccount: boolean;
  authLoading: boolean;
  isAuthenticated: boolean;
  loginWithBackend: (email: string, password: string) => Promise<AuthUserDto>;
  signupWithBackend: (name: string, email: string, password: string, confirmPassword: string) => Promise<AuthUserDto>;
  enterDemoAccount: () => void;
  logout: () => Promise<void>;

  business: BusinessProfile;
  updateBusiness: (partial: Partial<BusinessProfile>) => void;

  documents: DocumentRecord[];
  addDocument: (doc: DocumentRecord) => void;
  updateDocument: (id: string, partial: Partial<DocumentRecord>) => void;
  deleteDocument: (id: string) => void;
  resolveDuplicateDocument: (id: string) => void;

  emissions: EmissionEntry[];
  addEmission: (entry: EmissionEntry) => void;
  deleteEmission: (id: string) => void;

  monthlyMetrics: MonthlyMetric[];
  recommendations: Recommendation[];

  roiOptions: RoiOption[];
  updateRoiOption: (id: string, partial: Partial<RoiOption>) => void;

  tasks: ActionTask[];
  addTask: (task: ActionTask) => void;
  updateTask: (id: string, partial: Partial<ActionTask>) => void;
  deleteTask: (id: string) => void;

  orders: OrderCarbonRecord[];
  addOrder: (order: OrderCarbonRecord) => Promise<OrderCarbonRecord>;
  deleteOrder: (id: string) => void;

  passportPermissions: PassportPermission[];
  togglePassportPermission: (id: string) => void;
  addPassportPermission: (perm: PassportPermission) => void;

  trustScore: TrustScoreResult;
  trustHistory: TrustScoreHistoryPoint[];
  leakAlerts: LeakAlert[];
  totals: {
    scope1Kg: number;
    scope2Kg: number;
    scope3Kg: number;
    totalKg: number;
    totalTonnes: number;
    monthlyEnergySpendInr: number;
    potentialAnnualSavingsInr: number;
    potentialReductionKg: number;
    intensityPerCr: number;
    unverifiedSharePct: number;
    duplicateBlockedCount: number;
  };

  calcDrawer: CalcBreakdownPayload | null;
  openCalcDrawer: (payload: CalcBreakdownPayload) => void;
  closeCalcDrawer: () => void;

  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;

  copilotOpen: boolean;
  setCopilotOpen: (open: boolean) => void;

  backendHealth: BackendHealth | null;
  refreshBackendHealth: () => Promise<void>;

  toasts: ToastMessage[];
  notify: (type: ToastMessage['type'], title: string, description?: string) => void;
  dismissToast: (id: string) => void;

  runFullDemoFlow: () => OrderCarbonRecord;
  resetDemoData: () => void;
}

const CarbonLensContext = createContext<CarbonLensContextValue | undefined>(undefined);

export const CarbonLensProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [isDemoAccount, setIsDemoAccount] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(true);

  const [business, setBusiness] = useState<BusinessProfile>(() => createEmptyBusinessProfile());
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [baseEmissions, setBaseEmissions] = useState<EmissionEntry[]>([]);
  const [roiOptions, setRoiOptions] = useState<RoiOption[]>([]);
  const [tasks, setTasks] = useState<ActionTask[]>([]);
  const [rawOrders, setOrders] = useState<OrderCarbonRecord[]>([]);
  const [passportPermissions, setPassportPermissions] = useState<PassportPermission[]>([]);
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [calcDrawer, setCalcDrawer] = useState<CalcBreakdownPayload | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [backendHealth, setBackendHealth] = useState<BackendHealth | null>(null);

  const isAuthenticated = Boolean(user) || isDemoAccount;
  const activeStorageKey = isDemoAccount
    ? `${STORAGE_PREFIX}demo`
    : user?.business_id
    ? `${STORAGE_PREFIX}${user.business_id}`
    : null;

  const refreshBackendHealth = async () => {
    const h = await checkBackendHealth();
    setBackendHealth(h);
  };

  const resetStateEmpty = () => {
    setBusiness(createEmptyBusinessProfile());
    setDocuments([]);
    setBaseEmissions([]);
    setRoiOptions([]);
    setTasks([]);
    setOrders([]);
    setPassportPermissions([]);
    setLanguage('en');
  };

  const loadDemoRecords = () => {
    setBusiness(INITIAL_BUSINESS_PROFILE);
    setDocuments(INITIAL_DOCUMENTS);
    setBaseEmissions(INITIAL_BASE_EMISSIONS);
    setRoiOptions(INITIAL_ROI_OPTIONS);
    setTasks(INITIAL_TASKS);
    setOrders(INITIAL_ORDERS);
    setPassportPermissions(INITIAL_PASSPORT_PERMISSIONS);
    setLanguage('en');
  };

  const loadScopedCache = (key: string, fallbackBiz: BusinessProfile) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) {
        setBusiness(fallbackBiz);
        setDocuments([]);
        setBaseEmissions([]);
        setRoiOptions([]);
        setTasks([]);
        setOrders([]);
        setPassportPermissions([]);
        return;
      }
      const parsed = JSON.parse(raw) as Partial<StoredState>;
      setBusiness(fallbackBiz.businessId ? { ...fallbackBiz, ...(parsed.business?.businessId === fallbackBiz.businessId ? parsed.business : {}) } : (parsed.business ?? fallbackBiz));
      setDocuments(parsed.documents ?? []);
      setBaseEmissions(parsed.baseEmissions ?? []);
      setRoiOptions(parsed.roiOptions ?? []);
      setTasks(parsed.tasks ?? []);
      setOrders(parsed.orders ?? []);
      setPassportPermissions(parsed.passportPermissions ?? []);
      if (parsed.language) setLanguage(parsed.language);
    } catch {
      setBusiness(fallbackBiz);
    }
  };

  // Restore session on mount (real token via /api/auth/me OR explicit demo mode)
  useEffect(() => {
    let cancelled = false;
    const probeHealthWithRetry = async () => {
      for (const delayMs of [0, 3000, 8000]) {
        if (cancelled) return;
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
        if (cancelled) return;
        const h = await checkBackendHealth();
        if (h) {
          if (!cancelled) setBackendHealth(h);
          return;
        }
      }
    };
    probeHealthWithRetry();
    const boot = async () => {
      try {
        const token = getAuthToken();
        if (token) {
          const res = await apiMe();
          setUser(res.user);
          setIsDemoAccount(false);
          const mappedBiz = mapBackendBusiness(res.business, res.user.name, res.user.email);
          if (res.user.business_id) {
            loadScopedCache(`${STORAGE_PREFIX}${res.user.business_id}`, mappedBiz);
            // Hydrate real saved emissions & orders straight from backend DB
            setBaseEmissions(buildBaseEmissionsFromBusiness(mappedBiz));
            apiListOrders(res.user.business_id)
              .then((ordRes) => {
                if (ordRes.orders.length > 0) {
                  setOrders(ordRes.orders.map(mapBackendOrder));
                }
              })
              .catch(() => {});
          } else {
            resetStateEmpty();
          }
        } else if (localStorage.getItem(DEMO_FLAG_KEY) === 'true') {
          setIsDemoAccount(true);
          // Preserve demo edits/state across browser refresh (only reset if missing or legacy ID)
          try {
            const rawDemo = localStorage.getItem(`${STORAGE_PREFIX}demo`);
            const parsed = rawDemo ? (JSON.parse(rawDemo) as Partial<StoredState>) : null;
            if (parsed && parsed.business && parsed.business.businessId === INITIAL_BUSINESS_PROFILE.businessId) {
              setBusiness(parsed.business);
              setDocuments(parsed.documents ?? INITIAL_DOCUMENTS);
              setBaseEmissions(parsed.baseEmissions ?? INITIAL_BASE_EMISSIONS);
              setRoiOptions(parsed.roiOptions ?? INITIAL_ROI_OPTIONS);
              setTasks(parsed.tasks ?? INITIAL_TASKS);
              setOrders(parsed.orders ?? INITIAL_ORDERS);
              setPassportPermissions(parsed.passportPermissions ?? INITIAL_PASSPORT_PERMISSIONS);
              if (parsed.language) setLanguage(parsed.language);
            } else {
              loadDemoRecords();
            }
          } catch {
            loadDemoRecords();
          }
        }
      } catch {
        setAuthToken(null);
        setUser(null);
        resetStateEmpty();
      } finally {
        setAuthLoading(false);
      }
    };
    boot();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist scoped state ONLY when authenticated (never leaks across accounts)
  useEffect(() => {
    if (!activeStorageKey || authLoading) return;
    try {
      const payload: StoredState = {
        business,
        documents,
        baseEmissions,
        roiOptions,
        tasks,
        orders: rawOrders,
        passportPermissions,
        language,
      };
      localStorage.setItem(activeStorageKey, JSON.stringify(payload));
    } catch {
      // ignore quota errors
    }
  }, [activeStorageKey, authLoading, business, documents, baseEmissions, roiOptions, tasks, rawOrders, passportPermissions, language]);

  const notify = (type: ToastMessage['type'], title: string, description?: string) => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, title, description }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  };

  const dismissToast = (id: string) => setToasts((prev) => prev.filter((t) => t.id !== id));

  const loginWithBackend = async (email: string, password: string): Promise<AuthUserDto> => {
    clearAllCarbonLensStorage();
    const res = await apiLogin(email, password);
    setAuthToken(res.token);
    setIsDemoAccount(false);
    setUser(res.user);
    refreshBackendHealth();
    if (res.user.role === 'admin') {
      resetStateEmpty();
    } else {
      const biz = mapBackendBusiness(res.business, res.user.name, res.user.email);
      resetStateEmpty();
      setBusiness(biz);
      setBaseEmissions(buildBaseEmissionsFromBusiness(biz));
      if (biz.businessId) {
        apiListOrders(biz.businessId)
          .then((ordRes) => {
            if (ordRes.orders.length > 0) setOrders(ordRes.orders.map(mapBackendOrder));
          })
          .catch(() => {});
      }
    }
    return res.user;
  };

  const signupWithBackend = async (
    name: string,
    email: string,
    password: string,
    confirmPassword: string
  ): Promise<AuthUserDto> => {
    clearAllCarbonLensStorage();
    const res = await apiSignup({
      name,
      email,
      password,
      confirm_password: confirmPassword,
    });
    setAuthToken(res.token);
    setIsDemoAccount(false);
    setUser(res.user);
    refreshBackendHealth();
    // Guarantee brand-new owner starts 100% EMPTY
    resetStateEmpty();
    setBusiness(mapBackendBusiness(res.business, name, email));
    return res.user;
  };

  const enterDemoAccount = () => {
    clearAllCarbonLensStorage();
    localStorage.setItem(DEMO_FLAG_KEY, 'true');
    setUser(null);
    setIsDemoAccount(true);
    loadDemoRecords();
  };

  const logout = async () => {
    if (getAuthToken()) {
      await apiLogout();
    }
    setAuthToken(null);
    setUser(null);
    setIsDemoAccount(false);
    resetStateEmpty();
    clearAllCarbonLensStorage();
  };

  const updateBusiness = (partial: Partial<BusinessProfile>) => {
    setBusiness((prev) => {
      const next = {
        ...prev,
        ...partial,
        updatedAt: new Date().toISOString().slice(0, 10),
      };
      // Automatically keep Scope 1 & 2 baseEmissions synchronized with live business energy/fuel inputs
      const energyTouched =
        'monthlyElectricityKwh' in partial ||
        'electricityTariffInr' in partial ||
        'monthlyDieselLitres' in partial ||
        'monthlyPetrolLitres' in partial ||
        'monthlyLpgKg' in partial ||
        'monthlyPngScm' in partial;
      if (energyTouched) {
        const syncEntry = (id: string, qty: number, factorId: string, label: string, cost: number, docId?: string) => {
          const f = getFactorById(factorId);
          if (!f) return null;
          return {
            id,
            date: next.updatedAt,
            month: next.reportingPeriod || '2026-12',
            scope: f.scope,
            category: f.category,
            sourceName: label,
            activityData: qty,
            unit: f.unit,
            emissionFactorId: f.id,
            factorKgCo2e: f.factorKgCo2e,
            factorSource: f.source,
            factorVersion: f.version,
            factorYear: f.year,
            verificationStatus: f.verificationStatus,
            co2eKg: Math.round(qty * f.factorKgCo2e * 100) / 100,
            costInr: Math.round(cost),
            qualityTier: f.tier,
            documentId: docId,
            notes: `Live-synced from Business Profile (${qty} ${f.unit} × ${f.factorKgCo2e} kg/${f.unit}).`,
          } as EmissionEntry;
        };
        setBaseEmissions((old) => {
          const findDoc = (id: string) => old.find((e) => e.id === id)?.documentId;
          const nextRows = [
            syncEntry('em-elec', next.monthlyElectricityKwh, FACTOR_IDS.ELECTRICITY_CEA_V22, 'MSEDCL Plant Grid Electricity (Monthly)', next.monthlyElectricityKwh * (next.electricityTariffInr || 9.2), findDoc('em-elec')),
            syncEntry('em-diesel', next.monthlyDieselLitres, FACTOR_IDS.DIESEL, 'DG Set Diesel Consumption (Monthly)', next.monthlyDieselLitres * 94, findDoc('em-diesel')),
            syncEntry('em-lpg', next.monthlyLpgKg, FACTOR_IDS.LPG, 'LPG Cylinders — Pre-heating & Process (Monthly)', next.monthlyLpgKg * 93, findDoc('em-lpg')),
            (next.monthlyPetrolLitres ?? 0) > 0
              ? syncEntry('em-petrol', next.monthlyPetrolLitres ?? 0, FACTOR_IDS.PETROL, 'Petrol Vehicles (Monthly)', (next.monthlyPetrolLitres ?? 0) * 105, findDoc('em-petrol'))
              : null,
            next.monthlyPngScm > 0
              ? syncEntry('em-png', next.monthlyPngScm, FACTOR_IDS.PNG, 'PNG Natural Gas (Monthly)', next.monthlyPngScm * 53, findDoc('em-png'))
              : null,
          ].filter((x): x is EmissionEntry => x !== null && x.activityData > 0);
          return nextRows;
        });
      }
      return next;
    });
  };

  const addDocument = (doc: DocumentRecord) => {
    setDocuments((prev) => [doc, ...prev]);
  };

  const updateDocument = (id: string, partial: Partial<DocumentRecord>) => {
    setDocuments((prev) => {
      const next = prev.map((d) => (d.id === id ? { ...d, ...partial } : d));
      const updated = next.find((d) => d.id === id);
      // When an electricity/fuel bill is CONFIRMED ('processed'), sync its verified reading to business energy
      if (updated && updated.status === 'processed' && (updated.quantity ?? 0) > 0) {
        if (updated.category === 'electricity_bill') {
          setBusiness((b) => ({
            ...b,
            monthlyElectricityKwh: updated.quantity!,
            reportingPeriod: updated.reportingPeriod || b.reportingPeriod,
          }));
        } else if (updated.category === 'fuel_receipt') {
          if (updated.classifiedFactorId === FACTOR_IDS.DIESEL) {
            setBusiness((b) => ({ ...b, monthlyDieselLitres: updated.quantity! }));
          } else if (updated.classifiedFactorId === FACTOR_IDS.PNG) {
            setBusiness((b) => ({ ...b, monthlyPngScm: updated.quantity! }));
          } else if (updated.classifiedFactorId === FACTOR_IDS.LPG) {
            setBusiness((b) => ({ ...b, monthlyLpgKg: updated.quantity! }));
          } else if (updated.classifiedFactorId === FACTOR_IDS.PETROL) {
            setBusiness((b) => ({ ...b, monthlyPetrolLitres: updated.quantity! }));
          }
        }
      }
      return next;
    });
  };

  const deleteDocument = (id: string) => setDocuments((prev) => prev.filter((d) => d.id !== id));

  const resolveDuplicateDocument = (id: string) => {
    setDocuments((prev) => prev.filter((d) => d.id !== id));
    notify('success', 'Duplicate removed', 'Carbon Trust Score and double-counting alerts updated.');
  };

  const addEmission = (entry: EmissionEntry) => setBaseEmissions((prev) => [entry, ...prev]);

  const deleteEmission = (id: string) => {
    if (id.startsWith('em-inv-')) {
      deleteDocument(id.replace('em-inv-', ''));
      notify('info', 'Invoice & Scope 3 entry removed', 'Removed linked purchase invoice.');
      return;
    }
    setBaseEmissions((prev) => prev.filter((e) => e.id !== id));
  };

  const updateRoiOption = (id: string, partial: Partial<RoiOption>) => {
    setRoiOptions((prev) => prev.map((o) => (o.id === id ? { ...o, ...partial } : o)));
  };

  const addTask = (task: ActionTask) => setTasks((prev) => [task, ...prev]);
  const updateTask = (id: string, partial: Partial<ActionTask>) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...partial } : t)));
  };
  const deleteTask = (id: string) => setTasks((prev) => prev.filter((t) => t.id !== id));

  const addOrder = async (order: OrderCarbonRecord): Promise<OrderCarbonRecord> => {
    if (user && !isDemoAccount) {
      const res = await apiCreateOrder({
        business_id: business.businessId || user.business_id,
        buyer_name: order.buyerName,
        part_name: order.partName,
        part_number: order.partNumber,
        quantity: order.quantity,
        material_factor_id: order.materialFactorId,
        billet_weight_per_part_kg: order.billetInputWeightPerPartKg ?? order.materialWeightPerPartKg,
        material_weight_per_part_kg: order.materialWeightPerPartKg,
        freight_tonne_km: order.freightTonneKm ?? 0,
        production_share_pct: order.productionSharePct,
        notes: order.notes || '',
      });
      const srv = res?.order;
      if (!srv || !srv.id || !srv.certificate_no) {
        throw new Error('Backend did not return a valid order ID and certificate number.');
      }
      const savedOrder: OrderCarbonRecord = {
        ...order,
        id: String(srv.id),
        certificateNo: String(srv.certificate_no),
        createdAt: srv.created_at ? String(srv.created_at).slice(0, 10) : order.createdAt,
        materialCo2eKg: typeof srv.material_co2e_kg === 'number' ? srv.material_co2e_kg : order.materialCo2eKg,
        electricityCo2eKg: typeof srv.electricity_co2e_kg === 'number' ? srv.electricity_co2e_kg : order.electricityCo2eKg,
        fuelCo2eKg: typeof srv.fuel_co2e_kg === 'number' ? srv.fuel_co2e_kg : order.fuelCo2eKg,
        freightCo2eKg: typeof srv.freight_co2e_kg === 'number' ? srv.freight_co2e_kg : order.freightCo2eKg,
        totalOrderCo2eKg: typeof srv.total_order_co2e_kg === 'number' ? srv.total_order_co2e_kg : order.totalOrderCo2eKg,
        perPartCo2eKg: typeof srv.per_part_co2e_kg === 'number' ? srv.per_part_co2e_kg : order.perPartCo2eKg,
      };
      setOrders((prev) => [savedOrder, ...prev.filter((o) => o.id !== savedOrder.id)]);
      return savedOrder;
    }
    setOrders((prev) => [order, ...prev]);
    return order;
  };
  const deleteOrder = (id: string) => {
    setOrders((prev) => prev.filter((o) => o.id !== id));
    if (user && !isDemoAccount) {
      apiDeleteOrder(id).catch(() => {});
    }
  };

  const togglePassportPermission = (id: string) => {
    setPassportPermissions((prev) => prev.map((p) => (p.id === id ? { ...p, active: !p.active } : p)));
  };
  const addPassportPermission = (perm: PassportPermission) => {
    setPassportPermissions((prev) => [perm, ...prev]);
  };

  const emissions = useMemo(() => {
    const scope3Derived = deriveScope3FromDocuments(documents);
    return [...baseEmissions, ...scope3Derived];
  }, [baseEmissions, documents]);

  const monthlyMetrics = useMemo(() => {
    if (!isDemoAccount && baseEmissions.length === 0 && documents.length === 0) return [];
    const monthlyScope3 = emissions
      .filter((e) => e.scope === 'Scope 3')
      .reduce((s, e) => s + e.co2eKg, 0);
    return isDemoAccount
      ? INITIAL_MONTHLY_METRICS.map((m, idx) => {
          const isLatest = idx === INITIAL_MONTHLY_METRICS.length - 1;
          const s1 = isLatest
            ? emissions.filter((e) => e.scope === 'Scope 1').reduce((s, e) => s + e.co2eKg, 0)
            : m.scope1Kg;
          const s2 = isLatest
            ? emissions.filter((e) => e.scope === 'Scope 2').reduce((s, e) => s + e.co2eKg, 0)
            : m.scope2Kg;
          return {
            ...m,
            electricityKwh: isLatest ? business.monthlyElectricityKwh : m.electricityKwh,
            dieselLitres: isLatest ? business.monthlyDieselLitres : m.dieselLitres,
            scope1Kg: Math.round(s1 * 10) / 10,
            scope2Kg: Math.round(s2 * 10) / 10,
            scope3Kg: Math.round(monthlyScope3 * 10) / 10,
            totalKg: Math.round((s1 + s2 + monthlyScope3) * 10) / 10,
          };
        })
      : [];
  }, [emissions, isDemoAccount, baseEmissions.length, documents.length, business.monthlyElectricityKwh, business.monthlyDieselLitres]);

  const trustScore = useMemo(
    () =>
      calculateCarbonTrustScore(
        documents,
        emissions,
        isDemoAccount ? ['2026-09', '2026-10', '2026-11'] : [business.reportingPeriod || '2026-12'],
        business
      ),
    [documents, emissions, business, isDemoAccount]
  );

  const orders = useMemo(
    () =>
      rawOrders.map((o) => ({
        ...o,
        trustScoreSnapshot: o.trustScoreSnapshot > 0 ? o.trustScoreSnapshot : trustScore.overall,
      })),
    [rawOrders, trustScore.overall]
  );

  const trustHistory = useMemo(() => {
    if (!isDemoAccount) return [];
    const base = [...INITIAL_TRUST_HISTORY];
    base[base.length - 1] = {
      month: 'Dec 26',
      score: trustScore.overall,
      documentReliability: trustScore.categories[0].score,
      completeness: trustScore.categories[1].score,
      factorReliability: trustScore.categories[2].score,
      duplicateChecks: trustScore.categories[3].score,
    };
    return base;
  }, [trustScore, isDemoAccount]);

  const leakAlerts = useMemo(() => (monthlyMetrics.length > 0 ? detectCarbonLeaks(monthlyMetrics) : []), [monthlyMetrics]);

  const totals = useMemo(() => {
    const scope1Kg = emissions.filter((e) => e.scope === 'Scope 1').reduce((s, e) => s + e.co2eKg, 0);
    const scope2Kg = emissions.filter((e) => e.scope === 'Scope 2').reduce((s, e) => s + e.co2eKg, 0);
    const scope3Kg = emissions.filter((e) => e.scope === 'Scope 3').reduce((s, e) => s + e.co2eKg, 0);
    const totalKg = scope1Kg + scope2Kg + scope3Kg;
    const totalTonnes = totalKg / 1000;
    const latestMonth = monthlyMetrics[monthlyMetrics.length - 1];
    const monthlyEnergySpendInr =
      latestMonth?.energySpendInr ?? Math.round(business.monthlyElectricityKwh * business.electricityTariffInr);
    const potentialAnnualSavingsInr = roiOptions
      .filter((o) => o.enabled && o.annualNetSavingsInr > 0)
      .reduce((s, o) => s + o.annualNetSavingsInr, 0);
    const potentialReductionKg = roiOptions
      .filter((o) => o.enabled)
      .reduce((s, o) => s + o.annualReductionKg, 0);
    const turnoverCr = Math.max(0.1, (business.annualTurnoverInr || 0) / 1e7);
    const unverifiedKg = emissions
      .filter((e) => e.verificationStatus === 'UNVERIFIED')
      .reduce((s, e) => s + e.co2eKg, 0);

    return {
      scope1Kg,
      scope2Kg,
      scope3Kg,
      totalKg,
      totalTonnes,
      monthlyEnergySpendInr,
      potentialAnnualSavingsInr,
      potentialReductionKg,
      intensityPerCr: business.annualTurnoverInr > 0 ? totalTonnes / turnoverCr : 0,
      unverifiedSharePct: totalKg > 0 ? Math.round((unverifiedKg / totalKg) * 100) : 0,
      duplicateBlockedCount: documents.filter((d) => d.status === 'duplicate_flagged').length,
    };
  }, [emissions, monthlyMetrics, roiOptions, business.annualTurnoverInr, business.monthlyElectricityKwh, business.electricityTariffInr, documents]);

  const runFullDemoFlow = (): OrderCarbonRecord => {
    // Always load the canonical, mathematically consistent Shree Ganesh Engineering Works
    // DEMO dataset cleanly (never read stale closures or overwrite with legacy 25.8k kWh / 18.5t steel bills).
    clearAllCarbonLensStorage();
    localStorage.setItem(DEMO_FLAG_KEY, 'true');
    setUser(null);
    setIsDemoAccount(true);
    loadDemoRecords();

    const demoS3 = deriveScope3FromDocuments(INITIAL_DOCUMENTS);
    const demoAllEmissions = [...INITIAL_BASE_EMISSIONS, ...demoS3];
    const demoCts = calculateCarbonTrustScore(
      INITIAL_DOCUMENTS,
      demoAllEmissions,
      ['2026-09', '2026-10', '2026-11'],
      INITIAL_BUSINESS_PROFILE
    );
    const demoOrder: OrderCarbonRecord = {
      ...INITIAL_ORDERS[0],
      trustScoreSnapshot: demoCts.overall,
    };
    setOrders([demoOrder]);
    notify(
      'success',
      'Demo dataset loaded',
      `Shree Ganesh Engineering Works (DEMO): ${(
        demoAllEmissions.reduce((s, e) => s + e.co2eKg, 0) / 1000
      ).toFixed(2)} tCO₂e/mo · CTS ${demoCts.overall}/100.`
    );
    return demoOrder;
  };

  const resetDemoData = () => {
    if (!isDemoAccount) return;
    localStorage.removeItem(`${STORAGE_PREFIX}demo`);
    loadDemoRecords();
    notify('info', 'Demo data restored', 'All illustrative MSME records have been reset.');
  };

  return (
    <CarbonLensContext.Provider
      value={{
        user,
        isDemoAccount,
        authLoading,
        isAuthenticated,
        loginWithBackend,
        signupWithBackend,
        enterDemoAccount,
        logout,
        business,
        updateBusiness,
        documents,
        addDocument,
        updateDocument,
        deleteDocument,
        resolveDuplicateDocument,
        emissions,
        addEmission,
        deleteEmission,
        monthlyMetrics,
        recommendations: isDemoAccount ? INITIAL_RECOMMENDATIONS : [],
        roiOptions,
        updateRoiOption,
        tasks,
        addTask,
        updateTask,
        deleteTask,
        orders,
        addOrder,
        deleteOrder,
        passportPermissions,
        togglePassportPermission,
        addPassportPermission,
        trustScore,
        trustHistory,
        leakAlerts,
        totals,
        calcDrawer,
        openCalcDrawer: (payload) => setCalcDrawer(payload),
        closeCalcDrawer: () => setCalcDrawer(null),
        language,
        setLanguage,
        copilotOpen,
        setCopilotOpen,
        backendHealth,
        refreshBackendHealth,
        toasts,
        notify,
        dismissToast,
        runFullDemoFlow,
        resetDemoData,
      }}
    >
      {children}
    </CarbonLensContext.Provider>
  );
};

export function useCarbonLens() {
  const ctx = useContext(CarbonLensContext);
  if (!ctx) throw new Error('useCarbonLens must be used within CarbonLensProvider');
  return ctx;
}
