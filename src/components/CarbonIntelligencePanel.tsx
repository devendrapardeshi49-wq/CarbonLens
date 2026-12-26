import React, { useEffect, useState } from 'react';
import { AlertTriangle, BarChart3, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useCarbonLens } from '../context/CarbonLensContext';
import { CarbonIntelligenceDto, apiGetCarbonIntelligence } from '../services/api';
import { Badge } from './ui/Badges';
import { formatNumber } from '../utils/calculations';

export const CarbonIntelligencePanel: React.FC = () => {
  const { business, user, isDemoAccount, backendHealth, emissions, documents, leakAlerts } = useCarbonLens();
  const businessId = business.businessId || user?.business_id || '';
  const canCallApi = Boolean(backendHealth && user && !isDemoAccount && businessId);

  const [data, setData] = useState<CarbonIntelligenceDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!canCallApi) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiGetCarbonIntelligence(businessId);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Intelligence endpoint unavailable.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canCallApi, businessId]);

  if (isDemoAccount) {
    const dupCount = documents.filter((d) => d.status === 'duplicate_flagged').length;
    const gapCount = documents.filter((d) => d.status === 'needs_review').length;
    const unSupCount = business.suppliers.filter((s) => !s.hasCarbonData).length;
    const totalKg = emissions.reduce((s, e) => s + e.co2eKg, 0);
    const hotspots = [...emissions]
      .sort((a, b) => b.co2eKg - a.co2eKg)
      .slice(0, 4)
      .map((e) => ({
        name: e.sourceName.split('(')[0].trim(),
        kg: Math.round(e.co2eKg * 10) / 10,
        pct: totalKg > 0 ? Math.round((e.co2eKg / totalKg) * 1000) / 10 : 0,
      }));
    return (
      <div className="mt-6 cl-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8E4] pb-3">
          <div>
            <h2 className="text-base font-bold text-[#0B2F24] flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#00A676]" />
              Carbon Intelligence, Purchase Gaps &amp; Double-Counting Engine
            </h2>
            <p className="text-xs text-[#475569]">
              Live in-browser calculation for <strong>{business.businessName}</strong> ({business.businessId}).
            </p>
          </div>
          <Badge variant="amber">DEMO DATA</Badge>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3">
            <div className="text-[#64748B]">Carbon Hotspots</div>
            <div className="mt-1 font-display text-xl font-bold text-[#0B2F24]">{emissions.length}</div>
            <div className="text-[10px] text-[#64748B]">active emission streams</div>
          </div>
          <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3">
            <div className="text-[#64748B]">Purchase Data Gaps</div>
            <div className="mt-1 font-display text-xl font-bold text-[#0B2F24]">{gapCount}</div>
            <div className="text-[10px] text-[#B91C1B]">{unSupCount} of {business.suppliers.length} suppliers missing PCF</div>
          </div>
          <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3">
            <div className="text-[#64748B]">Duplicates Blocked</div>
            <div className="mt-1 font-display text-xl font-bold text-[#0B2F24]">{dupCount}</div>
            <div className="text-[10px] text-[#00A676]">prevented from double counting</div>
          </div>
          <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3">
            <div className="text-[#64748B]">Anomaly Spikes</div>
            <div className="mt-1 font-display text-xl font-bold text-[#0B2F24]">{leakAlerts.length}</div>
            <div className="text-[10px] text-[#B45309]">flagged from 12-mo history</div>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 text-xs">
          {hotspots.map((h) => (
            <div key={h.name} className="flex items-center justify-between rounded-lg border border-[#E2E8E4] px-3 py-2">
              <span className="font-medium text-[#0B2F24] truncate">{h.name}</span>
              <span className="font-mono font-bold text-[#00A676] shrink-0 ml-2">
                {formatNumber(h.kg, 1)} kg ({h.pct}%)
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (!canCallApi) return null;

  return (
    <div className="mt-6 cl-card p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8E4] pb-3">
        <div>
          <h2 className="text-base font-bold text-[#0B2F24] flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#00A676]" />
            Carbon Intelligence, Purchase Gaps &amp; Double-Counting Engine
          </h2>
          <p className="text-xs text-[#475569]">
            Live stored-record analysis for <strong>{businessId}</strong> ({data?.analysis_mode || 'loading'}).
          </p>
        </div>
        <button onClick={load} disabled={loading} className="cl-btn-secondary py-1.5 text-xs">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-[#EFE1BE] bg-[#FFF7E6] p-3 text-xs text-[#9A5B0B]">
          Register this business in Business Profile to enable backend intelligence ({error}).
        </div>
      )}

      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3">
              <div className="text-[#64748B]">Carbon Hotspots</div>
              <div className="mt-1 font-display text-xl font-bold text-[#0B2F24]">{data.carbon_hotspots.length}</div>
              <div className="text-[10px] text-[#64748B]">active source categories</div>
            </div>
            <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3">
              <div className="text-[#64748B]">Purchase Data Gaps</div>
              <div className="mt-1 font-display text-xl font-bold text-[#0B2F24]">{data.purchase_gaps.gap_count}</div>
              <div className="text-[10px] text-[#B91C1B]">{data.purchase_gaps.high_severity_count} high severity</div>
            </div>
            <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3">
              <div className="text-[#64748B]">Double-Counting Alerts</div>
              <div className="mt-1 font-display text-xl font-bold text-[#0B2F24]">{data.double_counting.alert_count}</div>
              <div className="text-[10px] text-[#155E3B]">auto-deleted: {data.double_counting.auto_deleted_count}</div>
            </div>
            <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3">
              <div className="text-[#64748B]">Factor Warnings</div>
              <div className="mt-1 font-display text-xl font-bold text-[#9A5B0B]">{data.emission_factor_warnings.length}</div>
              <div className="text-[10px] text-[#64748B]">incomplete / UNVERIFIED</div>
            </div>
          </div>

          {data.carbon_hotspots.length > 0 && (
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.carbon_hotspots.slice(0, 6)} margin={{ left: -8, right: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} unit=" kg" />
                  <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                  <Bar dataKey="co2e_kg" name="Emissions (kg CO₂e)" fill="#00A676" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2 text-xs">
            <div className="rounded-xl border border-[#E2E8E4] p-4 space-y-2">
              <div className="font-bold text-[#0B2F24] flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-[#D4AF37]" /> Smart Purchase Gap Detector
              </div>
              {data.purchase_gaps.gaps.length === 0 ? (
                <p className="text-[#475569]">No purchase data gaps detected.</p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {data.purchase_gaps.gaps.map((g, i) => (
                    <div key={`${g.type}-${i}`} className="rounded-lg bg-[#F8FAF7] border border-[#E2E8E4] p-2.5">
                      <div className="flex items-center justify-between gap-2 font-semibold text-[#0B2F24]">
                        <span>{g.title}</span>
                        <Badge variant={g.severity === 'high' ? 'red' : g.severity === 'medium' ? 'amber' : 'slate'}>{g.severity}</Badge>
                      </div>
                      <div className="mt-0.5 text-[#475569]">{g.detail}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#E2E8E4] p-4 space-y-2">
              <div className="font-bold text-[#0B2F24] flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4 text-[#155E3B]" /> Double-Counting Prevention Alerts
              </div>
              {data.double_counting.alerts.length === 0 ? (
                <p className="text-[#475569]">No duplicate bills, uploads, overlapping periods, or duplicate claims detected.</p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {data.double_counting.alerts.map((a, i) => (
                    <div key={`${a.check_type}-${i}`} className="rounded-lg bg-[#FFF7E6] border border-[#EFE1BE] p-2.5 text-[#9A5B0B]">
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span>{a.title}</span>
                        <Badge variant="amber">{a.confidence_score}%</Badge>
                      </div>
                      <div className="mt-0.5">{a.reason}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {data.monthly_trends.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-[#E2E8E4]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F2F5F1] text-[10px] font-semibold uppercase text-[#475569]">
                  <tr>
                    <th className="px-3 py-2">Period</th>
                    <th className="px-3 py-2 text-right">Scope 1 (kg)</th>
                    <th className="px-3 py-2 text-right">Scope 2 (kg)</th>
                    <th className="px-3 py-2 text-right">Scope 3 (kg)</th>
                    <th className="px-3 py-2 text-right">Total (kg)</th>
                    <th className="px-3 py-2 text-right">Intensity (kWh/unit)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {data.monthly_trends.map((m) => (
                    <tr key={m.period}>
                      <td className="px-3 py-2 font-mono font-semibold text-[#0B2F24]">{m.period}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatNumber(m.scope_1_kg, 0)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatNumber(m.scope_2_kg, 0)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatNumber(m.scope_3_kg, 0)}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold">{formatNumber(m.total_kg, 0)}</td>
                      <td className="px-3 py-2 text-right font-mono">{m.energy_intensity_kwh_per_unit ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
};
