import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useCarbonLens } from '../context/CarbonLensContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useCarbonLens();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none no-print">
      {toasts.map((t) => {
        const icon =
          t.type === 'success' ? (
            <CheckCircle2 className="h-5 w-5 text-[#00A676] shrink-0" />
          ) : t.type === 'error' ? (
            <XCircle className="h-5 w-5 text-[#DC2626] shrink-0" />
          ) : t.type === 'warning' ? (
            <AlertTriangle className="h-5 w-5 text-[#B45309] shrink-0" />
          ) : (
            <Info className="h-5 w-5 text-[#155E3B] shrink-0" />
          );
        const border =
          t.type === 'success'
            ? 'border-[#A7F3D0]'
            : t.type === 'error'
            ? 'border-[#FECACA]'
            : t.type === 'warning'
            ? 'border-[#F0D49B]'
            : 'border-[#D1D5DB]';
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border ${border} bg-white p-3.5 shadow-elevated cl-fade-in`}
          >
            {icon}
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-[#0B2F24]">{t.title}</div>
              {t.description && (
                <div className="mt-0.5 text-xs text-[#475569]">{t.description}</div>
              )}
            </div>
            <button
              onClick={() => dismissToast(t.id)}
              className="text-[#94A3B8] hover:text-[#1F2937]"
              aria-label="Close notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
