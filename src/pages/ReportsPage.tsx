import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Printer, ShieldCheck } from 'lucide-react';
import { useCarbonLens } from '../context/CarbonLensContext';
import {
  CarbonTwinSimResult,
  DynamicRecommendationDto,
  apiGenerateRecommendations,
  apiListCarbonTwinScenarios,
} from '../services/api';
import { Badge, PageHeader, QualityTierBadge, ScopeBadge, VerificationBadge } from '../components/ui/Badges';
import { downloadCsv, downloadJson, formatInr, formatNumber } from '../utils/calculations';
import { Logo } from '../components/Logo';

export const ReportsPage: React.FC = () => {
  const { business, user, isDemoAccount, totals, emissions, trustScore, recommendations, backendHealth, notify } = useCarbonLens();
  const businessId = business.businessId || user?.business_id || '';
  const canCallApi = Boolean(backendHealth && user && !isDemoAccount && businessId);

  const [liveRecs, setLiveRecs] = useState<DynamicRecommendationDto[] | null>(null);
  const [savedScenarios, setSavedScenarios] = useState<
    { id: string; saved_at: string; result: CarbonTwinSimResult }[]
  >([]);

  useEffect(() => {
    setLiveRecs(null);
    setSavedScenarios([]);
    if (!canCallApi) return;
    let active = true;
    const bizData = {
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
    };
    Promise.all([
      apiGenerateRecommendations(businessId, bizData).catch(() => null),
      apiListCarbonTwinScenarios(businessId).catch(() => null),
    ]).then(([recRes, scnRes]) => {
      if (!active) return;
      if (recRes) setLiveRecs(recRes.recommendations);
      if (scnRes) setSavedScenarios(scnRes.scenarios);
    });
    return () => {
      active = false;
    };
  }, [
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

  const reportingPeriod = business.reportingPeriod || 'FY 2026–27';
  const energyIntensity =
    business.productionOutputMonthly > 0
      ? (business.monthlyElectricityKwh / business.productionOutputMonthly).toFixed(2)
      : null;

  const displayRecs = liveRecs
    ? liveRecs.slice(0, 6).map((r) => ({
        id: r.id,
        title: r.title,
        reductionTonnes: r.estimated_reduction_kg_per_year / 1000,
        investment: r.initial_investment_inr,
        savings: r.estimated_annual_savings_inr,
        roi: r.roi_percent,
        paybackMo: r.payback_months,
        isEstimate: true,
      }))
    : recommendations.slice(0, 4).map((r) => ({
        id: r.id,
        title: r.title,
        reductionTonnes: r.expectedReductionKgPerYear / 1000,
        investment: r.estimatedInvestmentInr,
        savings: r.expectedAnnualSavingsInr,
        roi: r.roiPercent,
        paybackMo: r.paybackMonths,
        isEstimate: true,
      }));

  const exportCsv = () => {
    const headers = [
      'Date',
      'Scope',
      'Category',
      'Source',
      'Activity',
      'Unit',
      'Factor (kg CO2e/unit)',
      'Factor Source',
      'Factor Year',
      'Emissions (kg CO2e)',
      'Emissions (tCO2e)',
      'Verification',
      'Quality Tier',
      'Cost (INR)',
    ];
    const rows = emissions.map((e) => [
      e.date,
      e.scope,
      e.category,
      e.sourceName,
      e.activityData,
      e.unit,
      e.factorKgCo2e,
      e.factorSource,
      e.factorYear,
      e.co2eKg.toFixed(2),
      (e.co2eKg / 1000).toFixed(4),
      e.verificationStatus,
      e.qualityTier,
      e.costInr,
    ]);
    downloadCsv(`CarbonLens_Report_${business.businessName.replace(/\s+/g, '_')}.csv`, headers, rows);
    notify('success', 'CSV / Excel exported', 'UTF-8 BOM included for crisp ₹ and CO₂e display in Excel.');
  };

  const exportJson = () => {
    downloadJson(`CarbonLens_Disclosure_${new Date().toISOString().slice(0, 10)}.json`, {
      generatedBy: 'CarbonLens (Illustrative Demo)',
      generatedAt: new Date().toISOString(),
      reportingPeriod,
      disclaimer:
        'Illustrative estimates. Carbon Trust Score measures data quality, not third-party assurance.',
      business: {
        businessId,
        name: business.businessName,
        gstin: business.gstin,
        udyamNumber: business.udyamNumber,
        industry: business.industryType,
        employees: business.employees,
        location: `${business.city}, ${business.state}`,
        monthlyElectricityKwh: business.monthlyElectricityKwh,
        effectiveTariffInr: business.electricityTariffInr,
        productionOutputMonthly: business.productionOutputMonthly,
        productionUnit: business.productionUnit,
      },
      summary: {
        scope1Tonnes: Number((totals.scope1Kg / 1000).toFixed(3)),
        scope2Tonnes: Number((totals.scope2Kg / 1000).toFixed(3)),
        scope3Tonnes: Number((totals.scope3Kg / 1000).toFixed(3)),
        totalTonnes: Number(totals.totalTonnes.toFixed(3)),
        intensityPerCrRevenue: Number(totals.intensityPerCr.toFixed(2)),
        electricityIntensityPerUnit: energyIntensity ? Number(energyIntensity) : null,
      },
      carbonTrustScore: {
        overall: trustScore.overall,
        formula: trustScore.formula,
        grade: trustScore.grade,
        uncertaintyBandPercent: trustScore.uncertaintyBandPercent,
        breakdown: trustScore.categories.map((c) => ({
          label: c.label,
          rawScore: c.rawScore,
          weightPercent: c.weightPercent,
          weightedContribution: c.score,
        })),
      },
      emissions,
      recommendations: displayRecs,
      savedScenarios: savedScenarios.map((s) => s.result),
      limitations: [
        'Scope 3 covers Category 1 (partial) and Category 4 (road freight tkm) only — not all 15 GHG Protocol categories.',
        'Factors marked UNVERIFIED are secondary proxies pending supplier EPDs or mill-specific data.',
        'Carbon Trust Score evaluates data completeness and reliability, not regulatory compliance or third-party verification.',
      ],
    });
    notify('success', 'JSON disclosure exported', 'Ready for enterprise ESG portal ingestion.');
  };

  return (
    <div>
      <div className="no-print">
        <PageHeader
          title="One-Click Carbon Reports"
          subtitle="Structured GHG Protocol & BRSR Core-aligned supplier disclosure report. Export as printable PDF, Excel-compatible CSV, or machine-readable JSON."
          badge="BRSR-Ready Layout"
          actions={
            <>
              <button onClick={exportCsv} className="cl-btn-secondary text-xs">
                <FileSpreadsheet className="h-4 w-4 text-[#155E3B]" /> Export CSV / Excel
              </button>
              <button onClick={exportJson} className="cl-btn-secondary text-xs">
                <Download className="h-4 w-4" /> Export JSON
              </button>
              <button onClick={() => window.print()} className="cl-btn-primary text-xs">
                <Printer className="h-4 w-4" /> Print / Save PDF
              </button>
            </>
          }
        />
      </div>

      {/* Printable Report Sheet */}
      <div className="cl-card p-6 sm:p-10 print-full bg-white space-y-8">
        {/* Report Header */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b-2 border-[#0B2F24] pb-6">
          <div>
            <Logo variant="dark" showTagline size="md" />
            <h2 className="mt-4 font-display text-2xl font-bold text-[#0B2F24]">
              MSME Carbon Footprint Disclosure Report
            </h2>
            <p className="mt-1 text-xs text-[#475569]">
              Reporting Period: <strong>{reportingPeriod}</strong> (Illustrative Demo Inputs) · Prepared on{' '}
              {new Date().toLocaleDateString('en-IN')}
            </p>
          </div>
          <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-right shrink-0">
            <div className="flex items-center justify-end gap-1 text-[10px] font-bold uppercase text-[#155E3B]">
              <ShieldCheck className="h-3.5 w-3.5" /> Carbon Trust Score
            </div>
            <div className="font-display text-3xl font-extrabold text-[#0B2F24] cl-tabular">
              {trustScore.overall}/100
            </div>
            <div className="text-[10px] text-[#0B5A42]">
              {trustScore.grade} (±{trustScore.uncertaintyBandPercent}%)
            </div>
          </div>
        </div>

        {/* 1. Business Profile */}
        <section>
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#00A676] mb-3">
            1. Supplier Business Profile
          </h3>
          <div className="grid gap-3 sm:grid-cols-3 text-xs rounded-xl border border-[#E2E8E4] bg-[#F8FAF7] p-4">
            <div><span className="text-[#64748B]">Entity:</span> <strong className="text-[#0B2F24] block">{business.businessName}</strong></div>
            <div><span className="text-[#64748B]">Sector / Category:</span> <strong className="text-[#0B2F24] block">{business.industryType} ({business.msmeCategory})</strong></div>
            <div><span className="text-[#64748B]">Location:</span> <strong className="text-[#0B2F24] block">{business.city}, {business.state}</strong></div>
            <div><span className="text-[#64748B]">GSTIN / Udyam:</span> <strong className="font-mono text-[#0B2F24] block">{business.gstin} · {business.udyamNumber}</strong></div>
            <div><span className="text-[#64748B]">Employees / Production:</span> <strong className="text-[#0B2F24] block">{business.employees} staff · {formatNumber(business.productionOutputMonthly, 0)} {business.productionUnit}/mo</strong></div>
            <div><span className="text-[#64748B]">Electricity / Tariff:</span> <strong className="text-[#0B2F24] block">{formatNumber(business.monthlyElectricityKwh, 0)} kWh/mo @ ₹{business.electricityTariffInr}/kWh</strong></div>
          </div>
        </section>

        {/* 2. Footprint Summary */}
        <section>
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#00A676] mb-3">
            2. Scope-wise Carbon Footprint Summary
          </h3>
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="rounded-xl bg-[#0B2F24] p-4 text-white">
              <div className="text-[11px] text-[#A7F3D0]">Total Emissions</div>
              <div className="mt-1 font-display text-2xl font-bold cl-tabular">
                {totals.totalTonnes.toFixed(2)} tCO₂e
              </div>
              <div className="text-[10px] text-[#DCE8E2]/80">
                {totals.intensityPerCr.toFixed(2)} t / ₹ Cr{energyIntensity ? ` · ${energyIntensity} kWh/${business.productionUnit}` : ''}
              </div>
            </div>
            <div className="rounded-xl border border-[#E2E8E4] p-4">
              <div className="text-[11px] text-[#475569]">Scope 1 (Direct Fuels)</div>
              <div className="mt-1 font-display text-xl font-bold text-[#0B2F24] cl-tabular">
                {(totals.scope1Kg / 1000).toFixed(2)} tCO₂e
              </div>
            </div>
            <div className="rounded-xl border border-[#E2E8E4] p-4">
              <div className="text-[11px] text-[#475569]">Scope 2 (Grid Electricity)</div>
              <div className="mt-1 font-display text-xl font-bold text-[#0B2F24] cl-tabular">
                {(totals.scope2Kg / 1000).toFixed(2)} tCO₂e
              </div>
            </div>
            <div className="rounded-xl border border-[#E2E8E4] p-4">
              <div className="text-[11px] text-[#475569]">Scope 3 (Value Chain — Partial)</div>
              <div className="mt-1 font-display text-xl font-bold text-[#0B2F24] cl-tabular">
                {(totals.scope3Kg / 1000).toFixed(2)} tCO₂e
              </div>
            </div>
          </div>
        </section>

        {/* 3. Carbon Trust Score Breakdown */}
        <section>
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#00A676] mb-3">
            3. Carbon Trust Score (CTS) Breakdown
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            {trustScore.categories.map((cat) => (
              <div key={cat.id} className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#0B2F24]">{cat.label}</span>
                  <span className="font-mono text-[10px] text-[#475569]">{cat.weightPercent}% wt</span>
                </div>
                <div className="mt-1 font-display text-xl font-bold text-[#155E3B] cl-tabular">
                  {cat.rawScore.toFixed(0)}/100
                </div>
                <div className="text-[10px] text-[#64748B]">
                  Weighted: {cat.score.toFixed(1)} / {cat.maxScore} · {cat.status}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2 font-mono text-[10px] text-[#64748B]">{trustScore.formula}</p>
        </section>

        {/* 4. Line-Item Methodology */}
        <section>
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#00A676] mb-3">
            4. Calculation Methodology &amp; Emission Factor Sources
          </h3>
          <p className="text-xs text-[#475569] mb-3">
            Formula applied: <code className="font-mono font-semibold text-[#155E3B]">CO₂e = Activity Data × Emission Factor</code>.
            Aligned with GHG Protocol Corporate &amp; Scope 3 guidance and SEBI BRSR Core value-chain metrics.
          </p>
          <div className="overflow-x-auto rounded-lg border border-[#E2E8E4]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F2F5F1] text-[10px] font-semibold uppercase text-[#475569]">
                <tr>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2">Scope</th>
                  <th className="px-3 py-2">Activity</th>
                  <th className="px-3 py-2">Factor Source &amp; Version</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">tCO₂e</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {emissions.map((e) => (
                  <tr key={e.id}>
                    <td className="px-3 py-2.5 font-medium text-[#0B2F24]">{e.sourceName}</td>
                    <td className="px-3 py-2.5"><ScopeBadge scope={e.scope} /></td>
                    <td className="px-3 py-2.5 font-mono">
                      {formatNumber(e.activityData, 0)} {e.unit}
                    </td>
                    <td className="px-3 py-2.5 text-[#475569]">
                      {e.factorSource} · <strong>{e.factorVersion}</strong> ({e.factorYear})
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        <VerificationBadge status={e.verificationStatus} />
                        <QualityTierBadge tier={e.qualityTier} />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">
                      {(e.co2eKg / 1000).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 5. Reduction Roadmap */}
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#00A676]">
              5. Recommended Reductions, Investment, ROI &amp; Payback
            </h3>
            <Badge variant={liveRecs ? 'teal' : 'slate'}>
              {liveRecs ? 'Live Dynamic Engine (Estimates)' : 'Baseline Snapshot (Estimates)'}
            </Badge>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {displayRecs.map((rec) => (
              <div key={rec.id} className="rounded-lg border border-[#E2E8E4] p-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-bold text-[#0B2F24]">{rec.title}</span>
                  <Badge variant="teal">-{rec.reductionTonnes.toFixed(1)} t/yr</Badge>
                </div>
                <div className="mt-1.5 text-[#475569]">
                  CapEx: <strong>{formatInr(rec.investment, true)}</strong> · Savings:{' '}
                  <strong>{formatInr(rec.savings, true)}/yr</strong> · ROI:{' '}
                  <strong>{rec.roi === null ? 'N/A' : `${rec.roi.toFixed(1)}%`}</strong> · Payback:{' '}
                  <strong>{rec.paybackMo === null ? 'No payback' : `${rec.paybackMo.toFixed(1)} mo`}</strong>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 6. CarbonTwin Scenario Comparison */}
        <section>
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#00A676] mb-3">
            6. CarbonTwin Scenario Comparison
          </h3>
          {savedScenarios.length === 0 ? (
            <p className="text-xs text-[#64748B] rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3">
              No saved CarbonTwin scenarios yet for <strong>{businessId}</strong>. Save a scenario in the CarbonTwin Simulator to include it here automatically.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#E2E8E4]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F2F5F1] text-[10px] font-semibold uppercase text-[#475569]">
                  <tr>
                    <th className="px-3 py-2">Scenario</th>
                    <th className="px-3 py-2 text-right">Baseline</th>
                    <th className="px-3 py-2 text-right">Proposed</th>
                    <th className="px-3 py-2 text-right">Cut (%)</th>
                    <th className="px-3 py-2 text-right">Net Savings/yr</th>
                    <th className="px-3 py-2 text-right">ROI / Payback</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {savedScenarios.map((s) => (
                    <tr key={s.id}>
                      <td className="px-3 py-2 font-semibold text-[#0B2F24]">{s.result.scenario_name}</td>
                      <td className="px-3 py-2 text-right font-mono">{(s.result.baseline_annual_co2e_kg / 1000).toFixed(1)} t</td>
                      <td className="px-3 py-2 text-right font-mono">{(s.result.proposed_annual_co2e_kg / 1000).toFixed(1)} t</td>
                      <td className="px-3 py-2 text-right font-mono text-[#155E3B]">-{s.result.percentage_reduction.toFixed(1)}%</td>
                      <td className="px-3 py-2 text-right font-mono text-[#00A676]">{formatInr(s.result.financials.annual_net_savings_inr, true)}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {s.result.financials.roi_percent ?? 'N/A'}% / {s.result.financials.payback_years ?? 'N/A'} yr
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* 7. Reporting Limitations & Assurance Statement */}
        <section className="rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] p-4 text-[11px] leading-relaxed text-[#9A5B0B] space-y-1.5">
          <div className="font-bold">7. Reporting Limitations &amp; Data Quality Statement</div>
          <ul className="list-disc pl-5 space-y-0.5">
            <li>Scope 3 covers Category 1 (partial — mapped materials &amp; spend proxies) and Category 4 (road freight tonne-km) only, not all 15 GHG Protocol categories.</li>
            <li>Emission factors marked <strong>UNVERIFIED</strong> (e.g., steel, packaging, spend proxies) are secondary estimates pending mill-specific EPDs or audited supplier data.</li>
            <li>Recommendation CapEx, solar generation yield (1,460 kWh/kWp/yr), and savings are engineering <strong>ESTIMATES</strong> until verified post-implementation.</li>
            <li>Carbon Trust Score ({trustScore.overall}/100) evaluates internal data completeness and reliability only. It is <strong>not</strong> a third-party audited GHG statement, government certification, or regulatory compliance certificate.</li>
          </ul>
        </section>
      </div>
    </div>
  );
};
