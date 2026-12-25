import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { CarbonLensProvider } from './context/CarbonLensContext';
import { ToastContainer } from './components/ToastContainer';
import { AppLayout } from './layouts/AppLayout';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { BusinessRegistrationPage } from './pages/BusinessRegistrationPage';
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

export function App() {
  return (
    <CarbonLensProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<AuthPage />} />
          <Route path="/signup" element={<AuthPage />} />

          {/* Main Application Shell */}
          <Route element={<AppLayout />}>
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
