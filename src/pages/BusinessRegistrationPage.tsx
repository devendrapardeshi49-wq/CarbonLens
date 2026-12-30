import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Factory,
  Loader2,
  MapPin,
  Plus,
  Trash2,
  Zap,
} from 'lucide-react';
import { useCarbonLens } from '../context/CarbonLensContext';
import { BusinessProfile, MSMECategory, SupplierSummary } from '../types';
import { PageHeader, Badge } from '../components/ui/Badges';
import { formatInr } from '../utils/calculations';
import { FACTOR_IDS, getFactorValue } from '../data/emissionFactors';
import {
  apiAddSupplier,
  apiDeleteSupplier,
  apiSaveBusiness,
} from '../services/api';

const STEPS = [
  { id: 1, title: 'Business Identity', icon: Building2 },
  { id: 2, title: 'Location & Scale', icon: MapPin },
  { id: 3, title: 'Energy & Fuel', icon: Zap },
  { id: 4, title: 'Production & Suppliers', icon: Factory },
  { id: 5, title: 'Review & Save', icon: CheckCircle2 },
];

const INDUSTRIES = [
  'Auto Components & Metal Forging',
  'Textiles, Dyeing & Garments',
  'Corrugated & Plastic Packaging',
  'Food Processing & Dairy',
  'Pharmaceuticals & Chemicals',
  'Ceramics, Glass & Foundries',
  'Electronics & Electricals',
  'General Engineering / Job Shop',
];

const TURNOVER_RANGES = [
  'Under ₹5 Cr (Micro)',
  '₹5 Cr – ₹25 Cr',
  '₹25 Cr – ₹50 Cr',
  '₹50 Cr – ₹100 Cr',
  '₹100 Cr – ₹250 Cr (Medium)',
];

const INDIAN_STATES = [
  'Maharashtra',
  'Gujarat',
  'Tamil Nadu',
  'Karnataka',
  'Punjab',
  'Haryana',
  'Uttar Pradesh',
  'Rajasthan',
  'Telangana',
  'Madhya Pradesh',
  'West Bengal',
  'Delhi NCR',
];

