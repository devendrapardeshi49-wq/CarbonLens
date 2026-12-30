import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  BookmarkPlus,
  Calculator,
  Download,
  FolderOpen,
  History,
  Loader2,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useCarbonLens } from '../context/CarbonLensContext';
import {
  RoiReportDto,
  apiCalculateRoi,
  apiDeleteRoiReport,
  apiGenerateRecommendations,
  apiListRoiReports,
  apiSaveRoiReport,
} from '../services/api';
import { Badge, PageHeader } from '../components/ui/Badges';
import {
  calculatePaybackMonths,
  calculateRoiPercent,
  formatInr,
} from '../utils/calculations';
import { triggerRoiPdfDownload } from '../utils/pdfExport';

const DEMO_REPORTS_KEY = 'carbonlens_demo_roi_reports';

function computeClientRoi(
  inv: number,
  elec: number,
  fuel: number,
  maint: number,
  period: 'annual' | 'monthly' | 'quarterly'
) {
  const mult = period === 'monthly' ? 12 : period === 'quarterly' ? 4 : 1;
  const annualGross = (elec + fuel) * mult;
  const annualMaint = maint * mult;
  const annualNet = annualGross - annualMaint;
  const warnings: string[] = [];
  if (inv <= 0) warnings.push('Initial investment is zero or negative — ROI % cannot be calculated.');
  if (annualNet <= 0) warnings.push('Annual net savings are zero or negative — no positive payback period.');
  const roiPct = inv > 0 ? Math.round((annualNet / inv) * 10000) / 100 : null;
  const paybackYears = inv > 0 && annualNet > 0 ? Math.round((inv / annualNet) * 100) / 100 : null;
  const paybackMonths = paybackYears !== null ? Math.round(paybackYears * 120) / 10 : null;
  return {
    initial_investment_inr: Math.round(inv * 100) / 100,
    annual_electricity_savings_inr: Math.round(elec * mult * 100) / 100,
    annual_fuel_savings_inr: Math.round(fuel * mult * 100) / 100,
    annual_gross_savings_inr: Math.round(annualGross * 100) / 100,
    annual_maintenance_cost_inr: Math.round(annualMaint * 100) / 100,
    annual_net_savings_inr: Math.round(annualNet * 100) / 100,
    roi_percent: roiPct,
    payback_years: paybackYears,
    payback_months: paybackMonths,
    five_year_cumulative_savings_inr: Math.round((annualNet * 5 - inv) * 100) / 100,
    warnings,
  };
}

function downloadRoiPdf(report: RoiReportDto, businessName: string, location: string, isDemo: boolean) {
  // Direct zero-dependency PDF 1.4 binary download (no window.open / print popup required)
  triggerRoiPdfDownload(report, businessName, location, isDemo);
}

