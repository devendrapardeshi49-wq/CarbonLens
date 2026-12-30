import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  FileUp,
  LayoutDashboard,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useCarbonLens } from '../context/CarbonLensContext';
import { PageHeader } from '../components/ui/Badges';

export const OnboardingPage: React.FC = () => {
  const { business, user, documents, emissions } = useCarbonLens();
  const navigate = useNavigate();

  const hasEnergy =
    business.monthlyElectricityKwh > 0 ||
    business.monthlyDieselLitres > 0 ||
    business.monthlyLpgKg > 0 ||
    business.monthlyPngScm > 0 ||
    (business.monthlyPetrolLitres ?? 0) > 0;
  const hasDocs = documents.length > 0;
  const hasEmissions = emissions.length > 0;

  return (
    <div className="max-w-5xl mx-auto">
      <PageHeader
        title={`Welcome, ${business.businessName || user?.name || 'Business Owner'}`}
        subtitle="Your business profile is saved. Complete initial data collection so CarbonLens can calculate verified Scope 1, 2 & 3 emissions, your Carbon Trust Score, AI Recommendations, and ROI."
        badge="Initial Data Collection"
      />

      <div className="cl-card-beige p-5 mb-6 flex items-start gap-3 text-sm text-[#9A5B0B]">
        <Sparkles className="h-5 w-5 shrink-0 mt-0.5 text-[#D4AF37]" />
        <div>
          <strong className="text-[#0B2F24]">Why is your dashboard empty right now?</strong>
          <p className="mt-1 text-xs leading-relaxed text-[#475569]">
            CarbonLens never displays fake numbers or demo data for a real business account. Upload your electricity bills, fuel receipts, or purchase invoices — or enter monthly consumption manually — to unlock live calculations, AI recommendations, ROI estimates, and your Carbon Action Tracker.
          </p>
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-2 mb-6">
        <div className="cl-card p-6 border-2 border-[#00A676]/40 flex flex-col justify-between gap-4">
          <div>
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#155E3B] mb-3">
              <FileUp className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-[#0B2F24]">Recommended: Document Intelligence</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
              Upload electricity bills, diesel/LPG receipts, and purchase invoices (PDF, JPG, PNG). CarbonLens extracts quantities, validates fields, blocks duplicates, and stores them against your business ID.
            </p>
            <ul className="mt-3 space-y-1.5 text-xs text-[#155E3B]">
              <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-[#00A676]" /> Highest Carbon Trust Score (DR weight 30%)</li>
              <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-[#00A676]" /> Editable extraction review before saving</li>
              <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-[#00A676]" /> Automatic duplicate invoice detection</li>
            </ul>
          </div>
          <button
            onClick={() => navigate('/documents')}
            className="cl-btn-primary w-full text-xs py-2.5"
          >
            Open Document Intelligence <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="cl-card p-6 flex flex-col justify-between gap-4">
          <div>
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF7E6] text-[#9A5B0B] mb-3">
              <Calculator className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-[#0B2F24]">No Bills Handy? Enter Data Manually</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
              Add your monthly electricity (kWh), effective tariff (₹/kWh), diesel, petrol, LPG, PNG, and production output directly to start calculating Scope 1 &amp; 2 emissions and generating recommendations right away.
            </p>
            <ul className="mt-3 space-y-1.5 text-xs text-[#475569]">
              <li className="flex items-center gap-2"><ShieldCheck className="h-3.5 w-3.5 text-[#00A676]" /> Instant Scope 1 &amp; 2 footprint + intensity</li>
              <li className="flex items-center gap-2"><TrendingUp className="h-3.5 w-3.5 text-[#00A676]" /> Unlocks AI Recommendations &amp; ROI Engine</li>
            </ul>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              onClick={() => navigate('/register-business')}
              className="cl-btn-secondary flex-1 text-xs py-2.5 justify-center"
            >
              Update Energy Profile
            </button>
            <button
              onClick={() => navigate('/calculator')}
              className="cl-btn-secondary flex-1 text-xs py-2.5 justify-center"
            >
              Carbon Calculator
            </button>
          </div>
        </div>
      </div>

      {/* Checklist & Next Step */}
      <div className="cl-card p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1 text-xs">
          <div className="font-bold text-[#0B2F24]">Setup Progress</div>
          <div className="flex flex-wrap gap-4 text-[#475569]">
            <span className="flex items-center gap-1.5 text-[#155E3B] font-medium">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#00A676]" /> Business Profile Saved
            </span>
            <span className={`flex items-center gap-1.5 ${hasDocs ? 'text-[#155E3B] font-medium' : ''}`}>
              <CheckCircle2 className={`h-3.5 w-3.5 ${hasDocs ? 'text-[#00A676]' : 'text-[#CBD5E1]'}`} /> Documents ({documents.length})
            </span>
            <span className={`flex items-center gap-1.5 ${hasEnergy || hasEmissions ? 'text-[#155E3B] font-medium' : ''}`}>
              <CheckCircle2 className={`h-3.5 w-3.5 ${hasEnergy || hasEmissions ? 'text-[#00A676]' : 'text-[#CBD5E1]'}`} /> Activity Data {hasEnergy || hasEmissions ? 'Added' : 'Pending'}
            </span>
          </div>
        </div>
        <button
          onClick={() => navigate('/dashboard')}
          className="cl-btn-secondary text-xs shrink-0"
        >
          <LayoutDashboard className="h-3.5 w-3.5" /> Skip to Dashboard
        </button>
      </div>
    </div>
  );
};
