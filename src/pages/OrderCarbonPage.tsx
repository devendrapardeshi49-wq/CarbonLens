import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calculator,
  CheckCircle2,
  Package,
  Printer,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useCarbonLens } from '../context/CarbonLensContext';
import {
  FACTOR_IDS,
  MATERIAL_FACTOR_OPTIONS,
  getFactorById,
  getFactorValue,
} from '../data/emissionFactors';
import { OrderCarbonRecord } from '../types';
import { Badge, PageHeader } from '../components/ui/Badges';
import { Logo } from '../components/Logo';
import { calculateCo2eKg, formatNumber } from '../utils/calculations';

const SPLIT_COLORS = ['#0B2F24', '#00A676', '#D4AF37'];

export const OrderCarbonPage: React.FC = () => {
  const {
    business,
    orders,
    addOrder,
    deleteOrder,
    documents,
    trustScore,
    openCalcDrawer,
    notify,
  } = useCarbonLens();

  const [buyerName, setBuyerName] = useState('Aditya Birla / Hindalco Vendor Desk');
  const [partName, setPartName] = useState('Forged Steering Knuckle');
  const [partNumber, setPartNumber] = useState('SKN-412-EN8');
  const [quantity, setQuantity] = useState('1000');
  const [materialFactorId, setMaterialFactorId] = useState<string>(FACTOR_IDS.STEEL_PRIMARY);
  const [weightPerPartKg, setWeightPerPartKg] = useState('4.2');
  const [productionSharePct, setProductionSharePct] = useState('14');
  const [selectedOrderId, setSelectedOrderId] = useState<string>(orders[0]?.id ?? '');

  const elecFactor = getFactorById(FACTOR_IDS.ELECTRICITY_CEA_V22)!;
  const dieselFactor = getFactorById(FACTOR_IDS.DIESEL)!;
  const pngFactor = getFactorById(FACTOR_IDS.PNG)!;
  const lpgFactor = getFactorById(FACTOR_IDS.LPG)!;

  const liveCalc = useMemo(() => {
    const qty = Math.max(1, Number(quantity) || 1);
    const wt = Math.max(0, Number(weightPerPartKg) || 0);
    const share = Math.min(100, Math.max(0, Number(productionSharePct) || 0)) / 100;
    const matF = getFactorById(materialFactorId) ?? MATERIAL_FACTOR_OPTIONS[0];

    const totalMatKg = qty * wt;
    const materialCo2eKg = calculateCo2eKg(totalMatKg, matF.factorKgCo2e);

    const plantMonthlyElecKwh = business.monthlyElectricityKwh;
    const allocatedElecKwh = plantMonthlyElecKwh * share;
    const electricityCo2eKg = calculateCo2eKg(allocatedElecKwh, elecFactor.factorKgCo2e);

    const monthlyDieselKg = calculateCo2eKg(business.monthlyDieselLitres, dieselFactor.factorKgCo2e);
    const monthlyPngKg = calculateCo2eKg(business.monthlyPngScm, pngFactor.factorKgCo2e);
    const monthlyLpgKg = calculateCo2eKg(business.monthlyLpgKg, lpgFactor.factorKgCo2e);
    const fuelCo2eKg = (monthlyDieselKg + monthlyPngKg + monthlyLpgKg) * share;

    const totalOrderCo2eKg = materialCo2eKg + electricityCo2eKg + fuelCo2eKg;
    const perPartCo2eKg = totalOrderCo2eKg / qty;

    return {
      qty,
      wt,
      sharePct: share * 100,
      matF,
      totalMatKg,
      allocatedElecKwh,
      materialCo2eKg,
      electricityCo2eKg,
      fuelCo2eKg,
      totalOrderCo2eKg,
      perPartCo2eKg,
      monthlyDieselKg: monthlyDieselKg * share,
      monthlyPngKg: monthlyPngKg * share,
      monthlyLpgKg: monthlyLpgKg * share,
    };
  }, [quantity, weightPerPartKg, productionSharePct, materialFactorId, business, elecFactor, dieselFactor, pngFactor, lpgFactor]);

  const activeOrder: OrderCarbonRecord | undefined =
    orders.find((o) => o.id === selectedOrderId) ?? orders[0];

  const handleIssueCertificate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!buyerName.trim() || !partName.trim()) {
      notify('error', 'Missing order info', 'Enter buyer name and part name.');
      return;
    }

    const linkedDocIds = documents
      .filter((d) => d.status !== 'duplicate_flagged' && d.category !== 'supplier_document')
      .slice(0, 5)
      .map((d) => d.id);

    const newOrder: OrderCarbonRecord = {
      id: `ord-${Date.now()}`,
      certificateNo: `CL-ORD-2026-${String(Math.floor(1000 + Math.random() * 8999))}`,
      createdAt: new Date().toISOString().slice(0, 10),
      buyerName: buyerName.trim(),
      partName: partName.trim(),
      partNumber: partNumber.trim() || 'N/A',
      quantity: liveCalc.qty,
      materialFactorId: liveCalc.matF.id,
      materialWeightPerPartKg: liveCalc.wt,
      productionSharePct: liveCalc.sharePct,
      materialCo2eKg: liveCalc.materialCo2eKg,
      electricityCo2eKg: liveCalc.electricityCo2eKg,
      fuelCo2eKg: liveCalc.fuelCo2eKg,
      totalOrderCo2eKg: liveCalc.totalOrderCo2eKg,
      perPartCo2eKg: liveCalc.perPartCo2eKg,
      trustScoreSnapshot: trustScore.overall,
      hasUnverifiedFactor: liveCalc.matF.verificationStatus === 'UNVERIFIED',
      linkedDocumentIds: linkedDocIds,
      notes: `Allocated ${liveCalc.sharePct}% of monthly plant electricity & fuel plus ${formatNumber(liveCalc.totalMatKg, 0)} kg raw material.`,
    };

    addOrder(newOrder);
    setSelectedOrderId(newOrder.id);
    notify(
      'success',
      'Order Carbon Certificate issued',
      `${newOrder.certificateNo}: ${formatNumber(newOrder.perPartCo2eKg, 2)} kg CO₂e/part.`
    );
  };

  const openLiveBreakdown = () => {
    const elecDocs = documents.filter((d) => d.category === 'electricity_bill' && d.status !== 'duplicate_flagged').map((d) => d.fileName);
    const fuelDocs = documents.filter((d) => d.category === 'fuel_receipt' && d.status !== 'duplicate_flagged').map((d) => d.fileName);
    const invDocs = documents.filter((d) => d.category === 'purchase_invoice' && d.status !== 'duplicate_flagged').map((d) => d.fileName);

    openCalcDrawer({
      title: `Order Carbon Breakdown: ${partName}`,
      subtitle: `${liveCalc.qty.toLocaleString('en-IN')} parts for ${buyerName} (${liveCalc.sharePct}% monthly plant share)`,
      totalKg: liveCalc.totalOrderCo2eKg,
      displayUnit: 'kg',
      lines: [
        {
          label: `Material — ${liveCalc.matF.name}`,
          formula: `${formatNumber(liveCalc.qty, 0)} × ${liveCalc.wt} kg × ${liveCalc.matF.factorKgCo2e} kg CO₂e/kg = ${formatNumber(liveCalc.materialCo2eKg, 1)} kg CO₂e`,
          quantityText: `${formatNumber(liveCalc.totalMatKg, 1)} kg`,
          factorText: `${liveCalc.matF.factorKgCo2e} kg CO₂e/${liveCalc.matF.unit}`,
          factorSource: liveCalc.matF.source,
          factorVersion: liveCalc.matF.version,
          factorYear: liveCalc.matF.year,
          verificationStatus: liveCalc.matF.verificationStatus,
          resultKg: liveCalc.materialCo2eKg,
          documentRefs: invDocs.slice(0, 3),
        },
        {
          label: `Electricity — Allocated ${liveCalc.sharePct}% of monthly grid use`,
          formula: `${formatNumber(business.monthlyElectricityKwh, 0)} kWh × ${liveCalc.sharePct}% × ${elecFactor.factorKgCo2e} = ${formatNumber(liveCalc.electricityCo2eKg, 1)} kg CO₂e`,
          quantityText: `${formatNumber(liveCalc.allocatedElecKwh, 0)} kWh`,
          factorText: `${elecFactor.factorKgCo2e} kg CO₂e/${elecFactor.unit}`,
          factorSource: elecFactor.source,
          factorVersion: elecFactor.version,
          factorYear: elecFactor.year,
          verificationStatus: elecFactor.verificationStatus,
          resultKg: liveCalc.electricityCo2eKg,
          documentRefs: elecDocs.slice(0, 2),
        },
        {
          label: `Fuels — Allocated ${liveCalc.sharePct}% of Diesel + PNG + LPG`,
          formula: `(${formatNumber(business.monthlyDieselLitres, 0)} L × ${dieselFactor.factorKgCo2e} + ${formatNumber(business.monthlyPngScm, 0)} SCM × ${pngFactor.factorKgCo2e} + ${formatNumber(business.monthlyLpgKg, 0)} kg × ${lpgFactor.factorKgCo2e}) × ${liveCalc.sharePct}% = ${formatNumber(liveCalc.fuelCo2eKg, 1)} kg CO₂e`,
          quantityText: `Diesel + PNG + LPG (${liveCalc.sharePct}% share)`,
          factorText: `Single-registry IPCC/DEFRA factors`,
          factorSource: dieselFactor.source,
          factorVersion: dieselFactor.version,
          factorYear: dieselFactor.year,
          verificationStatus: 'VERIFIED',
          resultKg: liveCalc.fuelCo2eKg,
          documentRefs: fuelDocs.slice(0, 2),
        },
      ],
      disclaimer:
        'Self-declared illustrative calculation using single-source factors. Not third-party verified or an ISO 14067 / audited PCF certificate.',
    });
  };

  const chartData = [
    { name: 'Material', kg: Number(liveCalc.materialCo2eKg.toFixed(1)) },
    { name: 'Electricity', kg: Number(liveCalc.electricityCo2eKg.toFixed(1)) },
    { name: 'Fuel', kg: Number(liveCalc.fuelCo2eKg.toFixed(1)) },
  ];

  const activeMatFactor = activeOrder ? getFactorById(activeOrder.materialFactorId) : undefined;

  return (
    <div>
      <div className="no-print">
        <PageHeader
          title="Carbon per Order"
          subtitle="Calculate exact kg CO₂e per purchase order and per part for your buyer — split into material, electricity, and fuel with a print-ready Order Carbon Certificate."
          badge="Main Feature"
          actions={
            <>
              <button onClick={openLiveBreakdown} className="cl-btn-secondary text-xs">
                <Calculator className="h-4 w-4 text-[#155E3B]" /> How was this calculated?
              </button>
              <button
                onClick={() => window.print()}
                disabled={!activeOrder}
                className="cl-btn-primary text-xs"
              >
                <Printer className="h-4 w-4" /> Export Certificate PDF
              </button>
            </>
          }
        />
      </div>

      {/* Input Form + Live Preview (hidden when printing certificate) */}
      <div className="grid gap-6 lg:grid-cols-12 mb-6 no-print">
        <form onSubmit={handleIssueCertificate} className="cl-card p-5 sm:p-6 lg:col-span-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-[#E2E8E4] pb-3">
            <Package className="h-4 w-4 text-[#155E3B]" />
            <h2 className="text-base font-bold text-[#0B2F24]">Purchase Order Details</h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="cl-label">Buyer / OEM Name *</label>
              <input
                className="cl-input"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="cl-label">Part Name *</label>
              <input
                className="cl-input"
                value={partName}
                onChange={(e) => setPartName(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="cl-label">Part / Drawing No.</label>
              <input
                className="cl-input font-mono"
                value={partNumber}
                onChange={(e) => setPartNumber(e.target.value)}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="cl-label">Primary Material (Factor Registry)</label>
              <select
                className="cl-input"
                value={materialFactorId}
                onChange={(e) => setMaterialFactorId(e.target.value)}
              >
                {MATERIAL_FACTOR_OPTIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} — {f.factorKgCo2e} kg/{f.unit} [{f.verificationStatus}]
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="cl-label">Order Quantity (parts) *</label>
              <input
                type="number"
                min={1}
                className="cl-input cl-tabular"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="cl-label">Material Weight / Part (kg) *</label>
              <input
                type="number"
                min={0}
                step="0.1"
                className="cl-input cl-tabular"
                value={weightPerPartKg}
                onChange={(e) => setWeightPerPartKg(e.target.value)}
                required
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex justify-between items-center mb-1">
                <label className="cl-label mb-0">
                  Production Share of Monthly Plant Energy (%)
                </label>
                <span className="font-mono text-xs font-bold text-[#155E3B]">
                  {liveCalc.sharePct.toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={100}
                step={1}
                value={productionSharePct}
                onChange={(e) => setProductionSharePct(e.target.value)}
                className="w-full accent-[#00A676] cursor-pointer"
              />
              <p className="mt-1 text-[11px] text-[#64748B]">
                Allocates {liveCalc.sharePct.toFixed(0)}% of {formatNumber(business.monthlyElectricityKwh, 0)} kWh &amp; monthly Diesel/PNG/LPG to this order.
              </p>
            </div>
          </div>

          <button type="submit" className="cl-btn-primary w-full">
            <Award className="h-4 w-4" /> Save &amp; Issue Order Carbon Certificate
          </button>
        </form>

        {/* Live Output Card */}
        <div className="cl-card p-5 sm:p-6 lg:col-span-6 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-bold text-[#0B2F24]">Live Order Footprint Preview</h2>
                <p className="text-xs text-[#475569]">Split into material, electricity &amp; fuel</p>
              </div>
              <Badge variant={liveCalc.matF.verificationStatus === 'VERIFIED' ? 'teal' : 'amber'}>
                {liveCalc.matF.verificationStatus === 'VERIFIED' ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <AlertTriangle className="h-3 w-3" />
                )}
                Material: {liveCalc.matF.verificationStatus}
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="rounded-xl bg-[#0B2F24] p-4 text-white">
                <div className="text-[11px] uppercase tracking-wide text-[#A7F3D0]">Per Order</div>
                <div className="mt-1 font-display text-2xl sm:text-3xl font-bold cl-tabular">
                  {formatNumber(liveCalc.totalOrderCo2eKg, 0)} kg
                </div>
                <div className="text-xs text-[#DCE8E2]/80">
                  {(liveCalc.totalOrderCo2eKg / 1000).toFixed(2)} tCO₂e total
                </div>
              </div>
              <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-4">
                <div className="text-[11px] uppercase tracking-wide text-[#155E3B]">Per Part</div>
                <div className="mt-1 font-display text-2xl sm:text-3xl font-bold text-[#0B2F24] cl-tabular">
                  {formatNumber(liveCalc.perPartCo2eKg, 2)} kg
                </div>
                <div className="text-xs text-[#0B5A42]">
                  CTS {trustScore.overall}/100 · ±{trustScore.uncertaintyBandPercent}%
                </div>
              </div>
            </div>

            <div className="h-[195px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 16, left: -4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis dataKey="name" tick={{ fontSize: 13, fill: '#1F2937', fontWeight: 600 }} />
                  <YAxis tick={{ fontSize: 12, fill: '#475569' }} unit=" kg" />
                  <Tooltip
                    formatter={(v: number) => [`${formatNumber(v, 1)} kg CO₂e`, 'Emissions']}
                    contentStyle={{ borderRadius: 8, fontSize: 13 }}
                  />
                  <Bar dataKey="kg" name="kg CO₂e" radius={[6, 6, 0, 0]}>
                    {chartData.map((d, i) => (
                      <Cell key={d.name} fill={SPLIT_COLORS[i]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 border-t border-[#E2E8E4] pt-3 text-center text-xs">
            <div>
              <div className="text-[#64748B]">Material</div>
              <div className="font-mono font-bold text-[#0B2F24]">
                {formatNumber(liveCalc.materialCo2eKg, 0)} kg
              </div>
            </div>
            <div>
              <div className="text-[#64748B]">Electricity</div>
              <div className="font-mono font-bold text-[#00A676]">
                {formatNumber(liveCalc.electricityCo2eKg, 0)} kg
              </div>
            </div>
            <div>
              <div className="text-[#64748B]">Fuel</div>
              <div className="font-mono font-bold text-[#A6861E]">
                {formatNumber(liveCalc.fuelCo2eKg, 0)} kg
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Saved Certificates Switcher (no-print) */}
      {orders.length > 0 && (
        <div className="cl-card p-4 mb-6 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold text-[#0B2F24]">
              Issued Order Certificates ({orders.length})
            </h3>
            <span className="text-xs text-[#64748B]">Click a certificate to preview or print as PDF</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {orders.map((ord) => (
              <div
                key={ord.id}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                  activeOrder?.id === ord.id
                    ? 'border-[#155E3B] bg-[#ECFDF5] text-[#0B2F24]'
                    : 'border-[#E2E8E4] bg-white text-[#475569] hover:border-[#00A676]'
                }`}
              >
                <button
                  onClick={() => setSelectedOrderId(ord.id)}
                  className="text-left focus:outline-none"
                >
                  <span className="font-mono font-bold">{ord.certificateNo}</span> · {ord.partName} (
                  {formatNumber(ord.perPartCo2eKg, 2)} kg/part)
                </button>
                {orders.length > 1 && (
                  <button
                    onClick={() => {
                      deleteOrder(ord.id);
                      notify('info', 'Certificate deleted', ord.certificateNo);
                    }}
                    className="text-[#94A3B8] hover:text-[#B91C1B]"
                    aria-label="Delete certificate"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Printable Order Carbon Certificate */}
      {activeOrder && (
        <div className="cl-card p-6 sm:p-10 bg-white print-full border-2 border-[#0B2F24]/15">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b-2 border-[#0B2F24] pb-5">
            <div>
              <Logo variant="dark" showTagline size="md" />
              <h2 className="mt-4 font-display text-2xl font-bold text-[#0B2F24]">
                Order Carbon Certificate
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Certificate No: <strong className="font-mono text-[#0B2F24]">{activeOrder.certificateNo}</strong> · Issued {activeOrder.createdAt}
              </p>
            </div>
            <div className="rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] px-4 py-3 text-right shrink-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#9A5B0B]">
                NOT THIRD-PARTY VERIFIED
              </div>
              <div className="mt-1 flex items-center justify-end gap-1.5 text-sm font-bold text-[#0B2F24]">
                <ShieldCheck className="h-4 w-4 text-[#00A676]" />
                Trust Score: {activeOrder.trustScoreSnapshot}/100
              </div>
              <div className="text-[10px] text-[#9A5B0B]">Self-declared MSME estimate</div>
            </div>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3 text-xs rounded-xl border border-[#E2E8E4] bg-[#F8FAF7] p-4">
            <div>
              <span className="text-[#64748B] block">Supplier</span>
              <strong className="text-[#0B2F24]">{business.businessName}</strong>
              <div className="font-mono text-[10px] text-[#64748B]">{business.gstin}</div>
            </div>
            <div>
              <span className="text-[#64748B] block">Buyer</span>
              <strong className="text-[#0B2F24]">{activeOrder.buyerName}</strong>
            </div>
            <div>
              <span className="text-[#64748B] block">Part &amp; Quantity</span>
              <strong className="text-[#0B2F24]">
                {activeOrder.partName} ({activeOrder.partNumber})
              </strong>
              <div className="text-[#475569]">
                {activeOrder.quantity.toLocaleString('en-IN')} parts · {activeOrder.materialWeightPerPartKg} kg/part
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl bg-[#0B2F24] p-5 text-white">
              <div className="text-xs uppercase tracking-wide text-[#A7F3D0]">
                Total Order Footprint
              </div>
              <div className="mt-1 font-display text-3xl font-extrabold cl-tabular">
                {formatNumber(activeOrder.totalOrderCo2eKg, 1)} kg CO₂e
              </div>
              <div className="text-xs text-[#DCE8E2]/80 mt-0.5">
                {(activeOrder.totalOrderCo2eKg / 1000).toFixed(3)} tonnes CO₂e
              </div>
            </div>
            <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-5">
              <div className="text-xs uppercase tracking-wide text-[#155E3B]">
                Footprint Per Part
              </div>
              <div className="mt-1 font-display text-3xl font-extrabold text-[#0B2F24] cl-tabular">
                {formatNumber(activeOrder.perPartCo2eKg, 2)} kg CO₂e / part
              </div>
              <div className="text-xs text-[#0B5A42] mt-0.5">
                {activeOrder.productionSharePct}% monthly plant energy share
              </div>
            </div>
          </div>

          <div className="mt-6 overflow-x-auto rounded-lg border border-[#E2E8E4]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F2F5F1] text-[11px] font-semibold uppercase text-[#475569]">
                <tr>
                  <th className="px-4 py-2.5">Component</th>
                  <th className="px-4 py-2.5">Factor Source &amp; Version</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">kg CO₂e / Order</th>
                  <th className="px-4 py-2.5 text-right">kg CO₂e / Part</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                <tr>
                  <td className="px-4 py-3 font-semibold text-[#0B2F24]">
                    Material ({activeMatFactor?.name ?? 'Raw Material'})
                  </td>
                  <td className="px-4 py-3 text-[#475569]">
                    {activeMatFactor?.source} · {activeMatFactor?.version} ({activeMatFactor?.year})
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={activeMatFactor?.verificationStatus === 'VERIFIED' ? 'teal' : 'amber'}>
                      {activeMatFactor?.verificationStatus ?? 'UNVERIFIED'}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-bold">
                    {formatNumber(activeOrder.materialCo2eKg, 1)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono">
                    {formatNumber(activeOrder.materialCo2eKg / activeOrder.quantity, 2)}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-[#0B2F24]">
                    Electricity ({activeOrder.productionSharePct}% plant share)
                  </td>
                  <td className="px-4 py-3 text-[#475569]">
                    {elecFactor.source} · {elecFactor.version} ({elecFactor.year})
                  </td>
                  <td className="px-4 py-3"><Badge variant="teal">VERIFIED</Badge></td>
                  <td className="px-4 py-3 text-right font-mono font-bold">
                    {formatNumber(activeOrder.electricityCo2eKg, 1)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono">
                    {formatNumber(activeOrder.electricityCo2eKg / activeOrder.quantity, 2)}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-[#0B2F24]">
                    Fuel — Diesel / PNG / LPG ({activeOrder.productionSharePct}% share)
                  </td>
                  <td className="px-4 py-3 text-[#475569]">
                    {dieselFactor.source} · {dieselFactor.version} ({dieselFactor.year})
                  </td>
                  <td className="px-4 py-3"><Badge variant="teal">VERIFIED</Badge></td>
                  <td className="px-4 py-3 text-right font-mono font-bold">
                    {formatNumber(activeOrder.fuelCo2eKg, 1)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono">
                    {formatNumber(activeOrder.fuelCo2eKg / activeOrder.quantity, 2)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-6 rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] p-4 text-[11px] leading-relaxed text-[#9A5B0B]">
            <strong>Disclosure Label: NOT THIRD-PARTY VERIFIED.</strong> This Order Carbon Certificate is a
            self-declared estimate generated inside CarbonLens using activity inputs provided by {business.businessName}.
            Material proxy factors marked <strong>UNVERIFIED</strong> should be replaced with mill-specific EPDs for
            formal customer audits or CBAM/regulatory filings.
          </div>
        </div>
      )}
    </div>
  );
};
