import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, extractErrorMessage } from '../services/api.ts';

interface ProductDetailData {
  product: {
    id: number;
    sku: string;
    name: string;
    categoryName: string;
    sellingPrice: number;
    costPrice: number;
    profitMarginPct: number;
    historicalSales: number;
    predictedDemand: number;
    availableStock: number;
    reorderLevel: number;
    excessThreshold: number;
    stockStatus: string;
    inventoryValue: number;
  };
  salesHistory: Array<{ date: string; units: number; revenue: number }>;
  latestForecast: {
    horizonDays: number;
    forecastUnits: number;
    mae: number | null;
    rmse: number | null;
    r2Score: number | null;
    isBaseline: boolean;
  } | null;
  recommendations: Array<{
    id: number;
    targetSegment: string;
    recommendedDiscountPct: number;
    promotionScore: number;
    expectedProfit: number;
    feasible: boolean;
    constraintMessage: string | null;
    status: string;
  }>;
}

export default function ProductDetailPage() {
  const { id } = useParams();
  const [data, setData] = useState<ProductDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .get<ProductDetailData>(`/products/${id}`)
      .then((res) => active && setData(res.data))
      .catch((err) => active && setError(extractErrorMessage(err, 'Failed to load product details.')))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading product analytics...</div>;
  if (error || !data) return <div className="p-6 text-sm text-red-600">{error ?? 'Product not found'}</div>;

  const { product, salesHistory, latestForecast, recommendations } = data;

  return (
    <div className="space-y-6">
      <Link to="/products" className="inline-flex items-center gap-1.5 text-sm text-indigo-600 hover:underline">
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Products</span>
      </Link>

      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-display font-bold text-slate-900">{product.name}</h1>
            <p className="text-sm text-slate-500 mt-1">
              {product.sku} · {product.categoryName} · {product.stockStatus}
            </p>
          </div>
          <Link
            to="/forecasting"
            className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg self-start"
          >
            Run Demand Forecast
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-4 mt-6 pt-6 border-t border-slate-100">
          <div>
            <div className="text-xs text-slate-500">Selling Price</div>
            <div className="text-lg font-display font-bold tabular-nums">${product.sellingPrice.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Cost Price</div>
            <div className="text-lg font-display font-bold tabular-nums">${product.costPrice.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Gross Margin</div>
            <div className="text-lg font-display font-bold tabular-nums">{product.profitMarginPct.toFixed(1)}%</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Available Stock</div>
            <div className="text-lg font-display font-bold tabular-nums">{product.availableStock}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Historical Sales</div>
            <div className="text-lg font-display font-bold tabular-nums">{product.historicalSales}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">30d Predicted Demand</div>
            <div className="text-lg font-display font-bold tabular-nums">{Math.round(product.predictedDemand)}</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-display font-semibold text-slate-900 mb-4">Historical Sales Volume</h2>
          {salesHistory.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No sales transactions recorded for this product.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={salesHistory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip />
                  <Bar dataKey="units" fill="#4f46e5" radius={[4, 4, 0, 0]} name="Units Sold" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-base font-display font-semibold text-slate-900 mb-3">Latest Demand Forecast</h2>
            {latestForecast ? (
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500">Horizon</span>
                  <span className="font-medium tabular-nums">{latestForecast.horizonDays} days</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Forecasted Units</span>
                  <span className="font-semibold tabular-nums">{latestForecast.forecastUnits}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Model</span>
                  <span className="font-mono text-xs">{latestForecast.isBaseline ? 'Baseline MA' : 'Random Forest'}</span>
                </div>
                {latestForecast.mae !== null && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">MAE / RMSE / R²</span>
                    <span className="font-mono text-xs tabular-nums">
                      {latestForecast.mae} / {latestForecast.rmse} / {latestForecast.r2Score}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No forecast generated yet.</p>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-base font-display font-semibold text-slate-900 mb-3">Recommended Promotions</h2>
            {recommendations.length === 0 ? (
              <p className="text-sm text-slate-500">Run AI Promotion Optimizer to evaluate this SKU.</p>
            ) : (
              <div className="space-y-3">
                {recommendations.map((rec) => (
                  <div key={rec.id} className="p-3 border border-slate-200 rounded-lg text-sm">
                    {rec.feasible ? (
                      <>
                        <div className="font-medium text-slate-900">
                          {rec.recommendedDiscountPct}% Off · {rec.targetSegment}
                        </div>
                        <div className="text-xs text-slate-500 mt-1 tabular-nums">
                          Score {rec.promotionScore}/100 · Est. Profit ${rec.expectedProfit.toLocaleString()} · {rec.status}
                        </div>
                      </>
                    ) : (
                      <div className="text-xs text-amber-700 font-medium">
                        {rec.constraintMessage ?? 'Blocked under current business constraints.'}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
