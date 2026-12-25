import React, { useMemo, useState } from 'react';
import { Calculator, Info, Plus, Trash2 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useCarbonLens } from '../context/CarbonLensContext';
import { EMISSION_FACTORS, getFactorById } from '../data/emissionFactors';
import { ScopeType } from '../types';
import { Badge, PageHeader, QualityTierBadge, ScopeBadge, VerificationBadge } from '../components/ui/Badges';
import { calculateCo2eKg, formatInr, formatNumber } from '../utils/calculations';
import { apiCalculateCarbon, ValidationIssueDto } from '../services/api';

const COLORS: Record<ScopeType, string> = {
  'Scope 1': '#0B2F24',
  'Scope 2': '#00A676',
  'Scope 3': '#D4AF37',
};

export const CarbonCalculatorPage: React.FC = () => {
  const { emissions, addEmission, deleteEmission, totals, backendHealth, notify } = useCarbonLens();

  const [scopeFilter, setScopeFilter] = useState<'All' | ScopeType>('All');
  const [viewPeriod, setViewPeriod] = useState<'annual' | 'monthly'>('annual');

  // New calculation form state
  const [factorId, setFactorId] = useState('ef-cea-v22');
  const [sourceName, setSourceName] = useState('');
  const [activityData, setActivityData] = useState('12500');
  const [inputUnit, setInputUnit] = useState('kWh');
  const [costInr, setCostInr] = useState('115000');
  const [month, setMonth] = useState('2026-12');
  const [notes, setNotes] = useState('');
  const [validationWarnings, setValidationWarnings] = useState<ValidationIssueDto[]>([]);

  const selectedFactor = useMemo(() => getFactorById(factorId) ?? EMISSION_FACTORS[0], [factorId]);
  const previewKg = calculateCo2eKg(Number(activityData) || 0, selectedFactor.factorKgCo2e);

  const multiplier = viewPeriod === 'monthly' ? 1 / 12 : 1;

  const filtered = scopeFilter === 'All' ? emissions : emissions.filter((e) => e.scope === scopeFilter);

  const chartData = [
    { scope: 'Scope 1', tonnes: Number(((totals.scope1Kg * multiplier) / 1000).toFixed(2)) },
    { scope: 'Scope 2', tonnes: Number(((totals.scope2Kg * multiplier) / 1000).toFixed(2)) },
    { scope: 'Scope 3', tonnes: Number(((totals.scope3Kg * multiplier) / 1000).toFixed(2)) },
  ];

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationWarnings([]);
    const rawQty = Number(activityData);
    if (!Number.isFinite(rawQty) || rawQty < 0) {
      setValidationWarnings([
        {
          code: 'NEGATIVE_QUANTITY',
          severity: 'error',
          field: 'activity_quantity',
          message: 'Quantity cannot be negative or empty.',
          suggested_fix: 'Enter a valid non-negative number.',
        },
      ]);
      notify('error', 'Validation error', 'Activity quantity must be non-negative.');
      return;
    }

    // Safe local unit conversion matching backend/app/validation.py
    let normQty = rawQty;
    const u = inputUnit.trim().toLowerCase();
    const compat: Record<string, { target: string; mult: number }> = {
      kwh: { target: 'kWh', mult: 1 },
      mwh: { target: 'kWh', mult: 1000 },
      l: { target: 'L', mult: 1 },
      kl: { target: 'L', mult: 1000 },
      kg: { target: 'kg', mult: 1 },
      tonnes: { target: 'kg', mult: 1000 },
      scm: { target: 'SCM', mult: 1 },
      tkm: { target: 'tkm', mult: 1 },
      inr: { target: 'INR', mult: 1 },
    };
    const conv = compat[u];
    if (!conv || conv.target !== selectedFactor.unit) {
      setValidationWarnings([
        {
          code: 'INCOMPATIBLE_UNIT',
          severity: 'error',
          field: 'activity_unit',
          message: `Unit '${inputUnit}' is incompatible with '${selectedFactor.unit}'.`,
          suggested_fix: `Use a compatible unit (e.g., ${selectedFactor.unit}).`,
        },
      ]);
      notify('error', 'Incompatible unit', `Selected factor expects ${selectedFactor.unit}.`);
      return;
    }
    normQty = rawQty * conv.mult;

    // Persist via Python FastAPI backend if running
    if (backendHealth) {
      try {
        const res = await apiCalculateCarbon({
          activity_category: selectedFactor.category,
          source_name: sourceName.trim() || selectedFactor.name,
          activity_quantity: rawQty,
          activity_unit: inputUnit,
          emission_factor_id: selectedFactor.id,
          reporting_period: month,
          cost_inr: Number(costInr) || 0,
          notes: notes.trim(),
        });
        if (res.calculation.warnings?.length) {
          setValidationWarnings(res.calculation.warnings);
        }
        if (res.calculation.status === 'incomplete') {
          notify('warning', 'Calculation marked INCOMPLETE', 'Check validation warnings below.');
          return;
        }
      } catch (err) {
        notify('warning', 'Calculated locally', err instanceof Error ? err.message : 'Backend call failed.');
      }
    }

    const co2eKg = calculateCo2eKg(normQty, selectedFactor.factorKgCo2e);
    addEmission({
      id: `em-${Date.now()}`,
      date: `${month}-15`,
      month,
      scope: selectedFactor.scope,
      category: selectedFactor.category,
      sourceName: sourceName.trim() || selectedFactor.name,
      activityData: normQty,
      unit: selectedFactor.unit,
      emissionFactorId: selectedFactor.id,
      factorKgCo2e: selectedFactor.factorKgCo2e,
      factorSource: selectedFactor.source,
      factorVersion: selectedFactor.version,
      factorYear: selectedFactor.year,
      verificationStatus: selectedFactor.verificationStatus,
      co2eKg,
      costInr: Number(costInr) || 0,
      qualityTier: selectedFactor.tier,
      notes: `${notes.trim()}${conv.mult !== 1 ? ` [Converted ${rawQty} ${inputUnit} → ${normQty} ${conv.target}]` : ''}`.trim() || undefined,
    });
    setSourceName('');
    setNotes('');
    notify('success', 'Emission entry recorded', `Added ${(co2eKg / 1000).toFixed(2)} tCO₂e to ${selectedFactor.scope}.`);
  };

  return (
    <div>
      <PageHeader
        title="Carbon Calculator Engine"
        subtitle="Deterministic GHG accounting: CO₂e = Activity Data × Emission Factor. Every factor displays its exact source, year, region & data quality tier."
        badge="Transparent Formula"
        actions={
          <div className="flex rounded-lg border border-[#D1D5DB] bg-white p-0.5">
            {(['annual', 'monthly'] as const).map((p) => (
              <button
                key={p}
                onClick={() => setViewPeriod(p)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                  viewPeriod === p ? 'bg-[#155E3B] text-white' : 'text-[#475569]'
                }`}
              >
                {p} View
              </button>
            ))}
          </div>
        }
      />

      {/* Summary Banner */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
        <div className="rounded-xl bg-[#0B2F24] p-5 text-white">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#A7F3D0]">
            Total ({viewPeriod})
          </div>
          <div className="mt-1 font-display text-2xl font-bold cl-tabular">
            {((totals.totalKg * multiplier) / 1000).toFixed(2)} tCO₂e
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#DCE8E2]/80">
            {formatNumber(totals.totalKg * multiplier, 0)} kg CO₂e
          </div>
        </div>
        {[
          { label: 'Scope 1 (Direct Fuels)', kg: totals.scope1Kg * multiplier, badge: 'forest' as const },
          { label: 'Scope 2 (Grid Electricity)', kg: totals.scope2Kg * multiplier, badge: 'teal' as const },
          { label: 'Scope 3 (Purchases & Freight)', kg: totals.scope3Kg * multiplier, badge: 'gold' as const },
        ].map((item) => (
          <div key={item.label} className="cl-card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#475569]">{item.label}</span>
              <Badge variant={item.badge}>
                {totals.totalKg > 0 ? `${Math.round((item.kg / (totals.totalKg * multiplier)) * 100)}%` : '0%'}
              </Badge>
            </div>
            <div className="mt-2 font-display text-2xl font-bold text-[#0B2F24] cl-tabular">
              {(item.kg / 1000).toFixed(2)} tCO₂e
            </div>
            <div className="font-mono text-xs text-[#64748B]">{formatNumber(item.kg, 0)} kg CO₂e</div>
          </div>
        ))}
      </div>

      {/* Add Calculation Form + Scope Chart */}
      <div className="grid gap-6 lg:grid-cols-12 mb-6">
        <form onSubmit={handleAdd} className="cl-card p-5 lg:col-span-7 space-y-4">
          <div className="flex items-center gap-2 border-b border-[#E2E8E4] pb-3">
            <Calculator className="h-4 w-4 text-[#155E3B]" />
            <h2 className="text-base font-bold text-[#0B2F24]">Add Emission Calculation</h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="cl-label">Emission Source / Activity Factor</label>
              <select
                className="cl-input"
                value={factorId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setFactorId(nextId);
                  const nf = getFactorById(nextId);
                  if (nf) setInputUnit(nf.unit);
                  setValidationWarnings([]);
                }}
              >
                {EMISSION_FACTORS.map((f) => (
                  <option key={f.id} value={f.id}>
                    [{f.scope}] {f.name} — {f.factorKgCo2e} kg CO₂e/{f.unit}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="cl-label">Line Item Label</label>
              <input
                className="cl-input"
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                placeholder="e.g., Dec 2026 Shop-Floor Power"
              />
            </div>

            <div>
              <label className="cl-label">Reporting Month</label>
              <input
                type="month"
                className="cl-input"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            </div>

            <div className="flex gap-2">
              <div className="flex-1">
                <label className="cl-label">Activity Data *</label>
                <input
                  type="number"
                  step="any"
                  className="cl-input cl-tabular"
                  value={activityData}
                  onChange={(e) => setActivityData(e.target.value)}
                  required
                />
              </div>
              <div className="w-28">
                <label className="cl-label">Unit</label>
                <select
                  className="cl-input"
                  value={inputUnit}
                  onChange={(e) => setInputUnit(e.target.value)}
                >
                  {['kWh', 'MWh', 'L', 'kL', 'kg', 'tonnes', 'SCM', 'tkm', 'INR'].map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="cl-label">Associated Cost (₹, optional)</label>
              <input
                type="number"
                min="0"
                className="cl-input cl-tabular"
                value={costInr}
                onChange={(e) => setCostInr(e.target.value)}
              />
            </div>
          </div>

          {/* Live Formula Preview */}
          <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-[#155E3B]">
              <div className="font-mono font-semibold">
                {formatNumber(Number(activityData) || 0, 1)} {selectedFactor.unit} × {selectedFactor.factorKgCo2e} kg/{selectedFactor.unit}
              </div>
              <div className="mt-0.5 text-[11px] text-[#0B5A42]">
                Source: {selectedFactor.source} ({selectedFactor.year}) · {selectedFactor.region}
              </div>
            </div>
            <div className="text-right">
              <div className="font-display text-xl font-bold text-[#0B2F24] cl-tabular">
                {(previewKg / 1000).toFixed(2)} tCO₂e
              </div>
              <div className="font-mono text-[11px] text-[#475569]">
                {formatNumber(previewKg, 1)} kg CO₂e
              </div>
            </div>
          </div>

          {validationWarnings.length > 0 && (
            <div className="space-y-2">
              {validationWarnings.map((w, i) => (
                <div
                  key={`${w.code}-${i}`}
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    w.severity === 'error'
                      ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                      : 'border-[#EFE1BE] bg-[#FFF7E6] text-[#9A5B0B]'
                  }`}
                >
                  <strong>{w.code}:</strong> {w.message} <em>{w.suggested_fix}</em>
                </div>
              ))}
            </div>
          )}

          <button type="submit" className="cl-btn-primary">
            <Plus className="h-4 w-4" /> Validate &amp; Record Calculation
          </button>
        </form>

        <div className="cl-card p-5 lg:col-span-5 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-[#0B2F24]">Scope Comparison Chart</h2>
            <p className="text-xs text-[#475569] mb-4">
              {viewPeriod === 'annual' ? 'Annualized' : 'Monthly avg'} tonnes CO₂e
            </p>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ left: -12, right: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis dataKey="scope" tick={{ fontSize: 12, fill: '#1F2937' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} unit=" t" />
                  <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                  <Bar dataKey="tonnes" name="tCO₂e" radius={[6, 6, 0, 0]}>
                    {chartData.map((d) => (
                      <Cell key={d.scope} fill={COLORS[d.scope as ScopeType]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="mt-4 rounded-lg border border-[#EFE1BE] bg-[#FFF7E6] p-3 text-xs text-[#9A5B0B] flex gap-2">
            <Info className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Primary electricity factors use <strong>CEA v22.0 (FY 2025–26)</strong>. Scope 3 covers <strong>Cat 1 (Purchased Goods) &amp; Cat 4 (Road Freight) ONLY</strong> — not all 15 GHG Protocol categories.
            </span>
          </div>
        </div>
      </div>

      {/* Calculation History Table */}
      <div className="cl-card p-5 mb-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[#0B2F24]">
            Calculation History ({filtered.length} entries)
          </h2>
          <div className="flex gap-1.5">
            {(['All', 'Scope 1', 'Scope 2', 'Scope 3'] as const).map((sc) => (
              <button
                key={sc}
                onClick={() => setScopeFilter(sc)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  scopeFilter === sc ? 'bg-[#0B2F24] text-white' : 'bg-[#F1F5F9] text-[#475569]'
                }`}
              >
                {sc}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F2F5F1] text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
              <tr>
                <th className="px-3 py-2.5">Source / Description</th>
                <th className="px-3 py-2.5">Scope</th>
                <th className="px-3 py-2.5">Activity</th>
                <th className="px-3 py-2.5">Factor &amp; Source</th>
                <th className="px-3 py-2.5">Quality</th>
                <th className="px-3 py-2.5 text-right">Emissions</th>
                <th className="px-3 py-2.5 text-right">Spend</th>
                <th className="px-3 py-2.5 text-right">Del</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB]">
              {filtered.map((entry) => (
                <tr key={entry.id} className="hover:bg-[#F8FAF7]">
                  <td className="px-3 py-3">
                    <div className="font-semibold text-[#0B2F24]">{entry.sourceName}</div>
                    <div className="text-[11px] text-[#64748B]">{entry.month} · {entry.category}</div>
                  </td>
                  <td className="px-3 py-3"><ScopeBadge scope={entry.scope} /></td>
                  <td className="px-3 py-3 font-mono">
                    {formatNumber(entry.activityData, 0)} {entry.unit}
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-mono font-medium text-[#1F2937]">
                      {entry.factorKgCo2e} kg/{entry.unit}
                    </div>
                    <div className="text-[10px] text-[#64748B]">
                      {entry.factorSource} ({entry.factorYear})
                    </div>
                  </td>
                  <td className="px-3 py-3"><QualityTierBadge tier={entry.qualityTier} /></td>
                  <td className="px-3 py-3 text-right font-mono font-bold text-[#0B2F24]">
                    {(entry.co2eKg / 1000).toFixed(2)} t
                    <div className="text-[10px] font-normal text-[#64748B]">
                      {formatNumber(entry.co2eKg, 0)} kg
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-[#475569]">
                    {entry.costInr > 0 ? formatInr(entry.costInr, true) : '—'}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <button
                      onClick={() => {
                        deleteEmission(entry.id);
                        notify('info', 'Entry removed', `${entry.sourceName} deleted.`);
                      }}
                      className="rounded p-1 text-[#94A3B8] hover:bg-[#FEF2F2] hover:text-[#B91C1B]"
                      aria-label="Delete emission entry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reference Factor Registry */}
      <div className="cl-card p-5">
        <h2 className="text-base font-bold text-[#0B2F24] mb-1">
          Emission Factor Registry (Assumptions &amp; Sources)
        </h2>
        <p className="text-xs text-[#475569] mb-4">
          All calculations reference versioned public factors below so buyers and auditors can trace every number.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E2E8E4] text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
              <tr>
                <th className="py-2 pr-3">Factor Name</th>
                <th className="py-2 pr-3">Scope</th>
                <th className="py-2 pr-3">Value</th>
                <th className="py-2 pr-3">Source, Version &amp; Year</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">HSN</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {EMISSION_FACTORS.map((f) => (
                <tr key={f.id}>
                  <td className="py-2.5 pr-3 font-medium text-[#0B2F24]">{f.name}</td>
                  <td className="py-2.5 pr-3"><ScopeBadge scope={f.scope} /></td>
                  <td className="py-2.5 pr-3 font-mono">{f.factorKgCo2e} kg CO₂e/{f.unit}</td>
                  <td className="py-2.5 pr-3 text-[#475569]">{f.source} · <strong>{f.version}</strong> ({f.year})</td>
                  <td className="py-2.5 pr-3"><VerificationBadge status={f.verificationStatus} /></td>
                  <td className="py-2.5 font-mono text-[#64748B]">{f.hsnCodes?.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
