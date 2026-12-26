import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BarChart3,
  CheckCircle2,
  FileSearch,
  Layers,
  Package,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import { Logo } from '../components/Logo';
import { useCarbonLens } from '../context/CarbonLensContext';
import { formatNumber } from '../utils/calculations';

const WORKFLOW_STEPS = [
  { num: '01', title: 'Measure', desc: 'Parse real PDF bills & images using pdf.js & Tesseract.js OCR.' },
  { num: '02', title: 'Trust', desc: 'Score data quality (0–100), block duplicates & flag UNVERIFIED proxies.' },
  { num: '03', title: 'Allocate', desc: 'Compute kg CO₂e per buyer order & per part with a printable certificate.' },
  { num: '04', title: 'Reduce', desc: 'Rank upgrades by real ROI %, separating APFC tariff savings from CO₂ cuts.' },
  { num: '05', title: 'Report', desc: 'Export BRSR-ready disclosures and share via permissioned Supplier Passport.' },
];

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const { trustScore, orders, enterDemoAccount, runFullDemoFlow } = useCarbonLens();
  const sampleOrder = orders[0];

  const handleLoadDemo = () => {
    enterDemoAccount();
    runFullDemoFlow();
    navigate('/order-carbon');
  };

  return (
    <div className="min-h-screen bg-[#F8FAF7] text-[#1F2937]">
      {/* Navbar */}
      <header className="sticky top-0 z-40 border-b border-[#E2E8E4] bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
          <Link to="/">
            <Logo variant="dark" showTagline size="sm" />
          </Link>
          <div className="flex items-center gap-2.5">
            <Link to="/login" className="cl-btn-ghost text-sm hidden sm:inline-flex">
              Sign in
            </Link>
            <button onClick={handleLoadDemo} className="cl-btn-primary text-xs sm:text-sm">
              <Play className="h-3.5 w-3.5 fill-current" /> Load Demo
            </button>
          </div>
        </div>
      </header>

      {/* Hero featuring Carbon per Order */}
      <section className="border-b border-[#E2E8E4] bg-[#0B2F24] text-white">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:px-8 lg:grid-cols-12 lg:py-20 lg:items-center">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#A7F3D0]/30 bg-[#124234] px-3.5 py-1 text-xs font-semibold text-[#A7F3D0]">
              <Package className="h-3.5 w-3.5 text-[#D4AF37]" />
              Main Feature: Carbon per Order Certificate
            </div>

            <h1 className="mt-5 font-display text-4xl font-extrabold leading-[1.12] tracking-tight sm:text-5xl">
              Give every buyer a <span className="text-[#A7F3D0]">Carbon per Order</span> certificate backed by real bills.
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#DCE8E2]">
              CarbonLens turns Indian MSME electricity bills, fuel receipts, and purchase invoices into exact
              <strong className="text-white"> kg CO₂e per order and per part</strong> — with real <strong className="text-white">pdf.js &amp; Tesseract.js</strong> extraction,
              duplicate blocking, and an explainable <strong className="text-white">Carbon Trust Score</strong>.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                onClick={handleLoadDemo}
                className="inline-flex items-center gap-2 rounded-lg bg-[#00A676] px-6 py-3 text-sm font-bold text-white hover:bg-[#008E64] transition-colors"
              >
                <Play className="h-4 w-4 fill-current" />
                Load Demo: Bill → Extract → Certificate
              </button>
              <Link
                to="/order-carbon"
                className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/5 px-6 py-3 text-sm font-semibold text-white hover:bg-white/10 transition-colors"
              >
                Open Carbon per Order
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#A7F3D0]/85">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" /> Single-Source Factor Registry
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" /> VERIFIED / UNVERIFIED Labels
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" /> In-Browser Naive Bayes ML
              </span>
            </div>
          </div>

          {/* Right: Order Carbon Certificate Preview */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-white/15 bg-white p-6 text-[#1F2937] shadow-elevated">
              <div className="flex items-center justify-between border-b border-[#E2E8E4] pb-3">
                <div>
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#00A676]">
                    <Award className="h-3.5 w-3.5" /> Order Carbon Certificate
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-[#0B2F24]">
                    {sampleOrder?.partName ?? 'Forged Steering Knuckle'}
                  </div>
                </div>
                <span className="rounded-full bg-[#FFF7E6] border border-[#EFE1BE] px-2.5 py-0.5 text-[10px] font-bold text-[#9A5B0B]">
                  NOT 3rd-PARTY VERIFIED
                </span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#0B2F24] p-3.5 text-white">
                  <div className="text-[10px] uppercase text-[#A7F3D0]">Per Order</div>
                  <div className="mt-1 font-display text-2xl font-bold cl-tabular">
                    {formatNumber(sampleOrder?.totalOrderCo2eKg ?? 13800, 0)} kg
                  </div>
                  <div className="text-[10px] text-[#DCE8E2]/80">CO₂e ({sampleOrder?.quantity ?? 1000} parts)</div>
                </div>
                <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3.5">
                  <div className="text-[10px] uppercase text-[#155E3B]">Per Part</div>
                  <div className="mt-1 font-display text-2xl font-bold text-[#0B2F24] cl-tabular">
                    {formatNumber(sampleOrder?.perPartCo2eKg ?? 13.8, 2)} kg
                  </div>
                  <div className="text-[10px] font-semibold text-[#00A676]">
                    CTS {trustScore.overall}/100
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-lg bg-[#F8FAF7] border border-[#E2E8E4] py-2">
                  <div className="text-[10px] text-[#64748B]">Material</div>
                  <div className="font-mono font-bold text-[#0B2F24]">
                    {formatNumber(sampleOrder?.materialCo2eKg ?? 9030, 0)} kg
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAF7] border border-[#E2E8E4] py-2">
                  <div className="text-[10px] text-[#64748B]">Electricity</div>
                  <div className="font-mono font-bold text-[#00A676]">
                    {formatNumber(sampleOrder?.electricityCo2eKg ?? 2504, 0)} kg
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAF7] border border-[#E2E8E4] py-2">
                  <div className="text-[10px] text-[#64748B]">Fuel</div>
                  <div className="font-mono font-bold text-[#A6861E]">
                    {formatNumber(sampleOrder?.fuelCo2eKg ?? 883, 0)} kg
                  </div>
                </div>
              </div>

              <Link
                to="/order-carbon"
                className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#155E3B] py-2.5 text-xs font-bold text-white hover:bg-[#114D30]"
              >
                Create Order Certificate <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Workflow */}
      <section className="mx-auto max-w-7xl px-5 py-14 sm:px-8">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {WORKFLOW_STEPS.map((step) => (
            <div key={step.num} className="cl-card p-5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-[#D4AF37]">{step.num}</span>
                <span className="h-1.5 w-8 rounded-full bg-[#A7F3D0]" />
              </div>
              <h3 className="text-base font-bold text-[#0B2F24]">{step.title}</h3>
              <p className="text-xs leading-relaxed text-[#475569]">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Modules */}
      <section className="mx-auto max-w-7xl px-5 pb-16 sm:px-8">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { icon: <Package className="h-5 w-5" />, title: 'Carbon per Order', desc: 'Buyer, part, qty, material weight & production share → PDF certificate.', to: '/order-carbon' },
            { icon: <FileSearch className="h-5 w-5" />, title: 'Real Document Extraction', desc: 'pdf.js PDF text parsing, Tesseract.js OCR & synthetic Naive Bayes classifier.', to: '/documents' },
            { icon: <Layers className="h-5 w-5" />, title: 'Single-Source Calculator', desc: 'Every factor carries source, version, year & VERIFIED/UNVERIFIED label.', to: '/calculator' },
            { icon: <ShieldCheck className="h-5 w-5" />, title: 'Carbon Trust Score', desc: 'Explainable 0–100 score + blocked duplicate warnings.', to: '/trust-score' },
            { icon: <TrendingUp className="h-5 w-5" />, title: 'ROI & APFC Separation', desc: 'Tariff penalty savings separated honestly from real CO₂ reduction.', to: '/roi-engine' },
            { icon: <SlidersHorizontal className="h-5 w-5" />, title: 'CarbonTwin & Reports', desc: 'What-if simulator + BRSR-ready CSV/JSON/Print PDF exports.', to: '/carbontwin' },
          ].map((m) => (
            <Link key={m.title} to={m.to} className="cl-card p-6 hover:border-[#00A676]/40 hover:shadow-card-hover transition-all">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-[#E6F7F1] text-[#155E3B]">
                {m.icon}
              </div>
              <h3 className="text-base font-bold text-[#0B2F24]">{m.title}</h3>
              <p className="mt-1.5 text-sm text-[#475569]">{m.desc}</p>
            </Link>
          ))}
        </div>
      </section>

      <footer className="border-t border-[#E2E8E4] bg-[#0B2F24] text-[#DCE8E2]">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-8 text-xs">
          <Logo variant="light" showTagline size="sm" />
          <div className="flex flex-wrap gap-5">
            <Link to="/order-carbon" className="hover:text-white">Carbon per Order</Link>
            <Link to="/dashboard" className="hover:text-white">Dashboard</Link>
            <Link to="/documents" className="hover:text-white">Documents</Link>
            <Link to="/reports" className="hover:text-white">Reports</Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
