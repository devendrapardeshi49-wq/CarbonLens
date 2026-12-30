import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Flame,
  IndianRupee,
  Package,
  Play,
  ShieldCheck,
  TrendingDown,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useCarbonLens } from '../context/CarbonLensContext';
import { ActionItemDto, apiListActions } from '../services/api';
import { Badge, PageHeader, StatCard } from '../components/ui/Badges';
import { formatCo2e, formatInr, formatNumber } from '../utils/calculations';

const SCOPE_COLORS = ['#0B2F24', '#00A676', '#D4AF37'];

export const DashboardPage: React.FC = () => {
  const {
    business,
    user,
    isDemoAccount,
    totals,
    trustScore,
    monthlyMetrics,
    emissions,
    tasks,
    leakAlerts,
    orders,
    openCalcDrawer,
    runFullDemoFlow,
  } = useCarbonLens();
  const navigate = useNavigate();
  const businessId = business.businessId || user?.business_id || '';
  const [backendActions, setBackendActions] = useState<ActionItemDto[] | null>(null);
  const needsInitialData = !isDemoAccount && emissions.length === 0;

  useEffect(() => {
    setBackendActions(null);
    if (!user || isDemoAccount || !businessId) return;
    let active = true;
    apiListActions(businessId)
      .then((res) => {
        if (active) setBackendActions(res.actions);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, isDemoAccount, businessId]);

  const scopeData = [
    { name: 'Scope 1', value: Number((totals.scope1Kg / 1000).toFixed(2)) },
    { name: 'Scope 2', value: Number((totals.scope2Kg / 1000).toFixed(2)) },
    { name: 'Scope 3', value: Number((totals.scope3Kg / 1000).toFixed(2)) },
  ];

  const monthlyChartData = monthlyMetrics.map((m) => ({
    month: m.month.replace(' 26', ''),
    total: Number((m.totalKg / 1000).toFixed(1)),
    scope2: Number((m.scope2Kg / 1000).toFixed(1)),
    scope3: Number((m.scope3Kg / 1000).toFixed(1)),
  }));

  const topSources = [...emissions]
    .sort((a, b) => b.co2eKg - a.co2eKg)
    .slice(0, 5)
    .map((e) => {
      // Friendly short labels with ZERO ellipsis truncation
      const label = e.sourceName.includes('Electricity')
        ? 'Grid Electricity'
        : e.sourceName.includes('Steel') || e.sourceName.includes('forging')
        ? 'Steel Forging Bars'
        : e.sourceName.includes('PNG')
        ? 'PNG Furnace Gas'
        : e.sourceName.includes('Diesel')
        ? 'DG Set Diesel'
        : e.sourceName.includes('Packaging') || e.sourceName.includes('corrugated')
        ? 'Corrugated Boxes'
        : e.sourceName.includes('Freight') || e.sourceName.includes('Road')
        ? 'Road Freight'
        : e.sourceName.includes('LPG')
        ? 'LPG Cylinders'
        : e.category;
      return {
        name: label,
        tonnes: Number((e.co2eKg / 1000).toFixed(1)),
      };
    });

  const totalActionsCount = backendActions ? backendActions.length : tasks.length;
  const completedTasks = backendActions
    ? backendActions.filter((a) => a.status === 'Completed').length
    : tasks.filter((t) => t.status === 'Completed').length;
  const avgProgress = backendActions
    ? totalActionsCount > 0
      ? Math.round((completedTasks / totalActionsCount) * 100)
      : 0
    : tasks.length > 0
    ? Math.round(tasks.reduce((s, t) => s + t.progressPercent, 0) / tasks.length)
    : 0;
  const energyIntensity =
    business.productionOutputMonthly > 0
      ? (business.monthlyElectricityKwh / business.productionOutputMonthly).toFixed(2)
      : null;
  const spikeCount = leakAlerts.length;

  const openTotalBreakdown = () => {
    openCalcDrawer({
      title: 'Monthly Carbon Footprint Breakdown',
      subtitle: `${business.businessName}${isDemoAccount ? ' [DEMO DATA]' : ''} · Unified Scope 1 + 2 + invoice-derived Scope 3`,
      totalKg: totals.totalKg,
      displayUnit: 't',
      lines: emissions.map((e) => ({
        label: `[${e.scope}] ${e.sourceName}`,
        formula: `${formatNumber(e.activityData, 0)} ${e.unit} × ${e.factorKgCo2e} kg/${e.unit} = ${formatNumber(e.co2eKg, 1)} kg CO₂e`,
        quantityText: `${formatNumber(e.activityData, 0)} ${e.unit}`,
        factorText: `${e.factorKgCo2e} kg CO₂e/${e.unit}`,
        factorSource: e.factorSource,
        factorVersion: e.factorVersion,
        factorYear: e.factorYear,
        verificationStatus: e.verificationStatus,
        resultKg: e.co2eKg,
        documentRefs: e.documentId ? [`Doc #${e.documentId}`] : ['Manual / baseline'],
        note: e.notes,
      })),
      disclaimer: `${totals.duplicateBlockedCount} duplicate invoice copy(ies) are strictly blocked from this total. ${totals.unverifiedSharePct}% of total CO₂e uses UNVERIFIED proxy factors.`,
    });
  };

  const monthlyElecKg = business.monthlyElectricityKwh * 0.675;
  const effectiveOrderCount =
    (business.monthlyOrders ?? 0) > 0 ? business.monthlyOrders! : orders.length;
  const avgCarbonPerOrderKg =
    effectiveOrderCount > 0 ? totals.totalKg / effectiveOrderCount : null;
  const carbonPerUnitKg =
    business.productionOutputMonthly > 0
      ? totals.totalKg / business.productionOutputMonthly
      : null;

  return (
    <div>
      <PageHeader
        title="Executive Dashboard"
        subtitle={`Live unified totals for ${business.businessName || 'your business'}${energyIntensity ? ` · Energy intensity: ${energyIntensity} kWh/${business.productionUnit}` : ''} — synced across your saved records, documents & reports.`}
        badge={isDemoAccount ? 'DEMO DATA' : (business.reportingPeriod || 'FY 2026–27')}
        actions={
          <>
            <button onClick={openTotalBreakdown} className="cl-btn-secondary text-xs">
              <Calculator className="h-4 w-4 text-[#155E3B]" /> How was this calculated?
            </button>
            <button
              onClick={() => {
                runFullDemoFlow();
                navigate('/order-carbon');
              }}
              className="cl-btn-primary text-xs"
            >
              <Play className="h-3.5 w-3.5 fill-current" /> Load demo
            </button>
          </>
        }
      />

      {/* Initial Data Collection Banner (only for real accounts with no activity records yet) */}
      {needsInitialData && (
        <div className="cl-card-beige mb-6 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-[#D4AF37]/40">
          <div>
            <h2 className="text-sm font-bold text-[#0B2F24]">
              Complete Initial Data Collection
            </h2>
            <p className="mt-1 text-xs text-[#475569] max-w-2xl">
              Your business profile is saved, but no electricity, fuel, or purchase records have been added yet. CarbonLens will not display placeholder emissions for your account. Upload bills or enter monthly consumption to unlock live calculations, Carbon Trust Score, AI Recommendations &amp; ROI.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Link to="/documents" className="cl-btn-primary text-xs">
              Upload Bills
            </Link>
            <Link to="/onboarding" className="cl-btn-secondary text-xs">
              Setup Guide
            </Link>
            <Link to="/register-business" className="cl-btn-secondary text-xs">
              Enter Energy Data
            </Link>
          </div>
        </div>
      )}

      {/* Focused 3-Card Top Row (cleaner above the fold) */}
      <div className="grid gap-4 sm:grid-cols-3 mb-6">
        <StatCard
          label="Total Monthly Footprint"
          value={needsInitialData ? 'Pending data' : `${totals.totalTonnes.toFixed(2)} tCO₂e`}
          trend={needsInitialData ? 'Add bills or fuel logs' : `${totals.unverifiedSharePct}% unverified proxy`}
          trendPositive={!needsInitialData && totals.unverifiedSharePct < 30}
          subtext={needsInitialData ? 'no records yet' : `${totals.duplicateBlockedCount} dup blocked`}
          icon={<TrendingDown className="h-5 w-5" />}
          accent="forest"
          tooltip="Monthly Scope 1 + Scope 2 + invoice-derived Scope 3 (duplicates excluded)."
          onClick={openTotalBreakdown}
        />
        <StatCard
          label="Carbon Trust Score"
          value={
            !isDemoAccount && emissions.length === 0 && trustScore.overall === 0
              ? 'Not Calculated'
              : `${trustScore.overall} / 100`
          }
          trend={
            !isDemoAccount && emissions.length === 0 && trustScore.overall === 0
              ? 'Add business data'
              : trustScore.grade
          }
          trendPositive={trustScore.overall >= 75}
          subtext={
            !isDemoAccount && emissions.length === 0 && trustScore.overall === 0
              ? 'no records yet'
              : `±${trustScore.uncertaintyBandPercent}% band`
          }
          icon={<ShieldCheck className="h-5 w-5" />}
          accent="teal"
          tooltip="Data reliability indicator — not a third-party certificate."
          onClick={() => navigate('/trust-score')}
        />
        <StatCard
          label="Potential Annual Savings"
          value={formatInr(totals.potentialAnnualSavingsInr, true)}
          trend={`-${(totals.potentialReductionKg / 1000).toFixed(1)} tCO₂e/yr`}
          trendPositive
          subtext="enabled ROI options"
          icon={<IndianRupee className="h-5 w-5" />}
          accent="gold"
          tooltip="Includes separated APFC tariff savings (negligible CO₂ cut)."
          onClick={() => navigate('/roi-engine')}
        />
      </div>

      {/* Live Electricity, Carbon per Order & Carbon per Unit (strictly separated, zero-safe) */}
      <div className="grid gap-4 sm:grid-cols-3 mb-6">
        <div className="cl-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
            Monthly Electricity Emissions
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-[#0B2F24] cl-tabular">
            {business.monthlyElectricityKwh > 0 ? `${formatNumber(monthlyElecKg, 1)} kg CO₂e` : 'Missing kWh'}
          </div>
          <div className="mt-0.5 text-[11px] text-[#64748B]">
            {formatNumber(business.monthlyElectricityKwh, 0)} kWh × 0.675 kgCO₂e/kWh (CEA v22.0)
          </div>
        </div>
        <div className="cl-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
            Carbon per Order
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-[#00A676] cl-tabular">
            {avgCarbonPerOrderKg !== null ? `${formatNumber(avgCarbonPerOrderKg, 2)} kg CO₂e` : 'No orders yet'}
          </div>
          <div className="mt-0.5 text-[11px] text-[#64748B]">
            {effectiveOrderCount > 0
              ? `${formatNumber(totals.totalKg, 1)} kg ÷ ${effectiveOrderCount.toLocaleString('en-IN')} valid orders`
              : 'Create an order or enter monthly orders to calculate.'}
          </div>
        </div>
        <div className="cl-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
            Carbon per Unit (Production)
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-[#155E3B] cl-tabular">
            {carbonPerUnitKg !== null ? `${formatNumber(carbonPerUnitKg, 2)} kg / ${business.productionUnit}` : 'Missing output'}
          </div>
          <div className="mt-0.5 text-[11px] text-[#64748B]">
            {business.productionOutputMonthly > 0
              ? `${formatNumber(totals.totalKg, 1)} kg ÷ ${formatNumber(business.productionOutputMonthly, 0)} ${business.productionUnit}`
              : 'Add monthly production output in Business Profile.'}
          </div>
        </div>
      </div>

      {/* Primary Charts Row — Large Readable Labels, Zero Truncation */}
      <div className="grid gap-6 lg:grid-cols-12 mb-6">
        <div className="cl-card p-5 sm:p-6 lg:col-span-8">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#0B2F24]">Monthly Carbon Trend (tCO₂e)</h2>
              <p className="text-xs text-[#475569]">Scope 1 + 2 activity + average invoice-derived Scope 3</p>
            </div>
            <Badge variant={spikeCount > 0 ? 'amber' : 'teal'}>
              {spikeCount} spike{spikeCount === 1 ? '' : 's'} detected
            </Badge>
          </div>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlyChartData} margin={{ top: 10, right: 16, left: -4, bottom: 0 }}>
                <defs>
                  <linearGradient id="clTealFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#00A676" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#00A676" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#1F2937' }} />
                <YAxis tick={{ fontSize: 12, fill: '#475569' }} unit=" t" />
                <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #D1D5DB', fontSize: 13 }} />
                <Legend wrapperStyle={{ fontSize: 13 }} />
                <Area type="monotone" dataKey="total" name="Total" stroke="#0B2F24" strokeWidth={2.5} fill="url(#clTealFill)" />
                <Area type="monotone" dataKey="scope2" name="Scope 2" stroke="#00A676" strokeWidth={2} fill="transparent" />
                <Area type="monotone" dataKey="scope3" name="Scope 3" stroke="#D4AF37" strokeWidth={2} fill="transparent" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="cl-card p-5 sm:p-6 lg:col-span-4 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-[#0B2F24]">Scope Split</h2>
            <p className="text-xs text-[#475569]">Unified total: {totals.totalTonnes.toFixed(1)} tCO₂e</p>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={scopeData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={58} outerRadius={86} paddingAngle={3}>
                  {scopeData.map((entry, idx) => (
                    <Cell key={entry.name} fill={SCOPE_COLORS[idx % SCOPE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(v: number) => [`${v.toFixed(1)} tCO₂e`, '']} contentStyle={{ borderRadius: 10, fontSize: 13 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-2 border-t border-[#E2E8E4] pt-3">
            {scopeData.map((s, idx) => {
              const pct = totals.totalTonnes > 0 ? Math.round((s.value / totals.totalTonnes) * 100) : 0;
              return (
                <div key={s.name} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-[#1F2937] font-medium">
                    <span className="h-3 w-3 rounded-sm shrink-0" style={{ backgroundColor: SCOPE_COLORS[idx] }} />
                    {s.name}
                  </span>
                  <span className="font-mono font-bold text-[#0B2F24]">
                    {s.value} t ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Top Sources Bar Chart + Alert & Progress Panel */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="cl-card p-5 sm:p-6 lg:col-span-7">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#0B2F24]">Top Emission Sources (tCO₂e)</h2>
              <p className="text-xs text-[#475569]">Steel &amp; other Scope 3 items calculated directly from invoices</p>
            </div>
            <button onClick={openTotalBreakdown} className="text-xs font-semibold text-[#155E3B] hover:underline">
              Verify math →
            </button>
          </div>
          <div className="h-[260px]">
            {topSources.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-[#D1D5DB] bg-[#F8FAF7] text-xs text-[#475569]">
                No emission sources recorded yet. Add bills or calculate emissions to view hotspots.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topSources} layout="vertical" margin={{ left: 10, right: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis type="number" tick={{ fontSize: 12, fill: '#475569' }} unit=" t" />
                  <YAxis type="category" dataKey="name" width={145} tick={{ fontSize: 13, fill: '#1F2937', fontWeight: 500 }} />
                  <Tooltip contentStyle={{ borderRadius: 8, fontSize: 13 }} />
                  <Bar dataKey="tonnes" name="tCO₂e" fill="#155E3B" radius={[0, 5, 5, 0]} barSize={24} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="cl-card p-5 sm:p-6 lg:col-span-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <h2 className="text-base font-bold text-[#0B2F24]">Operational Signals</h2>

            {leakAlerts.map((leak) => (
              <div key={leak.id} className="rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2 font-bold text-[#0B2F24]">
                  <span className="flex items-center gap-1.5">
                    <Flame className="h-4 w-4 text-[#B45309]" /> {leak.month}: {leak.metric}
                  </span>
                  <Badge variant="amber">+{leak.variancePercent.toFixed(0)}%</Badge>
                </div>
                <p className="mt-1 text-[#475569]">
                  Excess ~{formatCo2e(leak.estimatedExcessKg)} · ~{formatInr(leak.estimatedExcessInr)}
                </p>
              </div>
            ))}

            {trustScore.duplicateAlerts.slice(0, 1).map((d) => (
              <div key={d.id} className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B] flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <strong>{d.title}</strong> — excluded from totals.
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-2.5 border-t border-[#E2E8E4] pt-4">
            <Link
              to="/tracker"
              className="flex items-center justify-between rounded-lg bg-[#ECFDF5] px-4 py-2.5 text-xs font-semibold text-[#155E3B] hover:bg-[#D1FAE5]"
            >
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-[#00A676]" />
                Action Tracker: {completedTasks}/{totalActionsCount} complete ({backendActions ? 'live backend' : `${avgProgress}% avg progress`})
              </span>
              <span>→</span>
            </Link>
            <Link
              to="/order-carbon"
              className="flex items-center justify-between rounded-lg bg-[#0B2F24] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#124234]"
            >
              <span className="flex items-center gap-2">
                <Package className="h-4 w-4 text-[#A7F3D0]" />
                Order Carbon Certificates: {orders.length} issued
              </span>
              <span>Open →</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
