import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Building2,
  Calculator,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  FileBarChart2,
  FileSearch,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Play,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import { Logo } from '../components/Logo';
import { useCarbonLens } from '../context/CarbonLensContext';
import { CopilotDrawer } from '../components/CopilotDrawer';
import { CalcBreakdownDrawer } from '../components/CalcBreakdownDrawer';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

// Carbon per Order is FIRST in the sidebar per product priority
const NAV_ITEMS: NavItem[] = [
  { label: 'Carbon per Order', to: '/order-carbon', icon: Package, badge: 'MAIN' },
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { label: 'Documents', to: '/documents', icon: FileSearch },
  { label: 'Carbon Calculator', to: '/calculator', icon: Calculator },
  { label: 'CTS & Intelligence', to: '/trust-score', icon: ShieldCheck, badge: 'USP' },
  { label: 'Recommendations', to: '/recommendations', icon: Sparkles },
  { label: 'ROI Engine', to: '/roi-engine', icon: TrendingUp },
  { label: 'CarbonTwin', to: '/carbontwin', icon: SlidersHorizontal },
  { label: 'Action Tracker', to: '/tracker', icon: CheckSquare },
  { label: 'Supplier Passport', to: '/passport', icon: UserCheck },
  { label: 'Reports', to: '/reports', icon: FileBarChart2 },
  { label: 'Business Profile', to: '/register-business', icon: Building2 },
  { label: 'Settings', to: '/settings', icon: Settings },
];

export const AppLayout: React.FC = () => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { business, user, isDemoAccount, trustScore, backendHealth, setCopilotOpen, logout, notify, runFullDemoFlow } = useCarbonLens();
  const navigate = useNavigate();

  const visibleNavItems = user?.role === 'admin'
    ? [{ label: 'Admin Dashboard', to: '/admin', icon: ShieldCheck, badge: 'ADMIN' }, ...NAV_ITEMS]
    : NAV_ITEMS;

  const handleLogout = async () => {
    await logout();
    notify('info', 'Signed out', 'Session ended and local cache cleared.');
    navigate('/login');
  };

  const handleLoadDemo = () => {
    runFullDemoFlow();
    navigate('/order-carbon');
  };

  const renderNavLinks = (onSelect?: () => void) => (
    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
      {visibleNavItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onSelect}
            title={collapsed ? item.label : undefined}
            className={({ isActive }) =>
              `group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-[#155E3B] text-white shadow-sm'
                  : 'text-[#DCE8E2] hover:bg-[#124234] hover:text-white'
              }`
            }
          >
            <Icon className="h-[18px] w-[18px] shrink-0 text-[#A7F3D0] group-hover:text-white" />
            {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
            {!collapsed && item.badge && (
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${
                  item.badge === 'MAIN'
                    ? 'bg-[#00A676]/25 text-[#A7F3D0]'
                    : 'bg-[#D4AF37]/20 text-[#F3D778]'
                }`}
              >
                {item.badge}
              </span>
            )}
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen overflow-x-hidden bg-[#F8FAF7] text-[#1F2937]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 bg-[#0B2F24] text-white transition-all duration-200 border-r border-[#071F17] sticky top-0 h-screen no-print ${
          collapsed ? 'w-[74px]' : 'w-[258px]'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
          <button onClick={() => navigate('/')} className="text-left focus:outline-none">
            <Logo variant="light" collapsed={collapsed} showTagline={!collapsed} size="sm" />
          </button>
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-[#A7F3D0]/80 hover:bg-[#124234] hover:text-white"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {renderNavLinks()}

        {/* Sidebar Footer */}
        <div className="border-t border-white/10 p-3">
          {!collapsed && (
            <div className="mb-2.5 rounded-lg bg-[#124234] p-3">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#A7F3D0]">
                <span>Carbon Trust Score</span>
                <span className="font-mono text-white">{trustScore.overall}/100</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-[#00A676] transition-all duration-500"
                  style={{ width: `${trustScore.overall}%` }}
                />
              </div>
              <div className="mt-1.5 text-[10px] text-[#DCE8E2]/70">
                Data quality score (not certification)
              </div>
              <div className="mt-2 flex items-center gap-1.5 text-[10px] font-medium text-[#A7F3D0]/85 border-t border-white/10 pt-2">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    user ? 'bg-[#00A676]' : 'bg-[#D4AF37]'
                  }`}
                />
                <span className="truncate">
                  {user
                    ? `${user.email} (${user.role})`
                    : isDemoAccount
                    ? 'Illustrative Demo Account'
                    : backendHealth
                    ? 'Connected'
                    : 'Offline'}
                </span>
              </div>
            </div>
          )}
          <button
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#DCE8E2]/85 hover:bg-[#124234] hover:text-white transition-colors"
            title="Sign out"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Sign out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div
            className="fixed inset-0 bg-[#0B2F24]/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-[268px] flex-col bg-[#0B2F24] text-white shadow-elevated">
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
              <Logo variant="light" showTagline size="sm" />
              <button
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1.5 text-white/80 hover:bg-white/10"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavLinks(() => setMobileOpen(false))}
            <div className="border-t border-white/10 p-3">
              <button
                onClick={() => {
                  setMobileOpen(false);
                  handleLogout();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#DCE8E2] hover:bg-[#124234]"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[#E2E8E4] bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8 no-print">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-[#475569] hover:bg-[#F2F5F1] lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-[#0B2F24]">
                {business.businessName}
              </div>
              <div className="hidden truncate text-xs text-[#475569] sm:block">
                {business.industryType} · {business.city}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleLoadDemo}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#155E3B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#114D30] transition-colors"
              title="Parse sample bills, classify with ML model, recalculate Scope 3 & issue Order Carbon Certificate"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span className="hidden sm:inline">Load demo</span>
            </button>

            <button
              onClick={() => navigate('/trust-score')}
              className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1 text-xs font-semibold text-[#155E3B] hover:bg-[#D1FAE5] transition-colors"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#00A676]" />
              CTS {trustScore.overall}/100
            </button>

            <button
              onClick={() => setCopilotOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0B2F24] hover:border-[#00A676] hover:bg-[#ECFDF5] transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#00A676]" />
              <span className="hidden sm:inline">Copilot</span>
            </button>
          </div>
        </header>

        {/* Page Container */}
        <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-6 sm:px-6 lg:px-8 print-full">
          <div className="cl-fade-in">
            <Outlet />
          </div>
        </main>
      </div>

      <CopilotDrawer />
      <CalcBreakdownDrawer />
    </div>
  );
};
