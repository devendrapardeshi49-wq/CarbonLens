import React, { useEffect, useMemo, useState } from 'react';
import { TrendingUp, AlertCircle, Calculator } from 'lucide-react';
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
import { apiCalculateRoi } from '../services/api';
import { Badge, PageHeader } from '../components/ui/Badges';
import {
  calculatePaybackMonths,
  calculateRoiPercent,
  formatInr,
} from '../utils/calculations';

export const RoiEnginePage: React.FC = () => {
  const { roiOptions, updateRoiOption, backendHealth } = useCarbonLens();

  // Backend-validated Single Project ROI Calculator state
  const [calcInv, setCalcInv] = useState('40000');
  const [calcElec, setCalcElec] = useState('18000');
  const [calcFuel, setCalcFuel] = useState('0');
  const [calcMaint, setCalcMaint] = useState('0');
  const [calcPeriod, setCalcPeriod] = useState<'annual' | 'monthly' | 'quarterly'>('annual');
  const [apiRoi, setApiRoi] = useState<Awaited<ReturnType<typeof apiCalculateRoi>> | null>(null);
  const [apiErr, setApiErr] = useState<string | null>(null);

  useEffect(() => {
    if (!backendHealth) return;
    const t = setTimeout(async () => {
      try {
        setApiErr(null);
        const res = await apiCalculateRoi({
          initial_investment_inr: Number(calcInv),
          electricity_savings_inr: Number(calcElec) || 0,
          fuel_savings_inr: Number(calcFuel) || 0,
          maintenance_cost_inr: Number(calcMaint) || 0,
          period: calcPeriod,
        });
        setApiRoi(res);
      } catch (err) {
        setApiErr(err instanceof Error ? err.message : 'ROI calculation failed');
      }
    }, 200);
    return () => clearTimeout(t);
  }, [backendHealth, calcInv, calcElec, calcFuel, calcMaint, calcPeriod]);

  const summary = useMemo(() => {
    const active = roiOptions.filter((o) => o.enabled);
    const totalInvestment = active.reduce((s, o) => s + o.initialInvestmentInr, 0);
    const totalSavings = active.reduce((s, o) => s + o.annualNetSavingsInr, 0);
    const totalReductionTonnes = active.reduce((s, o) => s + o.annualReductionKg, 0) / 1000;
    const blendedRoi = calculateRoiPercent(totalInvestment, totalSavings);
    const blendedPaybackMo = calculatePaybackMonths(totalInvestment, totalSavings);
    return { totalInvestment, totalSavings, totalReductionTonnes, blendedRoi, blendedPaybackMo };
  }, [roiOptions]);

  const chartData = roiOptions.map((o) => {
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
        subtitle="Modify initial investment and annual net savings assumptions inline to recalculate exact ROI (%) and Payback Period in real time."
        badge="Live Formulas"
      />

      {/* Explicit Formula Box */}
      <div className="mb-6 grid gap-3 sm:grid-cols-2 rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] p-4 text-xs text-[#9A5B0B]">
        <div>
          <strong className="text-[#0B2F24]">ROI (%) Formula:</strong>{' '}
          <code className="font-mono text-[#155E3B]">(Annual Net Savings ÷ Initial Investment) × 100</code>
        </div>
        <div>
          <strong className="text-[#0B2F24]">Payback Period:</strong>{' '}
          <code className="font-mono text-[#155E3B]">Initial Investment ÷ Annual Net Savings</code> (shows “No payback” if savings ≤ 0)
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
            {roiOptions.filter((o) => o.enabled).length} selected option(s)
          </div>
        </div>
        <div className="cl-card p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#475569]">Annual Net Savings</div>
          <div
            className={`mt-1 font-display text-2xl font-bold cl-tabular ${
              summary.totalSavings > 0 ? 'text-[#00A676]' : 'text-[#B91C1B]'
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
              ? 'No payback (≤ ₹0 savings)'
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

      {/* Backend-Validated Single-Project ROI Calculator */}
      <div className="cl-card p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-base font-bold text-[#0B2F24] flex items-center gap-2">
            <Calculator className="h-4 w-4 text-[#00A676]" /> Quick ROI Calculator (Live Backend API)
          </h2>
          <Badge variant={backendHealth ? 'teal' : 'amber'}>
            {backendHealth ? 'POST /api/roi/calculate' : 'Backend offline'}
          </Badge>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-xs mb-4">
          <div>
            <label className="cl-label">Initial Investment (₹)</label>
            <input type="number" className="cl-input text-xs cl-tabular" value={calcInv} onChange={(e) => setCalcInv(e.target.value)} />
          </div>
          <div>
            <label className="cl-label">Electricity Savings (₹)</label>
            <input type="number" className="cl-input text-xs cl-tabular" value={calcElec} onChange={(e) => setCalcElec(e.target.value)} />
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

      {/* Comparison Chart */}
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

      {/* Editable Comparison Table */}
      <div className="cl-card p-5">
        <h2 className="text-base font-bold text-[#0B2F24] mb-1">Interactive Assumption Matrix</h2>
        <p className="text-xs text-[#475569] mb-4">
          Toggle options or edit CapEx / annual savings (try entering <code className="font-mono">0</code> or <code className="font-mono">-50000</code> to verify edge-case handling).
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
              {roiOptions.map((opt) => {
                const roi = calculateRoiPercent(opt.initialInvestmentInr, opt.annualNetSavingsInr);
                const pbMonths = calculatePaybackMonths(opt.initialInvestmentInr, opt.annualNetSavingsInr);
                const negative = opt.annualNetSavingsInr <= 0;
                return (
                  <tr key={opt.id} className={opt.enabled ? 'bg-white' : 'bg-[#F8FAF7] opacity-65'}>
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={opt.enabled}
                        onChange={(e) => updateRoiOption(opt.id, { enabled: e.target.checked })}
                        className="h-4 w-4 rounded border-[#D1D5DB] text-[#155E3B] focus:ring-[#00A676]"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-[#0B2F24]">{opt.name}</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <Badge variant="slate">{opt.category}</Badge>
                        {opt.tariffSavingsInr && (
                          <Badge variant="amber">Tariff/Penalty ₹</Badge>
                        )}
                      </div>
                      {opt.co2ClaimNote && (
                        <div className="mt-1 max-w-[240px] text-[10px] text-[#9A5B0B]">
                          {opt.co2ClaimNote}
                        </div>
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
                          updateRoiOption(opt.id, { initialInvestmentInr: Number(e.target.value) })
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
                          updateRoiOption(opt.id, { annualNetSavingsInr: Number(e.target.value) })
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
    </div>
  );
};
