import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { AdminBusinessDetailDto, apiAdminBusinessDetail } from '../services/api';
import { Badge, PageHeader } from '../components/ui/Badges';
import { formatInr, formatNumber } from '../utils/calculations';

export const AdminBusinessDetailPage: React.FC = () => {
  const { businessId = '' } = useParams();
  const [data, setData] = useState<AdminBusinessDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiAdminBusinessDetail(businessId)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load business record.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [businessId]);

  const biz = (data?.business || {}) as Record<string, unknown>;
  const cts = (data?.trust_score || {}) as Record<string, unknown>;

  return (
    <div>
      <PageHeader
        title={String(biz.business_name || businessId || 'Business Detail')}
        subtitle="Read-only Platform Admin inspection of company identifiers, owner account, energy baseline, suppliers, orders & uploaded documents."
        badge="Read-Only View"
        actions={
          <Link to="/admin" className="cl-btn-secondary text-xs">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Directory
          </Link>
        }
      />

      {loading && <div className="cl-card p-6 text-xs text-[#475569]">Loading company details...</div>}
      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
          {error}
        </div>
      )}

      {data && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-2.5 text-xs text-[#155E3B] flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" />
            Viewing company <strong className="font-mono">{data.company_id}</strong> in strict read-only mode. No edits can be made from this screen.
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { k: 'Company ID / Business ID', v: data.company_id },
              { k: 'Owner Account', v: data.owner ? `${data.owner.name} (${data.owner.email})` : `${String(biz.owner_name || '—')} (${String(biz.email || '—')})` },
              { k: 'Owner User ID', v: data.owner?.id || String(biz.owner_user_id || '—') },
              { k: 'GSTIN', v: String(biz.gstin || '—') },
              { k: 'Udyam Number', v: String(biz.udyam_number || '—') },
              { k: 'CIN / Reg No.', v: String(biz.registration_number || '—') },
              { k: 'Industry & Category', v: `${String(biz.industry_type || '—')} (${String(biz.msme_category || '—')})` },
              { k: 'Location', v: `${String(biz.city || '—')}, ${String(biz.state || '—')}` },
              { k: 'Electricity & Tariff', v: `${formatNumber(Number(biz.electricity_kwh || 0), 0)} kWh @ ₹${Number(biz.electricity_tariff_inr || 0)}/kWh` },
              { k: 'Monthly Fuels', v: `${Number(biz.diesel_litres || 0)} L Diesel · ${Number(biz.petrol_litres || 0)} L Petrol · ${Number(biz.lpg_kg || 0)} kg LPG · ${Number(biz.png_scm || 0)} SCM PNG` },
              { k: 'Production Output', v: `${Number(biz.production_quantity || 0)} ${String(biz.production_unit || 'units')}/mo` },
              { k: 'Carbon Trust Score', v: typeof cts.overall === 'number' ? `${cts.overall} / 100` : 'Not calculated yet' },
            ].map((item) => (
              <div key={item.k} className="cl-card p-4">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">{item.k}</div>
                <div className="mt-1 text-sm font-semibold text-[#0B2F24] break-all">{item.v}</div>
              </div>
            ))}
          </div>

          <div className="cl-card p-5">
            <h2 className="text-sm font-bold text-[#0B2F24] mb-3">Suppliers ({data.suppliers.length})</h2>
            {data.suppliers.length === 0 ? (
              <p className="text-xs text-[#64748B]">No suppliers recorded for this company.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F2F5F1] text-[10px] uppercase text-[#475569]">
                    <tr>
                      <th className="px-3 py-2">Supplier</th>
                      <th className="px-3 py-2">GSTIN</th>
                      <th className="px-3 py-2">Material</th>
                      <th className="px-3 py-2 text-right">Annual Spend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {data.suppliers.map((s, idx) => (
                      <tr key={String(s.id || idx)}>
                        <td className="px-3 py-2.5 font-semibold text-[#0B2F24]">{String(s.name || '—')}</td>
                        <td className="px-3 py-2.5 font-mono text-[11px]">{String(s.gstin || '—')}</td>
                        <td className="px-3 py-2.5 text-[#475569]">{String(s.material || '—')}</td>
                        <td className="px-3 py-2.5 text-right font-mono">{formatInr(Number(s.annual_spend_inr || 0))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="cl-card p-5">
              <h2 className="text-sm font-bold text-[#0B2F24] mb-3">Documents ({data.documents.length})</h2>
              {data.documents.length === 0 ? (
                <p className="text-xs text-[#64748B]">No documents uploaded.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {data.documents.map((d, idx) => (
                    <li key={String(d.id || idx)} className="flex items-center justify-between border-b border-[#F1F5F9] pb-2">
                      <div>
                        <div className="font-semibold text-[#0B2F24]">{String(d.file_name || '—')}</div>
                        <div className="text-[10px] text-[#64748B]">
                          {String(d.category || '')} · {String(d.quantity ?? '—')} {String(d.unit || '')}
                        </div>
                      </div>
                      <Badge variant={d.review_status === 'approved' ? 'teal' : 'amber'}>
                        {String(d.review_status || 'pending')}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="cl-card p-5">
              <h2 className="text-sm font-bold text-[#0B2F24] mb-3">Orders ({data.orders.length})</h2>
              {data.orders.length === 0 ? (
                <p className="text-xs text-[#64748B]">No order certificates recorded.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {data.orders.map((o, idx) => (
                    <li key={String(o.id || idx)} className="flex items-center justify-between border-b border-[#F1F5F9] pb-2">
                      <div>
                        <div className="font-semibold text-[#0B2F24]">{String(o.part_name || '—')}</div>
                        <div className="text-[10px] text-[#64748B]">
                          {String(o.buyer_name || '')} · Qty {String(o.quantity || 0)}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-[#00A676]">
                        {formatNumber(Number(o.total_order_co2e_kg || 0), 1)} kg CO₂e
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
