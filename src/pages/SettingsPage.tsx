import React, { useState } from 'react';
import { Globe, RotateCcw, Save, Server, Sparkles } from 'lucide-react';
import { useCarbonLens } from '../context/CarbonLensContext';
import { COPILOT_PRESETS } from '../data/mockData';
import { API_CONFIG } from '../services/api';
import { LanguageCode } from '../types';
import { Badge, PageHeader } from '../components/ui/Badges';

export const SettingsPage: React.FC = () => {
  const {
    business,
    updateBusiness,
    language,
    setLanguage,
    setCopilotOpen,
    resetDemoData,
    backendHealth,
    refreshBackendHealth,
    notify,
  } = useCarbonLens();

  const [name, setName] = useState(business.businessName);
  const [owner, setOwner] = useState(business.ownerName);
  const [email, setEmail] = useState(business.email);
  const [city, setCity] = useState(business.city);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateBusiness({
      businessName: name.trim(),
      ownerName: owner.trim(),
      email: email.trim(),
      city: city.trim(),
    });
    notify('success', 'Settings saved', 'Business profile updated across all dashboards.');
  };

  return (
    <div>
      <PageHeader
        title="Settings & Integration Readiness"
        subtitle="Manage quick business profile preferences, multilingual Copilot language, demo data reset, and future backend API configuration."
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleSave} className="cl-card p-6 lg:col-span-7 space-y-4">
          <h2 className="text-base font-bold text-[#0B2F24]">Quick Business Profile</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="cl-label">Business Name</label>
              <input className="cl-input" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label className="cl-label">Primary Contact</label>
              <input className="cl-input" value={owner} onChange={(e) => setOwner(e.target.value)} />
            </div>
            <div>
              <label className="cl-label">Email</label>
              <input className="cl-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="cl-label">City / Industrial Cluster</label>
              <input className="cl-input" value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-[#E2E8E4]">
            <button type="submit" className="cl-btn-primary text-xs">
              <Save className="h-4 w-4" /> Save Changes
            </button>
            <button
              type="button"
              onClick={resetDemoData}
              className="cl-btn-secondary text-xs text-[#B91C1B]"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset Illustrative Demo Data
            </button>
          </div>
        </form>

        <div className="space-y-6 lg:col-span-5">
          {/* Multilingual Copilot */}
          <div className="cl-card p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-[#00A676]" />
              <h2 className="text-base font-bold text-[#0B2F24]">Multilingual Carbon Copilot</h2>
            </div>
            <p className="text-xs text-[#475569]">
              Choose your preferred language for plain-language explanations of emissions, CTS scores, and ROI actions.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(['en', 'hi', 'mr'] as LanguageCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    setLanguage(code);
                    notify('info', 'Language updated', `Copilot set to ${COPILOT_PRESETS[code].label}.`);
                  }}
                  className={`rounded-lg border py-2.5 text-xs font-semibold transition-colors ${
                    language === code
                      ? 'border-[#155E3B] bg-[#155E3B] text-white'
                      : 'border-[#D1D5DB] bg-white text-[#475569]'
                  }`}
                >
                  {COPILOT_PRESETS[code].label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setCopilotOpen(true)}
              className="cl-btn-secondary w-full text-xs"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#00A676]" /> Open Carbon Copilot
            </button>
          </div>

          {/* Backend API Readiness */}
          <div className="cl-card p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-[#155E3B]" />
                <h2 className="text-base font-bold text-[#0B2F24]">Backend API Status</h2>
              </div>
              <Badge variant={backendHealth ? 'teal' : 'amber'}>
                {backendHealth
                  ? backendHealth.storage.storage_mode === 'mongodb'
                    ? 'MongoDB Live'
                    : 'FastAPI (local JSON)'
                  : 'Browser Offline Mode'}
              </Badge>
            </div>
            <p className="text-xs text-[#475569]">
              {backendHealth
                ? backendHealth.storage.note
                : 'FastAPI server is not running on port 8000. Changes persist locally in browser storage until backend starts.'}
            </p>
            {backendHealth && (
              <div className="rounded-lg border border-[#EFE1BE] bg-[#FFF7E6] p-2.5 text-[11px] text-[#9A5B0B]">
                <strong>OCR Status:</strong> {backendHealth.ocr.status_note}
              </div>
            )}
            <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3 font-mono text-[11px] text-[#475569] space-y-1">
              <div>BASE_URL: {API_CONFIG.baseUrl}</div>
              <div>POST {API_CONFIG.endpoints.businessRegister}</div>
              <div>POST {API_CONFIG.endpoints.documentsUpload}</div>
              <div>POST {API_CONFIG.endpoints.carbonCalculate}</div>
              <div>GET {API_CONFIG.endpoints.carbonSummary}</div>
            </div>
            <button
              type="button"
              onClick={async () => {
                await refreshBackendHealth();
                notify('info', 'Status refreshed', 'Checked FastAPI /api/health endpoint.');
              }}
              className="cl-btn-secondary w-full text-xs"
            >
              Recheck Backend Connection
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
