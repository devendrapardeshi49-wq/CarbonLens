import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, Brain, RefreshCw, TrendingUp } from 'lucide-react';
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
import {
  MlAnomalyResponse,
  MlForecastResponse,
  MlRegistryResponse,
  apiGetModelPerformance,
  apiRunAnomalyDetection,
  apiRunDuplicateDetection,
  apiRunForecast,
} from '../services/api';
import { Badge } from './ui/Badges';

export const MlIntelligencePanel: React.FC = () => {
  const { backendHealth, user, isDemoAccount, monthlyMetrics, business, documents, notify } = useCarbonLens();
  const canCallApi = Boolean(backendHealth && user && !isDemoAccount);
  const [registry, setRegistry] = useState<MlRegistryResponse | null>(null);
  const [anomaly, setAnomaly] = useState<MlAnomalyResponse | null>(null);
  const [forecast, setForecast] = useState<MlForecastResponse | null>(null);
  const [dupCount, setDupCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const loadMl = async () => {
    if (!canCallApi || monthlyMetrics.length === 0) return;
    setLoading(true);
    try {
      const [regRes, anomRes, fcstRes, dupRes] = await Promise.all([
        apiGetModelPerformance(),
        apiRunAnomalyDetection(
          monthlyMetrics.map((m, idx) => ({
            label: m.month,
            electricity_kwh: m.electricityKwh,
            diesel_litres: m.dieselLitres,
            production_quantity: Math.max(10, business.productionOutputMonthly || 42),
            prev_month_electricity_kwh: idx > 0 ? monthlyMetrics[idx - 1].electricityKwh : m.electricityKwh,
            industry_category: business.industryType,
          }))
        ),
        // Pass daily-scaled kWh history derived from last 9 monthly averages for demo forecast
        apiRunForecast(
          monthlyMetrics.slice(-9).map((m) => Number((m.electricityKwh / 30).toFixed(1))),
          12,
          4
        ),
        apiRunDuplicateDetection(
          documents.map((d) => ({
            id: d.id,
            file_name: d.fileName,
            vendor_name: d.vendorName,
            invoice_number: d.invoiceNumber,
            amount_inr: d.amountInr,
            reporting_period: d.reportingPeriod,
          }))
        ),
      ]);
      setRegistry(regRes);
      setAnomaly(anomRes);
      setForecast(fcstRes);
      setDupCount(dupRes.suspected_duplicate_pairs);
    } catch (err) {
      notify('warning', 'ML Intelligence unavailable', err instanceof Error ? err.message : 'Start FastAPI backend.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (canCallApi) {
      loadMl();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canCallApi, documents.length]);

  if (isDemoAccount) {
    return (
      <div className="cl-card mt-6 p-5 border-[#EFE1BE] bg-[#FFF7E6]/60">
        <div className="flex items-center gap-2 text-sm font-bold text-[#0B2F24]">
          <Brain className="h-4 w-4 text-[#B45309]" />
          Demo Mode — Live ML Backend Disabled
        </div>
        <p className="mt-1 text-xs text-[#475569]">
          Sign in to a real business account to run live authenticated IsolationForest anomaly detection, forecasting, and duplicate detection against your saved records.
        </p>
      </div>
    );
  }

  if (!canCallApi) {
    return (
      <div className="cl-card mt-6 p-5 border-[#EFE1BE] bg-[#FFF7E6]/60">
        <div className="flex items-center gap-2 text-sm font-bold text-[#0B2F24]">
          <Brain className="h-4 w-4 text-[#B45309]" />
          AI/ML Intelligence Backend Offline
        </div>
        <p className="mt-1 text-xs text-[#475569]">
          Start the FastAPI backend on port <code className="font-mono">8000</code> to view live trained IsolationForest anomaly detection, UCI Steel forecasting, fuzzy duplicate checks, and model evaluation metrics.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Brain className="h-5 w-5 text-[#155E3B]" />
          <h2 className="text-lg font-bold text-[#0B2F24]">Live AI/ML Intelligence Layer</h2>
          <Badge variant="gold">ML PREDICTIONS</Badge>
          {dupCount !== null && (
            <Badge variant={dupCount > 0 ? 'red' : 'teal'}>
              Fuzzy Dup Pairs: {dupCount}
            </Badge>
          )}
        </div>
        <button
          onClick={loadMl}
          disabled={loading}
          className="cl-btn-secondary py-1.5 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Re-run ML Checks
        </button>
      </div>

      {/* Anomaly Detection + 7-Day Forecast */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="cl-card p-5 lg:col-span-6">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#B45309]" />
              <h3 className="text-sm font-bold text-[#0B2F24]">
                Energy Anomaly Detection ({anomaly?.model_algorithm ?? 'IsolationForest'})
              </h3>
            </div>
            <Badge variant={anomaly && anomaly.anomaly_count > 0 ? 'amber' : 'teal'}>
              {anomaly?.anomaly_count ?? 0} flagged / {anomaly?.total_checked ?? 0}
            </Badge>
          </div>
          <p className="text-[11px] text-[#9A5B0B] bg-[#FFF7E6] border border-[#EFE1BE] rounded-lg px-3 py-2 mb-3">
            {anomaly?.training_note ?? 'Trained on SYNTHETIC Indian MSME activity records.'}
          </p>
          <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
            {(anomaly?.results ?? [])
              .filter((r) => r.status === 'anomalous')
              .map((r) => (
                <div key={r.label} className="rounded-lg border border-[#EFE1BE] bg-[#FFF7E6]/50 p-3 text-xs">
                  <div className="flex items-center justify-between font-bold text-[#0B2F24]">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 text-[#B45309]" />
                      {r.label}
                    </span>
                    <Badge variant="amber">Risk {r.anomaly_score}/100</Badge>
                  </div>
                  <p className="mt-1 text-[#475569]">{r.explanation}</p>
                </div>
              ))}
            {anomaly && anomaly.anomaly_count === 0 && (
              <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs text-[#155E3B]">
                All monthly observations are within the expected intensity band.
              </div>
            )}
          </div>
        </div>

        <div className="cl-card p-5 lg:col-span-6">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#00A676]" />
              <h3 className="text-sm font-bold text-[#0B2F24]">
                7-Day Load Forecast ({forecast?.model_algorithm ?? 'LinearRegression'})
              </h3>
            </div>
            {forecast?.test_r2 !== undefined && (
              <Badge variant="teal">R² {forecast.test_r2.toFixed(2)} (UCI Steel)</Badge>
            )}
          </div>
          {forecast?.status === 'ok' ? (
            <>
              <div className="h-[190px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={forecast.predictions.map((p) => ({
                      day: `D+${p.step_day}`,
                      kwh: p.predicted_kwh,
                    }))}
                    margin={{ left: -8, right: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                    <XAxis dataKey="day" tick={{ fontSize: 12, fill: '#1F2937' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip formatter={(v: number) => [`${v} kWh`, 'Predicted']} />
                    <Bar dataKey="kwh" name="Predicted kWh/day" fill="#00A676" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-[11px] text-[#64748B]">{forecast.limitations}</p>
            </>
          ) : (
            <div className="text-xs text-[#475569]">{forecast?.message ?? 'Loading forecast...'}</div>
          )}
        </div>
      </div>

      {/* Model Performance Registry */}
      {registry && (
        <div className="cl-card p-5">
          <h3 className="text-sm font-bold text-[#0B2F24] mb-3">
            Trained Model Performance Registry (Live from <code className="font-mono">GET /api/ml/model-performance</code>)
          </h3>
          <div className="grid gap-4 md:grid-cols-2 text-xs">
            <div className="rounded-xl border border-[#E2E8E4] bg-[#F8FAF7] p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[#0B2F24]">Anomaly Detection</strong>
                <Badge variant="gold">SYNTHETIC EVAL</Badge>
              </div>
              <div>Selected: <strong>{registry.models.anomaly_detection.selected_algorithm}</strong></div>
              <div className="font-mono text-[11px] text-[#155E3B]">
                Precision: {registry.models.anomaly_detection.selected_metrics.precision} · Recall:{' '}
                {registry.models.anomaly_detection.selected_metrics.recall} · F1:{' '}
                {registry.models.anomaly_detection.selected_metrics.f1_score}
              </div>
              <div className="text-[11px] text-[#64748B]">
                UCI Steel unsupervised check: {registry.models.anomaly_detection.unsupervised_uci_steel_check?.flagged_days_at_5pct} /{' '}
                {registry.models.anomaly_detection.unsupervised_uci_steel_check?.days_analyzed} days flagged (no ground-truth labels).
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8E4] bg-[#F8FAF7] p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[#0B2F24]">Energy Forecasting</strong>
                <Badge variant="teal">REAL UCI STEEL</Badge>
              </div>
              <div>Selected: <strong>{registry.models.energy_forecasting.selected_algorithm}</strong></div>
              <div className="font-mono text-[11px] text-[#155E3B]">
                MAE: {registry.models.energy_forecasting.selected_metrics.MAE_kwh} kWh · RMSE:{' '}
                {registry.models.energy_forecasting.selected_metrics.RMSE_kwh} kWh · R²:{' '}
                {registry.models.energy_forecasting.selected_metrics.R2}
              </div>
              <div className="text-[11px] text-[#64748B]">
                Strict chronological 80/20 split (2018 Korean steel plant — not Indian MSME seasonal tariffs).
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
