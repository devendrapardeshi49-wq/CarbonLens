import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { CarbonLensProvider, useCarbonLens } from './context/CarbonLensContext';
import { ToastContainer } from './components/ToastContainer';
import { AppLayout } from './layouts/AppLayout';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { BusinessRegistrationPage } from './pages/BusinessRegistrationPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { OrderCarbonPage } from './pages/OrderCarbonPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { CarbonCalculatorPage } from './pages/CarbonCalculatorPage';
import { RecommendationsPage } from './pages/RecommendationsPage';
import { RoiEnginePage } from './pages/RoiEnginePage';
import { CarbonTrustScorePage } from './pages/CarbonTrustScorePage';
import { SupplierPassportPage } from './pages/SupplierPassportPage';
import { ReportsPage } from './pages/ReportsPage';
import { ActionTrackerPage } from './pages/ActionTrackerPage';
import { CarbonTwinPage } from './pages/CarbonTwinPage';
import { SettingsPage } from './pages/SettingsPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AdminBusinessDetailPage } from './pages/AdminBusinessDetailPage';

const ProtectedRoute: React.FC<{ children: React.ReactElement; adminOnly?: boolean }> = ({
  children,
  adminOnly = false,
}) => {
  const { isAuthenticated, authLoading, user } = useCarbonLens();
  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAF7] text-sm text-[#475569]">
        Loading session...
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (adminOnly && user?.role !== 'admin') {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
};

export function App() {
  return (
    <CarbonLensProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<AuthPage />} />
          <Route path="/signup" element={<AuthPage />} />
          <Route
            path="/register-business-new"
            element={
              <div className="min-h-screen bg-[#F8FAF7] px-4 py-8 sm:px-8">
                <div className="mx-auto max-w-5xl">
                  <BusinessRegistrationPage />
                </div>
              </div>
            }
          />

          {/* Protected Application Shell */}
          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route
              path="/admin"
              element={
                <ProtectedRoute adminOnly>
                  <AdminDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/businesses/:businessId"
              element={
                <ProtectedRoute adminOnly>
                  <AdminBusinessDetailPage />
                </ProtectedRoute>
              }
            />
            <Route path="/onboarding" element={<OnboardingPage />} />
            <Route path="/order-carbon" element={<OrderCarbonPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/register-business" element={<BusinessRegistrationPage />} />
            <Route path="/documents" element={<DocumentsPage />} />
            <Route path="/calculator" element={<CarbonCalculatorPage />} />
            <Route path="/recommendations" element={<RecommendationsPage />} />
            <Route path="/roi-engine" element={<RoiEnginePage />} />
            <Route path="/trust-score" element={<CarbonTrustScorePage />} />
            <Route path="/passport" element={<SupplierPassportPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/tracker" element={<ActionTrackerPage />} />
            <Route path="/carbontwin" element={<CarbonTwinPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <ToastContainer />
      </BrowserRouter>
    </CarbonLensProvider>
  );
}

export default App;
