import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import Papa from 'papaparse';
import {
  Bar,
  BarChart,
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

interface OverviewAnalytics {
  actualSummary: { totalActualRevenue: number; totalActualProfit: number };
  estimatedCampaignSummary: { estimatedRevenue: number; estimatedProfit: number };
  predictedSummary: { predictedRevenue30d: number; predictedUnits30d: number };
  timeline: Array<{ date: string; actualRevenue: number; actualGrossProfit: number; unitsSold: number }>;
}

interface ProductAnalyticsRow {
  id: number;
  sku: string;
  name: string;
  categoryName: string;
  historicalSales: number;
  predictedDemand: number;
  availableStock: number;
  stockStatus: string;
  profitMarginPct: number;
  actualRevenue: number;
  turnoverRatio: number;
}

interface SegmentAnalyticsRow {
  id: number;
  name: string;
  customerCount: number;
  avgSpend: number;
  avgOrderValue: number;
  avgFrequency: number;
}

export default function AnalyticsPage() {
  const [days, setDays] = useState(90);
  const [category, setCategory] = useState('All');
  const [overview, setOverview] = useState<OverviewAnalytics | null>(null);
  const [products, setProducts] = useState<ProductAnalyticsRow[]>([]);
  const [segments, setSegments] = useState<SegmentAnalyticsRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        setLoading(true);
        const [ovRes, prRes, segRes] = await Promise.all([
          api.get<OverviewAnalytics>(`/analytics/overview?days=${days}&category=${encodeURIComponent(category)}`),
          api.get<{ products: ProductAnalyticsRow[] }>(`/analytics/products?category=${encodeURIComponent(category)}`),
          api.get<{ segments: SegmentAnalyticsRow[] }>('/analytics/customers'),
        ]);
        if (!active) return;
        setOverview(ovRes.data);
        setProducts(prRes.data.products);
        setSegments(segRes.data.segments);
      } catch (err) {
        if (active) setError(extractErrorMessage(err, 'Unable to load analytics reports.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [days, category]);

  const downloadCsvReport = () => {
    const csv = Papa.unparse(
      products.map((p) => ({
        SKU: p.sku,
        Product: p.name,
        Category: p.categoryName,
        Actual_Units_Sold: p.historicalSales,
        Actual_Revenue_USD: p.actualRevenue,
        Predicted_30d_Demand_Units: p.predictedDemand,
        Available_Stock: p.availableStock,
        Stock_Status: p.stockStatus,
        Inventory_Turnover_Ratio: p.turnoverRatio,
        Gross_Margin_Pct: p.profitMarginPct,
      })),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartretail_analytics_${category.toLowerCase().replace(/\s+/g, '_')}_${days}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">Analytics & Financial Reports</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Explicit separation between actual historical sales, estimated campaign projections, and ML demand forecasts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
          >
            <option value={30}>Last 30 Days</option>
            <option value={60}>Last 60 Days</option>
            <option value={90}>Last 90 Days</option>
          </select>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
          >
            <option value="All">All Categories</option>
            <option value="Electronics">Electronics</option>
            <option value="Footwear">Footwear</option>
            <option value="Watches & Accessories">Watches & Accessories</option>
            <option value="Apparel">Apparel</option>
            <option value="Home & Kitchen">Home & Kitchen</option>
            <option value="Fitness & Gear">Fitness & Gear</option>
          </select>

          <button
            type="button"
            onClick={downloadCsvReport}
            disabled={products.length === 0}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV Report</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
      )}

      {/* Three Clearly Labeled Metric Tiers */}
      {overview && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-semibold text-emerald-700">Actual Historical Results ({days}d)</div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <div className="text-xs text-slate-500">Actual Revenue</div>
                <div className="text-xl font-display font-bold tabular-nums">
                  ${overview.actualSummary.totalActualRevenue.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Actual Gross Profit</div>
                <div className="text-xl font-display font-bold tabular-nums">
                  ${overview.actualSummary.totalActualProfit.toLocaleString()}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-semibold text-indigo-700">Estimated Campaign Outcomes (Approved/Active)</div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <div className="text-xs text-slate-500">Projected Revenue</div>
                <div className="text-xl font-display font-bold tabular-nums">
                  ${overview.estimatedCampaignSummary.estimatedRevenue.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Projected Profit</div>
                <div className="text-xl font-display font-bold tabular-nums">
                  ${overview.estimatedCampaignSummary.estimatedProfit.toLocaleString()}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-semibold text-amber-700">Predicted ML Metrics (Next 30 Days)</div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <div className="text-xs text-slate-500">Forecasted Units</div>
                <div className="text-xl font-display font-bold tabular-nums">
                  {overview.predictedSummary.predictedUnits30d.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Forecasted Gross Value</div>
                <div className="text-xl font-display font-bold tabular-nums">
                  ${overview.predictedSummary.predictedRevenue30d.toLocaleString()}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-display font-semibold text-slate-900 mb-1">
            Actual Revenue & Gross Profit Trends
          </h2>
          <p className="text-xs text-slate-500 mb-4">Historical recorded transaction totals</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={overview?.timeline ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="actualRevenue" stroke="#4f46e5" strokeWidth={2} dot={false} name="Actual Revenue ($)" />
                <Line type="monotone" dataKey="actualGrossProfit" stroke="#16a34a" strokeWidth={2} dot={false} name="Actual Profit ($)" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-display font-semibold text-slate-900 mb-1">
            Customer Segment Performance
          </h2>
          <p className="text-xs text-slate-500 mb-4">Average lifetime spend and order value by K-Means segment</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={segments}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="avgSpend" fill="#2563eb" radius={[4, 4, 0, 0]} name="Avg Spend ($)" />
                <Bar dataKey="avgOrderValue" fill="#0ea5e9" radius={[4, 4, 0, 0]} name="Avg Order Value ($)" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Product Turnover & Performance Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200">
          <h2 className="text-base font-display font-semibold text-slate-900">
            Inventory Turnover & Product Performance
          </h2>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading analytics...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 text-left">
                <tr>
                  <th className="py-3 px-4 font-medium">Product</th>
                  <th className="py-3 px-4 font-medium text-right">Actual Sales</th>
                  <th className="py-3 px-4 font-medium text-right">Actual Revenue</th>
                  <th className="py-3 px-4 font-medium text-right">Predicted 30d</th>
                  <th className="py-3 px-4 font-medium text-right">On-Hand Stock</th>
                  <th className="py-3 px-4 font-medium text-right">Turnover Ratio</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.slice(0, 25).map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{p.name}</div>
                      <div className="text-xs text-slate-500">{p.sku} · {p.categoryName}</div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">{p.historicalSales}</td>
                    <td className="py-3 px-4 text-right tabular-nums">${p.actualRevenue.toLocaleString()}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{Math.round(p.predictedDemand)}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{p.availableStock}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-mono">{p.turnoverRatio.toFixed(2)}x</td>
                    <td className="py-3 px-4 text-xs font-medium">{p.stockStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
