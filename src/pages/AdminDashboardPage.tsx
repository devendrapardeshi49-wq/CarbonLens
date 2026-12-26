import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Building2,
  Eye,
  FileCheck2,
  Flame,
  IndianRupee,
  LogIn,
  Package,
  RefreshCw,
  Server,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AdminOverviewDto, apiAdminOverview } from '../services/api';
import { Badge, PageHeader } from '../components/ui/Badges';
import { formatInr, formatNumber } from '../utils/calculations';

export const AdminDashboardPage: React.FC = () => {
  const [data, setData] = useState<AdminOverviewDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiAdminOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin overview.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const fmtTime = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString('en-IN') : 'Never';

  return (
    <div>
      <PageHeader
        title="Platform Admin Dashboard"
        subtitle="Read-only cross-business oversight of MSME registrations, logins, emissions, energy spend, suppliers, orders, Trust Scores & documents."
        badge="Admin Only"
        actions={
          <button onClick={load} disabled={loading} className="cl-btn-secondary text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        }
      />

      {error && (
        <div className="mb-6 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* KPI Summary Row */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
            <div className="cl-card p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-[#475569]">
                <span>Businesses</span>
                <Building2 className="h-4 w-4 text-[#D4AF37]" />
              </div>
              <div className="mt-2 font-display text-3xl font-bold text-[#0B2F24] cl-tabular">
                {data.registered_businesses}
              </div>
              <div className="mt-1 flex items-center gap-2 text-[11px]">
                <span className="font-semibold text-[#00A676]">{data.active_businesses} Active</span>
                <span className="text-[#94A3B8]">·</span>
                <span className="font-semibold text-[#B45309]">{data.inactive_businesses} Inactive</span>
              </div>
            </div>

            <div className="cl-card p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-[#475569]">
                <span>Registered Users</span>
                <Users className="h-4 w-4 text-[#00A676]" />
              </div>
              <div className="mt-2 font-display text-3xl font-bold text-[#0B2F24] cl-tabular">
                {data.total_users}
              </div>
              <div className="mt-1 flex items-center gap-1 text-[11px] text-[#64748B]">
                <LogIn className="h-3 w-3" /> {data.total_logins} logins · Last: {fmtTime(data.last_login_at)}
              </div>
            </div>

            <div className="rounded-xl bg-[#0B2F24] p-5 text-white">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-[#A7F3D0]">
                <span>Monthly Emissions</span>
                <Flame className="h-4 w-4 text-[#A7F3D0]" />
              </div>
              <div className="mt-2 font-display text-3xl font-bold cl-tabular">
                {formatNumber(data.total_monthly_emissions_kg / 1000, 2)} t
              </div>
              <div className="mt-1 text-[11px] text-[#DCE8E2]">
                {formatNumber(data.total_monthly_emissions_kg, 0)} kg CO₂e across all companies
              </div>
            </div>

            <div className="cl-card-beige p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-[#9A5B0B]">
                <span>Suppliers / Orders / Docs</span>
                <IndianRupee className="h-4 w-4 text-[#9A5B0B]" />
              </div>
              <div className="mt-2 font-display text-2xl font-bold text-[#0B2F24] cl-tabular">
                {formatInr(data.total_supplier_spend_inr, true)}
              </div>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-[#475569]">
                <span className="flex items-center gap-1"><Package className="h-3 w-3" /> {data.total_orders} orders</span>
                <span className="flex items-center gap-1"><FileCheck2 className="h-3 w-3" /> {data.total_documents_verified}/{data.total_documents} docs verified</span>
              </div>
            </div>
          </div>

          {/* Business Directory */}
          <div className="cl-card p-5 mb-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-[#0B2F24]">
                Business Directory ({data.businesses.length})
              </h2>
              <span className="text-[11px] text-[#64748B] flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-[#00A676]" /> Read-only inspection
              </span>
            </div>
            {data.businesses.length === 0 ? (
              <p className="text-xs text-[#475569]">No businesses registered yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F2F5F1] text-[10px] font-semibold uppercase text-[#475569]">
                    <tr>
                      <th className="px-3 py-2.5">Business &amp; Company ID</th>
                      <th className="px-3 py-2.5">Owner</th>
                      <th className="px-3 py-2.5 text-right">Electricity / Spend</th>
                      <th className="px-3 py-2.5 text-right">Fuel (L/kg/SCM)</th>
                      <th className="px-3 py-2.5 text-right">Monthly CO₂e</th>
                      <th className="px-3 py-2.5 text-center">Sup / Ord / Prod</th>
                      <th className="px-3 py-2.5 text-center">CTS / Docs</th>
                      <th className="px-3 py-2.5 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {data.businesses.map((b) => (
                      <tr key={b.business_id} className="hover:bg-[#F8FAF7]">
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#0B2F24]">{b.business_name}</span>
                            <Badge variant={b.is_active ? 'teal' : 'amber'}>
                              {b.is_active ? 'Active' : 'Inactive'}
                            </Badge>
                          </div>
                          <div className="font-mono text-[10px] text-[#64748B]">
                            {b.company_id} · {b.industry_type || 'Industry unset'} · {b.city || 'City unset'}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="text-[#1F2937] font-medium">{b.owner_name || '—'}</div>
                          <div className="font-mono text-[10px] text-[#64748B]">{b.owner_email || '—'}</div>
                        </td>
                        <td className="px-3 py-3 text-right cl-tabular">
                          <div className="font-semibold text-[#0B2F24]">{formatNumber(b.electricity_kwh, 0)} kWh</div>
                          <div className="text-[10px] text-[#64748B]">{formatInr(b.energy_spend_inr)}</div>
                        </td>
                        <td className="px-3 py-3 text-right text-[10px] text-[#475569] cl-tabular">
                          <div>D: {b.diesel_litres} L · P: {b.petrol_litres} L</div>
                          <div>LPG: {b.lpg_kg} kg · PNG: {b.png_scm}</div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-[#00A676]">
                          {formatNumber(b.monthly_emissions_kg, 0)} kg
                        </td>
                        <td className="px-3 py-3 text-center text-[10px] cl-tabular">
                          <div className="font-semibold text-[#0B2F24]">
                            {b.suppliers_count} sup ({formatInr(b.total_supplier_spend_inr, true)})
                          </div>
                          <div className="text-[#64748B]">
                            {b.orders_count} ord · {b.production_quantity} {b.production_unit}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center text-[10px]">
                          <div className="font-bold text-[#0B2F24]">
                            {b.cts_score !== null ? `CTS ${b.cts_score}/100` : 'CTS —'}
                          </div>
                          <div className="text-[#64748B]">
                            {b.documents_verified_count}/{b.documents_count} verified
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <Link
                            to={`/admin/businesses/${encodeURIComponent(b.business_id)}`}
                            className="cl-btn-secondary py-1.5 px-2.5 text-[11px]"
                          >
                            <Eye className="h-3.5 w-3.5" /> View
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Activity Feeds & Admin-Only Technical Diagnostics */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="cl-card p-5">
              <h3 className="text-sm font-bold text-[#0B2F24] mb-3 flex items-center gap-1.5">
                <LogIn className="h-4 w-4 text-[#00A676]" /> Recent Login Activity
              </h3>
              {data.recent_logins.length === 0 ? (
                <p className="text-xs text-[#64748B]">No login events yet.</p>
              ) : (
                <ul className="space-y-2.5 text-xs">
                  {data.recent_logins.map((u) => (
                    <li key={u.user_id} className="flex items-center justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[#0B2F24]">{u.name || u.email}</div>
                        <div className="truncate font-mono text-[10px] text-[#64748B]">{u.email} · {u.role}</div>
                      </div>
                      <div className="text-right shrink-0 text-[10px] text-[#475569]">
                        <div className="font-bold">{u.login_count}×</div>
                        <div>{fmtTime(u.last_login_at)}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="cl-card p-5">
              <h3 className="text-sm font-bold text-[#0B2F24] mb-3 flex items-center gap-1.5">
                <Activity className="h-4 w-4 text-[#D4AF37]" /> Recent Registrations
              </h3>
              {data.recent_registrations.length === 0 ? (
                <p className="text-xs text-[#64748B]">No business registrations yet.</p>
              ) : (
                <ul className="space-y-2.5 text-xs">
                  {data.recent_registrations.map((r) => (
                    <li key={r.business_id} className="flex items-center justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[#0B2F24]">{r.business_name}</div>
                        <div className="truncate font-mono text-[10px] text-[#64748B]">{r.owner_email || r.business_id}</div>
                      </div>
                      <Badge variant={r.registration_completed ? 'teal' : 'amber'}>
                        {r.registration_completed ? 'Done' : 'Draft'}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="cl-card p-5">
              <h3 className="text-sm font-bold text-[#0B2F24] mb-3 flex items-center gap-1.5">
                <Server className="h-4 w-4 text-[#155E3B]" /> System Diagnostics (Admin Only)
              </h3>
              {data.diagnostics ? (
                <div className="space-y-2.5 text-xs">
                  <div className="rounded-lg bg-[#F8FAF7] border border-[#E2E8E4] p-3">
                    <div className="font-semibold text-[#0B2F24]">Storage Backend</div>
                    <div className="font-mono text-[11px] text-[#00A676]">
                      {data.diagnostics.storage.storage_mode}
                    </div>
                    <div className="mt-1 text-[10px] text-[#64748B]">{data.diagnostics.storage.note}</div>
                  </div>
                  <div className="rounded-lg bg-[#F8FAF7] border border-[#E2E8E4] p-3">
                    <div className="font-semibold text-[#0B2F24]">Document OCR</div>
                    <div className="text-[11px] text-[#475569]">{data.diagnostics.ocr.status_note}</div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#64748B]">Diagnostics unavailable.</p>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
