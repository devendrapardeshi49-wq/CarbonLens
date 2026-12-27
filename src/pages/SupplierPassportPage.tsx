import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Eye, FileText, Lock, Plus, ShieldCheck, UserCheck, X } from 'lucide-react';
import { useCarbonLens } from '../context/CarbonLensContext';
import {
  API_CONFIG,
  PassportPayloadDto,
  PassportShareDto,
  apiCreatePassportShare,
  apiGetSharedPassport,
  apiListPassportShares,
  apiRevokePassportShare,
} from '../services/api';
import { PassportPermission } from '../types';
import { Badge, PageHeader } from '../components/ui/Badges';

export const SupplierPassportPage: React.FC = () => {
  const {
    business,
    user,
    isDemoAccount,
    totals,
    trustScore,
    documents,
    backendHealth,
    passportPermissions,
    togglePassportPermission,
    addPassportPermission,
    notify,
  } = useCarbonLens();
  const businessId = business.businessId || user?.business_id || '';
  const canCallApi = Boolean(backendHealth && user && !isDemoAccount && businessId);

  const [buyerName, setBuyerName] = useState('');
  const [buyerSector, setBuyerSector] = useState('');
  const [accessLevel, setAccessLevel] = useState<PassportPermission['accessLevel']>('Summary Only');
  const [backendShares, setBackendShares] = useState<PassportShareDto[]>([]);
  const [previewPassport, setPreviewPassport] = useState<PassportPayloadDto | null>(null);

  const loadShares = useCallback(async () => {
    if (!canCallApi) return;
    try {
      const res = await apiListPassportShares(businessId);
      setBackendShares(res.shares);
    } catch {
      // keep empty if business not registered on backend yet
    }
  }, [canCallApi, businessId]);

  useEffect(() => {
    setBackendShares([]);
    loadShares();
  }, [loadShares]);

  const passportId = `CL-MH-${business.gstin.slice(2, 8) || '482190'}-2026`;
  const shareLink = `https://carbonlens.app/passport/${passportId}`;

  const copyLink = (url = shareLink) => {
    navigator.clipboard?.writeText(url).catch(() => {});
    notify('success', 'Passport link copied', 'Read-only preview link copied to clipboard.');
  };

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!buyerName.trim()) return;
    if (canCallApi) {
      try {
        await apiCreatePassportShare({
          business_id: businessId,
          buyer_name: buyerName.trim(),
          buyer_sector: buyerSector.trim() || 'Enterprise Buyer',
          access_level: accessLevel,
          include_documents: accessLevel === 'Audit View',
        });
        await loadShares();
        setBuyerName('');
        setBuyerSector('');
        notify('success', 'Read-only buyer share created', `${buyerName} received a revocable scoped token.`);
        return;
      } catch (err) {
        notify('warning', 'Backend share unavailable', err instanceof Error ? err.message : 'Saving locally.');
      }
    }
    addPassportPermission({
      id: `perm-${Date.now()}`,
      buyerName: buyerName.trim(),
      buyerSector: buyerSector.trim() || 'Enterprise Buyer',
      accessLevel,
      sharedScopes: accessLevel === 'Summary Only' ? ['Scope 1', 'Scope 2'] : ['Scope 1', 'Scope 2', 'Scope 3'],
      shareDocuments: accessLevel === 'Audit View',
      expiresAt: '2027-09-30',
      active: true,
    });
    setBuyerName('');
    setBuyerSector('');
    notify('success', 'Buyer access granted (local demo)', `${buyerName} can now view your Carbon Passport.`);
  };

  const handlePreviewShared = async (token: string) => {
    try {
      const data = await apiGetSharedPassport(token);
      setPreviewPassport(data);
    } catch (err) {
      notify('error', 'Access blocked', err instanceof Error ? err.message : 'Link invalid or revoked.');
    }
  };

  const handleRevoke = async (share: PassportShareDto) => {
    try {
      await apiRevokePassportShare(share.id);
      await loadShares();
      notify('info', 'Share revoked', `${share.buyer_name} can no longer access this shared passport.`);
    } catch (err) {
      notify('error', 'Revoke failed', err instanceof Error ? err.message : 'Check backend.');
    }
  };

  return (
    <div>
      <PageHeader
        title="Supplier Carbon Passport"
        subtitle="Eliminate repetitive buyer ESG surveys with one standardized, permission-based carbon profile linked to supporting document references."
        badge="Shareable Profile"
        actions={
          <button onClick={() => copyLink()} className="cl-btn-primary text-xs sm:text-sm">
            <Copy className="h-4 w-4" /> Copy Passport Link
          </button>
        }
      />

      {/* Passport Preview Card */}
      <div className="mb-6 rounded-2xl border border-[#0B2F24]/15 bg-[#0B2F24] p-6 sm:p-8 text-white shadow-elevated">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between border-b border-white/15 pb-5">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#124234] border border-[#A7F3D0]/30 px-3 py-1 text-[11px] font-semibold text-[#A7F3D0]">
              <UserCheck className="h-3.5 w-3.5" />
              CarbonLens Supplier Passport · {passportId}
            </div>
            <h2 className="mt-3 font-display text-2xl font-bold">{business.businessName}</h2>
            <p className="mt-1 text-xs text-[#DCE8E2]">
              {business.industryType} · {business.msmeCategory} Enterprise · {business.city}, {business.state}
            </p>
            <p className="mt-1 font-mono text-[11px] text-[#A7F3D0]/80">
              GSTIN: {business.gstin} · Udyam: {business.udyamNumber}
            </p>
          </div>

          <div className="rounded-xl border border-[#D4AF37]/40 bg-[#124234] px-5 py-4 text-center shrink-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#F3D778]">
              Carbon Trust Score
            </div>
            <div className="mt-1 font-display text-4xl font-extrabold text-white cl-tabular">
              {trustScore.overall}<span className="text-lg font-medium text-[#A7F3D0]">/100</span>
            </div>
            <div className="mt-0.5 text-[10px] text-[#DCE8E2]/80">
              Data quality · ±{trustScore.uncertaintyBandPercent}% band
            </div>
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-4">
          <div className="rounded-xl bg-white/5 p-3.5">
            <div className="text-[10px] uppercase text-[#A7F3D0]/80">Total Footprint</div>
            <div className="mt-1 font-display text-xl font-bold cl-tabular">
              {totals.totalTonnes.toFixed(1)} tCO₂e
            </div>
            <div className="text-[10px] text-[#DCE8E2]/70">annualized illustrative</div>
          </div>
          <div className="rounded-xl bg-white/5 p-3.5">
            <div className="text-[10px] uppercase text-[#A7F3D0]/80">Scope 1 + 2</div>
            <div className="mt-1 font-display text-xl font-bold cl-tabular">
              {((totals.scope1Kg + totals.scope2Kg) / 1000).toFixed(1)} tCO₂e
            </div>
            <div className="text-[10px] text-[#DCE8E2]/70">direct + electricity</div>
          </div>
          <div className="rounded-xl bg-white/5 p-3.5">
            <div className="text-[10px] uppercase text-[#A7F3D0]/80">Scope 3 (Cat 1/4)</div>
            <div className="mt-1 font-display text-xl font-bold cl-tabular">
              {(totals.scope3Kg / 1000).toFixed(1)} tCO₂e
            </div>
            <div className="text-[10px] text-[#DCE8E2]/70">purchases &amp; freight</div>
          </div>
          <div className="rounded-xl bg-white/5 p-3.5">
            <div className="text-[10px] uppercase text-[#A7F3D0]/80">Intensity</div>
            <div className="mt-1 font-display text-xl font-bold cl-tabular">
              {totals.intensityPerCr.toFixed(1)} t/₹ Cr
            </div>
            <div className="text-[10px] text-[#DCE8E2]/70">revenue-normalized</div>
          </div>
        </div>
      </div>

      {/* Permission Controls & Grant Form */}
      <div className="grid gap-6 lg:grid-cols-12 mb-6">
        <div className="cl-card p-5 lg:col-span-8">
          <div className="mb-4 flex items-center gap-2">
            <Lock className="h-4 w-4 text-[#155E3B]" />
            <h3 className="text-base font-bold text-[#0B2F24]">Permission-Based Buyer Access</h3>
          </div>
          <div className="space-y-3">
            {backendShares.map((s) => (
              <div
                key={s.id}
                className="flex flex-col gap-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5]/40 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[#0B2F24]">{s.buyer_name}</span>
                    <Badge variant={s.active ? 'teal' : 'red'}>
                      {s.active ? 'Active (Read-Only)' : 'Revoked'}
                    </Badge>
                    <Badge variant="gold">{s.access_level}</Badge>
                  </div>
                  <div className="mt-1 text-xs text-[#475569]">
                    {s.buyer_sector} · Scopes: {s.shared_scopes.join(', ')} · Docs:{' '}
                    {s.include_documents ? 'Included' : 'Hidden'} · Expires {s.expires_at}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    onClick={() => handlePreviewShared(s.share_token)}
                    className="cl-btn-secondary py-1.5 text-xs"
                  >
                    <Eye className="h-3.5 w-3.5" /> Buyer View
                  </button>
                  <button
                    onClick={() => {
                      const base = API_CONFIG.baseUrl.startsWith('http')
                        ? API_CONFIG.baseUrl
                        : `${window.location.origin}${API_CONFIG.baseUrl}`;
                      copyLink(`${base}/passport/shared/${s.share_token}`);
                    }}
                    className="cl-btn-secondary py-1.5 text-xs"
                  >
                    <Copy className="h-3.5 w-3.5" /> Link
                  </button>
                  {s.active && (
                    <button
                      onClick={() => handleRevoke(s)}
                      className="cl-btn-secondary py-1.5 text-xs text-[#B91C1B]"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              </div>
            ))}
            {passportPermissions.map((p) => (
              <div
                key={p.id}
                className="flex flex-col gap-3 rounded-xl border border-[#E2E8E4] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[#0B2F24]">{p.buyerName}</span>
                    <Badge variant={p.active ? 'teal' : 'slate'}>
                      {p.active ? 'Active' : 'Paused'}
                    </Badge>
                    <Badge variant="gold">{p.accessLevel}</Badge>
                  </div>
                  <div className="mt-1 text-xs text-[#475569]">
                    {p.buyerSector} · Scopes: {p.sharedScopes.join(', ')} · Docs:{' '}
                    {p.shareDocuments ? 'Included' : 'Hidden'} · Expires {p.expiresAt}
                  </div>
                </div>
                <button
                  onClick={() => {
                    togglePassportPermission(p.id);
                    notify('info', 'Access updated', `${p.buyerName} access toggled.`);
                  }}
                  className="cl-btn-secondary py-1.5 text-xs shrink-0"
                >
                  {p.active ? 'Revoke Access' : 'Restore Access'}
                </button>
              </div>
            ))}
          </div>
        </div>

        <form onSubmit={handleGrant} className="cl-card p-5 lg:col-span-4 space-y-4">
          <h3 className="text-base font-bold text-[#0B2F24]">Share with New Buyer</h3>
          <div>
            <label className="cl-label">Buyer / Enterprise Name</label>
            <input
              className="cl-input text-xs"
              placeholder="e.g., UltraTech Vendor ESG Desk"
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="cl-label">Sector / Department</label>
            <input
              className="cl-input text-xs"
              placeholder="e.g., Cement / Manufacturing"
              value={buyerSector}
              onChange={(e) => setBuyerSector(e.target.value)}
            />
          </div>
          <div>
            <label className="cl-label">Permission Level</label>
            <select
              className="cl-input text-xs"
              value={accessLevel}
              onChange={(e) => setAccessLevel(e.target.value as PassportPermission['accessLevel'])}
            >
              <option value="Summary Only">Summary Only (Scope 1 &amp; 2 totals)</option>
              <option value="Full Disclosure">Full Disclosure (Scope 1–3, no raw docs)</option>
              <option value="Audit View">Audit View (Includes document refs)</option>
            </select>
          </div>
          <button type="submit" className="cl-btn-primary w-full text-xs">
            <Plus className="h-4 w-4" /> Grant Passport Access
          </button>
        </form>
      </div>

      {/* Supporting Document References */}
      <div className="cl-card p-5">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#00A676]" />
          <h3 className="text-base font-bold text-[#0B2F24]">Linked Supporting Document References</h3>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {documents
            .filter((d) => d.status === 'processed')
            .map((d) => (
              <div
                key={d.id}
                className="flex items-center gap-2.5 rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] px-3.5 py-2.5 text-xs"
              >
                <FileText className="h-4 w-4 text-[#155E3B] shrink-0" />
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[#0B2F24]">{d.fileName}</div>
                  <div className="text-[10px] text-[#64748B]">
                    {d.vendorName} · {d.reportingPeriod}
                  </div>
                </div>
              </div>
            ))}
        </div>
      </div>

      {/* Read-Only Shared Buyer Preview Modal */}
      {previewPassport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2F24]/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-elevated border border-[#D1D5DB] overflow-hidden">
            <div className="flex items-start justify-between bg-[#0B2F24] px-5 py-4 text-white">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#A7F3D0]">
                  Read-Only Buyer Passport View · Not Certified
                </div>
                <h3 className="mt-1 text-lg font-bold">{previewPassport.business_profile.business_name}</h3>
                <div className="text-[11px] text-[#DCE8E2]">
                  Period: {previewPassport.reporting_period} · Shared scopes: {previewPassport.shared_scopes.join(', ')}
                </div>
              </div>
              <button onClick={() => setPreviewPassport(null)} className="rounded p-1 hover:bg-white/10">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-[#E2E8E4] p-3">
                  <div className="text-[#64748B]">Total CO₂e</div>
                  <div className="font-mono text-base font-bold text-[#0B2F24]">{previewPassport.emissions.total_tonnes_co2e.toFixed(2)} t</div>
                </div>
                <div className="rounded-lg border border-[#E2E8E4] p-3">
                  <div className="text-[#64748B]">Scope 1</div>
                  <div className="font-mono text-base font-bold text-[#0B2F24]">{previewPassport.emissions.scope_1_kg !== null ? `${previewPassport.emissions.scope_1_kg} kg` : 'Restricted'}</div>
                </div>
                <div className="rounded-lg border border-[#E2E8E4] p-3">
                  <div className="text-[#64748B]">Scope 2</div>
                  <div className="font-mono text-base font-bold text-[#0B2F24]">{previewPassport.emissions.scope_2_kg !== null ? `${previewPassport.emissions.scope_2_kg} kg` : 'Restricted'}</div>
                </div>
                <div className="rounded-lg border border-[#E2E8E4] p-3">
                  <div className="text-[#64748B]">Trust Score</div>
                  <div className="font-mono text-base font-bold text-[#00A676]">{previewPassport.trust_score.overall_score}/100</div>
                </div>
              </div>
              <div className="rounded-lg border border-[#EFE1BE] bg-[#FFF7E6] p-3 text-[#9A5B0B]">
                <strong>Disclaimer:</strong> {previewPassport.certification_disclaimer}
              </div>
              <div className="flex justify-end">
                <button onClick={() => setPreviewPassport(null)} className="cl-btn-secondary text-xs">Close</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
