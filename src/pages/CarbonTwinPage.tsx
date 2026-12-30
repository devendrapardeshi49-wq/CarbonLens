import React, { useEffect, useState } from 'react';
import { BookmarkPlus, RotateCcw, SlidersHorizontal, Zap } from 'lucide-react';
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
  CarbonTwinSimInput,
  CarbonTwinSimResult,
  apiListCarbonTwinScenarios,
  apiSaveCarbonTwinScenario,
  apiSimulateCarbonTwin,
} from '../services/api';
import { Badge, PageHeader } from '../components/ui/Badges';
import { formatInr, formatNumber } from '../utils/calculations';
import { FACTOR_IDS, getFactorValue } from '../data/emissionFactors';

const SGEW_PRESET: CarbonTwinSimInput = {
  business_id: 'SGEW-DEMO-001',
  scenario_name: 'SGEW Balanced Decarbonization',
  baseline_annual_kwh: 960000,
  electricity_tariff_inr: 10.0,
  solar_capacity_kw: 100,
  solar_self_consumption_pct: 85,
  led_count: 100,
  led_existing_watts: 150,
  led_proposed_watts: 50,
  led_daily_hours: 12,
  led_operating_days: 300,
  led_investment_inr: 180000,
  mach_existing_kwh: 180000,
  mach_proposed_kwh: 145000,
  mach_investment_inr: 380000,
  fuel_type: 'diesel',
  fuel_existing_annual: 7200,
  fuel_proposed_annual: 6200,
  fuel_investment_inr: 65000,
};

