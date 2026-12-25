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
} from '../data/mockData';
import {
  calculateCarbonTrustScore,
  deriveScope3FromDocuments,
  detectCarbonLeaks,
} from '../utils/calculations';
import { DEMO_BILL_TEXT, parseExtractedText } from '../services/documentExtractor';
import { BackendHealth, checkBackendHealth } from '../services/api';
import { FACTOR_IDS, getFactorById, getFactorValue } from '../data/emissionFactors';

const STORAGE_KEY = 'carbonlens_state_v4';

interface StoredState {
  business: BusinessProfile;
  documents: DocumentRecord[];
  baseEmissions: EmissionEntry[]; // Scope 1, Scope 2, & manually added custom entries
  roiOptions: RoiOption[];
  tasks: ActionTask[];
  orders: OrderCarbonRecord[];
  passportPermissions: PassportPermission[];
  language: LanguageCode;
  isAuthenticated: boolean;
}

interface CarbonLensContextValue {
  business: BusinessProfile;
  updateBusiness: (partial: Partial<BusinessProfile>) => void;

  documents: DocumentRecord[];
  addDocument: (doc: DocumentRecord) => void;
  updateDocument: (id: string, partial: Partial<DocumentRecord>) => void;
  deleteDocument: (id: string) => void;
  resolveDuplicateDocument: (id: string) => void;

  // Unified emission list = baseEmissions (Scope 1/2/manual) + LIVE derived Scope 3 from non-duplicate invoices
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
  addOrder: (order: OrderCarbonRecord) => void;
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

  isAuthenticated: boolean;
  loginDemo: (email?: string) => void;
  logout: () => void;

  backendHealth: BackendHealth | null;
  refreshBackendHealth: () => Promise<void>;

  toasts: ToastMessage[];
  notify: (type: ToastMessage['type'], title: string, description?: string) => void;
  dismissToast: (id: string) => void;

  runFullDemoFlow: () => OrderCarbonRecord;
  resetDemoData: () => void;
}

const CarbonLensContext = createContext<CarbonLensContextValue | undefined>(undefined);

