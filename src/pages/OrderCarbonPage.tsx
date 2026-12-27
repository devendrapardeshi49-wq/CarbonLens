import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calculator,
  CheckCircle2,
  FileText,
  Loader2,
  Package,
  Printer,
  ShieldCheck,
  Trash2,
  Truck,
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
} from '../data/emissionFactors';
import { OrderCarbonRecord } from '../types';
import { Badge, PageHeader } from '../components/ui/Badges';
import { Logo } from '../components/Logo';
import { calculateOrderCarbon, formatNumber } from '../utils/calculations';

const SPLIT_COLORS = ['#0B2F24', '#00A676', '#D4AF37', '#475569'];

export const OrderCarbonPage: React.FC = () => {
  const {
    business,
    emissions,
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
  const [billetInputWeightPerPartKg, setBilletInputWeightPerPartKg] = useState('4.8');
  const [finishedWeightPerPartKg, setFinishedWeightPerPartKg] = useState('4.2');
  const [productionSharePct, setProductionSharePct] = useState('14.0');
  const [freightTonneKm, setFreightTonneKm] = useState('1200');
  // By default, certificate reflects the LIVE CURRENT FORM; clicking a saved cert views that snapshot
  const [viewingSavedId, setViewingSavedId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const todayIso = new Date().toISOString().slice(0, 10);

  // SINGLE SHARED CALCULATION driving Preview, Breakdown Modal, AND Live Certificate
  const liveCalc = useMemo(
    () =>
      calculateOrderCarbon(
        {
          quantity: Number(quantity) || 1,
          materialFactorId,
          billetInputWeightPerPartKg: Number(billetInputWeightPerPartKg) || 0,
          finishedPartWeightKg: Number(finishedWeightPerPartKg) || 0,
          productionSharePct: Number(productionSharePct) || 0,
          freightTonneKm: Number(freightTonneKm) || 0,
        },
        documents,
        emissions,
        business
      ),
    [
      quantity,
      materialFactorId,
      billetInputWeightPerPartKg,
      finishedWeightPerPartKg,
      productionSharePct,
      freightTonneKm,
      documents,
      emissions,
      business,
    ]
  );

  const savedOrder: OrderCarbonRecord | undefined = viewingSavedId
    ? orders.find((o) => o.id === viewingSavedId)
    : undefined;

  // Build unified certificate model (defaults strictly to live current form + today's date)
  const certView = useMemo(() => {
    if (savedOrder) {
      const matF = getFactorById(savedOrder.materialFactorId) ?? liveCalc.materialFactor;
      const freightKg = savedOrder.freightCo2eKg ?? 0;
      const total = savedOrder.totalOrderCo2eKg;
      const pct1 = (v: number) => (total > 0 ? Number(((v / total) * 100).toFixed(1)) : 0);
      return {
        isLiveForm: false,
        certificateNo: savedOrder.certificateNo,
        issuedDate: savedOrder.createdAt,
        buyerName: savedOrder.buyerName,
        partName: savedOrder.partName,
        partNumber: savedOrder.partNumber,
        quantity: savedOrder.quantity,
        billetWeightPerPartKg:
          savedOrder.billetInputWeightPerPartKg ?? savedOrder.materialWeightPerPartKg,
        finishedWeightPerPartKg: savedOrder.materialWeightPerPartKg,
        freightTonneKm: savedOrder.freightTonneKm ?? 0,
        productionSharePct: Number(savedOrder.productionSharePct.toFixed(1)),
        materialFactor: matF,
        electricityFactor: liveCalc.electricityFactor,
        freightFactor: liveCalc.freightFactor,
        materialCo2eKg: savedOrder.materialCo2eKg,
        electricityCo2eKg: savedOrder.electricityCo2eKg,
        fuelCo2eKg: savedOrder.fuelCo2eKg,
        freightCo2eKg: freightKg,
        totalOrderCo2eKg: total,
        perPartCo2eKg: savedOrder.perPartCo2eKg,
        materialSharePct: pct1(savedOrder.materialCo2eKg),
        electricitySharePct: pct1(savedOrder.electricityCo2eKg),
        fuelSharePct: pct1(savedOrder.fuelCo2eKg),
        freightSharePct: pct1(freightKg),
        materialDocRefs: liveCalc.materialDocRefs,
        electricityDocRefs: liveCalc.electricityDocRefs,
        fuelDocRefs: liveCalc.fuelDocRefs,
        freightDocRefs: liveCalc.freightDocRefs,
        trustScoreSnapshot: savedOrder.trustScoreSnapshot,
      };
    }

    return {
      isLiveForm: true,
      certificateNo: `CL-ORD-${todayIso.slice(0, 4)}-LIVE`,
      issuedDate: todayIso,
      buyerName: buyerName.trim() || 'Unspecified Buyer',
      partName: partName.trim() || 'Unspecified Part',
      partNumber: partNumber.trim() || 'N/A',
      quantity: liveCalc.qty,
      billetWeightPerPartKg: liveCalc.billetWeightPerPartKg,
      finishedWeightPerPartKg: liveCalc.finishedWeightPerPartKg,
      freightTonneKm: liveCalc.freightTonneKm,
      productionSharePct: liveCalc.sharePct,
      materialFactor: liveCalc.materialFactor,
      electricityFactor: liveCalc.electricityFactor,
      freightFactor: liveCalc.freightFactor,
      materialCo2eKg: liveCalc.materialCo2eKg,
      electricityCo2eKg: liveCalc.electricityCo2eKg,
      fuelCo2eKg: liveCalc.fuelCo2eKg,
      freightCo2eKg: liveCalc.freightCo2eKg,
      totalOrderCo2eKg: liveCalc.totalOrderCo2eKg,
      perPartCo2eKg: liveCalc.perPartCo2eKg,
      materialSharePct: liveCalc.materialSharePct,
      electricitySharePct: liveCalc.electricitySharePct,
      fuelSharePct: liveCalc.fuelSharePct,
      freightSharePct: liveCalc.freightSharePct,
      materialDocRefs: liveCalc.materialDocRefs,
      electricityDocRefs: liveCalc.electricityDocRefs,
      fuelDocRefs: liveCalc.fuelDocRefs,
      freightDocRefs: liveCalc.freightDocRefs,
      trustScoreSnapshot: trustScore.overall,
    };
  }, [savedOrder, liveCalc, buyerName, partName, partNumber, todayIso, trustScore.overall]);

  const handleIssueCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!buyerName.trim() || !partName.trim()) {
      notify('error', 'Missing order info', 'Enter buyer name and part name.');
      return;
    }

    const newOrder: OrderCarbonRecord = {
      id: `ord-${Date.now()}`,
      certificateNo: `CL-ORD-${todayIso.slice(0, 4)}-${String(Math.floor(1000 + Math.random() * 8999))}`,
      createdAt: todayIso,
      buyerName: buyerName.trim(),
      partName: partName.trim(),
      partNumber: partNumber.trim() || 'N/A',
      quantity: liveCalc.qty,
      materialFactorId: liveCalc.materialFactor.id,
      materialWeightPerPartKg: liveCalc.finishedWeightPerPartKg,
      billetInputWeightPerPartKg: liveCalc.billetWeightPerPartKg,
      freightTonneKm: liveCalc.freightTonneKm,
      productionSharePct: liveCalc.sharePct,
      materialCo2eKg: liveCalc.materialCo2eKg,
      electricityCo2eKg: liveCalc.electricityCo2eKg,
      fuelCo2eKg: liveCalc.fuelCo2eKg,
      freightCo2eKg: liveCalc.freightCo2eKg,
      totalOrderCo2eKg: liveCalc.totalOrderCo2eKg,
      perPartCo2eKg: liveCalc.perPartCo2eKg,
      trustScoreSnapshot: trustScore.overall,
      hasUnverifiedFactor: liveCalc.hasUnverifiedFactor,
      linkedDocumentIds: liveCalc.linkedDocumentIds,
      notes: `Allocated ${liveCalc.sharePct.toFixed(1)}% of verified monthly plant energy + ${formatNumber(liveCalc.totalBilletKg, 0)} kg billet input + ${formatNumber(liveCalc.freightTonneKm, 0)} tkm freight.`,
    };

    setIsSubmitting(true);
    try {
      const savedOrder = await addOrder(newOrder);
      setViewingSavedId(savedOrder.id);
      notify(
        'success',
        'Order Carbon Certificate issued',
        `${savedOrder.certificateNo}: ${formatNumber(savedOrder.perPartCo2eKg, 2)} kg CO₂e/part.`
      );
    } catch (err) {
      notify(
        'error',
        'Failed to issue certificate',
        err instanceof Error ? err.message : 'Unable to save order to the backend. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const openLiveBreakdown = () => {
    openCalcDrawer({
      title: `Order Carbon Breakdown: ${partName || 'Current Order'}`,
      subtitle: `${liveCalc.qty.toLocaleString('en-IN')} parts for ${buyerName || 'Buyer'} (${liveCalc.sharePct.toFixed(1)}% monthly plant share)`,
      totalKg: liveCalc.totalOrderCo2eKg,
      displayUnit: 'kg',
      lines: liveCalc.lines,
      disclaimer:
        'Single shared calculation driven by verified monthly bills/receipts (where uploaded), billet input weight per part, and tonne-km freight. Not third-party verified.',
    });
  };

  const chartData = [
    { name: 'Material', kg: Number(liveCalc.materialCo2eKg.toFixed(1)), pct: liveCalc.materialSharePct },
    { name: 'Electricity', kg: Number(liveCalc.electricityCo2eKg.toFixed(1)), pct: liveCalc.electricitySharePct },
    { name: 'Fuel', kg: Number(liveCalc.fuelCo2eKg.toFixed(1)), pct: liveCalc.fuelSharePct },
    { name: 'Freight', kg: Number(liveCalc.freightCo2eKg.toFixed(1)), pct: liveCalc.freightSharePct },
  ];

  const ve = liveCalc.verifiedEnergy;

  return (
    <div>
      <div className="no-print">
        <PageHeader
          title="Carbon per Order"
          subtitle="Calculate exact kg CO₂e per purchase order and per part from verified utility/fuel records, billet input weight, and road freight tonne-km — unified across preview, breakdown modal & certificate."
          badge="Main Feature"
          actions={
            <>
              <button onClick={openLiveBreakdown} className="cl-btn-secondary text-xs">
                <Calculator className="h-4 w-4 text-[#155E3B]" /> How was this calculated?
              </button>
              <button onClick={() => window.print()} className="cl-btn-primary text-xs">
                <Printer className="h-4 w-4" /> Export Certificate PDF
              </button>
            </>
          }
        />
      </div>

      {/* Input Form + Live Preview */}
      <div className="grid gap-6 lg:grid-cols-12 mb-6 no-print">
        <form onSubmit={handleIssueCertificate} className="cl-card p-5 sm:p-6 lg:col-span-6 space-y-4">
          <div className="flex items-center justify-between border-b border-[#E2E8E4] pb-3">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-[#155E3B]" />
              <h2 className="text-base font-bold text-[#0B2F24]">Purchase Order Details</h2>
            </div>
            {viewingSavedId && (
              <button
                type="button"
                onClick={() => setViewingSavedId(null)}
                className="text-xs font-semibold text-[#155E3B] hover:underline"
              >
                Switch cert to live form
              </button>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="cl-label">Buyer / OEM Name *</label>
              <input
                className="cl-input"
                value={buyerName}
                onChange={(e) => {
                  setBuyerName(e.target.value);
                  setViewingSavedId(null);
                }}
                required
              />
            </div>

            <div>
              <label className="cl-label">Part Name *</label>
              <input
                className="cl-input"
                value={partName}
                onChange={(e) => {
                  setPartName(e.target.value);
                  setViewingSavedId(null);
                }}
                required
              />
            </div>

            <div>
              <label className="cl-label">Part / Drawing No.</label>
              <input
                className="cl-input font-mono"
                value={partNumber}
                onChange={(e) => {
                  setPartNumber(e.target.value);
                  setViewingSavedId(null);
                }}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="cl-label">Primary Material (Factor Registry)</label>
              <select
                className="cl-input"
                value={materialFactorId}
                onChange={(e) => {
                  setMaterialFactorId(e.target.value);
                  setViewingSavedId(null);
                }}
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
                onChange={(e) => {
                  setQuantity(e.target.value);
                  setViewingSavedId(null);
                }}
                required
              />
            </div>

            <div>
              <label className="cl-label">Billet Input Weight / Part (kg) *</label>
              <input
                type="number"
                min={0}
                step="0.1"
                className="cl-input cl-tabular"
                value={billetInputWeightPerPartKg}
                onChange={(e) => {
                  setBilletInputWeightPerPartKg(e.target.value);
                  setViewingSavedId(null);
                }}
                required
              />
              <span className="text-[10px] text-[#64748B]">Used for material CO₂e (includes forging/trim loss)</span>
            </div>

            <div>
              <label className="cl-label">Finished Part Weight (kg)</label>
              <input
                type="number"
                min={0}
                step="0.1"
                className="cl-input cl-tabular"
                value={finishedWeightPerPartKg}
                onChange={(e) => {
                  setFinishedWeightPerPartKg(e.target.value);
                  setViewingSavedId(null);
                }}
              />
            </div>

            <div>
              <label className="cl-label flex items-center gap-1">
                <Truck className="h-3.5 w-3.5 text-[#475569]" /> Freight (tonne-km)
              </label>
              <input
                type="number"
                min={0}
                step="10"
                className="cl-input cl-tabular"
                value={freightTonneKm}
                onChange={(e) => {
                  setFreightTonneKm(e.target.value);
                  setViewingSavedId(null);
                }}
              />
              <span className="text-[10px] text-[#64748B]">
                × {liveCalc.freightFactor.factorKgCo2e} kg/tkm ({liveCalc.freightFactor.verificationStatus})
              </span>
            </div>

            <div className="sm:col-span-2">
              <div className="flex justify-between items-center mb-1">
                <label className="cl-label mb-0">
                  Production Share of Verified Monthly Energy (%)
                </label>
                <span className="font-mono text-xs font-bold text-[#155E3B]">
                  {liveCalc.sharePct.toFixed(1)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={100}
                step={0.5}
                value={productionSharePct}
                onChange={(e) => {
                  setProductionSharePct(e.target.value);
                  setViewingSavedId(null);
                }}
                className="w-full accent-[#00A676] cursor-pointer"
              />
              <p className="mt-1 text-[11px] text-[#64748B]">
                Allocates {liveCalc.sharePct.toFixed(1)}% of{' '}
                <strong>{formatNumber(ve.electricity.value, 0)} kWh</strong> ({ve.electricity.sourceLabel}),{' '}
                <strong>{formatNumber(ve.diesel.value, 0)} L diesel</strong>,{' '}
                <strong>{formatNumber(ve.png.value, 0)} SCM PNG</strong> &amp;{' '}
                <strong>{formatNumber(ve.lpg.value, 0)} kg LPG</strong>.
              </p>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="cl-btn-primary w-full disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Saving Certificate...
              </>
            ) : (
              <>
                <Award className="h-4 w-4" /> Save Snapshot to Issued Certificates
              </>
            )}
          </button>
        </form>

        {/* Live Output Card */}
        <div className="cl-card p-5 sm:p-6 lg:col-span-6 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-bold text-[#0B2F24]">Live Order Footprint Preview</h2>
                <p className="text-xs text-[#475569]">Split into material, electricity, fuel &amp; freight</p>
              </div>
              <Badge variant={liveCalc.materialFactor.verificationStatus === 'VERIFIED' ? 'teal' : 'amber'}>
                {liveCalc.materialFactor.verificationStatus === 'VERIFIED' ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <AlertTriangle className="h-3 w-3" />
                )}
                Material: {liveCalc.materialFactor.verificationStatus}
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
              <div className="rounded-xl bg-[#0B2F24] p-4 text-white">
                <div className="text-[10px] uppercase tracking-wide text-[#A7F3D0]">Carbon Value — Per Order</div>
                <div className="mt-1 font-display text-2xl font-bold cl-tabular">
                  {formatNumber(liveCalc.totalOrderCo2eKg, 1)} kg
                </div>
                <div className="text-[11px] text-[#DCE8E2]/80">
                  {(liveCalc.totalOrderCo2eKg / 1000).toFixed(3)} tCO₂e total
                </div>
              </div>
              <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-4">
                <div className="text-[10px] uppercase tracking-wide text-[#155E3B]">Carbon Value — Per Part</div>
                <div className="mt-1 font-display text-2xl font-bold text-[#0B2F24] cl-tabular">
                  {formatNumber(liveCalc.perPartCo2eKg, 2)} kg
                </div>
                <div className="text-[11px] text-[#0B5A42]">
                  {liveCalc.qty.toLocaleString('en-IN')} parts order
                </div>
              </div>
              <div className="rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] p-4">
                <div className="text-[10px] uppercase tracking-wide text-[#9A5B0B]">Data Quality Score (NOT CO₂e)</div>
                <div className="mt-1 font-display text-2xl font-bold text-[#0B2F24] cl-tabular">
                  {trustScore.overall} / 100
                </div>
                <div className="text-[11px] text-[#9A5B0B]">
                  {trustScore.grade} (±{trustScore.uncertaintyBandPercent}%)
                </div>
              </div>
            </div>

            <div className="mb-4 rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3 font-mono text-[11px] text-[#1F2937] space-y-1">
              <div className="font-sans text-[10px] font-bold uppercase tracking-wide text-[#475569]">
                Live Formula &amp; Inputs (Updates automatically with Business Energy)
              </div>
              <div>
                <strong>Material:</strong> {liveCalc.qty} × {liveCalc.billetWeightPerPartKg} kg × {liveCalc.materialFactor.factorKgCo2e} = <strong>{formatNumber(liveCalc.materialCo2eKg, 1)} kg</strong>
              </div>
              <div>
                <strong>Electricity:</strong> {formatNumber(ve.electricity.value, 0)} kWh × {liveCalc.sharePct.toFixed(1)}% × {liveCalc.electricityFactor.factorKgCo2e} = <strong>{formatNumber(liveCalc.electricityCo2eKg, 1)} kg</strong>
              </div>
              <div>
                <strong>Fuel:</strong> ({formatNumber(ve.diesel.value, 0)} L diesel + {formatNumber(ve.png.value, 0)} SCM PNG + {formatNumber(ve.lpg.value, 0)} kg LPG) × {liveCalc.sharePct.toFixed(1)}% = <strong>{formatNumber(liveCalc.fuelCo2eKg, 1)} kg</strong>
              </div>
              <div>
                <strong>Freight:</strong> {formatNumber(liveCalc.freightTonneKm, 0)} tkm × {liveCalc.freightFactor.factorKgCo2e} = <strong>{formatNumber(liveCalc.freightCo2eKg, 1)} kg</strong>
              </div>
            </div>

            <div className="h-[195px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 16, left: -4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#1F2937', fontWeight: 600 }} />
                  <YAxis tick={{ fontSize: 12, fill: '#475569' }} unit=" kg" />
                  <Tooltip
                    formatter={(v: number, _n: string, item: { payload?: { pct?: number } }) => [
                      `${formatNumber(v, 1)} kg CO₂e (${(item.payload?.pct ?? 0).toFixed(1)}%)`,
                      'Emissions',
                    ]}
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

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border-t border-[#E2E8E4] pt-3 text-center text-xs">
            <div>
              <div className="text-[#64748B]">Material</div>
              <div className="font-mono font-bold text-[#0B2F24]">
                {formatNumber(liveCalc.materialCo2eKg, 1)} kg
              </div>
              <div className="text-[10px] text-[#64748B]">{liveCalc.materialSharePct.toFixed(1)}%</div>
            </div>
            <div>
              <div className="text-[#64748B]">Electricity</div>
              <div className="font-mono font-bold text-[#00A676]">
                {formatNumber(liveCalc.electricityCo2eKg, 1)} kg
              </div>
              <div className="text-[10px] text-[#64748B]">{liveCalc.electricitySharePct.toFixed(1)}%</div>
            </div>
            <div>
              <div className="text-[#64748B]">Fuel</div>
              <div className="font-mono font-bold text-[#A6861E]">
                {formatNumber(liveCalc.fuelCo2eKg, 1)} kg
              </div>
              <div className="text-[10px] text-[#64748B]">{liveCalc.fuelSharePct.toFixed(1)}%</div>
            </div>
            <div>
              <div className="text-[#64748B]">Freight</div>
              <div className="font-mono font-bold text-[#475569]">
                {formatNumber(liveCalc.freightCo2eKg, 1)} kg
              </div>
              <div className="text-[10px] text-[#64748B]">{liveCalc.freightSharePct.toFixed(1)}%</div>
            </div>
          </div>
        </div>
      </div>

      {/* Saved Certificates Switcher */}
      <div className="cl-card p-4 mb-6 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-bold text-[#0B2F24]">
            Certificate Source ({orders.length} saved snapshot{orders.length === 1 ? '' : 's'})
          </h3>
          <span className="text-xs text-[#64748B]">
            Defaults to the current live form; click a saved snapshot to inspect it
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setViewingSavedId(null)}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
              !viewingSavedId
                ? 'border-[#155E3B] bg-[#ECFDF5] text-[#0B2F24]'
                : 'border-[#E2E8E4] bg-white text-[#475569] hover:border-[#00A676]'
            }`}
          >
            Live Form Certificate ({todayIso})
          </button>
          {orders.map((ord) => (
            <div
              key={ord.id}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                viewingSavedId === ord.id
                  ? 'border-[#155E3B] bg-[#ECFDF5] text-[#0B2F24]'
                  : 'border-[#E2E8E4] bg-white text-[#475569] hover:border-[#00A676]'
              }`}
            >
              <button
                onClick={() => setViewingSavedId(ord.id)}
                className="text-left focus:outline-none"
              >
                <span className="font-mono font-bold">{ord.certificateNo}</span> · {ord.partName} (
                {formatNumber(ord.perPartCo2eKg, 2)} kg/part)
              </button>
              {orders.length > 1 && (
                <button
                  onClick={() => {
                    if (viewingSavedId === ord.id) setViewingSavedId(null);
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

      {/* Printable Order Carbon Certificate — ALWAYS matches certView (live form by default) */}
      <div className="cl-card p-6 sm:p-10 bg-white print-full border-2 border-[#0B2F24]/15">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b-2 border-[#0B2F24] pb-5">
          <div>
            <Logo variant="dark" showTagline size="md" />
            <h2 className="mt-4 font-display text-2xl font-bold text-[#0B2F24]">
              Order Carbon Certificate
            </h2>
            <p className="text-xs text-[#475569] mt-0.5">
              Certificate No: <strong className="font-mono text-[#0B2F24]">{certView.certificateNo}</strong> · Issued{' '}
              <strong>{certView.issuedDate}</strong>
              {certView.isLiveForm && <span className="ml-2 text-[#155E3B] font-semibold">[Live Form Preview]</span>}
            </p>
          </div>
          <div className="rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] px-4 py-3 text-right shrink-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#9A5B0B]">
              NOT THIRD-PARTY VERIFIED
            </div>
            <div className="mt-1 flex items-center justify-end gap-1.5 text-sm font-bold text-[#0B2F24]">
              <ShieldCheck className="h-4 w-4 text-[#00A676]" />
              Trust Score: {certView.trustScoreSnapshot}/100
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
            <strong className="text-[#0B2F24]">{certView.buyerName}</strong>
          </div>
          <div>
            <span className="text-[#64748B] block">Part, Mass &amp; Quantity</span>
            <strong className="text-[#0B2F24]">
              {certView.partName} ({certView.partNumber})
            </strong>
            <div className="text-[#475569]">
              {certView.quantity.toLocaleString('en-IN')} parts · {certView.billetWeightPerPartKg} kg billet/part ·{' '}
              {certView.finishedWeightPerPartKg} kg finished
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl bg-[#0B2F24] p-5 text-white">
            <div className="text-xs uppercase tracking-wide text-[#A7F3D0]">Total Order Footprint</div>
            <div className="mt-1 font-display text-3xl font-extrabold cl-tabular">
              {formatNumber(certView.totalOrderCo2eKg, 1)} kg CO₂e
            </div>
            <div className="text-xs text-[#DCE8E2]/80 mt-0.5">
              {(certView.totalOrderCo2eKg / 1000).toFixed(3)} tonnes CO₂e
            </div>
          </div>
          <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-5">
            <div className="text-xs uppercase tracking-wide text-[#155E3B]">Footprint Per Part</div>
            <div className="mt-1 font-display text-3xl font-extrabold text-[#0B2F24] cl-tabular">
              {formatNumber(certView.perPartCo2eKg, 2)} kg CO₂e / part
            </div>
            <div className="text-xs text-[#0B5A42] mt-0.5">
              {certView.productionSharePct.toFixed(1)}% verified monthly plant energy share
            </div>
          </div>
        </div>

        <div className="mt-6 overflow-x-auto rounded-lg border border-[#E2E8E4]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F2F5F1] text-[11px] font-semibold uppercase text-[#475569]">
              <tr>
                <th className="px-4 py-2.5">Component</th>
                <th className="px-4 py-2.5">Factor Source &amp; Docs</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Share</th>
                <th className="px-4 py-2.5 text-right">kg CO₂e / Order</th>
                <th className="px-4 py-2.5 text-right">kg CO₂e / Part</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB]">
              <tr>
                <td className="px-4 py-3 font-semibold text-[#0B2F24]">
                  Material — {certView.materialFactor.name}
                  <div className="text-[10px] font-normal text-[#64748B]">
                    {certView.quantity.toLocaleString('en-IN')} × {certView.billetWeightPerPartKg} kg billet input
                  </div>
                </td>
                <td className="px-4 py-3 text-[#475569]">
                  {certView.materialFactor.source} · {certView.materialFactor.version} ({certView.materialFactor.year})
                  {certView.materialDocRefs.length > 0 && (
                    <div className="mt-1 flex items-center gap-1 text-[10px] text-[#155E3B]">
                      <FileText className="h-3 w-3 shrink-0" />
                      {certView.materialDocRefs.join(', ')}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  <Badge variant={certView.materialFactor.verificationStatus === 'VERIFIED' ? 'teal' : 'amber'}>
                    {certView.materialFactor.verificationStatus}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-right font-mono">{certView.materialSharePct.toFixed(1)}%</td>
                <td className="px-4 py-3 text-right font-mono font-bold">{formatNumber(certView.materialCo2eKg, 1)}</td>
                <td className="px-4 py-3 text-right font-mono">{formatNumber(certView.materialCo2eKg / certView.quantity, 2)}</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-[#0B2F24]">
                  Electricity ({certView.productionSharePct.toFixed(1)}% plant share)
                </td>
                <td className="px-4 py-3 text-[#475569]">
                  {certView.electricityFactor.source} · {certView.electricityFactor.version} ({certView.electricityFactor.year})
                  <div className="mt-1 text-[10px] text-[#155E3B]">
                    {certView.electricityDocRefs.join(', ')}
                  </div>
                </td>
                <td className="px-4 py-3"><Badge variant="teal">VERIFIED</Badge></td>
                <td className="px-4 py-3 text-right font-mono">{certView.electricitySharePct.toFixed(1)}%</td>
                <td className="px-4 py-3 text-right font-mono font-bold">{formatNumber(certView.electricityCo2eKg, 1)}</td>
                <td className="px-4 py-3 text-right font-mono">{formatNumber(certView.electricityCo2eKg / certView.quantity, 2)}</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-[#0B2F24]">
                  Fuel — Diesel / PNG / LPG ({certView.productionSharePct.toFixed(1)}% share)
                </td>
                <td className="px-4 py-3 text-[#475569]">
                  IPCC 2006 / UK DEFRA Conversion Factors · DEFRA 2025
                  <div className="mt-1 text-[10px] text-[#155E3B]">
                    {certView.fuelDocRefs.join(', ')}
                  </div>
                </td>
                <td className="px-4 py-3"><Badge variant="teal">VERIFIED</Badge></td>
                <td className="px-4 py-3 text-right font-mono">{certView.fuelSharePct.toFixed(1)}%</td>
                <td className="px-4 py-3 text-right font-mono font-bold">{formatNumber(certView.fuelCo2eKg, 1)}</td>
                <td className="px-4 py-3 text-right font-mono">{formatNumber(certView.fuelCo2eKg / certView.quantity, 2)}</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-semibold text-[#0B2F24]">
                  Freight — {certView.freightFactor.name}
                  <div className="text-[10px] font-normal text-[#64748B]">
                    {formatNumber(certView.freightTonneKm, 0)} tonne-km × {certView.freightFactor.factorKgCo2e} kg/tkm
                  </div>
                </td>
                <td className="px-4 py-3 text-[#475569]">
                  {certView.freightFactor.source} · {certView.freightFactor.version} ({certView.freightFactor.year})
                  {certView.freightDocRefs.length > 0 && (
                    <div className="mt-1 text-[10px] text-[#155E3B]">
                      {certView.freightDocRefs.join(', ')}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  <Badge variant={certView.freightFactor.verificationStatus === 'VERIFIED' ? 'teal' : 'amber'}>
                    {certView.freightFactor.verificationStatus}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-right font-mono">{certView.freightSharePct.toFixed(1)}%</td>
                <td className="px-4 py-3 text-right font-mono font-bold">{formatNumber(certView.freightCo2eKg, 1)}</td>
                <td className="px-4 py-3 text-right font-mono">{formatNumber(certView.freightCo2eKg / certView.quantity, 2)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="mt-6 rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] p-4 text-[11px] leading-relaxed text-[#9A5B0B]">
          <strong>Disclosure Label: NOT THIRD-PARTY VERIFIED.</strong> This Order Carbon Certificate is a
          self-declared estimate generated inside CarbonLens using verified records where available, billet input mass per part,
          and road freight tonne-km. Factors marked <strong>UNVERIFIED</strong> are secondary proxies and should be replaced
          with mill-specific EPDs for formal customer audits or CBAM/regulatory filings.
        </div>
      </div>
    </div>
  );
};
