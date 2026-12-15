import { useEffect, useState } from 'react';
import { AlertTriangle, Cpu } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, extractErrorMessage } from '../services/api.ts';

interface ProductItem {
  id: number;
  sku: string;
  name: string;
  categoryName: string;
  availableStock: number | null;
  predictedDemand: number;
}

interface ForecastSeriesPoint {
  date: string;
  actual: number | null;
  predicted: number | null;
  forecast: number | null;
  split: 'train' | 'test' | 'future';
}

interface ForecastResponse {
  forecast: {
    id: number;
    horizonDays: number;
    forecastUnits: number;
    mae: number | null;
    rmse: number | null;
    r2Score: number | null;
    isBaseline: boolean;
    warningMessage: string | null;
    modelVersion: string;
  };
  series: ForecastSeriesPoint[];
}

export default function ForecastingPage() {
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<number | ''>('');
  const [horizonDays, setHorizonDays] = useState<7 | 30>(30);
  const [result, setResult] = useState<ForecastResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ products: ProductItem[] }>('/products')
      .then((res) => {
        setProducts(res.data.products);
        if (res.data.products.length > 0) {
          setSelectedProductId(res.data.products[0].id);
        }
      })
      .catch((err) => setError(extractErrorMessage(err, 'Unable to load product list.')));
  }, []);

  const runForecast = async (pid = selectedProductId, horizon = horizonDays) => {
    if (!pid) return;
    try {
      setRunning(true);
      setError(null);
      const res = await api.post<ForecastResponse>('/ml/forecast-demand', {
        productId: Number(pid),
        horizonDays: horizon,
      });
      setResult(res.data);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to generate demand forecast.'));
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    if (selectedProductId) {
      runForecast(selectedProductId, horizonDays);
    }
  }, [selectedProductId, horizonDays]);

  const activeProduct = products.find((p) => p.id === Number(selectedProductId));
  const shortageWarning =
    activeProduct &&
    result &&
    (activeProduct.availableStock ?? 0) < result.forecast.forecastUnits;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            AI Demand Forecasting (Random Forest Regression)
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Chronological 80/20 train-test split using lag demand, price, seasonality, and promo history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedProductId}
            onChange={(e) => setSelectedProductId(Number(e.target.value))}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white min-w-60"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku} · {p.name}
              </option>
            ))}
          </select>

          <div className="flex items-center p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setHorizonDays(7)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                horizonDays === 7 ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Next 7 Days
            </button>
            <button
              type="button"
              onClick={() => setHorizonDays(30)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                horizonDays === 30 ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Next 30 Days
            </button>
          </div>

          <button
            type="button"
            onClick={() => runForecast()}
            disabled={running || !selectedProductId}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
          >
            <Cpu className="w-4 h-4" />
            <span>{running ? 'Training...' : 'Run Forecast'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
      )}

      {result?.forecast.warningMessage && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm px-4 py-3 rounded-lg flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{result.forecast.warningMessage}</span>
        </div>
      )}

      {shortageWarning && activeProduct && result && (
        <div className="bg-red-50 border border-red-200 text-red-800 text-sm px-4 py-3 rounded-lg flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Inventory Shortage Warning: Available stock ({activeProduct.availableStock ?? 0} units) is lower than
            the forecasted {horizonDays}-day demand ({result.forecast.forecastUnits} units). Avoid discounting this SKU.
          </span>
        </div>
      )}

      {/* Metrics Strip */}
      {result && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Forecasted Demand ({horizonDays}d)</div>
            <div className="text-2xl font-display font-bold tabular-nums mt-1 text-indigo-700">
              {result.forecast.forecastUnits} units
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Available Inventory</div>
            <div className="text-2xl font-display font-bold tabular-nums mt-1">
              {activeProduct?.availableStock ?? 0} units
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Holdout MAE</div>
            <div className="text-2xl font-display font-bold font-mono tabular-nums mt-1">
              {result.forecast.mae !== null ? result.forecast.mae : 'N/A'}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Holdout RMSE</div>
            <div className="text-2xl font-display font-bold font-mono tabular-nums mt-1">
              {result.forecast.rmse !== null ? result.forecast.rmse : 'N/A'}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Holdout R² Score</div>
            <div className="text-2xl font-display font-bold font-mono tabular-nums mt-1">
              {result.forecast.r2Score !== null ? result.forecast.r2Score : 'Baseline'}
            </div>
          </div>
        </div>
      )}

      {/* Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="mb-4">
          <h2 className="text-base font-display font-semibold text-slate-900">
            Actual vs Predicted Demand & {horizonDays}-Day Horizon
          </h2>
          <p className="text-xs text-slate-500">
            {result?.forecast.isBaseline
              ? 'Moving-average baseline forecast (insufficient historical data for Random Forest)'
              : 'Random Forest Regressor trained chronologically on earliest 80% and evaluated on latest 20% holdout'}
          </p>
        </div>

        <div className="h-96">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={result?.series ?? []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
              <Tooltip />
              <Legend />
              <Line type="monotone" dataKey="actual" stroke="#0f172a" strokeWidth={2} dot={false} name="Actual Sales" />
              <Line type="monotone" dataKey="predicted" stroke="#4f46e5" strokeWidth={2} dot={false} name="Model Predicted" />
              <Line
                type="monotone"
                dataKey="forecast"
                stroke="#d97706"
                strokeWidth={2.5}
                strokeDasharray="5 5"
                dot={false}
                name={`Next ${horizonDays}d Forecast`}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
