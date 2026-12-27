import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CopyCheck,
  FileWarning,
  Info,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useCarbonLens } from '../context/CarbonLensContext';
import { Badge, PageHeader } from '../components/ui/Badges';
import { formatCo2e } from '../utils/calculations';
import { MlIntelligencePanel } from '../components/MlIntelligencePanel';
import { CarbonIntelligencePanel } from '../components/CarbonIntelligencePanel';

export const CarbonTrustScorePage: React.FC = () => {
  const { trustScore, trustHistory, resolveDuplicateDocument, documents, business, updateBusiness, notify } = useCarbonLens();

  const toggleNotApplicable = (category: string) => {
    const current = { ...(business.notApplicableCategories ?? {}) };
    if (current[category]) {
      delete current[category];
      notify('info', `${category.toUpperCase()} marked applicable`, 'CTS recalculated live.');
    } else {
      current[category] = 'Not used in plant operations';
      notify('success', `${category.toUpperCase()} marked Not Applicable`, 'Excluded from completeness & evidence denominators.');
    }
    updateBusiness({ notApplicableCategories: current });
  };

  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (trustScore.overall / 100) * circumference;

  return (
    <div>
      <PageHeader
        title="Carbon Trust Score (CTS)"
        subtitle="CarbonLens's signature innovation: an explainable 0–100 score evaluating the reliability and completeness of data behind your carbon footprint."
        badge="Signature USP"
        actions={
          <Link to="/documents" className="cl-btn-primary text-xs sm:text-sm">
            Fix Flagged Records
          </Link>
        }
      />

      {/* Explicit Formula & Disclaimer */}
      <div className="mb-6 flex items-start gap-2.5 rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] px-4 py-3 text-xs text-[#9A5B0B]">
        <Info className="h-4 w-4 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div>
            <strong>Formula:</strong>{' '}
            <code className="font-mono text-[#0B2F24] font-semibold">{trustScore.formula}</code>
            <span className="ml-2 text-[#64748B]">
              (unrounded: {trustScore.exactScore} · calculated {new Date(trustScore.calculatedAt).toLocaleTimeString('en-IN')})
            </span>
          </div>
          <div>
            <strong>Notice:</strong> Carbon Trust Score measures the completeness and reliability of the submitted carbon data.
            It is not an independent audit, government certification or environmental performance rating.
          </div>
        </div>
      </div>

      {/* Hero Score Card + Trend */}
      <div className="grid gap-6 lg:grid-cols-12 mb-6">
        <div className="cl-card p-6 lg:col-span-5 flex flex-col items-center justify-center text-center bg-gradient-to-b from-white to-[#F8FAF7]">
          <div className="relative flex h-44 w-44 items-center justify-center">
            <svg className="h-44 w-44 -rotate-90" viewBox="0 0 160 160">
              <circle
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke="#E5E7EB"
                strokeWidth="12"
              />
              <circle
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke={trustScore.overall >= 80 ? '#00A676' : trustScore.overall >= 60 ? '#D4AF37' : '#B45309'}
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-all duration-700"
              />
            </svg>
            <div className="absolute flex flex-col items-center">
              <span className="font-display text-5xl font-extrabold text-[#0B2F24] cl-tabular">
                {trustScore.overall}
              </span>
              <span className="text-xs font-semibold text-[#475569]">
                {trustScore.overall === 0 && documents.length === 0 ? 'Not Calculated' : 'out of 100'}
              </span>
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <Badge variant={trustScore.overall >= 80 ? 'teal' : trustScore.overall >= 60 ? 'gold' : 'amber'}>
              <ShieldCheck className="h-3.5 w-3.5" /> {trustScore.grade}
            </Badge>
            <Badge variant="slate">±{trustScore.uncertaintyBandPercent}% band</Badge>
          </div>
          <p className="mt-3 max-w-xs text-xs text-[#475569]">
            Weighted dynamically: 30% Docs · 30% Completeness · 25% Factors · 15% Duplicates. Updates live on every edit or upload.
          </p>
        </div>

        <div className="cl-card p-6 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#0B2F24]">Trust Score History</h2>
              <p className="text-xs text-[#475569]">6-month progression as document quality improves</p>
            </div>
            <Badge variant="teal">Live Updated</Badge>
          </div>
          <div className="h-[235px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trustHistory} margin={{ left: -16, right: 16, top: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis domain={[40, 100]} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                <Line
                  type="monotone"
                  dataKey="score"
                  name="CTS Score"
                  stroke="#00A676"
                  strokeWidth={3}
                  dot={{ r: 4, fill: '#0B2F24' }}
                  activeDot={{ r: 6, fill: '#D4AF37' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* 4 Parameter Breakdown Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
        {trustScore.categories.map((cat) => (
          <div key={cat.id} className="cl-card p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0B2F24]">{cat.label}</span>
                <Badge
                  variant={
                    cat.status === 'Strong'
                      ? 'teal'
                      : cat.status === 'Good'
                      ? 'gold'
                      : 'amber'
                  }
                >
                  {cat.status}
                </Badge>
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <div className="font-display text-3xl font-bold text-[#0B2F24] cl-tabular">
                  {cat.rawScore}
                  <span className="text-sm font-medium text-[#64748B]">/100</span>
                </div>
                <span className="font-mono text-xs font-semibold text-[#155E3B]">
                  {cat.score}/{cat.maxScore} pts ({cat.weightPercent}%)
                </span>
              </div>
              <div className="mt-2 h-2 w-full rounded-full bg-[#E5E7EB]">
                <div
                  className="h-full rounded-full bg-[#00A676] transition-all duration-500"
                  style={{ width: `${cat.rawScore}%` }}
                />
              </div>
              <p className="mt-3 text-xs text-[#475569]">{cat.summary}</p>
              {cat.deductions.length > 0 && (
                <div className="mt-2 rounded-lg border border-[#EFE1BE] bg-[#FFF7E6] px-2.5 py-1.5 text-[10px] text-[#9A5B0B]">
                  {cat.deductions.join(' ')}
                </div>
              )}
            </div>
            <ul className="mt-3 space-y-1.5 border-t border-[#E2E8E4] pt-3 text-[11px] text-[#475569]">
              {cat.details.map((d) => (
                <li key={d} className="flex items-start gap-1.5">
                  <span className="mt-1.5 h-1 w-1 rounded-full bg-[#00A676] shrink-0" />
                  <span>{d}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Double-Counting Engine + Smart Purchase Gap Detector */}
      <div className="grid gap-6 lg:grid-cols-2 mb-6">
        <div className="cl-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CopyCheck className="h-4 w-4 text-[#B91C1B]" />
              <h2 className="text-base font-bold text-[#0B2F24]">
                Double-Counting Prevention Engine
              </h2>
            </div>
            <Badge variant={trustScore.duplicateAlerts.length > 0 ? 'red' : 'teal'}>
              {trustScore.duplicateAlerts.length} alert(s)
            </Badge>
          </div>

          {trustScore.duplicateAlerts.length === 0 ? (
            <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-4 text-xs text-[#155E3B] flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              All uploaded invoice IDs, periods, and transaction hashes are unique.
            </div>
          ) : (
            <div className="space-y-3">
              {trustScore.duplicateAlerts.map((alert) => {
                const removableDoc = documents.find(
                  (d) => d.status === 'duplicate_flagged' && alert.documentIds.includes(d.id)
                );
                return (
                  <div
                    key={alert.id}
                    className={`rounded-xl border p-4 text-xs ${
                      alert.severity === 'high'
                        ? 'border-[#FECACA] bg-[#FEF2F2]/60'
                        : 'border-[#EFE1BE] bg-[#FFF7E6]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-[#0B2F24] flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 text-[#B91C1B] shrink-0" />
                        {alert.title}
                      </div>
                      <Badge variant={alert.severity === 'high' ? 'red' : 'amber'}>
                        ~{formatCo2e(alert.potentialDoubleCountKg)} risk
                      </Badge>
                    </div>
                    <p className="mt-1.5 text-[#475569]">{alert.description}</p>
                    {removableDoc && (
                      <button
                        onClick={() => resolveDuplicateDocument(removableDoc.id)}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#991B1B] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#7F1D1D]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove {removableDoc.fileName}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="cl-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileWarning className="h-4 w-4 text-[#B45309]" />
              <h2 className="text-base font-bold text-[#0B2F24]">Smart Purchase Gap Detector</h2>
            </div>
            <Badge variant={trustScore.missingAlerts.length > 0 ? 'amber' : 'teal'}>
              {trustScore.missingAlerts.length} gap(s)
            </Badge>
          </div>

          {trustScore.missingAlerts.length === 0 ? (
            <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-4 text-xs text-[#155E3B] flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              No missing purchase fields or invoice periods detected.
            </div>
          ) : (
            <div className="space-y-3">
              {trustScore.missingAlerts.map((gap) => (
                <div
                  key={gap.id}
                  className="rounded-xl border border-[#EFE1BE] bg-[#FFF7E6]/70 p-4 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0B2F24]">{gap.title}</span>
                    <Badge variant={gap.severity === 'high' ? 'red' : 'amber'}>{gap.severity}</Badge>
                  </div>
                  <p className="mt-1 text-[#475569]">{gap.description}</p>
                  <div className="mt-2 text-[11px] font-medium text-[#155E3B]">
                    Fix: {gap.suggestedFix}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Activity-to-Document Evidence Audit (Case A / B / C / N/A) */}
      <div className="cl-card p-5 mb-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#0B2F24]">
              Activity &amp; Fuel Evidence Checklist (Case A / B / C)
            </h2>
            <p className="text-xs text-[#475569]">
              Higher fuel consumption increases emissions, NOT lowers CTS. Missing or unsupported fuel reduces confidence unless marked Not Applicable.
            </p>
          </div>
          <Badge variant="slate">{business.businessId ?? 'active-business'}</Badge>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {trustScore.activityAudit.map((item) => (
            <div
              key={item.category}
              className="rounded-xl border border-[#E2E8E4] bg-[#F8FAF7] p-3.5 text-xs flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="capitalize text-[#0B2F24]">{item.category}</strong>
                {item.status === 'verified_with_evidence' && <Badge variant="teal">Case A: Verified</Badge>}
                {item.status === 'entered_unverified' && <Badge variant="amber">Case B: No Invoice</Badge>}
                {item.status === 'doc_only_pending_calc' && <Badge variant="gold">Doc Only</Badge>}
                {item.status === 'missing' && <Badge variant="red">Case C: Missing</Badge>}
                {item.status === 'not_applicable' && <Badge variant="slate">N/A</Badge>}
              </div>
              {item.reason && <div className="text-[11px] text-[#64748B]">Reason: {item.reason}</div>}
              {['diesel', 'petrol', 'lpg', 'png'].includes(item.category) && (
                <button
                  type="button"
                  onClick={() => toggleNotApplicable(item.category)}
                  className="self-start text-[11px] font-semibold text-[#155E3B] hover:underline"
                >
                  {item.status === 'not_applicable' ? 'Mark Applicable' : 'Mark Not Applicable'}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Improvement Recommendations */}
      <div className="cl-card p-5">
        <h2 className="text-base font-bold text-[#0B2F24] mb-3">
          How to Improve Your Carbon Trust Score
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {trustScore.improvements.map((tip) => (
            <Link
              key={tip}
              to="/documents"
              className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] px-4 py-3 text-xs font-medium text-[#1F2937] hover:border-[#00A676] hover:bg-[#ECFDF5]/60 transition-colors"
            >
              <span>{tip}</span>
              <ArrowRight className="h-4 w-4 shrink-0 text-[#155E3B]" />
            </Link>
          ))}
        </div>
      </div>

      {/* Prompt 3 Live AI/ML Intelligence Layer */}
      <MlIntelligencePanel />

      {/* Prompt 5 Advanced Carbon Intelligence, Purchase Gaps & Double-Counting */}
      <CarbonIntelligencePanel />
    </div>
  );
};
