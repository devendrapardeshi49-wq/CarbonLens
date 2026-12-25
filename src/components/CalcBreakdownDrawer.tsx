import React from 'react';
import { AlertTriangle, CheckCircle2, FileText, Calculator, X } from 'lucide-react';
import { useCarbonLens } from '../context/CarbonLensContext';
import { Badge } from './ui/Badges';
import { formatNumber } from '../utils/calculations';

export const CalcBreakdownDrawer: React.FC = () => {
  const { calcDrawer, closeCalcDrawer } = useCarbonLens();

  if (!calcDrawer) return null;

  const isKg = calcDrawer.displayUnit === 'kg';

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0B2F24]/35 backdrop-blur-[1px] no-print">
      <div className="flex h-full w-full max-w-xl flex-col bg-white shadow-elevated border-l border-[#D1D5DB] cl-fade-in">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8E4] bg-[#0B2F24] px-5 py-4 text-white">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#124234] text-[#A7F3D0]">
              <Calculator className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#A7F3D0]">
                How was this calculated?
              </div>
              <h2 className="text-base font-bold leading-snug">{calcDrawer.title}</h2>
              <p className="mt-0.5 text-xs text-[#DCE8E2]/85">{calcDrawer.subtitle}</p>
            </div>
          </div>
          <button
            onClick={closeCalcDrawer}
            className="rounded-lg p-1.5 text-white/75 hover:bg-white/10 hover:text-white"
            aria-label="Close calculation drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Total Strip */}
        <div className="flex items-center justify-between border-b border-[#E2E8E4] bg-[#ECFDF5] px-5 py-3.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#155E3B]">
            Resulting Total
          </span>
          <div className="text-right">
            <span className="font-display text-2xl font-extrabold text-[#0B2F24] cl-tabular">
              {isKg
                ? `${formatNumber(calcDrawer.totalKg, 1)} kg CO₂e`
                : `${formatNumber(calcDrawer.totalKg / 1000, 2)} tCO₂e`}
            </span>
            <div className="font-mono text-[11px] text-[#0B5A42]">
              {isKg
                ? `${formatNumber(calcDrawer.totalKg / 1000, 3)} tCO₂e`
                : `${formatNumber(calcDrawer.totalKg, 0)} kg CO₂e`}
            </div>
          </div>
        </div>

        {/* Line Items */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {calcDrawer.lines.map((line, i) => (
            <div
              key={`${line.label}-${i}`}
              className="rounded-xl border border-[#E2E8E4] bg-[#F8FAF7] p-4 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-bold text-[#0B2F24]">{line.label}</div>
                {line.verificationStatus === 'VERIFIED' ? (
                  <Badge variant="teal">
                    <CheckCircle2 className="h-3 w-3" /> VERIFIED
                  </Badge>
                ) : (
                  <Badge variant="amber">
                    <AlertTriangle className="h-3 w-3" /> UNVERIFIED
                  </Badge>
                )}
              </div>

              <div className="mt-2 rounded-lg border border-[#E2E8E4] bg-white px-3 py-2 font-mono text-[11px] text-[#155E3B]">
                {line.formula}
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px]">
                <div>
                  <span className="text-[#64748B]">Quantity / Activity:</span>{' '}
                  <strong className="text-[#1F2937]">{line.quantityText}</strong>
                </div>
                <div>
                  <span className="text-[#64748B]">Factor:</span>{' '}
                  <strong className="text-[#1F2937]">{line.factorText}</strong>
                </div>
                <div className="col-span-2">
                  <span className="text-[#64748B]">Source:</span>{' '}
                  <span className="text-[#1F2937]">
                    {line.factorSource} · <strong>{line.factorVersion}</strong> ({line.factorYear})
                  </span>
                </div>
              </div>

              {line.documentRefs.length > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {line.documentRefs.map((ref) => (
                    <span
                      key={ref}
                      className="inline-flex items-center gap-1 rounded bg-white border border-[#D1D5DB] px-2 py-0.5 text-[10px] font-medium text-[#475569]"
                    >
                      <FileText className="h-2.5 w-2.5 text-[#155E3B]" /> {ref}
                    </span>
                  ))}
                </div>
              )}

              {line.note && (
                <p className="mt-2 text-[11px] text-[#64748B] italic">{line.note}</p>
              )}
            </div>
          ))}

          {calcDrawer.disclaimer && (
            <div className="rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] p-3.5 text-[11px] text-[#9A5B0B]">
              {calcDrawer.disclaimer}
            </div>
          )}
        </div>

        <div className="border-t border-[#E2E8E4] bg-white px-5 py-3 flex justify-end">
          <button onClick={closeCalcDrawer} className="cl-btn-secondary text-xs">
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