function loadInitialState(): Partial<StoredState> | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export const CarbonLensProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const saved = useMemo(() => loadInitialState(), []);

  const [business, setBusiness] = useState<BusinessProfile>(saved?.business ?? INITIAL_BUSINESS_PROFILE);
  const [documents, setDocuments] = useState<DocumentRecord[]>(saved?.documents ?? INITIAL_DOCUMENTS);
  const [baseEmissions, setBaseEmissions] = useState<EmissionEntry[]>(
    saved?.baseEmissions ?? INITIAL_BASE_EMISSIONS
  );
  const [recommendations] = useState<Recommendation[]>(INITIAL_RECOMMENDATIONS);
  const [roiOptions, setRoiOptions] = useState<RoiOption[]>(saved?.roiOptions ?? INITIAL_ROI_OPTIONS);
  const [tasks, setTasks] = useState<ActionTask[]>(saved?.tasks ?? INITIAL_TASKS);
  const [rawOrders, setOrders] = useState<OrderCarbonRecord[]>(saved?.orders ?? INITIAL_ORDERS);
  const [passportPermissions, setPassportPermissions] = useState<PassportPermission[]>(
    saved?.passportPermissions ?? INITIAL_PASSPORT_PERMISSIONS
  );
  const [language, setLanguage] = useState<LanguageCode>(saved?.language ?? 'en');
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(saved?.isAuthenticated ?? true);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [calcDrawer, setCalcDrawer] = useState<CalcBreakdownPayload | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [backendHealth, setBackendHealth] = useState<BackendHealth | null>(null);

  const refreshBackendHealth = async () => {
    const h = await checkBackendHealth();
    setBackendHealth(h);
  };

  useEffect(() => {
    refreshBackendHealth();
  }, []);

  useEffect(() => {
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
        isAuthenticated,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [business, documents, baseEmissions, roiOptions, tasks, rawOrders, passportPermissions, language, isAuthenticated]);

  const notify = (type: ToastMessage['type'], title: string, description?: string) => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, title, description }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  };

  const dismissToast = (id: string) => setToasts((prev) => prev.filter((t) => t.id !== id));

  const updateBusiness = (partial: Partial<BusinessProfile>) => {
    setBusiness((prev) => ({
      ...prev,
      ...partial,
      updatedAt: new Date().toISOString().slice(0, 10),
    }));
  };

  const addDocument = (doc: DocumentRecord) => {
    setDocuments((prev) => [doc, ...prev]);
  };

  const updateDocument = (id: string, partial: Partial<DocumentRecord>) => {
    setDocuments((prev) => prev.map((d) => (d.id === id ? { ...d, ...partial } : d)));
  };

  const deleteDocument = (id: string) => {
    setDocuments((prev) => prev.filter((d) => d.id !== id));
  };

  const resolveDuplicateDocument = (id: string) => {
    setDocuments((prev) => prev.filter((d) => d.id !== id));
    notify('success', 'Duplicate removed', 'Carbon Trust Score and double-counting alerts updated.');
  };

  const addEmission = (entry: EmissionEntry) => {
    setBaseEmissions((prev) => [entry, ...prev]);
  };

  const deleteEmission = (id: string) => {
    const isDerived = id.startsWith('em-inv-');
    if (isDerived) {
      const docId = id.replace('em-inv-', '');
      deleteDocument(docId);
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

  const addOrder = (order: OrderCarbonRecord) => setOrders((prev) => [order, ...prev]);
  const deleteOrder = (id: string) => setOrders((prev) => prev.filter((o) => o.id !== id));

  const togglePassportPermission = (id: string) => {
    setPassportPermissions((prev) => prev.map((p) => (p.id === id ? { ...p, active: !p.active } : p)));
  };
  const addPassportPermission = (perm: PassportPermission) => {
    setPassportPermissions((prev) => [perm, ...prev]);
  };

  const loginDemo = (email?: string) => {
    setIsAuthenticated(true);
    if (email) setBusiness((prev) => ({ ...prev, email }));
  };
  const logout = () => setIsAuthenticated(false);

  // Unified Single Source of Truth for ALL emissions across the entire app
  const emissions = useMemo(() => {
    const scope3Derived = deriveScope3FromDocuments(documents);
    return [...baseEmissions, ...scope3Derived];
  }, [baseEmissions, documents]);

  // Monthly chart series synced with actual Scope 3 invoice totals (distributed cleanly per month)
  const monthlyMetrics = useMemo(() => {
    const totalScope3 = emissions
      .filter((e) => e.scope === 'Scope 3')
      .reduce((s, e) => s + e.co2eKg, 0);
    const avgScope3PerMo = totalScope3 / INITIAL_MONTHLY_METRICS.length;
    return INITIAL_MONTHLY_METRICS.map((m) => ({
      ...m,
      scope3Kg: Math.round(avgScope3PerMo),
      totalKg: Math.round(m.scope1Kg + m.scope2Kg + avgScope3PerMo),
    }));
  }, [emissions]);

  const trustScore = useMemo(
    () => calculateCarbonTrustScore(documents, emissions, ['2026-09', '2026-10', '2026-11'], business),
    [documents, emissions, business]
  );

  // Ensure no order ever displays a hardcoded 0/76 snapshot — compute dynamically when unset
  const orders = useMemo(
    () =>
      rawOrders.map((o) => ({
        ...o,
        trustScoreSnapshot: o.trustScoreSnapshot > 0 ? o.trustScoreSnapshot : trustScore.overall,
      })),
    [rawOrders, trustScore.overall]
  );

  const trustHistory = useMemo(() => {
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
  }, [trustScore]);

  const leakAlerts = useMemo(() => detectCarbonLeaks(monthlyMetrics), [monthlyMetrics]);

  const totals = useMemo(() => {
    const scope1Kg = emissions.filter((e) => e.scope === 'Scope 1').reduce((s, e) => s + e.co2eKg, 0);
    const scope2Kg = emissions.filter((e) => e.scope === 'Scope 2').reduce((s, e) => s + e.co2eKg, 0);
    const scope3Kg = emissions.filter((e) => e.scope === 'Scope 3').reduce((s, e) => s + e.co2eKg, 0);
    const totalKg = scope1Kg + scope2Kg + scope3Kg;
    const totalTonnes = totalKg / 1000;
    const latestMonth = monthlyMetrics[monthlyMetrics.length - 1];
    const monthlyEnergySpendInr = latestMonth?.energySpendInr ?? 377200;
    const potentialAnnualSavingsInr = roiOptions
      .filter((o) => o.enabled && o.annualNetSavingsInr > 0)
      .reduce((s, o) => s + o.annualNetSavingsInr, 0);
    const potentialReductionKg = roiOptions
      .filter((o) => o.enabled)
      .reduce((s, o) => s + o.annualReductionKg, 0);
    const turnoverCr = Math.max(0.1, business.annualTurnoverInr / 1e7);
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
      intensityPerCr: totalTonnes / turnoverCr,
      unverifiedSharePct: totalKg > 0 ? Math.round((unverifiedKg / totalKg) * 100) : 0,
      duplicateBlockedCount: documents.filter((d) => d.status === 'duplicate_flagged').length,
    };
  }, [emissions, monthlyMetrics, roiOptions, business.annualTurnoverInr, documents]);

  // One-click "Load Demo" pipeline: parse sample bill -> classify -> add doc -> calculate -> create Order Certificate
  const runFullDemoFlow = (): OrderCarbonRecord => {
    const parsedElec = parseExtractedText(
      DEMO_BILL_TEXT.electricity,
      'MSEDCL_Demo_Dec2026.pdf',
      'electricity_bill',
      'demo_sample',
      96
    );
    const parsedSteel = parseExtractedText(
      DEMO_BILL_TEXT.steelInvoice,
      'BharatSteel_Demo_9104.pdf',
      'purchase_invoice',
      'demo_sample',
      95
    );

    const ts = Date.now();
    const elecDocId = `doc-demo-el-${ts}`;
    const steelDocId = `doc-demo-st-${ts}`;

    const elecDoc: DocumentRecord = {
      id: elecDocId,
      fileName: 'MSEDCL_Demo_Dec2026.pdf',
      fileSizeKb: 24,
      fileType: 'application/pdf',
      category: 'electricity_bill',
      uploadedAt: new Date().toISOString().slice(0, 10),
      ...parsedElec,
      status: 'processed',
    };

    const steelDoc: DocumentRecord = {
      id: steelDocId,
      fileName: 'BharatSteel_Demo_9104.pdf',
      fileSizeKb: 31,
      fileType: 'application/pdf',
      category: 'purchase_invoice',
      uploadedAt: new Date().toISOString().slice(0, 10),
      ...parsedSteel,
      status: documents.some((d) => d.invoiceNumber === parsedSteel.invoiceNumber)
        ? 'duplicate_flagged'
        : 'processed',
    };

    setDocuments((prev) => [steelDoc, elecDoc, ...prev]);

    // Calculate a fresh Order Carbon Certificate from the parsed steel + electricity
    const matFactor = getFactorById(FACTOR_IDS.STEEL_PRIMARY)!;
    const qty = 500;
    const wtPerPart = 3.6;
    const prodSharePct = 10;
    const matKg = qty * wtPerPart * matFactor.factorKgCo2e;
    const elecKg = (parsedElec.quantity ?? business.monthlyElectricityKwh) * getFactorValue(FACTOR_IDS.ELECTRICITY_CEA_V22) * (prodSharePct / 100);
    const fuelKg =
      (business.monthlyDieselLitres * getFactorValue(FACTOR_IDS.DIESEL) +
        business.monthlyPngScm * getFactorValue(FACTOR_IDS.PNG) +
        business.monthlyLpgKg * getFactorValue(FACTOR_IDS.LPG)) *
      (prodSharePct / 100);

    const totalKg = matKg + elecKg + fuelKg;
    const demoOrder: OrderCarbonRecord = {
      id: `ord-demo-${ts}`,
      certificateNo: `CL-ORD-2026-${String(Math.floor(1000 + Math.random() * 8999))}`,
      createdAt: new Date().toISOString().slice(0, 10),
      buyerName: 'Aditya Birla / Hindalco Vendor Demo',
      partName: 'Precision Forged Axle Flange',
      partNumber: 'AXF-910-EN8',
      quantity: qty,
      materialFactorId: matFactor.id,
      materialWeightPerPartKg: wtPerPart,
      productionSharePct: prodSharePct,
      materialCo2eKg: matKg,
      electricityCo2eKg: elecKg,
      fuelCo2eKg: fuelKg,
      totalOrderCo2eKg: totalKg,
      perPartCo2eKg: totalKg / qty,
      trustScoreSnapshot: trustScore.overall,
      hasUnverifiedFactor: matFactor.verificationStatus === 'UNVERIFIED',
      linkedDocumentIds: [elecDocId, steelDocId],
      notes: 'Generated via one-click Load Demo flow (parsed bill + ML classification + order allocation).',
    };

    setOrders((prev) => [demoOrder, ...prev]);
    notify(
      'success',
      'Demo pipeline complete',
      `Parsed 2 bills, classified steel (${parsedSteel.classifierConfidence}% ML conf.), recalculated Scope 3 & issued ${demoOrder.certificateNo}.`
    );
    return demoOrder;
  };

  const resetDemoData = () => {
    localStorage.removeItem(STORAGE_KEY);
    setBusiness(INITIAL_BUSINESS_PROFILE);
    setDocuments(INITIAL_DOCUMENTS);
    setBaseEmissions(INITIAL_BASE_EMISSIONS);
    setRoiOptions(INITIAL_ROI_OPTIONS);
    setTasks(INITIAL_TASKS);
    setOrders(INITIAL_ORDERS);
    setPassportPermissions(INITIAL_PASSPORT_PERMISSIONS);
    setLanguage('en');
    notify('info', 'Demo data restored', 'All illustrative MSME records have been reset.');
  };

  return (
    <CarbonLensContext.Provider
      value={{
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
        recommendations,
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
        isAuthenticated,
        loginDemo,
        logout,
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
