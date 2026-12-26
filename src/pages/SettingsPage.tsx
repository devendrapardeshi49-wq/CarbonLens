import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Globe, Lock, LogOut, RotateCcw, Save, ShieldCheck, Sparkles } from 'lucide-react';
import { useCarbonLens } from '../context/CarbonLensContext';
import { COPILOT_PRESETS } from '../data/mockData';
import { apiChangePassword } from '../services/api';
import { LanguageCode } from '../types';
import { Badge, PageHeader } from '../components/ui/Badges';

export const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    business,
    updateBusiness,
    language,
    setLanguage,
    setCopilotOpen,
    isDemoAccount,
    resetDemoData,
    logout,
    notify,
  } = useCarbonLens();

  const [name, setName] = useState(business.businessName);
  const [owner, setOwner] = useState(business.ownerName);
  const [email, setEmail] = useState(user?.email || business.email);
  const [city, setCity] = useState(business.city);

  // Password management
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');

  // Notification preferences (persisted locally per business)
  const prefKey = `carbonlens_prefs_${business.businessId || 'demo'}`;
  const [prefs, setPrefs] = useState<{ monthlyReminder: boolean; anomalyAlerts: boolean; duplicateAlerts: boolean }>(() => {
    try {
      const raw = localStorage.getItem(prefKey);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return { monthlyReminder: true, anomalyAlerts: true, duplicateAlerts: true };
  });

  const togglePref = (k: keyof typeof prefs) => {
    const next = { ...prefs, [k]: !prefs[k] };
    setPrefs(next);
    try {
      localStorage.setItem(prefKey, JSON.stringify(next));
    } catch {
      // ignore
    }
    notify('info', 'Preference updated', 'Notification setting saved.');
  };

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

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');
    if (newPwd.length < 8) {
      setPwdError('New password must be at least 8 characters.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('New password and confirmation do not match.');
      return;
    }
    setPwdSaving(true);
    try {
      const res = await apiChangePassword({
        current_password: currentPwd,
        new_password: newPwd,
        confirm_new_password: confirmPwd,
      });
      setPwdSuccess(res.message);
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
      notify('success', 'Password updated', 'Your password has been changed securely.');
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setPwdSaving(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    notify('info', 'Signed out', 'Your session has ended.');
    navigate('/login');
  };

  return (
    <div>
      <PageHeader
        title="Settings & Account Security"
        subtitle="Manage your profile, business information, password, notifications, and Copilot language."
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <form onSubmit={handleSave} className="cl-card p-6 space-y-4">
            <h2 className="text-base font-bold text-[#0B2F24]">Personal &amp; Business Profile</h2>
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
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E8E4]">
              <button type="submit" className="cl-btn-primary text-xs">
                <Save className="h-4 w-4" /> Save Changes
              </button>
              {isDemoAccount && (
                <button
                  type="button"
                  onClick={resetDemoData}
                  className="cl-btn-secondary text-xs text-[#B91C1B]"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reset Illustrative Demo Data
                </button>
              )}
            </div>
          </form>

          {user && !isDemoAccount && (
            <form onSubmit={handleChangePassword} className="cl-card p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#155E3B]" />
                <h2 className="text-base font-bold text-[#0B2F24]">Password Management</h2>
              </div>
              {pwdError && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                  {pwdError}
                </div>
              )}
              {pwdSuccess && (
                <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-2 text-xs text-[#155E3B]">
                  {pwdSuccess}
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="cl-label">Current Password</label>
                  <input
                    type="password"
                    className="cl-input"
                    value={currentPwd}
                    onChange={(e) => setCurrentPwd(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="cl-label">New Password (min 8 chars)</label>
                  <input
                    type="password"
                    className="cl-input"
                    minLength={8}
                    value={newPwd}
                    onChange={(e) => setNewPwd(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="cl-label">Confirm New Password</label>
                  <input
                    type="password"
                    className="cl-input"
                    minLength={8}
                    value={confirmPwd}
                    onChange={(e) => setConfirmPwd(e.target.value)}
                    required
                  />
                </div>
              </div>
              <button type="submit" disabled={pwdSaving} className="cl-btn-primary text-xs">
                {pwdSaving ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          )}
        </div>

        <div className="space-y-6 lg:col-span-5">
          {/* Account Security */}
          <div className="cl-card p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#00A676]" />
                <h2 className="text-base font-bold text-[#0B2F24]">Account Security</h2>
              </div>
              <Badge variant="teal">{isDemoAccount ? 'Demo Mode' : user?.role === 'admin' ? 'Platform Admin' : 'Business Owner'}</Badge>
            </div>
            <div className="rounded-lg bg-[#F8FAF7] border border-[#E2E8E4] p-3 text-xs space-y-1.5">
              <div><span className="text-[#64748B]">Signed in as:</span> <strong className="text-[#0B2F24]">{user?.email || business.email || 'Demo User'}</strong></div>
              {business.businessId && (
                <div><span className="text-[#64748B]">Company ID:</span> <strong className="font-mono text-[#0B2F24]">{business.businessId}</strong></div>
              )}
              <div className="text-[11px] text-[#475569]">Sessions are protected with signed JWT tokens and strict per-company access control.</div>
            </div>
            <button type="button" onClick={handleLogout} className="cl-btn-secondary w-full text-xs text-[#B91C1B]">
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          </div>

          {/* Notification Preferences */}
          <div className="cl-card p-6 space-y-3">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#D4AF37]" />
              <h2 className="text-base font-bold text-[#0B2F24]">Notification Preferences</h2>
            </div>
            {[
              { k: 'monthlyReminder' as const, label: 'Monthly bill upload reminder' },
              { k: 'anomalyAlerts' as const, label: 'Energy spike & anomaly alerts' },
              { k: 'duplicateAlerts' as const, label: 'Duplicate invoice warnings' },
            ].map((item) => (
              <label key={item.k} className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] px-3 py-2.5 text-xs cursor-pointer">
                <span className="font-medium text-[#1F2937]">{item.label}</span>
                <input
                  type="checkbox"
                  checked={prefs[item.k]}
                  onChange={() => togglePref(item.k)}
                  className="h-4 w-4 accent-[#155E3B]"
                />
              </label>
            ))}
          </div>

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
        </div>
      </div>
    </div>
  );
};