export const RoiEnginePage: React.FC = () => {
  const {
    user,
    isDemoAccount,
    business,
    roiOptions,
    updateRoiOption,
    notify,
  } = useCarbonLens();

  const businessId = business.businessId || user?.business_id || '';
  const canCallApi = Boolean(user && !isDemoAccount && businessId);

  // Quick ROI Calculator — starts EMPTY for real new accounts (never hardcoded demo ₹!)
  const [calcInv, setCalcInv] = useState<string>(() => (isDemoAccount ? '75000' : ''));
  const [calcElec, setCalcElec] = useState<string>(() => (isDemoAccount ? '88300' : ''));
  const [calcFuel, setCalcFuel] = useState<string>('0');
  const [calcMaint, setCalcMaint] = useState<string>('0');
  const [calcPeriod, setCalcPeriod] = useState<'annual' | 'monthly' | 'quarterly'>('annual');
  const [apiRoi, setApiRoi] = useState<Awaited<ReturnType<typeof apiCalculateRoi>> | null>(null);
  const [apiErr, setApiErr] = useState<string | null>(null);

  // Save / History state
  const [reportTitle, setReportTitle] = useState<string>('');
  const [reportNotes, setReportNotes] = useState<string>('');
  const [savedReports, setSavedReports] = useState<RoiReportDto[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [savingReport, setSavingReport] = useState(false);
  const [importingRecs, setImportingRecs] = useState(false);
  const [recsError, setRecsError] = useState<string | null>(null);
  const [liveRecRows, setLiveRecRows] = useState<
    {
      id: string;
      name: string;
      category: string;
      initialInvestmentInr: number;
      annualNetSavingsInr: number;
      annualReductionKg: number;
      tariffSavingsInr?: number;
      co2ClaimNote?: string;
      enabled: boolean;
    }[]
  >([]);
  const [activeReportPreview, setActiveReportPreview] = useState<RoiReportDto | null>(null);

  const effectiveOptions = isDemoAccount ? roiOptions : liveRecRows;

  // Load saved ROI reports (backend DB for real accounts; isolated localStorage for demo mode)
  const loadReports = useCallback(async () => {
    if (isDemoAccount) {
      try {
        const raw = localStorage.getItem(DEMO_REPORTS_KEY);
        setSavedReports(raw ? (JSON.parse(raw) as RoiReportDto[]) : []);
      } catch {
        setSavedReports([]);
      }
      return;
    }
    if (!canCallApi) {
      setSavedReports([]);
      return;
    }
    setLoadingReports(true);
    try {
      const res = await apiListRoiReports(businessId);
      setSavedReports(res.reports);
    } catch (err) {
      notify('error', 'Could not load ROI history', err instanceof Error ? err.message : 'Check backend.');
    } finally {
      setLoadingReports(false);
    }
  }, [isDemoAccount, canCallApi, businessId, notify]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  // Fetch dynamic recommendation-linked ROI rows for authenticated real accounts
  const loadLiveRecommendationsForRoi = useCallback(async () => {
    if (isDemoAccount || !canCallApi) return;
    if (
      business.monthlyElectricityKwh <= 0 &&
      business.monthlyDieselLitres <= 0 &&
      business.monthlyLpgKg <= 0
    ) {
      setLiveRecRows([]);
      return;
    }
    setImportingRecs(true);
    setRecsError(null);
    try {
      const res = await apiGenerateRecommendations(businessId, {
        business_id: businessId,
        business_name: business.businessName,
        industry_type: business.industryType,
        electricity_kwh: business.monthlyElectricityKwh,
        electricity_tariff_inr: business.electricityTariffInr,
        power_factor: business.powerFactor,
        diesel_litres: business.monthlyDieselLitres,
        petrol_litres: business.monthlyPetrolLitres ?? 0,
        lpg_kg: business.monthlyLpgKg,
        production_quantity: business.productionOutputMonthly,
        production_unit: business.productionUnit,
        roof_area_sq_ft: business.roofAreaSqFt,
      });
      setLiveRecRows(
        res.recommendations.map((r) => ({
          id: r.id,
          name: r.title,
          category: r.category,
          initialInvestmentInr: r.initial_investment_inr,
          annualNetSavingsInr: r.estimated_annual_savings_inr,
          annualReductionKg: r.estimated_reduction_kg_per_year,
          tariffSavingsInr: r.tariff_penalty_savings_inr || undefined,
          co2ClaimNote: r.tariff_penalty_savings_inr > 0 ? 'Tariff/penalty savings separated from CO₂ cut.' : undefined,
          enabled: true,
        }))
      );
    } catch (err) {
      setLiveRecRows([]);
      setRecsError(err instanceof Error ? err.message : 'Unable to load recommendation-linked ROI options.');
    } finally {
      setImportingRecs(false);
    }
  }, [
    isDemoAccount,
    canCallApi,
    businessId,
    business.businessName,
    business.industryType,
    business.monthlyElectricityKwh,
    business.electricityTariffInr,
    business.powerFactor,
    business.monthlyDieselLitres,
    business.monthlyPetrolLitres,
    business.monthlyLpgKg,
    business.productionOutputMonthly,
    business.productionUnit,
    business.roofAreaSqFt,
  ]);

  useEffect(() => {
    if (!isDemoAccount && canCallApi) {
      loadLiveRecommendationsForRoi();
    }
  }, [isDemoAccount, canCallApi, loadLiveRecommendationsForRoi]);

  // Quick Calculator live computation (backend API for real users, client math for demo mode)
  useEffect(() => {
    const invVal = Number(calcInv);
    const elecVal = Number(calcElec) || 0;
    const fuelVal = Number(calcFuel) || 0;
    const maintVal = Number(calcMaint) || 0;
    if (calcInv.trim() === '' && elecVal === 0 && fuelVal === 0 && maintVal === 0) {
      setApiRoi(null);
      setApiErr(null);
      return;
    }
    if (isDemoAccount || !canCallApi) {
      const local = computeClientRoi(invVal || 0, elecVal, fuelVal, maintVal, calcPeriod);
      setApiRoi({
        annual_gross_savings_inr: local.annual_gross_savings_inr,
        annual_maintenance_cost_inr: local.annual_maintenance_cost_inr,
        annual_net_savings_inr: local.annual_net_savings_inr,
        roi_percent: local.roi_percent,
        payback_years: local.payback_years,
        payback_months: local.payback_months,
        five_year_cumulative_savings_inr: local.annual_net_savings_inr * 5,
        five_year_net_after_capex_inr: local.five_year_cumulative_savings_inr,
        warnings: local.warnings,
        methodology: 'ROI (%) = (Annual Net Savings ÷ Initial Investment) × 100',
      });
      setApiErr(null);
      return;
    }
    const t = setTimeout(async () => {
      try {
        setApiErr(null);
        const res = await apiCalculateRoi({
          initial_investment_inr: invVal || 0,
          electricity_savings_inr: elecVal,
          fuel_savings_inr: fuelVal,
          maintenance_cost_inr: maintVal,
          period: calcPeriod,
        });
        setApiRoi(res);
      } catch (err) {
        setApiErr(err instanceof Error ? err.message : 'ROI calculation failed');
      }
    }, 220);
    return () => clearTimeout(t);
  }, [isDemoAccount, canCallApi, calcInv, calcElec, calcFuel, calcMaint, calcPeriod]);

  const handleToggleOrEditOption = (
    id: string,
    patch: Partial<{ enabled: boolean; initialInvestmentInr: number; annualNetSavingsInr: number }>
  ) => {
    if (isDemoAccount) {
      updateRoiOption(id, patch);
    } else {
      setLiveRecRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    }
  };

  const summary = useMemo(() => {
    const active = effectiveOptions.filter((o) => o.enabled);
    const totalInvestment = active.reduce((s, o) => s + o.initialInvestmentInr, 0);
    const totalSavings = active.reduce((s, o) => s + o.annualNetSavingsInr, 0);
    const totalReductionKg = active.reduce((s, o) => s + o.annualReductionKg, 0);
    const blendedRoi = calculateRoiPercent(totalInvestment, totalSavings);
    const blendedPaybackMo = calculatePaybackMonths(totalInvestment, totalSavings);
    const blendedPaybackYrs = blendedPaybackMo !== null ? Math.round((blendedPaybackMo / 12) * 100) / 100 : null;
    return {
      activeCount: active.length,
      totalInvestment,
      totalSavings,
      totalReductionKg,
      totalReductionTonnes: totalReductionKg / 1000,
      blendedRoi,
      blendedPaybackMo,
      blendedPaybackYrs,
      fiveYearNet: totalSavings * 5 - totalInvestment,
    };
  }, [effectiveOptions]);

  const buildCurrentReportPayload = (): Omit<RoiReportDto, 'id' | 'business_id' | 'created_at'> => {
    const active = effectiveOptions.filter((o) => o.enabled);
    const usingPortfolio = active.length > 0;
    const titleFallback = `${business.businessName || 'CarbonLens'} ROI Plan (${new Date().toISOString().slice(0, 10)})`;
    if (usingPortfolio) {
      return {
        title: reportTitle.trim() || titleFallback,
        source: 'portfolio',
        initial_investment_inr: summary.totalInvestment,
        annual_net_savings_inr: summary.totalSavings,
        annual_electricity_savings_inr: summary.totalSavings,
        annual_fuel_savings_inr: 0,
        annual_maintenance_cost_inr: 0,
        roi_percent: summary.blendedRoi !== null ? Math.round(summary.blendedRoi * 100) / 100 : null,
        payback_months: summary.blendedPaybackMo !== null ? Math.round(summary.blendedPaybackMo * 10) / 10 : null,
        payback_years: summary.blendedPaybackYrs,
        five_year_cumulative_savings_inr: Math.round(summary.fiveYearNet),
        annual_reduction_kg: Math.round(summary.totalReductionKg),
        items: active.map((o) => {
          const r = calculateRoiPercent(o.initialInvestmentInr, o.annualNetSavingsInr);
          const pb = calculatePaybackMonths(o.initialInvestmentInr, o.annualNetSavingsInr);
          return {
            id: o.id,
            name: o.name,
            category: o.category,
            initial_investment_inr: o.initialInvestmentInr,
            annual_net_savings_inr: o.annualNetSavingsInr,
            annual_reduction_kg: o.annualReductionKg,
            roi_percent: r !== null ? Math.round(r * 10) / 10 : null,
            payback_months: pb !== null ? Math.round(pb * 10) / 10 : null,
            enabled: true,
          };
        }),
        notes: reportNotes.trim(),
        is_demo: isDemoAccount,
      };
    }
    const mult = calcPeriod === 'monthly' ? 12 : calcPeriod === 'quarterly' ? 4 : 1;
    const invNum = Number(calcInv) || 0;
    const elecAnnual = (Number(calcElec) || 0) * mult;
    const fuelAnnual = (Number(calcFuel) || 0) * mult;
    const maintAnnual = (Number(calcMaint) || 0) * mult;
    const q = apiRoi ?? computeClientRoi(invNum, Number(calcElec) || 0, Number(calcFuel) || 0, Number(calcMaint) || 0, calcPeriod);
    return {
      title: reportTitle.trim() || `Quick ROI Calculation (${new Date().toISOString().slice(0, 10)})`,
      source: 'quick_calculator',
      initial_investment_inr: invNum,
      annual_net_savings_inr: q.annual_net_savings_inr,
      annual_electricity_savings_inr: elecAnnual,
      annual_fuel_savings_inr: fuelAnnual,
      annual_maintenance_cost_inr: maintAnnual,
      roi_percent: q.roi_percent,
      payback_months: q.payback_months,
      payback_years: q.payback_years,
      five_year_cumulative_savings_inr: q.five_year_cumulative_savings_inr,
      annual_reduction_kg: 0,
      items: [],
      notes: reportNotes.trim(),
      is_demo: isDemoAccount,
    };
  };

  const handleSaveReport = async () => {
    const payload = buildCurrentReportPayload();
    if (payload.initial_investment_inr <= 0 && payload.annual_net_savings_inr === 0 && payload.items.length === 0) {
      notify('warning', 'Nothing to save yet', 'Enter investment/savings or select recommended reduction options first.');
      return;
    }

    setSavingReport(true);
    try {
      if (isDemoAccount) {
        const dup = savedReports.some(
          (r) =>
            r.title.trim().toLowerCase() === payload.title.trim().toLowerCase() &&
            r.initial_investment_inr === payload.initial_investment_inr &&
            r.annual_net_savings_inr === payload.annual_net_savings_inr
        );
        if (dup) {
          throw new Error('An identical demo ROI report is already saved.');
        }
        const demoRep: RoiReportDto = {
          ...payload,
          id: `demo-roi-${Date.now()}`,
          business_id: business.businessId || 'DEMO-SGEW-001',
          created_at: new Date().toISOString(),
          is_demo: true,
        };
        const next = [demoRep, ...savedReports];
        setSavedReports(next);
        localStorage.setItem(DEMO_REPORTS_KEY, JSON.stringify(next));
        setReportTitle('');
        setReportNotes('');
        notify('success', 'Demo ROI Report saved', `"${demoRep.title}" stored in isolated demo session.`);
      } else {
        if (!canCallApi) {
          throw new Error('Sign in with backend running to save ROI reports to your account.');
        }
        const res = await apiSaveRoiReport({
          business_id: businessId,
          title: payload.title,
          source: payload.source,
          initial_investment_inr: payload.initial_investment_inr,
          annual_net_savings_inr: payload.annual_net_savings_inr,
          annual_electricity_savings_inr: payload.annual_electricity_savings_inr,
          annual_fuel_savings_inr: payload.annual_fuel_savings_inr,
          annual_maintenance_cost_inr: payload.annual_maintenance_cost_inr,
          roi_percent: payload.roi_percent,
          payback_months: payload.payback_months,
          payback_years: payload.payback_years,
          five_year_cumulative_savings_inr: payload.five_year_cumulative_savings_inr,
          annual_reduction_kg: payload.annual_reduction_kg,
          items: payload.items,
          notes: payload.notes,
        });
        setSavedReports((prev) => [res.report, ...prev]);
        setReportTitle('');
        setReportNotes('');
        notify('success', 'ROI Report saved', `"${res.report.title}" persisted to your account.`);
      }
    } catch (err) {
      notify('error', 'Save failed', err instanceof Error ? err.message : 'Unable to save ROI report.');
    } finally {
      setSavingReport(false);
    }
  };

  const handleDownloadPdf = (report?: RoiReportDto) => {
    try {
      const target: RoiReportDto =
        report ??
        ({
          ...buildCurrentReportPayload(),
          id: 'current-preview',
          business_id: businessId || 'DEMO-SGEW-001',
          created_at: new Date().toISOString(),
        } as RoiReportDto);
      downloadRoiPdf(
        target,
        business.businessName || 'CarbonLens Business',
        `${business.city || ''}${business.state ? `, ${business.state}` : ''}`.replace(/^,\s*/, '') || 'India',
        isDemoAccount || Boolean(target.is_demo)
      );
      notify('success', 'PDF downloaded', 'ROI report saved directly as a .pdf file.');
    } catch (err) {
      notify('error', 'PDF export failed', err instanceof Error ? err.message : 'Unable to generate PDF file.');
    }
  };

  const handleDeleteReport = async (rep: RoiReportDto) => {
    try {
      if (isDemoAccount) {
        const next = savedReports.filter((r) => r.id !== rep.id);
        setSavedReports(next);
        localStorage.setItem(DEMO_REPORTS_KEY, JSON.stringify(next));
      } else {
        await apiDeleteRoiReport(rep.id);
        setSavedReports((prev) => prev.filter((r) => r.id !== rep.id));
      }
      if (activeReportPreview?.id === rep.id) setActiveReportPreview(null);
      notify('info', 'Report deleted', rep.title);
    } catch (err) {
      notify('error', 'Delete failed', err instanceof Error ? err.message : 'Unable to delete report.');
    }
  };

  const handleReopenReport = (rep: RoiReportDto) => {
    setActiveReportPreview(rep);
    setReportTitle(rep.title);
    setReportNotes(rep.notes || '');
    if (rep.source === 'quick_calculator') {
      setCalcInv(String(rep.initial_investment_inr));
      setCalcElec(String(rep.annual_electricity_savings_inr));
      setCalcFuel(String(rep.annual_fuel_savings_inr));
      setCalcMaint(String(rep.annual_maintenance_cost_inr));
      setCalcPeriod('annual');
      notify('info', 'Quick ROI reopened', `Restored calculator values from "${rep.title}".`);
      return;
    }

    // Portfolio report: restore selected items, investment costs & annual savings into the editable table
    if (rep.items && rep.items.length > 0) {
      if (isDemoAccount) {
        const byId = new Map(rep.items.map((it) => [it.id, it]));
        roiOptions.forEach((opt) => {
          const saved = byId.get(opt.id);
          if (saved) {
            updateRoiOption(opt.id, {
              enabled: saved.enabled,
              initialInvestmentInr: saved.initial_investment_inr,
              annualNetSavingsInr: saved.annual_net_savings_inr,
              annualReductionKg: saved.annual_reduction_kg,
            });
          } else {
            updateRoiOption(opt.id, { enabled: false });
          }
        });
      } else {
        setLiveRecRows(
          rep.items.map((it) => ({
            id: it.id,
            name: it.name,
            category: it.category,
            initialInvestmentInr: it.initial_investment_inr,
            annualNetSavingsInr: it.annual_net_savings_inr,
            annualReductionKg: it.annual_reduction_kg,
            enabled: it.enabled,
          }))
        );
      }
    }
    notify('info', 'Portfolio ROI reopened', `Restored ${rep.items.length} action(s) and values from "${rep.title}".`);
  };

  const chartData = effectiveOptions.map((o) => {
    const roi = calculateRoiPercent(o.initialInvestmentInr, o.annualNetSavingsInr);
    return {
      name: o.category,
      roiPercent: roi !== null ? Number(roi.toFixed(1)) : 0,
      co2Tonnes: Number((o.annualReductionKg / 1000).toFixed(1)),
    };
  });

  return (
    <div>
      <PageHeader
        title="ROI-Based Reduction Engine"
        subtitle="Calculate, save, reopen, and export PDF ROI reports derived from your actual business activity and selected reduction actions."
        badge={isDemoAccount ? 'DEMO DATA' : 'Live Account'}
        actions={
          <>
            <button
              type="button"
              onClick={handleSaveReport}
              disabled={savingReport}
              className="cl-btn-primary text-xs"
            >
              {savingReport ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
              Save ROI Report
            </button>
            <button
              type="button"
              onClick={() => handleDownloadPdf()}
              className="cl-btn-secondary text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </button>
          </>
        }
      />

      {/* Explicit Formula Box */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] p-4 text-xs text-[#9A5B0B]">
        <div>
          <strong className="text-[#0B2F24]">ROI (%) Formula:</strong>{' '}
          <code className="font-mono text-[#155E3B]">(Annual Net Savings ÷ Initial Investment) × 100</code>
        </div>
        <div>
          <strong className="text-[#0B2F24]">Payback Period:</strong>{' '}
          <code className="font-mono text-[#155E3B]">Initial Investment ÷ Annual Net Savings</code> (shows “No payback” if savings ≤ 0)
        </div>
      </div>

      {/* Save Report Metadata Bar */}
      <div className="cl-card p-4 mb-6 grid gap-3 sm:grid-cols-12 items-end">
        <div className="sm:col-span-5">
          <label className="cl-label">ROI Report Title</label>
          <input
            className="cl-input text-xs"
            placeholder={
              isDemoAccount
                ? 'e.g., SGEW FY 2026–27 Decarbonization Plan'
                : 'e.g., FY 2026–27 Solar + LED ROI Plan'
            }
            value={reportTitle}
            onChange={(e) => setReportTitle(e.target.value)}
          />
        </div>
        <div className="sm:col-span-5">
          <label className="cl-label">Notes / Assumptions (optional)</label>
          <input
            className="cl-input text-xs"
            placeholder="e.g., Based on Q4 electricity tariff & vendor quotes"
            value={reportNotes}
            onChange={(e) => setReportNotes(e.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <button
            type="button"
            onClick={handleSaveReport}
            disabled={savingReport}
            className="cl-btn-teal w-full text-xs"
          >
            <BookmarkPlus className="h-3.5 w-3.5" /> Save
          </button>
        </div>
      </div>

      {/* Portfolio Totals */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
        <div className="cl-card p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#475569]">Total Investment</div>
          <div className="mt-1 font-display text-2xl font-bold text-[#0B2F24] cl-tabular">
            {formatInr(summary.totalInvestment, true)}
          </div>
          <div className="text-xs text-[#64748B] mt-1">
            {summary.activeCount} selected option(s)
          </div>
        </div>
        <div className="cl-card p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#475569]">Annual Net Savings</div>
          <div
            className={`mt-1 font-display text-2xl font-bold cl-tabular ${
              summary.totalSavings > 0 ? 'text-[#00A676]' : 'text-[#475569]'
            }`}
          >
            {formatInr(summary.totalSavings, true)}/yr
          </div>
          <div className="text-xs text-[#64748B] mt-1">consistent annual ₹ basis</div>
        </div>
        <div className="rounded-xl bg-[#0B2F24] p-5 text-white">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#A7F3D0]">Blended ROI</div>
          <div className="mt-1 font-display text-2xl font-bold cl-tabular">
            {summary.blendedRoi === null ? 'N/A' : `${summary.blendedRoi.toFixed(1)}%`}
          </div>
          <div className="text-xs text-[#DCE8E2]/80 mt-1">
            Payback:{' '}
            {summary.blendedPaybackMo === null
              ? 'No payback'
              : `${summary.blendedPaybackMo.toFixed(1)} mo`}
          </div>
        </div>
        <div className="cl-card p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#475569]">Carbon Reduction</div>
          <div className="mt-1 font-display text-2xl font-bold text-[#155E3B] cl-tabular">
            {summary.totalReductionTonnes.toFixed(1)} t/yr
          </div>
          <div className="text-xs text-[#64748B] mt-1">CO₂e abated annually</div>
        </div>
      </div>

      {/* Empty State / Error State for New Live Accounts */}
      {!isDemoAccount && recsError && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
          <span><strong>Could not load recommendation-linked ROI options:</strong> {recsError}</span>
          <button type="button" onClick={loadLiveRecommendationsForRoi} className="cl-btn-secondary py-1 px-2.5 text-[11px]">Retry</button>
        </div>
      )}
      {!isDemoAccount && !recsError && effectiveOptions.length === 0 && (
        <div className="cl-card-beige p-6 mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-[#0B2F24] flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#9A5B0B]" /> No ROI Data Yet — Starts Clean for Your Account
            </h2>
            <p className="mt-1 text-xs text-[#475569]">
              Add your monthly electricity, fuel, and production figures in Business Profile to generate dynamic reduction recommendations, or use the Quick ROI Calculator below.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Link to="/documents" className="cl-btn-secondary text-xs">
              Upload Bills
            </Link>
            <Link to="/register-business" className="cl-btn-primary text-xs">
              Enter Business Data
            </Link>
            {importingRecs && <span className="text-xs text-[#64748B] flex items-center gap-1"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading...</span>}
          </div>
        </div>
      )}

      {/* Quick ROI Calculator */}
      <div className="cl-card p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-base font-bold text-[#0B2F24] flex items-center gap-2">
            <Calculator className="h-4 w-4 text-[#00A676]" /> Quick ROI Calculator
          </h2>
          <Badge variant={isDemoAccount ? 'amber' : canCallApi ? 'teal' : 'slate'}>
            {isDemoAccount ? 'DEMO MODE' : canCallApi ? 'Live Backend API' : 'Offline Math'}
          </Badge>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-xs mb-4">
          <div>
            <label className="cl-label">Initial Investment (₹)</label>
            <input type="number" className="cl-input text-xs cl-tabular" placeholder="e.g., 40000" value={calcInv} onChange={(e) => setCalcInv(e.target.value)} />
          </div>
          <div>
            <label className="cl-label">Electricity Savings (₹)</label>
            <input type="number" className="cl-input text-xs cl-tabular" placeholder="e.g., 18000" value={calcElec} onChange={(e) => setCalcElec(e.target.value)} />
          </div>
          <div>
            <label className="cl-label">Fuel Savings (₹)</label>
            <input type="number" className="cl-input text-xs cl-tabular" value={calcFuel} onChange={(e) => setCalcFuel(e.target.value)} />
          </div>
          <div>
            <label className="cl-label">O&amp;M / Cost (₹)</label>
            <input type="number" className="cl-input text-xs cl-tabular" value={calcMaint} onChange={(e) => setCalcMaint(e.target.value)} />
          </div>
          <div>
            <label className="cl-label">Input Period</label>
            <select className="cl-input text-xs" value={calcPeriod} onChange={(e) => setCalcPeriod(e.target.value as 'annual' | 'monthly' | 'quarterly')}>
              <option value="annual">Annual (×1)</option>
              <option value="quarterly">Quarterly (×4)</option>
              <option value="monthly">Monthly (×12)</option>
            </select>
          </div>
        </div>
        {apiErr && (
          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] mb-3">{apiErr}</div>
        )}
        {apiRoi && (
          <div className="space-y-2">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <div className="rounded-lg bg-[#F8FAF7] border border-[#E2E8E4] p-3">
                <div className="text-[10px] uppercase text-[#64748B]">Annual Net Savings</div>
                <div className={`font-mono text-base font-bold ${apiRoi.annual_net_savings_inr > 0 ? 'text-[#00A676]' : 'text-[#B91C1B]'}`}>
                  {formatInr(apiRoi.annual_net_savings_inr)}
                </div>
              </div>
              <div className="rounded-lg bg-[#F8FAF7] border border-[#E2E8E4] p-3">
                <div className="text-[10px] uppercase text-[#64748B]">ROI (%)</div>
                <div className="font-mono text-base font-bold text-[#0B2F24]">
                  {apiRoi.roi_percent === null ? 'N/A' : `${apiRoi.roi_percent.toFixed(2)}%`}
                </div>
              </div>
              <div className="rounded-lg bg-[#F8FAF7] border border-[#E2E8E4] p-3">
                <div className="text-[10px] uppercase text-[#64748B]">Payback Period</div>
                <div className="font-mono text-base font-bold text-[#0B2F24]">
                  {apiRoi.payback_years === null ? 'No payback' : `${apiRoi.payback_years.toFixed(2)} yr (${apiRoi.payback_months} mo)`}
                </div>
              </div>
              <div className="rounded-lg bg-[#F8FAF7] border border-[#E2E8E4] p-3">
                <div className="text-[10px] uppercase text-[#64748B]">5-Year Cumulative</div>
                <div className="font-mono text-base font-bold text-[#155E3B]">
                  {formatInr(apiRoi.five_year_cumulative_savings_inr)}
                </div>
              </div>
            </div>
            {apiRoi.warnings.length > 0 && (
              <div className="rounded-lg border border-[#EFE1BE] bg-[#FFF7E6] px-3 py-2 text-xs text-[#9A5B0B]">
                {apiRoi.warnings.join(' · ')}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Comparison Chart & Table (only when options exist) */}
      {effectiveOptions.length > 0 && (
        <>
          <div className="cl-card p-5 mb-6">
            <div className="mb-4 flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#00A676]" />
              <h2 className="text-base font-bold text-[#0B2F24]">ROI (%) vs Carbon Reduction (tCO₂e/yr)</h2>
            </div>
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ left: -10, right: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#475569' }} unit="%" />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#475569' }} unit=" t" />
                  <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar yAxisId="left" dataKey="roiPercent" name="ROI (%)" fill="#00A676" radius={[5, 5, 0, 0]} />
                  <Bar yAxisId="right" dataKey="co2Tonnes" name="CO₂e Cut (t/yr)" fill="#D4AF37" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="cl-card p-5 mb-6">
            <h2 className="text-base font-bold text-[#0B2F24] mb-1">Interactive Assumption Matrix</h2>
            <p className="text-xs text-[#475569] mb-4">
              Toggle recommended actions or edit CapEx / annual savings inline — totals, ROI %, Payback, and Save ROI Report update live.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F2F5F1] text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
                  <tr>
                    <th className="px-3 py-2.5">Use</th>
                    <th className="px-3 py-2.5">Option</th>
                    <th className="px-3 py-2.5">Initial Investment (₹)</th>
                    <th className="px-3 py-2.5">Annual Net Savings (₹)</th>
                    <th className="px-3 py-2.5 text-right">ROI (%)</th>
                    <th className="px-3 py-2.5 text-right">Payback</th>
                    <th className="px-3 py-2.5 text-right">CO₂e Cut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {effectiveOptions.map((opt) => {
                    const roi = calculateRoiPercent(opt.initialInvestmentInr, opt.annualNetSavingsInr);
                    const pbMonths = calculatePaybackMonths(opt.initialInvestmentInr, opt.annualNetSavingsInr);
                    const negative = opt.annualNetSavingsInr <= 0;
                    return (
                      <tr key={opt.id} className={opt.enabled ? 'bg-white' : 'bg-[#F8FAF7] opacity-65'}>
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            checked={opt.enabled}
                            onChange={(e) => handleToggleOrEditOption(opt.id, { enabled: e.target.checked })}
                            className="h-4 w-4 rounded border-[#D1D5DB] text-[#155E3B] focus:ring-[#00A676]"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-[#0B2F24]">{opt.name}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            <Badge variant="slate">{opt.category}</Badge>
                            {opt.tariffSavingsInr && <Badge variant="amber">Tariff/Penalty ₹</Badge>}
                          </div>
                          {opt.co2ClaimNote && (
                            <div className="mt-1 max-w-[240px] text-[10px] text-[#9A5B0B]">{opt.co2ClaimNote}</div>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <input
                            type="number"
                            step={10000}
                            min={0}
                            className="cl-input py-1.5 text-xs w-32 cl-tabular"
                            value={opt.initialInvestmentInr}
                            onChange={(e) =>
                              handleToggleOrEditOption(opt.id, { initialInvestmentInr: Number(e.target.value) })
                            }
                          />
                        </td>
                        <td className="px-3 py-3">
                          <input
                            type="number"
                            step={10000}
                            className={`cl-input py-1.5 text-xs w-32 cl-tabular ${
                              negative ? 'border-[#FCA5A5] bg-[#FEF2F2]/40' : ''
                            }`}
                            value={opt.annualNetSavingsInr}
                            onChange={(e) =>
                              handleToggleOrEditOption(opt.id, { annualNetSavingsInr: Number(e.target.value) })
                            }
                          />
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold">
                          {roi === null ? (
                            <span className="text-[#64748B]">N/A</span>
                          ) : (
                            <span className={roi >= 0 ? 'text-[#00A676]' : 'text-[#B91C1B]'}>
                              {roi.toFixed(1)}%
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono">
                          {pbMonths === null ? (
                            <span className="inline-flex items-center gap-1 text-[#B91C1B] font-semibold">
                              <AlertCircle className="h-3 w-3" /> No payback
                            </span>
                          ) : (
                            <span className="font-semibold text-[#0B2F24]">
                              {pbMonths.toFixed(1)} mo ({(pbMonths / 12).toFixed(1)} yr)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold text-[#155E3B]">
                          {(opt.annualReductionKg / 1000).toFixed(1)} t/yr
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ROI History Section */}
      <div className="cl-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="text-base font-bold text-[#0B2F24] flex items-center gap-2">
            <History className="h-4 w-4 text-[#155E3B]" /> Saved ROI History ({savedReports.length})
          </h2>
          {isDemoAccount && <Badge variant="amber">Isolated Demo Storage</Badge>}
        </div>

        {activeReportPreview && (
          <div className="mb-4 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5]/60 p-4 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-[#0B2F24]">Reopened: {activeReportPreview.title}</strong>
              <button type="button" onClick={() => setActiveReportPreview(null)} className="text-[#475569] hover:underline">
                Close
              </button>
            </div>
            <div className="flex flex-wrap gap-4 text-[#1F2937]">
              <span>Investment: <strong>{formatInr(activeReportPreview.initial_investment_inr)}</strong></span>
              <span>Savings: <strong>{formatInr(activeReportPreview.annual_net_savings_inr)}/yr</strong></span>
              <span>ROI: <strong>{activeReportPreview.roi_percent === null ? 'N/A' : `${activeReportPreview.roi_percent.toFixed(1)}%`}</strong></span>
              <span>Payback: <strong>{activeReportPreview.payback_months === null ? 'No payback' : `${activeReportPreview.payback_months.toFixed(1)} mo`}</strong></span>
              <span>CO₂e Cut: <strong>{(activeReportPreview.annual_reduction_kg / 1000).toFixed(2)} t/yr</strong></span>
            </div>
          </div>
        )}

        {loadingReports ? (
          <div className="py-6 text-center text-xs text-[#64748B] flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading saved ROI reports...
          </div>
        ) : savedReports.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#64748B]">
            No ROI reports saved yet. Configure your assumptions above and click <strong>Save ROI Report</strong>.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F2F5F1] text-[10px] font-semibold uppercase text-[#475569]">
                <tr>
                  <th className="px-3 py-2">Report Title</th>
                  <th className="px-3 py-2 text-right">Investment</th>
                  <th className="px-3 py-2 text-right">Annual Savings</th>
                  <th className="px-3 py-2 text-right">ROI / Payback</th>
                  <th className="px-3 py-2 text-right">CO₂e Cut</th>
                  <th className="px-3 py-2">Saved</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {savedReports.map((rep) => (
                  <tr key={rep.id} className="hover:bg-[#F8FAF7]">
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-[#0B2F24]">{rep.title}</div>
                      <div className="text-[10px] text-[#64748B]">
                        {rep.items.length > 0 ? `${rep.items.length} action(s)` : 'Quick calculation'}
                        {rep.notes ? ` · ${rep.notes}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{formatInr(rep.initial_investment_inr)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#00A676] font-semibold">{formatInr(rep.annual_net_savings_inr)}</td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {rep.roi_percent === null ? 'N/A' : `${rep.roi_percent.toFixed(1)}%`} ·{' '}
                      {rep.payback_months === null ? 'No payback' : `${rep.payback_months.toFixed(1)} mo`}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{(rep.annual_reduction_kg / 1000).toFixed(2)} t/yr</td>
                    <td className="px-3 py-2.5 text-[10px] text-[#64748B]">
                      {new Date(rep.created_at).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => handleReopenReport(rep)} className="cl-btn-ghost py-1 px-2 text-[11px]" title="Reopen">
                          <FolderOpen className="h-3.5 w-3.5" /> Open
                        </button>
                        <button type="button" onClick={() => handleDownloadPdf(rep)} className="cl-btn-ghost py-1 px-2 text-[11px]" title="Download PDF">
                          <Download className="h-3.5 w-3.5" /> PDF
                        </button>
                        <button type="button" onClick={() => handleDeleteReport(rep)} className="rounded p-1 text-[#94A3B8] hover:bg-[#FEF2F2] hover:text-[#B91C1B]" title="Delete">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