export const CarbonTwinPage: React.FC = () => {
  const { business, user, isDemoAccount, notify } = useCarbonLens();
  const activeBizId = business.businessId || user?.business_id || '';
  const canCallApi = Boolean(user && !isDemoAccount && activeBizId);

  const [usingPreset, setUsingPreset] = useState(false);

  const [input, setInput] = useState<CarbonTwinSimInput>(() => ({
    ...SGEW_PRESET,
    business_id: activeBizId,
    scenario_name: 'Plant Efficiency + Solar',
    baseline_annual_kwh: Math.max(12000, business.monthlyElectricityKwh * 12),
    electricity_tariff_inr: business.electricityTariffInr || 9.2,
    fuel_existing_annual: Math.max(0, business.monthlyDieselLitres * 12),
    fuel_proposed_annual: Math.round(business.monthlyDieselLitres * 12 * 0.88),
  }));

  // Sync baseline automatically when active business changes (e.g. 80k -> 60k kWh or tariff ₹10 -> ₹12)
  useEffect(() => {
    if (usingPreset) return;
    setInput((prev) => ({
      ...prev,
      business_id: activeBizId,
      baseline_annual_kwh: Math.max(0, business.monthlyElectricityKwh * 12),
      electricity_tariff_inr: business.electricityTariffInr || 9.2,
      fuel_existing_annual: Math.max(0, business.monthlyDieselLitres * 12),
      fuel_proposed_annual:
        prev.fuel_type === 'diesel'
          ? Math.min(Math.max(0, business.monthlyDieselLitres * 12), Math.round(business.monthlyDieselLitres * 12 * 0.88))
          : prev.fuel_proposed_annual,
    }));
  }, [
    usingPreset,
    activeBizId,
    business.monthlyElectricityKwh,
    business.electricityTariffInr,
    business.monthlyDieselLitres,
  ]);

  const [result, setResult] = useState<CarbonTwinSimResult | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [savedScenarios, setSavedScenarios] = useState<
    { id: string; saved_at: string; inputs: CarbonTwinSimInput; result: CarbonTwinSimResult }[]
  >([]);
  const [saving, setSaving] = useState(false);

  const runDemoSim = (payload: CarbonTwinSimInput): CarbonTwinSimResult => {
    const elecEf = getFactorValue(FACTOR_IDS.ELECTRICITY_CEA_V22);
    const fuelEf =
      payload.fuel_type === 'lpg'
        ? getFactorValue(FACTOR_IDS.LPG)
        : payload.fuel_type === 'png'
        ? getFactorValue(FACTOR_IDS.PNG)
        : payload.fuel_type === 'petrol'
        ? getFactorValue(FACTOR_IDS.PETROL)
        : getFactorValue(FACTOR_IDS.DIESEL);
    const fuelRate = payload.fuel_type === 'lpg' ? 93 : payload.fuel_type === 'png' ? 53 : payload.fuel_type === 'petrol' ? 105 : 94;
    const baseElecKg = payload.baseline_annual_kwh * elecEf;
    const baseFuelKg = payload.fuel_existing_annual * fuelEf;
    const baselineKg = baseElecKg + baseFuelKg;

    // Strict waterfall anti-double-counting: LED -> Machinery -> Solar on remaining kWh
    let remainingKwh = Math.max(0, payload.baseline_annual_kwh);
    const ledRawCut = Math.max(0, ((payload.led_existing_watts - payload.led_proposed_watts) / 1000) * payload.led_count * payload.led_daily_hours * payload.led_operating_days);
    const ledCut = Math.min(remainingKwh, ledRawCut);
    remainingKwh -= ledCut;

    const machRawCut = Math.max(0, payload.mach_existing_kwh - payload.mach_proposed_kwh);
    const machCut = Math.min(remainingKwh, machRawCut);
    remainingKwh -= machCut;

    const solarRawGen = Math.max(0, payload.solar_capacity_kw * 1460 * (payload.solar_self_consumption_pct / 100));
    const solarCut = Math.min(remainingKwh, solarRawGen);
    const solarCapex = Math.round(payload.solar_capacity_kw * 45000);
    const overlapPrevented = Math.max(0, Math.round(ledRawCut + machRawCut + solarRawGen - (ledCut + machCut + solarCut)));

    const fuelCutUnits = Math.max(0, payload.fuel_existing_annual - payload.fuel_proposed_annual);
    const totalElecCutKg = (ledCut + machCut + solarCut) * elecEf;
    const fuelCutKg = fuelCutUnits * fuelEf;
    const totalCutKg = totalElecCutKg + fuelCutKg;
    const proposedKg = Math.max(0, baselineKg - totalCutKg);

    const grossElecSave = (ledCut + machCut + solarCut) * payload.electricity_tariff_inr;
    const grossFuelSave = fuelCutUnits * fuelRate;
    const grossSave = grossElecSave + grossFuelSave;
    const totalCapex = (payload.led_investment_inr || 0) + (payload.mach_investment_inr || 0) + solarCapex + (payload.fuel_investment_inr || 0);
    const maint = Math.round(totalCapex * 0.02);
    const netSave = grossSave - maint;
    const roiPct = totalCapex > 0 ? Math.round((netSave / totalCapex) * 1000) / 10 : null;
    const paybackYrs = netSave > 0 && totalCapex > 0 ? Math.round((totalCapex / netSave) * 100) / 100 : null;

    return {
      scenario_name: payload.scenario_name,
      baseline_annual_co2e_kg: Math.round(baselineKg * 100) / 100,
      proposed_annual_co2e_kg: Math.round(proposedKg * 100) / 100,
      estimated_co2e_reduction_kg: Math.round(totalCutKg * 100) / 100,
      percentage_reduction: baselineKg > 0 ? Math.round((totalCutKg / baselineKg) * 1000) / 10 : 0,
      overlap_prevented_kwh: overlapPrevented,
      overlap_note: 'Waterfall allocation applied (LED → Machinery → Solar on remaining grid kWh) to avoid double counting.',
      breakdown: [
        { id: 'led', label: 'LED Retrofit', kwh_cut: Math.round(ledCut), co2e_cut_kg: Math.round(ledCut * elecEf), annual_savings_inr: Math.round(ledCut * payload.electricity_tariff_inr), capex_inr: payload.led_investment_inr || 0 },
        { id: 'mach', label: 'Efficient Machinery', kwh_cut: Math.round(machCut), co2e_cut_kg: Math.round(machCut * elecEf), annual_savings_inr: Math.round(machCut * payload.electricity_tariff_inr), capex_inr: payload.mach_investment_inr || 0 },
        { id: 'solar', label: 'Rooftop Solar PV', kwh_cut: Math.round(solarCut), co2e_cut_kg: Math.round(solarCut * elecEf), annual_savings_inr: Math.round(solarCut * payload.electricity_tariff_inr), capex_inr: solarCapex },
        { id: 'fuel', label: `Fuel Optimisation (${payload.fuel_type.toUpperCase()})`, units_cut: Math.round(fuelCutUnits), unit: payload.fuel_type === 'lpg' ? 'kg' : payload.fuel_type === 'png' ? 'SCM' : 'L', co2e_cut_kg: Math.round(fuelCutKg), annual_savings_inr: Math.round(grossFuelSave), capex_inr: payload.fuel_investment_inr || 0 },
      ],
      financials: {
        initial_investment_inr: Math.round(totalCapex),
        annual_net_savings_inr: Math.round(netSave),
        annual_gross_savings_inr: Math.round(grossSave),
        annual_maintenance_cost_inr: maint,
        roi_percent: roiPct,
        payback_years: paybackYrs,
        payback_months: paybackYrs !== null ? Math.round(paybackYrs * 120) / 10 : null,
        five_year_cumulative_savings_inr: Math.round(netSave * 5 - totalCapex),
        warnings: ['DEMO MODE: Calculated live in browser using CEA v22.0 & IPCC/DEFRA 2025 factors.'],
      },
      emission_factors_used: {
        electricity: `CEA v22.0 (${elecEf} kgCO₂e/kWh)`,
        fuel: `IPCC/DEFRA 2025 (${fuelEf} kgCO₂e/unit)`,
      },
    };
  };

  const runSim = async (payload: CarbonTwinSimInput) => {
    if (isDemoAccount) {
      setSimError(null);
      setResult(runDemoSim(payload));
      return;
    }
    if (!canCallApi) return;
    try {
      setSimError(null);
      const res = await apiSimulateCarbonTwin(payload);
      setResult(res);
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'Simulation failed — check your inputs.');
    }
  };

  const loadSaved = async (bizId: string) => {
    if (!canCallApi) return;
    try {
      const res = await apiListCarbonTwinScenarios(bizId);
      setSavedScenarios(res.scenarios);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (isDemoAccount) {
      setResult(runDemoSim(input));
      return;
    }
    if (canCallApi) {
      const t = setTimeout(() => runSim(input), 220);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, canCallApi, isDemoAccount]);

  useEffect(() => {
    if (isDemoAccount) return;
    setSavedScenarios([]);
    if (canCallApi) loadSaved(input.business_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canCallApi, isDemoAccount, input.business_id]);

  const handleSave = async () => {
    if (isDemoAccount) {
      const simRes = runDemoSim(input);
      setSavedScenarios((prev) => [
        { id: `demo-scn-${Date.now()}`, saved_at: new Date().toISOString(), inputs: { ...input }, result: simRes },
        ...prev,
      ]);
      notify('success', 'Demo scenario saved', `"${input.scenario_name}" stored in demo session.`);
      return;
    }
    if (!canCallApi) {
      notify('warning', 'Sign in required', 'Sign in to an active business account to save scenarios.');
      return;
    }
    setSaving(true);
    try {
      await apiSaveCarbonTwinScenario(input);
      await loadSaved(input.business_id);
      notify('success', 'Scenario saved', `"${input.scenario_name}" stored for comparison.`);
    } catch (err) {
      notify('error', 'Save failed', err instanceof Error ? err.message : 'Check backend.');
    } finally {
      setSaving(false);
    }
  };

  const setNum = (k: keyof CarbonTwinSimInput, v: string) =>
    setInput((prev) => ({ ...prev, [k]: Number(v) || 0 }));

  const chartData = result
    ? [
        {
          label: 'Annual Emissions (tCO₂e)',
          Baseline: Number((result.baseline_annual_co2e_kg / 1000).toFixed(2)),
          Proposed: Number((result.proposed_annual_co2e_kg / 1000).toFixed(2)),
        },
      ]
    : [];

  return (
    <div>
      <PageHeader
        title="CarbonTwin — What-If Simulator"
        subtitle="Simulate Solar, LED, Efficient Machinery & Fuel Optimisation together with strict waterfall double-counting prevention."
        badge="No Double Counting"
        actions={
          <>
            <button
              onClick={() => {
                if (usingPreset) {
                  setUsingPreset(false);
                } else {
                  setUsingPreset(true);
                  setInput(SGEW_PRESET);
                }
              }}
              className={usingPreset ? 'cl-btn-teal text-xs' : 'cl-btn-secondary text-xs'}
            >
              <Zap className="h-3.5 w-3.5" />
              {usingPreset ? 'Back to Active Business' : 'Load SGEW Preset (80k kWh/mo)'}
            </button>
            <button onClick={handleSave} disabled={saving} className="cl-btn-primary text-xs">
              <BookmarkPlus className="h-4 w-4" /> Save Scenario
            </button>
          </>
        }
      />

      {simError && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B]">
          <span><strong>Simulation error:</strong> {simError}</span>
          <button type="button" onClick={() => runSim(input)} className="cl-btn-secondary py-1 px-2.5 text-[11px]">Retry</button>
        </div>
      )}

      {result && result.warnings && result.warnings.length > 0 && (
        <div className="mb-6 rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] p-3.5 text-xs text-[#9A5B0B]">
          <strong>Input notice:</strong> {result.warnings.join(' · ')}
        </div>
      )}

      {result && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 mb-6">
          <div className="cl-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[#475569]">Baseline</div>
            <div className="mt-1 font-display text-xl font-bold text-[#0B2F24] cl-tabular">
              {(result.baseline_annual_co2e_kg / 1000).toFixed(1)} t
            </div>
            <div className="text-[11px] text-[#64748B]">CO₂e / year</div>
          </div>
          <div className="rounded-xl bg-[#0B2F24] p-4 text-white">
            <div className="text-[11px] font-semibold uppercase text-[#A7F3D0]">Proposed</div>
            <div className="mt-1 font-display text-xl font-bold cl-tabular">
              {(result.proposed_annual_co2e_kg / 1000).toFixed(1)} t
            </div>
            <div className="text-[11px] font-semibold text-[#00A676]">
              -{result.percentage_reduction.toFixed(1)}% ({(result.estimated_co2e_reduction_kg / 1000).toFixed(1)} t cut)
            </div>
          </div>
          <div className="cl-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[#475569]">Total Investment</div>
            <div className="mt-1 font-display text-xl font-bold text-[#0B2F24] cl-tabular">
              {formatInr(result.financials.initial_investment_inr, true)}
            </div>
          </div>
          <div className="cl-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[#475569]">Net Savings/yr</div>
            <div className="mt-1 font-display text-xl font-bold text-[#00A676] cl-tabular">
              {formatInr(result.financials.annual_net_savings_inr, true)}
            </div>
            <div className="text-[11px] text-[#64748B]">
              ROI {result.financials.roi_percent ?? 'N/A'}%
            </div>
          </div>
          <div className="cl-card-beige p-4">
            <div className="text-[11px] font-semibold uppercase text-[#9A5B0B]">Payback</div>
            <div className="mt-1 font-display text-xl font-bold text-[#0B2F24] cl-tabular">
              {result.financials.payback_years === null ? 'N/A' : `${result.financials.payback_years} yr`}
            </div>
            <div className="text-[11px] text-[#9A5B0B]">
              {result.financials.payback_months === null ? 'No payback' : `${result.financials.payback_months} mo`}
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12 mb-6">
        <div className="cl-card p-5 lg:col-span-6 space-y-5">
          <div className="flex items-center justify-between border-b border-[#E2E8E4] pb-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#155E3B]" />
              <h2 className="text-base font-bold text-[#0B2F24]">Scenario Inputs</h2>
            </div>
            <button onClick={() => setInput(SGEW_PRESET)} className="text-xs text-[#475569] hover:text-[#0B2F24] flex items-center gap-1">
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 text-xs">
            <div className="sm:col-span-3">
              <label className="cl-label">Scenario Name</label>
              <input className="cl-input text-xs" value={input.scenario_name} onChange={(e) => setInput((p) => ({ ...p, scenario_name: e.target.value }))} />
            </div>
            <div>
              <label className="cl-label">Baseline kWh/yr</label>
              <input type="number" className="cl-input text-xs cl-tabular" value={input.baseline_annual_kwh} onChange={(e) => setNum('baseline_annual_kwh', e.target.value)} />
            </div>
            <div>
              <label className="cl-label">Tariff (₹/kWh)</label>
              <input type="number" step="0.1" className="cl-input text-xs cl-tabular" value={input.electricity_tariff_inr} onChange={(e) => setNum('electricity_tariff_inr', e.target.value)} />
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3.5 space-y-2">
            <div className="text-xs font-bold text-[#0B2F24]">A. Rooftop Solar Installation</div>
            <div className="grid gap-2 sm:grid-cols-2 text-xs">
              <div><label className="text-[10px] text-[#64748B]">Capacity (kW)</label><input type="number" className="cl-input py-1.5 text-xs" value={input.solar_capacity_kw} onChange={(e) => setNum('solar_capacity_kw', e.target.value)} /></div>
              <div><label className="text-[10px] text-[#64748B]">Self-consumption (%)</label><input type="number" max={100} className="cl-input py-1.5 text-xs" value={input.solar_self_consumption_pct} onChange={(e) => setNum('solar_self_consumption_pct', e.target.value)} /></div>
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3.5 space-y-2">
            <div className="text-xs font-bold text-[#0B2F24]">B. LED Lighting Replacement</div>
            <div className="grid gap-2 grid-cols-2 sm:grid-cols-5 text-xs">
              <div><label className="text-[10px] text-[#64748B]">Lights</label><input type="number" className="cl-input py-1.5 text-xs" value={input.led_count} onChange={(e) => setNum('led_count', e.target.value)} /></div>
              <div><label className="text-[10px] text-[#64748B]">Old W</label><input type="number" className="cl-input py-1.5 text-xs" value={input.led_existing_watts} onChange={(e) => setNum('led_existing_watts', e.target.value)} /></div>
              <div><label className="text-[10px] text-[#64748B]">New W</label><input type="number" className="cl-input py-1.5 text-xs" value={input.led_proposed_watts} onChange={(e) => setNum('led_proposed_watts', e.target.value)} /></div>
              <div><label className="text-[10px] text-[#64748B]">Hrs/day</label><input type="number" className="cl-input py-1.5 text-xs" value={input.led_daily_hours} onChange={(e) => setNum('led_daily_hours', e.target.value)} /></div>
              <div><label className="text-[10px] text-[#64748B]">Days/yr</label><input type="number" className="cl-input py-1.5 text-xs" value={input.led_operating_days} onChange={(e) => setNum('led_operating_days', e.target.value)} /></div>
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3.5 space-y-2">
            <div className="text-xs font-bold text-[#0B2F24]">C. Efficient Machinery</div>
            <div className="grid gap-2 sm:grid-cols-3 text-xs">
              <div><label className="text-[10px] text-[#64748B]">Existing kWh/yr</label><input type="number" className="cl-input py-1.5 text-xs" value={input.mach_existing_kwh} onChange={(e) => setNum('mach_existing_kwh', e.target.value)} /></div>
              <div><label className="text-[10px] text-[#64748B]">Proposed kWh/yr</label><input type="number" className="cl-input py-1.5 text-xs" value={input.mach_proposed_kwh} onChange={(e) => setNum('mach_proposed_kwh', e.target.value)} /></div>
              <div><label className="text-[10px] text-[#64748B]">Investment (₹)</label><input type="number" className="cl-input py-1.5 text-xs" value={input.mach_investment_inr} onChange={(e) => setNum('mach_investment_inr', e.target.value)} /></div>
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3.5 space-y-2">
            <div className="text-xs font-bold text-[#0B2F24]">D. Fuel Optimisation</div>
            <div className="grid gap-2 sm:grid-cols-4 text-xs">
              <div>
                <label className="text-[10px] text-[#64748B]">Fuel</label>
                <select className="cl-input py-1.5 text-xs" value={input.fuel_type} onChange={(e) => setInput((p) => ({ ...p, fuel_type: e.target.value as CarbonTwinSimInput['fuel_type'] }))}>
                  <option value="diesel">Diesel (L)</option>
                  <option value="petrol">Petrol (L)</option>
                  <option value="lpg">LPG (kg)</option>
                  <option value="png">PNG (SCM)</option>
                </select>
              </div>
              <div><label className="text-[10px] text-[#64748B]">Existing/yr</label><input type="number" className="cl-input py-1.5 text-xs" value={input.fuel_existing_annual} onChange={(e) => setNum('fuel_existing_annual', e.target.value)} /></div>
              <div><label className="text-[10px] text-[#64748B]">Proposed/yr</label><input type="number" className="cl-input py-1.5 text-xs" value={input.fuel_proposed_annual} onChange={(e) => setNum('fuel_proposed_annual', e.target.value)} /></div>
              <div><label className="text-[10px] text-[#64748B]">Investment (₹)</label><input type="number" className="cl-input py-1.5 text-xs" value={input.fuel_investment_inr} onChange={(e) => setNum('fuel_investment_inr', e.target.value)} /></div>
            </div>
          </div>
        </div>

        <div className="cl-card p-5 lg:col-span-6 flex flex-col justify-between gap-4">
          {result ? (
            <>
              <div>
                <h2 className="text-base font-bold text-[#0B2F24]">Current Baseline vs. Proposed Scenario</h2>
                <p className="text-xs text-[#475569] mb-4">Waterfall-adjusted annual CO₂e (tonnes)</p>
                <div className="h-[260px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ left: -8, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                      <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#1F2937' }} />
                      <YAxis tick={{ fontSize: 12, fill: '#475569' }} unit=" t" />
                      <Tooltip contentStyle={{ borderRadius: 8, fontSize: 13 }} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="Baseline" name="Current Baseline (tCO₂e)" fill="#0B2F24" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="Proposed" name="Proposed Scenario (tCO₂e)" fill="#00A676" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-lg border border-[#EFE1BE] bg-[#FFF7E6] p-3 text-xs text-[#9A5B0B]">
                <strong>Overlap Guard:</strong> {result.overlap_note}
              </div>

              <div className="overflow-x-auto rounded-lg border border-[#E2E8E4]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F2F5F1] text-[10px] font-semibold uppercase text-[#475569]">
                    <tr>
                      <th className="px-3 py-2">Intervention</th>
                      <th className="px-3 py-2 text-right">CO₂e Cut</th>
                      <th className="px-3 py-2 text-right">Savings/yr</th>
                      <th className="px-3 py-2 text-right">CapEx</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {result.breakdown.map((b) => (
                      <tr key={b.id}>
                        <td className="px-3 py-2 font-medium text-[#0B2F24]">{b.label}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatNumber(b.co2e_cut_kg, 0)} kg</td>
                        <td className="px-3 py-2 text-right font-mono text-[#00A676]">{formatInr(b.annual_savings_inr, true)}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatInr(b.capex_inr, true)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="text-[10px] text-[#64748B]">
                Factors: {result.emission_factors_used.electricity} · {result.emission_factors_used.fuel}
              </div>
            </>
          ) : (
            <div className="py-16 text-center text-xs text-[#475569]">
              {simError ? 'Fix the error above and click Retry to run your simulation.' : 'Adjust the baseline kWh, fuel, or intervention inputs on the left to calculate live CarbonTwin results.'}
            </div>
          )}
        </div>
      </div>

      {/* Saved Scenarios Comparison */}
      <div className="cl-card p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-[#0B2F24]">
            Saved Scenario Comparison ({savedScenarios.length})
          </h2>
          <Badge variant="slate">{input.business_id}</Badge>
        </div>
        {savedScenarios.length === 0 ? (
          <p className="text-xs text-[#475569]">No saved scenarios yet for this business. Click <strong>Save Scenario</strong> above to compare options side-by-side.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F2F5F1] text-[10px] font-semibold uppercase text-[#475569]">
                <tr>
                  <th className="px-3 py-2">Scenario</th>
                  <th className="px-3 py-2 text-right">Baseline</th>
                  <th className="px-3 py-2 text-right">Proposed</th>
                  <th className="px-3 py-2 text-right">CO₂e Cut</th>
                  <th className="px-3 py-2 text-right">Net Savings/yr</th>
                  <th className="px-3 py-2 text-right">ROI</th>
                  <th className="px-3 py-2 text-right">Payback</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {savedScenarios.map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2.5 font-semibold text-[#0B2F24]">{s.result.scenario_name}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{(s.result.baseline_annual_co2e_kg / 1000).toFixed(1)} t</td>
                    <td className="px-3 py-2.5 text-right font-mono">{(s.result.proposed_annual_co2e_kg / 1000).toFixed(1)} t</td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#155E3B]">-{s.result.percentage_reduction.toFixed(1)}%</td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#00A676]">{formatInr(s.result.financials.annual_net_savings_inr, true)}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{s.result.financials.roi_percent ?? 'N/A'}%</td>
                    <td className="px-3 py-2.5 text-right font-mono">{s.result.financials.payback_years ?? 'N/A'} yr</td>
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
