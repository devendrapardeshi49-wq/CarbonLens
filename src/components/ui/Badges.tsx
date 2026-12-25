import React from 'react';
import { AlertTriangle, CheckCircle2, HelpCircle } from 'lucide-react';
import { DataQualityTier, PriorityLevel, ScopeType, VerificationStatus } from '../../types';

export const Badge: React.FC<{
  children: React.ReactNode;
  variant?: 'teal' | 'forest' | 'gold' | 'amber' | 'red' | 'slate' | 'mint';
  className?: string;
}> = ({ children, variant = 'slate', className = '' }) => {
  const styles: Record<string, string> = {
    teal: 'bg-[#E6F7F1] text-[#0B5A42] border-[#A7F3D0]',
    mint: 'bg-[#ECFDF5] text-[#155E3B] border-[#A7F3D0]',
    forest: 'bg-[#0B2F24] text-white border-[#0B2F24]',
    gold: 'bg-[#FEF9E7] text-[#8C6D14] border-[#EED98C]',
    amber: 'bg-[#FFF7E6] text-[#9A5B0B] border-[#F0D49B]',
    red: 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]',
    slate: 'bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${styles[variant]} ${className}`}
    >
      {children}
    </span>
  );
};

export const QualityTierBadge: React.FC<{ tier: DataQualityTier }> = ({ tier }) => {
  if (tier === 'primary') return <Badge variant="teal">Primary Data</Badge>;
  if (tier === 'hybrid') return <Badge variant="gold">Hybrid Avg</Badge>;
  return <Badge variant="amber">Spend Proxy</Badge>;
};

export const VerificationBadge: React.FC<{ status: VerificationStatus }> = ({ status }) => {
  if (status === 'VERIFIED') {
    return (
      <Badge variant="teal">
        <CheckCircle2 className="h-3 w-3" /> VERIFIED
      </Badge>
    );
  }
  return (
    <Badge variant="amber">
      <AlertTriangle className="h-3 w-3" /> UNVERIFIED
    </Badge>
  );
};

export const ScopeBadge: React.FC<{ scope: ScopeType }> = ({ scope }) => {
  if (scope === 'Scope 1') return <Badge variant="forest">Scope 1</Badge>;
  if (scope === 'Scope 2') return <Badge variant="teal">Scope 2</Badge>;
  return <Badge variant="gold">Scope 3</Badge>;
};

export const PriorityBadge: React.FC<{ priority: PriorityLevel }> = ({ priority }) => {
  if (priority === 'Critical') return <Badge variant="red">Critical</Badge>;
  if (priority === 'High') return <Badge variant="amber">High</Badge>;
  if (priority === 'Medium') return <Badge variant="gold">Medium</Badge>;
  return <Badge variant="slate">Low</Badge>;
};

export const PageHeader: React.FC<{
  title: string;
  subtitle: string;
  badge?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, badge, actions }) => (
  <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
    <div>
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="text-2xl font-bold text-[#0B2F24] tracking-tight">{title}</h1>
        {badge && <Badge variant="gold">{badge}</Badge>}
      </div>
      <p className="mt-1 text-sm text-[#475569] max-w-2xl">{subtitle}</p>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
  </div>
);

export const StatCard: React.FC<{
  label: string;
  value: string;
  subtext?: string;
  icon: React.ReactNode;
  trend?: string;
  trendPositive?: boolean;
  accent?: 'teal' | 'forest' | 'gold' | 'beige';
  tooltip?: string;
  onClick?: () => void;
}> = ({ label, value, subtext, icon, trend, trendPositive, accent = 'teal', tooltip, onClick }) => {
  const iconBg: Record<string, string> = {
    teal: 'bg-[#E6F7F1] text-[#00A676]',
    forest: 'bg-[#0B2F24] text-[#A7F3D0]',
    gold: 'bg-[#FEF9E7] text-[#A6861E]',
    beige: 'bg-[#FFF7E6] text-[#B45309]',
  };
  return (
    <div
      onClick={onClick}
      className={`cl-card p-5 flex flex-col justify-between gap-3 ${
        onClick ? 'cursor-pointer hover:shadow-card-hover hover:border-[#00A676]/40' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#475569]">
            {label}
          </span>
          {tooltip && <InfoTooltip text={tooltip} />}
        </div>
        <div className={`flex h-9 w-9 items-center justify-center rounded-lg shrink-0 ${iconBg[accent]}`}>
          {icon}
        </div>
      </div>
      <div>
        <div className="font-display text-2xl font-bold text-[#0B2F24] cl-tabular">{value}</div>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
          {trend && (
            <span
              className={`font-semibold ${
                trendPositive ? 'text-[#00A676]' : 'text-[#B45309]'
              }`}
            >
              {trend}
            </span>
          )}
          {subtext && <span className="text-[#475569]">{subtext}</span>}
        </div>
      </div>
    </div>
  );
};

export const InfoTooltip: React.FC<{ text: string }> = ({ text }) => (
  <span className="group relative inline-flex items-center">
    <HelpCircle className="h-3.5 w-3.5 text-[#94A3B8] hover:text-[#155E3B] cursor-help" />
    <span className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-2 w-56 -translate-x-1/2 rounded-lg bg-[#0B2F24] px-3 py-2 text-[11px] font-normal leading-relaxed text-white opacity-0 shadow-elevated transition-opacity group-hover:visible group-hover:opacity-100">
      {text}
    </span>
  </span>
);

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D1D5DB] bg-[#F8FAF7] px-6 py-12 text-center">
    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#E6F7F1] text-[#155E3B]">
      {icon}
    </div>
    <h3 className="text-base font-semibold text-[#0B2F24]">{title}</h3>
    <p className="mt-1 max-w-md text-sm text-[#475569]">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);