export const BusinessRegistrationPage: React.FC = () => {
  const {
    user,
    isDemoAccount,
    isAuthenticated,
    signupWithBackend,
    business,
    updateBusiness,
    notify,
  } = useCarbonLens();
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  const [form, setForm] = useState<BusinessProfile>(() => ({
    ...business,
    email: user?.email || business.email || '',
    registrationNumber: business.registrationNumber ?? '',
    reportingPeriod: business.reportingPeriod || new Date().toISOString().slice(0, 7),
    monthlyPetrolLitres: business.monthlyPetrolLitres ?? 0,
  }));

  // Credentials shown on Step 1 ONLY when visitor is NOT signed in yet
  const needsCredentials = !isAuthenticated;
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>('');
  const [savingApi, setSavingApi] = useState(false);

  // Keep form synchronized when switching accounts (never overwrite in-progress Step 1 signup form)
  useEffect(() => {
    setForm((prev) => {
      if (!business.registrationCompleted && prev.email && prev.email === (user?.email || business.email) && prev.businessName) {
        return { ...prev, businessId: business.businessId || prev.businessId };
      }
      return {
        ...business,
        email: user?.email || business.email || '',
        registrationNumber: business.registrationNumber ?? '',
        reportingPeriod: business.reportingPeriod || new Date().toISOString().slice(0, 7),
        monthlyPetrolLitres: business.monthlyPetrolLitres ?? 0,
      };
    });
  }, [business.businessId, user?.email]);

  // Quick supplier add state
  const [newSupplier, setNewSupplier] = useState({
    name: '',
    gstin: '',
    supplierCategory: 'Raw Material Supplier',
    purchaseCategory: 'Purchased Goods (Cat 1)',
    material: '',
    purchaseQuantity: '',
    purchaseUnit: 'kg',
    annualSpendInr: '',
  });
  const [supplierError, setSupplierError] = useState('');
  const [supplierBusy, setSupplierBusy] = useState(false);

  const setField = <K extends keyof BusinessProfile>(key: K, value: BusinessProfile[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    if (formError) setFormError('');
  };

  const validateStep = (s: number): Record<string, string> => {
    const e: Record<string, string> = {};
    if (s === 1) {
      if (!form.businessName.trim() || form.businessName.trim().length < 2) {
        e.businessName = 'Registered business name is required (at least 2 characters).';
      }
      if (!form.ownerName.trim() || form.ownerName.trim().length < 2) {
        e.ownerName = 'Owner / primary contact name is required.';
      }
      if (!form.email.trim() || !form.email.includes('@')) {
        e.email = 'A valid business email address is required.';
      }
      if (needsCredentials) {
        if (password.length < 8) e.password = 'Password must be at least 8 characters.';
        if (password !== confirmPassword) e.confirmPassword = 'Password and Confirm Password do not match.';
      }
      if (!form.industryType) e.industryType = 'Please select your primary industry.';
      if (form.gstin && form.gstin.trim().length !== 15) {
        e.gstin = 'GSTIN must be exactly 15 characters (or leave blank).';
      }
    }
    if (s === 2) {
      if (!form.city.trim()) e.city = 'City / industrial cluster is required.';
      if (!form.employees || form.employees < 1) e.employees = 'Enter at least 1 employee.';
    }
    if (s === 3) {
      if (form.monthlyElectricityKwh < 0) e.monthlyElectricityKwh = 'Electricity consumption cannot be negative.';
      if (form.monthlyElectricityKwh > 0 && form.electricityTariffInr <= 0) {
        e.electricityTariffInr = 'Enter a valid tariff (₹/kWh) when electricity consumption is above 0.';
      }
      if (form.powerFactor < 0 || form.powerFactor > 1) {
        e.powerFactor = 'Power Factor must be between 0 and 1.00.';
      }
    }
    if (s === 4) {
      if (form.productionOutputMonthly < 0) e.productionOutputMonthly = 'Production output cannot be negative.';
    }
    return e;
  };

  const handleNext = async () => {
    const e = validateStep(step);
    setErrors(e);
    if (Object.keys(e).length > 0) {
      setFormError(`Please fix the highlighted fields: ${Object.values(e).join(' ')}`);
      return;
    }
    setFormError('');

    // If visitor is creating a brand-new account directly in Step 1, provision user + company now
    let activeBizId = form.businessId || user?.business_id || '';
    if (step === 1 && needsCredentials) {
      setSavingApi(true);
      try {
        const created = await signupWithBackend(form.ownerName.trim(), form.email.trim(), password, confirmPassword);
        activeBizId = created.business_id || '';
        setForm((prev) => ({ ...prev, businessId: activeBizId }));
        notify('success', 'Account created', 'Signed in to your new isolated business workspace.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to create account.';
        setFormError(msg);
        notify('error', 'Registration failed', msg);
        setSavingApi(false);
        return;
      }
      setSavingApi(false);
    }

    if (step < 5) {
      updateBusiness({ ...form, businessId: activeBizId });
      setStep((s) => s + 1);
    }
  };

  const handleSaveFinal = async () => {
    // Re-validate steps 1–4 before submitting to backend
    const allErrors: Record<string, string> = {
      ...validateStep(1),
      ...validateStep(2),
      ...validateStep(3),
      ...validateStep(4),
    };
    if (Object.keys(allErrors).length > 0) {
      setErrors(allErrors);
      setFormError(`Cannot save yet: ${Object.values(allErrors).join(' ')}`);
      return;
    }
    setFormError('');
    setSavingApi(true);

    if (isDemoAccount) {
      updateBusiness({ ...form, registrationCompleted: true });
      notify('success', 'Demo profile updated', 'Changes saved in the separate demo workspace.');
      setSavingApi(false);
      navigate('/dashboard');
      return;
    }

    try {
      const payload = {
        business_id: form.businessId || user?.business_id || undefined,
        business_name: form.businessName.trim(),
        registration_number: (form.registrationNumber || '').trim(),
        owner_name: form.ownerName.trim(),
        email: (user?.email || form.email).trim(),
        gstin: (form.gstin || '').trim(),
        udyam_number: (form.udyamNumber || '').trim(),
        industry_type: form.industryType,
        msme_category: form.msmeCategory,
        city: form.city.trim(),
        state: form.state,
        employees: Number(form.employees) || 1,
        turnover_range: form.turnoverRange,
        annual_turnover_inr: Number(form.annualTurnoverInr) || 0,
        reporting_period: form.reportingPeriod || new Date().toISOString().slice(0, 7),
        electricity_kwh: Number(form.monthlyElectricityKwh) || 0,
        electricity_unit: 'kWh',
        electricity_tariff_inr: Number(form.electricityTariffInr) || 0,
        power_factor: Number(form.powerFactor) || 0,
        diesel_litres: Number(form.monthlyDieselLitres) || 0,
        petrol_litres: Number(form.monthlyPetrolLitres || 0),
        lpg_kg: Number(form.monthlyLpgKg) || 0,
        png_scm: Number(form.monthlyPngScm) || 0,
        production_quantity: Number(form.productionOutputMonthly) || 0,
        production_unit: form.productionUnit || 'units',
        roof_area_sq_ft: Number(form.roofAreaSqFt) || 0,
        suppliers: form.suppliers.map((s) => ({
          id: s.id,
          name: s.name,
          gstin: s.gstin,
          supplier_category: s.supplierCategory || 'Raw Material Supplier',
          purchase_category: s.purchaseCategory || 'Purchased Goods (Cat 1)',
          material: s.material,
          purchase_quantity: s.purchaseQuantity ?? null,
          purchase_unit: s.purchaseUnit || null,
          annual_spend_inr: s.annualSpendInr,
          has_carbon_data: s.hasCarbonData,
          cts_score: s.ctsScore ?? null,
        })),
      };

      const res = await apiSaveBusiness(payload, !business.registrationCompleted);
      const savedBiz = res.business as Record<string, unknown>;
      updateBusiness({
        ...form,
        businessId: String(savedBiz.business_id || form.businessId || user?.business_id || ''),
        registrationCompleted: true,
      });

      const wasFirstRegistration = !business.registrationCompleted;
      const hasActivityData =
        (Number(form.monthlyElectricityKwh) || 0) > 0 ||
        (Number(form.monthlyDieselLitres) || 0) > 0 ||
        (Number(form.monthlyPetrolLitres) || 0) > 0 ||
        (Number(form.monthlyLpgKg) || 0) > 0 ||
        (Number(form.monthlyPngScm) || 0) > 0;

      const warnCount = res.validation_warnings?.length || 0;
      notify(
        warnCount > 0 ? 'warning' : 'success',
        'Business profile saved',
        warnCount > 0
          ? `Persisted to your account with ${warnCount} supplier validation warning(s).`
          : 'Your business profile is saved and synced across CarbonLens.'
      );
      setSavingApi(false);
      navigate(wasFirstRegistration && !hasActivityData ? '/onboarding' : '/dashboard');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save business profile.';
      setFormError(`Save failed: ${msg}`);
      notify('error', 'Save failed', msg);
      setSavingApi(false);
    }
  };

  const addSupplier = async () => {
    setSupplierError('');
    if (!newSupplier.name.trim()) {
      setSupplierError('Supplier name is required.');
      return;
    }
    if (!newSupplier.material.trim()) {
      setSupplierError('Material / HSN description is required.');
      return;
    }
    if (newSupplier.gstin.trim() && newSupplier.gstin.trim().length !== 15) {
      setSupplierError('Supplier GSTIN must be 15 characters (or leave blank).');
      return;
    }

    const item: SupplierSummary = {
      id: `sup-${Date.now()}`,
      name: newSupplier.name.trim(),
      gstin: newSupplier.gstin.trim().toUpperCase(),
      supplierCategory: newSupplier.supplierCategory,
      purchaseCategory: newSupplier.purchaseCategory,
      material: newSupplier.material.trim(),
      purchaseQuantity: newSupplier.purchaseQuantity ? Number(newSupplier.purchaseQuantity) : undefined,
      purchaseUnit: newSupplier.purchaseUnit || undefined,
      annualSpendInr: Number(newSupplier.annualSpendInr) || 0,
      hasCarbonData: false,
    };

    if (!isDemoAccount && user) {
      setSupplierBusy(true);
      try {
        const res = await apiAddSupplier({
          id: item.id,
          business_id: form.businessId || user.business_id,
          name: item.name,
          gstin: item.gstin,
          supplier_category: item.supplierCategory,
          purchase_category: item.purchaseCategory,
          material: item.material,
          purchase_quantity: item.purchaseQuantity ?? null,
          purchase_unit: item.purchaseUnit || null,
          annual_spend_inr: item.annualSpendInr,
          has_carbon_data: false,
        });
        item.id = String(res.supplier.id || item.id);
      } catch (err) {
        setSupplierError(err instanceof Error ? err.message : 'Unable to save supplier.');
        setSupplierBusy(false);
        return;
      }
      setSupplierBusy(false);
    }

    const updated = [...form.suppliers, item];
    setField('suppliers', updated);
    updateBusiness({ suppliers: updated });
    setNewSupplier({
      name: '',
      gstin: '',
      supplierCategory: 'Raw Material Supplier',
      purchaseCategory: 'Purchased Goods (Cat 1)',
      material: '',
      purchaseQuantity: '',
      purchaseUnit: 'kg',
      annualSpendInr: '',
    });
  };

  const removeSupplier = async (id: string) => {
    setSupplierError('');
    if (!isDemoAccount && user) {
      try {
        await apiDeleteSupplier(id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to delete supplier.';
        setSupplierError(msg);
        return;
      }
    }
    const updated = form.suppliers.filter((s) => s.id !== id);
    setField('suppliers', updated);
    updateBusiness({ suppliers: updated });
  };

  const estMonthlyCo2Kg =
    form.monthlyElectricityKwh * getFactorValue(FACTOR_IDS.ELECTRICITY_CEA_V22) +
    form.monthlyDieselLitres * getFactorValue(FACTOR_IDS.DIESEL) +
    (form.monthlyPetrolLitres ?? 0) * getFactorValue(FACTOR_IDS.PETROL) +
    form.monthlyLpgKg * getFactorValue(FACTOR_IDS.LPG) +
    form.monthlyPngScm * getFactorValue(FACTOR_IDS.PNG);

  return (
    <div>
      <PageHeader
        title="Business Registration & Profile"
        subtitle="Simple 5-step onboarding tailored for MSME owners. Every new account starts empty with strict per-company data isolation."
        badge={form.registrationCompleted ? 'Profile Active' : 'Draft'}
      />

      {/* Stepper */}
      <div className="cl-card mb-6 p-4 sm:p-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const active = s.id === step;
            const done = s.id < step;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (s.id < step) {
                    setFormError('');
                    setStep(s.id);
                  } else if (s.id === step + 1) {
                    handleNext();
                  }
                }}
                className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  active
                    ? 'border-[#155E3B] bg-[#ECFDF5] text-[#0B2F24]'
                    : done
                    ? 'border-[#A7F3D0] bg-white text-[#155E3B]'
                    : 'border-[#E5E7EB] bg-[#F8FAF7] text-[#475569] hover:border-[#D1D5DB]'
                }`}
              >
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    active
                      ? 'bg-[#155E3B] text-white'
                      : done
                      ? 'bg-[#00A676] text-white'
                      : 'bg-[#E5E7EB] text-[#475569]'
                  }`}
                >
                  {done ? <Check className="h-3.5 w-3.5" /> : s.id}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold">{s.title}</div>
                  <div className="text-[10px] text-[#64748B] flex items-center gap-1">
                    <Icon className="h-2.5 w-2.5" /> Step {s.id}/5
                  </div>
                </div>
              </button>
            );
          })}
        </div>
        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
          <div
            className="h-full rounded-full bg-[#00A676] transition-all duration-300"
            style={{ width: `${(step / 5) * 100}%` }}
          />
        </div>
      </div>

      {/* Prominent Error Banner — Never Fail Silently */}
      {formError && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{formError}</span>
        </div>
      )}

      {/* Form Card */}
      <div className="cl-card p-6 sm:p-8">
        {step === 1 && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-[#0B2F24]">1. Business Identity &amp; MSME Category</h2>
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="cl-label">Registered Business Name *</label>
                <input
                  className="cl-input"
                  value={form.businessName}
                  onChange={(e) => setField('businessName', e.target.value)}
                  placeholder="Enter your registered business name"
                />
                {errors.businessName && <p className="mt-1 text-xs text-[#B91C1B]">{errors.businessName}</p>}
              </div>

              <div>
                <label className="cl-label">Owner / Sustainability Contact *</label>
                <input
                  className="cl-input"
                  value={form.ownerName}
                  onChange={(e) => setField('ownerName', e.target.value)}
                  placeholder="Enter owner or manager name"
                />
                {errors.ownerName && <p className="mt-1 text-xs text-[#B91C1B]">{errors.ownerName}</p>}
              </div>

              <div>
                <label className="cl-label">Business Email *</label>
                <input
                  type="email"
                  className="cl-input"
                  value={form.email}
                  readOnly={Boolean(user?.email)}
                  onChange={(e) => setField('email', e.target.value)}
                  placeholder="owner@company.in"
                />
                {errors.email && <p className="mt-1 text-xs text-[#B91C1B]">{errors.email}</p>}
              </div>

              {needsCredentials && (
                <>
                  <div>
                    <label className="cl-label">Create Password * (min. 8 chars)</label>
                    <div className="relative">
                      <input
                        type={showPwd ? 'text' : 'password'}
                        className="cl-input pr-10"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (errors.password) setErrors((p) => ({ ...p, password: '' }));
                        }}
                        placeholder="Minimum 8 characters"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd((s) => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8]"
                        aria-label="Toggle password"
                      >
                        {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {errors.password && <p className="mt-1 text-xs text-[#B91C1B]">{errors.password}</p>}
                  </div>
                  <div>
                    <label className="cl-label">Confirm Password *</label>
                    <div className="relative">
                      <input
                        type={showConfirmPwd ? 'text' : 'password'}
                        className="cl-input pr-10"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          if (errors.confirmPassword) setErrors((p) => ({ ...p, confirmPassword: '' }));
                        }}
                        placeholder="Re-enter password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPwd((s) => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8]"
                        aria-label="Toggle confirm password"
                      >
                        {showConfirmPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {errors.confirmPassword && <p className="mt-1 text-xs text-[#B91C1B]">{errors.confirmPassword}</p>}
                  </div>
                </>
              )}

              <div>
                <label className="cl-label">Industry Type *</label>
                <select
                  className="cl-input"
                  value={form.industryType}
                  onChange={(e) => setField('industryType', e.target.value)}
                >
                  <option value="">Select your industry...</option>
                  {INDUSTRIES.map((ind) => (
                    <option key={ind} value={ind}>{ind}</option>
                  ))}
                </select>
                {errors.industryType && <p className="mt-1 text-xs text-[#B91C1B]">{errors.industryType}</p>}
              </div>

              <div>
                <label className="cl-label">MSME Category (Udyam)</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Micro', 'Small', 'Medium'] as MSMECategory[]).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setField('msmeCategory', cat)}
                      className={`rounded-lg border py-2.5 text-sm font-semibold transition-colors ${
                        form.msmeCategory === cat
                          ? 'border-[#155E3B] bg-[#155E3B] text-white'
                          : 'border-[#D1D5DB] bg-white text-[#475569] hover:border-[#00A676]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="cl-label">GSTIN (15-digit, optional)</label>
                <input
                  className="cl-input font-mono uppercase"
                  maxLength={15}
                  value={form.gstin}
                  onChange={(e) => setField('gstin', e.target.value.toUpperCase())}
                  placeholder="Enter 15-character GSTIN"
                />
                {errors.gstin && <p className="mt-1 text-xs text-[#B91C1B]">{errors.gstin}</p>}
              </div>

              <div>
                <label className="cl-label">Business Registration No. (CIN / LLPIN, optional)</label>
                <input
                  className="cl-input font-mono uppercase"
                  value={form.registrationNumber ?? ''}
                  onChange={(e) => setField('registrationNumber', e.target.value.toUpperCase())}
                  placeholder="Enter CIN or LLPIN"
                />
              </div>

              <div>
                <label className="cl-label">Udyam Registration Number (optional)</label>
                <input
                  className="cl-input font-mono uppercase"
                  value={form.udyamNumber}
                  onChange={(e) => setField('udyamNumber', e.target.value.toUpperCase())}
                  placeholder="Enter Udyam number"
                />
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-[#0B2F24]">2. Location, Workforce &amp; Turnover</h2>
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label className="cl-label">City / Industrial Cluster (MIDC/GIDC) *</label>
                <input
                  className="cl-input"
                  value={form.city}
                  onChange={(e) => setField('city', e.target.value)}
                  placeholder="Enter city or industrial area"
                />
                {errors.city && <p className="mt-1 text-xs text-[#B91C1B]">{errors.city}</p>}
              </div>

              <div>
                <label className="cl-label">State</label>
                <select
                  className="cl-input"
                  value={form.state}
                  onChange={(e) => setField('state', e.target.value)}
                >
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="cl-label">Number of Employees *</label>
                <input
                  type="number"
                  min={1}
                  className="cl-input cl-tabular"
                  value={form.employees}
                  onChange={(e) => setField('employees', Number(e.target.value))}
                />
                {errors.employees && <p className="mt-1 text-xs text-[#B91C1B]">{errors.employees}</p>}
              </div>

              <div>
                <label className="cl-label">Annual Turnover Range</label>
                <select
                  className="cl-input"
                  value={form.turnoverRange}
                  onChange={(e) => setField('turnoverRange', e.target.value)}
                >
                  <option value="">Select turnover range...</option>
                  {TURNOVER_RANGES.map((tr) => (
                    <option key={tr} value={tr}>{tr}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="cl-label">Annual Turnover (₹ — for intensity calc)</label>
                <input
                  type="number"
                  min={0}
                  step={500000}
                  className="cl-input cl-tabular"
                  value={form.annualTurnoverInr}
                  onChange={(e) => setField('annualTurnoverInr', Number(e.target.value))}
                />
                <p className="mt-1 text-xs text-[#475569]">{formatInr(form.annualTurnoverInr, true)} / year</p>
              </div>

              <div>
                <label className="cl-label">Shadow-Free Roof Area (sq ft, for Solar)</label>
                <input
                  type="number"
                  min={0}
                  className="cl-input cl-tabular"
                  value={form.roofAreaSqFt}
                  onChange={(e) => setField('roofAreaSqFt', Number(e.target.value))}
                />
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-[#0B2F24]">3. Monthly Electricity &amp; Fuel Baseline</h2>
            <p className="text-sm text-[#475569]">
              Enter your monthly electricity and fuel consumption manually below. You can upload bills and invoices anytime in the standalone Document Intelligence module.
            </p>

            <div className="grid gap-5 sm:grid-cols-3">
              <div>
                <label className="cl-label">Monthly Electricity (kWh)</label>
                <input
                  type="number"
                  min={0}
                  className="cl-input cl-tabular"
                  value={form.monthlyElectricityKwh}
                  onChange={(e) => setField('monthlyElectricityKwh', Number(e.target.value))}
                />
                {errors.monthlyElectricityKwh && <p className="mt-1 text-xs text-[#B91C1B]">{errors.monthlyElectricityKwh}</p>}
              </div>
              <div>
                <label className="cl-label">Effective Tariff (₹ / kWh)</label>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  className="cl-input cl-tabular"
                  value={form.electricityTariffInr}
                  onChange={(e) => setField('electricityTariffInr', Number(e.target.value))}
                />
                {errors.electricityTariffInr && (
                  <p className="mt-1 text-xs text-[#B91C1B]">{errors.electricityTariffInr}</p>
                )}
              </div>
              <div>
                <label className="cl-label">Average Power Factor (PF)</label>
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  className="cl-input cl-tabular"
                  value={form.powerFactor}
                  onChange={(e) => setField('powerFactor', Number(e.target.value))}
                />
                {errors.powerFactor && <p className="mt-1 text-xs text-[#B91C1B]">{errors.powerFactor}</p>}
                {form.powerFactor > 0 && form.powerFactor < 0.99 && (
                  <p className="mt-1 text-xs font-medium text-[#B45309]">
                    Below 0.99 — may attract DISCOM reactive penalty.
                  </p>
                )}
              </div>

              <div>
                <label className="cl-label">Monthly Diesel (Litres)</label>
                <input
                  type="number"
                  min={0}
                  className="cl-input cl-tabular"
                  value={form.monthlyDieselLitres}
                  onChange={(e) => setField('monthlyDieselLitres', Number(e.target.value))}
                />
              </div>
              <div>
                <label className="cl-label">Monthly Petrol (Litres)</label>
                <input
                  type="number"
                  min={0}
                  className="cl-input cl-tabular"
                  value={form.monthlyPetrolLitres ?? 0}
                  onChange={(e) => setField('monthlyPetrolLitres', Number(e.target.value))}
                />
              </div>
              <div>
                <label className="cl-label">Reporting Period</label>
                <input
                  type="month"
                  className="cl-input"
                  value={form.reportingPeriod ?? ''}
                  onChange={(e) => setField('reportingPeriod', e.target.value)}
                />
              </div>
              <div>
                <label className="cl-label">Monthly LPG (kg)</label>
                <input
                  type="number"
                  min={0}
                  className="cl-input cl-tabular"
                  value={form.monthlyLpgKg}
                  onChange={(e) => setField('monthlyLpgKg', Number(e.target.value))}
                />
              </div>
              <div>
                <label className="cl-label">Monthly PNG / Natural Gas (SCM)</label>
                <input
                  type="number"
                  min={0}
                  className="cl-input cl-tabular"
                  value={form.monthlyPngScm}
                  onChange={(e) => setField('monthlyPngScm', Number(e.target.value))}
                />
              </div>
            </div>

            <div className="cl-card-beige flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-[#9A5B0B]">
                  Live Scope 1 + 2 Screening Estimate
                </div>
                <div className="text-xs text-[#475569]">
                  {form.monthlyElectricityKwh.toLocaleString('en-IN')} kWh × 0.675 kg CO₂/kWh (CEA v22.0) + IPCC/DEFRA fuels
                </div>
              </div>
              <div className="font-display text-2xl font-bold text-[#0B2F24] cl-tabular">
                {estMonthlyCo2Kg.toFixed(1)} kg CO₂e / mo
              </div>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-[#0B2F24]">4. Production Output &amp; Key Suppliers</h2>
              <div className="mt-4 grid gap-5 sm:grid-cols-3">
                <div>
                  <label className="cl-label">Monthly Production Output</label>
                  <input
                    type="number"
                    min={0}
                    className="cl-input cl-tabular"
                    value={form.productionOutputMonthly}
                    onChange={(e) => setField('productionOutputMonthly', Number(e.target.value))}
                  />
                  {errors.productionOutputMonthly && <p className="mt-1 text-xs text-[#B91C1B]">{errors.productionOutputMonthly}</p>}
                </div>
                <div>
                  <label className="cl-label">Production Unit</label>
                  <input
                    className="cl-input"
                    value={form.productionUnit}
                    onChange={(e) => setField('productionUnit', e.target.value)}
                    placeholder="e.g., units / tonnes / pieces / metres"
                  />
                </div>
                <div>
                  <label className="cl-label">Monthly Orders (separate from units)</label>
                  <input
                    type="number"
                    min={0}
                    className="cl-input cl-tabular"
                    value={form.monthlyOrders ?? 0}
                    onChange={(e) => setField('monthlyOrders', Number(e.target.value))}
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-[#E2E8E4] pt-5">
              <h3 className="text-sm font-bold text-[#0B2F24] mb-3">
                Major Upstream Suppliers (Scope 3) — {form.suppliers.length} added
              </h3>
              {supplierError && (
                <div className="mb-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                  {supplierError}
                </div>
              )}
              <div className="overflow-x-auto rounded-lg border border-[#E2E8E4]">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F2F5F1] text-xs font-semibold uppercase tracking-wide text-[#475569]">
                    <tr>
                      <th className="px-4 py-2.5">Supplier</th>
                      <th className="px-4 py-2.5">Material / HSN</th>
                      <th className="px-4 py-2.5">Annual Spend</th>
                      <th className="px-4 py-2.5">Carbon Data</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {form.suppliers.length === 0 ? (
                      <tr className="bg-white">
                        <td colSpan={5} className="px-4 py-6 text-center text-xs text-[#64748B]">
                          No suppliers added yet. Add your suppliers below — each supplier is isolated strictly to your company.
                        </td>
                      </tr>
                    ) : (
                      form.suppliers.map((s) => (
                        <tr key={s.id} className="bg-white">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[#0B2F24]">{s.name}</div>
                            <div className="font-mono text-[11px] text-[#64748B]">{s.gstin || 'No GSTIN'}</div>
                          </td>
                          <td className="px-4 py-3 text-[#475569]">{s.material}</td>
                          <td className="px-4 py-3 font-medium cl-tabular">{formatInr(s.annualSpendInr, true)}</td>
                          <td className="px-4 py-3">
                            {s.hasCarbonData ? (
                              <Badge variant="teal">Available ({s.ctsScore}/100)</Badge>
                            ) : (
                              <Badge variant="amber">Pending</Badge>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => removeSupplier(s.id)}
                              className="rounded p-1.5 text-[#94A3B8] hover:bg-[#FEF2F2] hover:text-[#B91C1B]"
                              aria-label="Remove supplier"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Add supplier row */}
              <div className="mt-4 grid gap-3 sm:grid-cols-5 items-end rounded-lg border border-dashed border-[#D1D5DB] bg-[#F8FAF7] p-3.5">
                <input
                  className="cl-input text-xs"
                  placeholder="Supplier name *"
                  value={newSupplier.name}
                  onChange={(e) => setNewSupplier((p) => ({ ...p, name: e.target.value }))}
                />
                <input
                  className="cl-input text-xs font-mono uppercase"
                  maxLength={15}
                  placeholder="GSTIN (15 chars)"
                  value={newSupplier.gstin}
                  onChange={(e) => setNewSupplier((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))}
                />
                <input
                  className="cl-input text-xs"
                  placeholder="Material & HSN *"
                  value={newSupplier.material}
                  onChange={(e) => setNewSupplier((p) => ({ ...p, material: e.target.value }))}
                />
                <input
                  type="number"
                  min={0}
                  className="cl-input text-xs"
                  placeholder="Annual spend (₹)"
                  value={newSupplier.annualSpendInr}
                  onChange={(e) => setNewSupplier((p) => ({ ...p, annualSpendInr: e.target.value }))}
                />
                <button
                  type="button"
                  disabled={supplierBusy}
                  onClick={addSupplier}
                  className="cl-btn-secondary py-2 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" /> {supplierBusy ? 'Adding...' : 'Add Supplier'}
                </button>
              </div>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-[#0B2F24]">5. Review &amp; Confirm Business Profile</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[
                { k: 'Business Name', v: form.businessName || '—' },
                { k: 'Owner / Email', v: `${form.ownerName || '—'} · ${form.email || '—'}` },
                { k: 'MSME Category', v: `${form.msmeCategory} Enterprise` },
                { k: 'Industry', v: form.industryType || '—' },
                { k: 'Location', v: `${form.city || '—'}, ${form.state}` },
                { k: 'GSTIN / Udyam', v: `${form.gstin || '—'} · ${form.udyamNumber || '—'}` },
                { k: 'Workforce / Turnover', v: `${form.employees} staff · ${form.turnoverRange || '—'}` },
                { k: 'Monthly Electricity', v: `${form.monthlyElectricityKwh.toLocaleString('en-IN')} kWh @ ₹${form.electricityTariffInr}/kWh` },
                { k: 'Monthly Fuels', v: `${form.monthlyDieselLitres} L Diesel · ${form.monthlyPetrolLitres ?? 0} L Petrol · ${form.monthlyLpgKg} kg LPG · ${form.monthlyPngScm} SCM PNG` },
                { k: 'Production & Suppliers', v: `${form.productionOutputMonthly} ${form.productionUnit}/mo · ${form.suppliers.length} suppliers` },
              ].map((item) => (
                <div key={item.k} className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
                    {item.k}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[#0B2F24]">{item.v}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Footer Controls */}
        <div className="mt-8 flex items-center justify-between border-t border-[#E2E8E4] pt-5">
          <button
            type="button"
            disabled={step === 1 || savingApi}
            onClick={() => {
              setFormError('');
              setStep((s) => Math.max(1, s - 1));
            }}
            className="cl-btn-secondary"
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </button>

          {step < 5 ? (
            <button type="button" disabled={savingApi} onClick={handleNext} className="cl-btn-primary">
              {savingApi ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                </>
              ) : (
                <>
                  Save &amp; Continue
                  <ChevronRight className="h-4 w-4" />
                </>
              )}
            </button>
          ) : (
            <button type="button" disabled={savingApi} onClick={handleSaveFinal} className="cl-btn-teal">
              {savingApi ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Saving Profile...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Save Profile &amp; Go to Dashboard
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
