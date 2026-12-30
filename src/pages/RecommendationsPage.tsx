import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Award,
  Check,
  Flame,
  Info,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { useCarbonLens } from '../context/CarbonLensContext';
import { Badge, PageHeader } from '../components/ui/Badges';
import {
  DynamicRecommendationDto,
  RecommendationsBundleDto,
  apiCreateAction,
  apiGenerateRecommendations,
  apiListActions,
} from '../services/api';
import { formatCo2e, formatInr } from '../utils/calculations';

export const RecommendationsPage: React.FC = () => {
  const { business, user, isDemoAccount, recommendations, tasks, addTask, notify } = useCarbonLens();
  const navigate = useNavigate();

  const [bundle, setBundle] = useState<RecommendationsBundleDto | null>(null);
  const [trackedRecIds, setTrackedRecIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [selectedRec, setSelectedRec] = useState<DynamicRecommendationDto | null>(null);

  const ownBizId = business.businessId || user?.business_id || '';
  const canCallApi = Boolean(user && !isDemoAccount && ownBizId);

  const loadRecommendations = async () => {
    if (!canCallApi) return;
    setLoading(true);
    setLoadError(null);
    try {
      const bizData = {
        business_id: ownBizId,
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
      };

      // Guard missing tariff/PF when electricity > 0 so user sees an exact friendly prompt instead of HTTP 422
      if (bizData.electricity_kwh > 0 && (!bizData.electricity_tariff_inr || bizData.electricity_tariff_inr <= 0)) {
        setLoadError('Electricity tariff (₹/kWh) is missing. Update Energy Profile to compute financial savings and recommendations.');
        setBundle(null);
        return;
      }
      if (bizData.electricity_kwh > 0 && (bizData.power_factor < 0 || bizData.power_factor > 1)) {
        setLoadError('Power Factor must be between 0 and 1.0. Update Energy Profile to generate recommendations.');
        setBundle(null);
        return;
      }

      const [res, actRes] = await Promise.all([
        apiGenerateRecommendations(ownBizId, bizData),
        apiListActions(ownBizId),
      ]);
      setBundle(res);
      setTrackedRecIds(new Set(actRes.actions.map((a) => a.recommendation_id || '').filter(Boolean)));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate recommendations.';
      setLoadError(msg);
      notify('error', 'Failed to generate recommendations', msg);
    } finally {
      setLoading(false);
    }
  };

  const buildDemoBundle = (): RecommendationsBundleDto => {
    const mapped: DynamicRecommendationDto[] = recommendations.map((r) => {
      const maint = Math.round(r.estimatedInvestmentInr * 0.02);
      const net = r.expectedAnnualSavingsInr;
      const paybackYrs = net > 0 ? Math.round((r.estimatedInvestmentInr / net) * 100) / 100 : null;
      return {
        id: r.id,
        title: r.title,
        category: r.category,
        problem_identified: `${r.category} optimization opportunity based on live plant baseline.`,
        why_recommended: r.whySuggested,
        current_baseline: `${business.monthlyElectricityKwh.toLocaleString('en-IN')} kWh/mo · ${business.monthlyDieselLitres} L diesel · ${business.monthlyLpgKg} kg LPG`,
        estimated_reduction_kg_per_year: r.expectedReductionKgPerYear,
        estimated_annual_savings_inr: net,
        estimated_gross_savings_inr: net + maint,
        annual_electricity_savings_inr: r.category === 'Fuel' ? 0 : net,
        annual_fuel_savings_inr: r.category === 'Fuel' ? net : 0,
        annual_maintenance_cost_inr: maint,
        tariff_penalty_savings_inr: r.tariffOrPenaltySavingsInr ?? 0,
        initial_investment_inr: r.estimatedInvestmentInr,
        roi_percent: r.roiPercent,
        payback_years: paybackYrs,
        payback_months: r.paybackMonths,
        five_year_cumulative_savings_inr: Math.round(net * 5 - r.estimatedInvestmentInr),
        implementation_difficulty: r.implementationDifficulty,
        confidence_level: 'Medium (DEMO)',
        assumptions_and_methodology: r.confidenceNote,
        emission_factor_reference: r.sourceBenchmark,
        engine_type: 'rule_based_demo',
        priority_label: r.priority,
        ranking_reasons: [r.roiPercent >= 100 ? 'Strong financial ROI' : 'High CO₂e impact', r.implementationDifficulty === 'Low' ? 'Low-effort retrofit' : 'Strategic upgrade'],
        is_estimate: true,
        is_achieved: false,
      };
    });
    const byRoi = [...mapped].sort((a, b) => (b.roi_percent ?? -999) - (a.roi_percent ?? -999)).slice(0, 3);
    const byCo2 = [...mapped].sort((a, b) => b.estimated_reduction_kg_per_year - a.estimated_reduction_kg_per_year).slice(0, 3);
    const byPay = [...mapped].filter((x) => x.payback_months !== null).sort((a, b) => (a.payback_months ?? 999) - (b.payback_months ?? 999)).slice(0, 3);
    return {
      business_id: business.businessId || 'DEMO-SGEW-001',
      generated_at: new Date().toISOString(),
      engine_type: 'rule_based_demo',
      engine_note: 'DEMO DATA — Rule-based engineering estimates computed from Shree Ganesh Engineering Works baseline.',
      baseline_summary: {
        monthly_electricity_kwh: business.monthlyElectricityKwh,
        annual_electricity_kwh: business.monthlyElectricityKwh * 12,
        effective_tariff_inr_per_kwh: business.electricityTariffInr,
        annual_electricity_bill_inr: Math.round(business.monthlyElectricityKwh * 12 * business.electricityTariffInr),
        power_factor: business.powerFactor,
        monthly_diesel_litres: business.monthlyDieselLitres,
        monthly_petrol_litres: business.monthlyPetrolLitres ?? 0,
        monthly_lpg_kg: business.monthlyLpgKg,
        monthly_production: business.productionOutputMonthly,
        production_unit: business.productionUnit,
        energy_intensity_kwh_per_unit: business.productionOutputMonthly > 0 ? Math.round((business.monthlyElectricityKwh / business.productionOutputMonthly) * 100) / 100 : null,
      },
      missing_data_needed: [],
      count: mapped.length,
      recommendations: mapped,
      rankings: {
        best_financial_return: byRoi.map((x) => ({ id: x.id, title: x.title, metric: `${x.roi_percent}% ROI`, reason: 'Highest annual return on investment.' })),
        highest_carbon_reduction: byCo2.map((x) => ({ id: x.id, title: x.title, metric: `${(x.estimated_reduction_kg_per_year / 1000).toFixed(1)} t/yr`, reason: 'Largest annual CO₂e abatement.' })),
        fastest_payback: byPay.map((x) => ({ id: x.id, title: x.title, metric: `${x.payback_months} mo`, reason: 'Fastest capital recovery period.' })),
      },
    };
  };

  useEffect(() => {
    if (isDemoAccount) {
      setBundle(buildDemoBundle());
      setTrackedRecIds(new Set(tasks.map((t) => t.recommendationId || '').filter(Boolean)));
      return;
    }
    if (canCallApi) loadRecommendations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isDemoAccount,
    canCallApi,
    recommendations,
    tasks,
    business.businessId,
    business.monthlyElectricityKwh,
    business.electricityTariffInr,
    business.powerFactor,
    business.monthlyDieselLitres,
    business.monthlyPetrolLitres,
    business.monthlyLpgKg,
    business.productionOutputMonthly,
    business.roofAreaSqFt,
  ]);

  const recs = bundle?.recommendations ?? [];
  const categories = ['All', ...Array.from(new Set(recs.map((r) => r.category)))];
  const filtered = categoryFilter === 'All' ? recs : recs.filter((r) => r.category === categoryFilter);

  const handleAddToTracker = async (rec: DynamicRecommendationDto) => {
    if (isDemoAccount) {
      if (trackedRecIds.has(rec.id)) {
        notify('info', 'Already in Action Tracker', `"${rec.title}" is already tracked.`);
        return;
      }
      addTask({
        id: `task-demo-${Date.now()}`,
        recommendationId: rec.id,
        title: rec.title,
        owner: 'Unassigned (Demo)',
        targetDate: '2027-06-30',
        status: 'Not Started',
        estimatedSavingsInr: rec.estimated_annual_savings_inr,
        actualSavingsInr: 0,
        estimatedReductionKg: rec.estimated_reduction_kg_per_year,
        actualReductionKg: 0,
        progressPercent: 0,
        notes: 'DEMO DATA — Added from Recommendations.',
      });
      setTrackedRecIds((prev) => new Set(prev).add(rec.id));
      notify('success', 'Added to Demo Action Tracker', 'You can track & update its status anytime.');
      return;
    }
    if (!canCallApi) {
      notify('warning', 'Sign in required', 'Sign in to an active business account to save actions.');
      return;
    }
    if (trackedRecIds.has(rec.id)) {
      notify('info', 'Already in Action Tracker', `"${rec.title}" is already tracked for ${ownBizId}.`);
      return;
    }
    try {
      await apiCreateAction({
        business_id: ownBizId,
        recommendation_id: rec.id,
        title: rec.title,
        responsible_person: 'Unassigned (Assign Lead)',
        implementation_date: '2027-06-30',
        investment_amount_inr: rec.initial_investment_inr,
        status: 'Recommended',
        estimated_annual_savings_inr: rec.estimated_annual_savings_inr,
        estimated_co2e_reduction_kg: rec.estimated_reduction_kg_per_year,
        notes: rec.assumptions_and_methodology,
      });
      setTrackedRecIds((prev) => new Set(prev).add(rec.id));
      notify('success', 'Added to Action Tracker', 'Saved to backend. Savings remain ESTIMATES until actuals are entered.');
    } catch (err) {
      notify('error', 'Failed to add action', err instanceof Error ? err.message : 'Check backend.');
    }
  };

  return (
    <div>
      <PageHeader
        title="AI Reduction Recommendations & Ranking"
        subtitle="Dynamic rule-based engineering recommendations powered by each MSME's actual electricity, fuel, tariff, and production data."
        badge="Rule-Based Engine"
        actions={
          <>
            <button onClick={loadRecommendations} className="cl-btn-secondary text-xs" disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button onClick={() => navigate('/carbontwin')} className="cl-btn-primary text-xs">
              Open CarbonTwin →
            </button>
          </>
        }
      />

      {loading && !bundle && (
        <div className="cl-card p-8 text-center text-xs text-[#475569]">
          <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin text-[#00A676]" />
          Analyzing your electricity, fuel, tariff &amp; production data...
        </div>
      )}

      {loadError && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
          <span><strong>Recommendations unavailable:</strong> {loadError}</span>
          <div className="flex gap-2">
            <button onClick={() => navigate('/register-business')} className="cl-btn-secondary py-1 px-2.5 text-[11px]">
              Update Energy Profile
            </button>
            <button onClick={loadRecommendations} className="cl-btn-secondary py-1 px-2.5 text-[11px]">
              Retry
            </button>
          </div>
        </div>
      )}

      {bundle && (
        <>
          <div className="mb-6 flex items-start gap-2.5 rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] px-4 py-3 text-xs text-[#9A5B0B]">
            <Info className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <strong>Transparency:</strong> {bundle.engine_note} Baseline:{' '}
              <strong>{bundle.baseline_summary.monthly_electricity_kwh.toLocaleString('en-IN')} kWh/mo</strong> @{' '}
              <strong>₹{bundle.baseline_summary.effective_tariff_inr_per_kwh}/kWh</strong>
              {bundle.baseline_summary.energy_intensity_kwh_per_unit !== null && (
                <> · Intensity: <strong>{bundle.baseline_summary.energy_intensity_kwh_per_unit} kWh/{bundle.baseline_summary.production_unit}</strong></>
              )}
            </div>
          </div>

          {bundle.missing_data_needed.length > 0 && (
            <div className="mb-6 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
              <strong>Missing data needed for additional recommendations:</strong>
              <ul className="mt-1 list-disc pl-5 space-y-0.5">
                {bundle.missing_data_needed.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <button onClick={() => navigate('/documents')} className="cl-btn-primary py-1.5 text-[11px]">
                  Upload Bills (Document Intelligence)
                </button>
                <button onClick={() => navigate('/register-business')} className="cl-btn-secondary py-1.5 text-[11px]">
                  Enter Energy Data Manually
                </button>
              </div>
            </div>
          )}

          {recs.length === 0 ? (
            <div className="cl-card p-8 text-center">
              <Sparkles className="mx-auto mb-2 h-6 w-6 text-[#D4AF37]" />
              <h3 className="text-sm font-bold text-[#0B2F24]">No Recommendations Generated Yet</h3>
              <p className="mt-1 text-xs text-[#475569] max-w-md mx-auto">
                CarbonLens only recommends actions backed by your actual electricity, fuel, and production data. Add your monthly records above to unlock ranked ROI opportunities.
              </p>
            </div>
          ) : (
            <>

          {/* Smart Ranking 3 Leaderboards */}
          <div className="grid gap-4 lg:grid-cols-3 mb-6">
            <div className="cl-card p-5 border-t-4 border-t-[#D4AF37]">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#A6861E] mb-3">
                <Award className="h-4 w-4" /> Best Financial Return
              </div>
              <div className="space-y-2.5 text-xs">
                {bundle.rankings.best_financial_return.map((item, i) => (
                  <div key={item.id} className="rounded-lg bg-[#F8FAF7] p-2.5 border border-[#E2E8E4]">
                    <div className="flex items-center justify-between gap-2 font-semibold text-[#0B2F24]">
                      <span className="truncate">{i + 1}. {item.title}</span>
                      <Badge variant="gold">{item.metric}</Badge>
                    </div>
                    <div className="mt-1 text-[11px] text-[#64748B]">{item.reason}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="cl-card p-5 border-t-4 border-t-[#00A676]">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#155E3B] mb-3">
                <Flame className="h-4 w-4" /> Highest Carbon Reduction
              </div>
              <div className="space-y-2.5 text-xs">
                {bundle.rankings.highest_carbon_reduction.map((item, i) => (
                  <div key={item.id} className="rounded-lg bg-[#F8FAF7] p-2.5 border border-[#E2E8E4]">
                    <div className="flex items-center justify-between gap-2 font-semibold text-[#0B2F24]">
                      <span className="truncate">{i + 1}. {item.title}</span>
                      <Badge variant="teal">{item.metric}</Badge>
                    </div>
                    <div className="mt-1 text-[11px] text-[#64748B]">{item.reason}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="cl-card p-5 border-t-4 border-t-[#0B2F24]">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B2F24] mb-3">
                <TrendingUp className="h-4 w-4" /> Fastest Payback
              </div>
              <div className="space-y-2.5 text-xs">
                {bundle.rankings.fastest_payback.map((item, i) => (
                  <div key={item.id} className="rounded-lg bg-[#F8FAF7] p-2.5 border border-[#E2E8E4]">
                    <div className="flex items-center justify-between gap-2 font-semibold text-[#0B2F24]">
                      <span className="truncate">{i + 1}. {item.title}</span>
                      <Badge variant="forest">{item.metric}</Badge>
                    </div>
                    <div className="mt-1 text-[11px] text-[#64748B]">{item.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="cl-card p-3.5 mb-5 flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  categoryFilter === cat ? 'bg-[#155E3B] text-white' : 'bg-[#F1F5F9] text-[#475569] hover:text-[#0B2F24]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {filtered.map((rec) => {
              const added = trackedRecIds.has(rec.id);
              return (
                <div key={rec.id} className="cl-card p-5 flex flex-col justify-between gap-4 hover:shadow-card-hover">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="teal">{rec.category}</Badge>
                        <Badge variant={rec.priority_label === 'Critical' ? 'red' : rec.priority_label === 'High' ? 'amber' : 'gold'}>
                          {rec.priority_label}
                        </Badge>
                        <Badge variant="slate">Conf: {rec.confidence_level}</Badge>
                      </div>
                      <Badge variant="slate">{rec.implementation_difficulty} Effort</Badge>
                    </div>

                    <h3 className="mt-3 text-base font-bold text-[#0B2F24] flex items-start gap-2">
                      <Sparkles className="h-4 w-4 text-[#00A676] shrink-0 mt-1" />
                      <span>{rec.title}</span>
                    </h3>

                    <p className="mt-2 text-xs text-[#475569]">
                      <strong className="text-[#1F2937]">Problem:</strong> {rec.problem_identified}
                    </p>

                    {rec.tariff_penalty_savings_inr > 0 && (
                      <div className="mt-2.5 rounded-lg border border-[#EFE1BE] bg-[#FFF7E6] px-3 py-2 text-[11px] text-[#9A5B0B]">
                        <strong>Tariff Penalty Savings:</strong> {formatInr(rec.tariff_penalty_savings_inr)}/yr (separated from kWh — negligible CO₂ cut).
                      </div>
                    )}

                    <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border border-[#E2E8E4] bg-[#F8FAF7] p-3 text-xs">
                      <div>
                        <div className="text-[10px] uppercase text-[#64748B]">Investment</div>
                        <div className="font-mono font-bold text-[#0B2F24]">{formatInr(rec.initial_investment_inr, true)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-[#64748B]">Net Savings/yr</div>
                        <div className="font-mono font-bold text-[#00A676]">{formatInr(rec.estimated_annual_savings_inr, true)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-[#64748B]">CO₂e Cut/yr</div>
                        <div className="font-mono font-bold text-[#155E3B]">{formatCo2e(rec.estimated_reduction_kg_per_year)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-[#64748B]">Payback</div>
                        <div className="font-mono font-bold text-[#0B2F24]">
                          {rec.payback_months === null ? 'N/A' : `${rec.payback_months} mo`}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8E4] pt-3">
                    <button
                      onClick={() => setSelectedRec(rec)}
                      className="text-xs font-semibold text-[#155E3B] hover:underline"
                    >
                      View full detail &amp; methodology →
                    </button>
                    <button
                      onClick={() => handleAddToTracker(rec)}
                      className={added ? 'cl-btn-secondary py-1.5 text-xs' : 'cl-btn-primary py-1.5 text-xs'}
                    >
                      {added ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#00A676]" /> Tracked
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" /> Add to Tracker
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
            </>
          )}
        </>
      )}

      {/* Detail Drawer */}
      {selectedRec && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#0B2F24]/40 backdrop-blur-[1px]">
          <div className="flex h-full w-full max-w-lg flex-col bg-white shadow-elevated border-l border-[#D1D5DB] cl-fade-in">
            <div className="flex items-start justify-between bg-[#0B2F24] px-5 py-4 text-white">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#A7F3D0]">
                  Recommendation Detail · ESTIMATE
                </div>
                <h2 className="mt-1 text-base font-bold leading-snug">{selectedRec.title}</h2>
              </div>
              <button onClick={() => setSelectedRec(null)} className="rounded p-1 hover:bg-white/10">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="rounded-lg bg-[#F8FAF7] border border-[#E2E8E4] p-3.5 space-y-2">
                <div><strong className="text-[#0B2F24]">Problem Identified:</strong> {selectedRec.problem_identified}</div>
                <div><strong className="text-[#0B2F24]">Why Recommended:</strong> {selectedRec.why_recommended}</div>
                <div><strong className="text-[#0B2F24]">Current Baseline:</strong> {selectedRec.current_baseline}</div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-[#E2E8E4] p-3">
                  <div className="text-[#64748B]">Initial Investment</div>
                  <div className="font-mono text-base font-bold text-[#0B2F24]">{formatInr(selectedRec.initial_investment_inr)}</div>
                </div>
                <div className="rounded-lg border border-[#E2E8E4] p-3">
                  <div className="text-[#64748B]">Annual Net Savings</div>
                  <div className="font-mono text-base font-bold text-[#00A676]">{formatInr(selectedRec.estimated_annual_savings_inr)}</div>
                </div>
                <div className="rounded-lg border border-[#E2E8E4] p-3">
                  <div className="text-[#64748B]">ROI (%)</div>
                  <div className="font-mono text-base font-bold text-[#0B2F24]">{selectedRec.roi_percent ?? 'N/A'}%</div>
                </div>
                <div className="rounded-lg border border-[#E2E8E4] p-3">
                  <div className="text-[#64748B]">5-Year Cumulative</div>
                  <div className="font-mono text-base font-bold text-[#155E3B]">{formatInr(selectedRec.five_year_cumulative_savings_inr)}</div>
                </div>
              </div>

              <div className="rounded-lg border border-[#E2E8E4] p-3.5 space-y-1.5">
                <div className="font-bold text-[#0B2F24]">Financial Breakdown</div>
                <div className="flex justify-between"><span>Electricity savings:</span><span className="font-mono">{formatInr(selectedRec.annual_electricity_savings_inr)}/yr</span></div>
                <div className="flex justify-between"><span>Fuel savings:</span><span className="font-mono">{formatInr(selectedRec.annual_fuel_savings_inr)}/yr</span></div>
                {selectedRec.tariff_penalty_savings_inr > 0 && (
                  <div className="flex justify-between text-[#9A5B0B]"><span>Tariff/penalty savings:</span><span className="font-mono">{formatInr(selectedRec.tariff_penalty_savings_inr)}/yr</span></div>
                )}
                <div className="flex justify-between text-[#B91C1B]"><span>Annual O&amp;M / operating cost:</span><span className="font-mono">-{formatInr(selectedRec.annual_maintenance_cost_inr)}/yr</span></div>
              </div>

              <div className="rounded-lg border border-[#EFE1BE] bg-[#FFF7E6] p-3.5 space-y-1.5 text-[#9A5B0B]">
                <div className="font-bold">Assumptions &amp; Methodology</div>
                <p>{selectedRec.assumptions_and_methodology}</p>
                <div className="pt-1 font-mono text-[10px]">Factor ref: {selectedRec.emission_factor_reference}</div>
              </div>

              {selectedRec.ranking_reasons.length > 0 && (
                <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-3.5 text-[#155E3B]">
                  <div className="font-bold mb-1">Why Ranked High</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {selectedRec.ranking_reasons.map((rr) => <li key={rr}>{rr}</li>)}
                  </ul>
                </div>
              )}
            </div>
            <div className="border-t border-[#E2E8E4] p-4 flex justify-between gap-2">
              <button onClick={() => setSelectedRec(null)} className="cl-btn-secondary text-xs">Close</button>
              <button onClick={() => { handleAddToTracker(selectedRec); setSelectedRec(null); }} className="cl-btn-primary text-xs">
                <Plus className="h-3.5 w-3.5" /> Add to Action Tracker
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
