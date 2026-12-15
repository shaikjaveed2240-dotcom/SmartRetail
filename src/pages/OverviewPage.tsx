import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Boxes,
  Megaphone,
  Package,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, extractErrorMessage } from '../services/api.ts';
import DatasetSwitcherBar from '../components/DatasetSwitcherBar.tsx';

interface SummaryResponse {
  kpis: {
    totalProducts: number;
    totalCustomers: number;
    totalInventoryUnits: number;
    totalInventoryValue: number;
    lowStockProducts: number;
    excessStockProducts: number;
    activeCampaigns: number;
    recommendedPromotions: number;
    avgMarginPct: number;
  };
  topSelling: Array<{
    id: number;
    sku: string;
    name: string;
    categoryName: string;
    sellingPrice: number;
    historicalSales: number;
    predictedDemand: number;
    availableStock: number;
    stockStatus: string;
  }>;
  excessProducts: Array<{
    id: number;
    sku: string;
    name: string;
    categoryName: string;
    availableStock: number;
    predictedDemand: number;
    inventoryValue: number;
  }>;
  shortageRisks: Array<{
    id: number;
    sku: string;
    name: string;
    categoryName: string;
    availableStock: number;
    predictedDemand: number;
    stockStatus: string;
  }>;
  recentCampaigns: Array<{
    id: number;
    externalId: string;
    name: string;
    productName: string;
    targetSegment: string;
    discountPct: number;
    expectedRevenue: number;
    status: string;
  }>;
  latestRecommendations: Array<{
    id: number;
    productId: number;
    productName: string;
    categoryName: string;
    targetSegment: string;
    recommendedDiscountPct: number;
    promotionScore: number;
    expectedProfit: number;
    status: string;
  }>;
}

interface SalesChartsResponse {
  salesTrends: Array<{ date: string; revenue: number; orders: number }>;
  categoryPerformance: Array<{ category: string; revenue: number; units: number }>;
  segmentDistribution: Array<{ name: string; value: number; avgSpend: number }>;
  promotionPerformance: Array<{ name: string; revenue: number; profit: number; uplift: number }>;
  demandForecastPreview: {
    productName: string;
    mae: number | null;
    rmse: number | null;
    series: Array<{ date: string; actual: number | null; predicted: number | null; forecast: number | null }>;
  };
}

interface InventoryChartsResponse {
  distributionByCategory: Array<{ category: string; totalStock: number; totalValue: number }>;
}

const CHART_COLORS = ['#4f46e5', '#0ea5e9', '#16a34a', '#d97706', '#64748b', '#dc2626'];

export default function OverviewPage() {
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [sales, setSales] = useState<SalesChartsResponse | null>(null);
  const [invCharts, setInvCharts] = useState<InventoryChartsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = async () => {
    try {
      setLoading(true);
      setError(null);
      const [sumRes, salesRes, invRes] = await Promise.all([
        api.get<SummaryResponse>('/dashboard/summary'),
        api.get<SalesChartsResponse>('/dashboard/sales'),
        api.get<InventoryChartsResponse>('/dashboard/inventory'),
      ]);
      setSummary(sumRes.data);
      setSales(salesRes.data);
      setInvCharts(invRes.data);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load overview metrics.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  if (loading && !summary) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-6 text-red-700">
        <p className="font-medium">Unable to load dashboard overview</p>
        <p className="text-sm mt-1">{error}</p>
      </div>
    );
  }

  const kpis = [
    {
      label: 'Total Products',
      value: summary.kpis.totalProducts.toLocaleString(),
      sub: `Avg margin ${summary.kpis.avgMarginPct}%`,
      icon: Package,
      tone: 'text-indigo-600 bg-indigo-50',
    },
    {
      label: 'Total Customers',
      value: summary.kpis.totalCustomers.toLocaleString(),
      sub: 'K-Means segmented',
      icon: Users,
      tone: 'text-blue-600 bg-blue-50',
    },
    {
      label: 'Inventory Units',
      value: summary.kpis.totalInventoryUnits.toLocaleString(),
      sub: `$${summary.kpis.totalInventoryValue.toLocaleString()} cost value`,
      icon: Boxes,
      tone: 'text-emerald-600 bg-emerald-50',
    },
    {
      label: 'Low Stock Products',
      value: summary.kpis.lowStockProducts.toLocaleString(),
      sub: `${summary.kpis.excessStockProducts} excess stock SKUs`,
      icon: AlertTriangle,
      tone: 'text-red-600 bg-red-50',
    },
    {
      label: 'Active Campaigns',
      value: summary.kpis.activeCampaigns.toLocaleString(),
      sub: 'Approved & live',
      icon: Megaphone,
      tone: 'text-amber-600 bg-amber-50',
    },
    {
      label: 'Recommended Promos',
      value: summary.kpis.recommendedPromotions.toLocaleString(),
      sub: 'Constraint-verified',
      icon: Sparkles,
      tone: 'text-indigo-600 bg-indigo-50',
    },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            Executive Merchandising Overview
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Real-time alignment across customer segments, demand forecasts, stock health, and promotion ROI.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/recommendations"
            className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap"
          >
            Review AI Promotions
          </Link>
        </div>
      </div>

      <DatasetSwitcherBar variant="compact" onSwitched={() => loadOverview()} />

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{kpi.label}</span>
                <span className={`p-2 rounded-lg ${kpi.tone}`}>
                  <Icon className="w-4 h-4" />
                </span>
              </div>
              <div className="text-2xl font-display font-bold text-slate-900 mt-3 tabular-nums">
                {kpi.value}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">{kpi.sub}</div>
            </div>
          );
        })}
      </div>

      {/* 6 Analytical Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Sales Trends */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="text-base font-display font-semibold text-slate-900">Sales Trends</h2>
            <p className="text-xs text-slate-500">Daily historical transaction revenue (USD)</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sales?.salesTrends.slice(-30) ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Line type="monotone" dataKey="revenue" stroke="#4f46e5" strokeWidth={2} dot={false} name="Revenue ($)" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 2. Inventory Distribution */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="text-base font-display font-semibold text-slate-900">Inventory Distribution</h2>
            <p className="text-xs text-slate-500">Available units by product category</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={invCharts?.distributionByCategory ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Bar dataKey="totalStock" fill="#2563eb" radius={[6, 6, 0, 0]} name="Units on Hand" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 3. Customer Segments Donut */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="text-base font-display font-semibold text-slate-900">Customer Segments</h2>
            <p className="text-xs text-slate-500">K-Means cluster distribution across active base</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={sales?.segmentDistribution ?? []}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={56}
                  outerRadius={88}
                  paddingAngle={3}
                >
                  {(sales?.segmentDistribution ?? []).map((_, idx) => (
                    <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 4. Product Category Performance */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="text-base font-display font-semibold text-slate-900">Category Performance</h2>
            <p className="text-xs text-slate-500">Cumulative historical revenue by category</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sales?.categoryPerformance ?? []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis dataKey="category" type="category" width={125} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Bar dataKey="revenue" fill="#16a34a" radius={[0, 6, 6, 0]} name="Revenue ($)" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 5. Promotion Performance */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="text-base font-display font-semibold text-slate-900">Historical Promotion Performance</h2>
            <p className="text-xs text-slate-500">Revenue and gross profit generated across past promotions</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sales?.promotionPerformance ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(0, 12)} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="revenue" stroke="#4f46e5" strokeWidth={2} name="Revenue ($)" />
                <Line type="monotone" dataKey="profit" stroke="#16a34a" strokeWidth={2} name="Gross Profit ($)" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 6. Demand Forecast Preview */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-display font-semibold text-slate-900">
                Demand Forecast: {sales?.demandForecastPreview.productName}
              </h2>
              <p className="text-xs text-slate-500">
                Random Forest actual vs predicted units
                {sales?.demandForecastPreview.mae !== null &&
                  ` · MAE ${sales?.demandForecastPreview.mae} · RMSE ${sales?.demandForecastPreview.rmse}`}
              </p>
            </div>
            <Link to="/forecasting" className="text-xs font-medium text-indigo-600 hover:underline whitespace-nowrap">
              Open Forecaster
            </Link>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sales?.demandForecastPreview.series ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="actual" stroke="#0f172a" strokeWidth={2} dot={false} name="Actual" />
                <Line type="monotone" dataKey="predicted" stroke="#4f46e5" strokeWidth={2} dot={false} name="RF Predicted" />
                <Line type="monotone" dataKey="forecast" stroke="#d97706" strokeDasharray="4 4" strokeWidth={2} dot={false} name="Future Forecast" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Operational Action Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top-Selling Products */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-display font-semibold text-slate-900">Top-Selling Products</h2>
            <Link to="/products" className="text-xs font-medium text-indigo-600 hover:underline">
              All products
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                  <th className="pb-2 font-medium">Product</th>
                  <th className="pb-2 font-medium text-right">Sales</th>
                  <th className="pb-2 font-medium text-right">Stock</th>
                  <th className="pb-2 font-medium text-right">30d Forecast</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.topSelling.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3">
                      <Link to={`/products/${p.id}`} className="font-medium text-slate-900 hover:text-indigo-600">
                        {p.name}
                      </Link>
                      <div className="text-xs text-slate-500">{p.categoryName}</div>
                    </td>
                    <td className="py-2.5 text-right tabular-nums">{p.historicalSales}</td>
                    <td className="py-2.5 text-right tabular-nums">{p.availableStock}</td>
                    <td className="py-2.5 text-right tabular-nums">{Math.round(p.predictedDemand)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Stock Shortage Risks & Important Alerts */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-display font-semibold text-slate-900">Stock Shortage Risks</h2>
            <Link to="/inventory" className="text-xs font-medium text-indigo-600 hover:underline">
              Inventory monitor
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                  <th className="pb-2 font-medium">Product</th>
                  <th className="pb-2 font-medium text-right">Available</th>
                  <th className="pb-2 font-medium text-right">30d Demand</th>
                  <th className="pb-2 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.shortageRisks.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3">
                      <Link to={`/products/${p.id}`} className="font-medium text-slate-900 hover:text-indigo-600">
                        {p.name}
                      </Link>
                      <div className="text-xs text-slate-500">{p.sku} · {p.categoryName}</div>
                    </td>
                    <td className="py-2.5 text-right tabular-nums font-medium text-red-600">{p.availableStock}</td>
                    <td className="py-2.5 text-right tabular-nums">{Math.round(p.predictedDemand)}</td>
                    <td className="py-2.5 text-right text-xs font-medium text-red-600">{p.stockStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Excess Inventory Opportunities */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-display font-semibold text-slate-900">Excess Inventory Candidates</h2>
            <Link to="/recommendations" className="text-xs font-medium text-indigo-600 hover:underline">
              Optimize discounts
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                  <th className="pb-2 font-medium">Product</th>
                  <th className="pb-2 font-medium text-right">Stock</th>
                  <th className="pb-2 font-medium text-right">30d Demand</th>
                  <th className="pb-2 font-medium text-right">Value ($)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.excessProducts.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3">
                      <Link to={`/products/${p.id}`} className="font-medium text-slate-900 hover:text-indigo-600">
                        {p.name}
                      </Link>
                      <div className="text-xs text-slate-500">{p.categoryName}</div>
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-amber-700 font-medium">{p.availableStock}</td>
                    <td className="py-2.5 text-right tabular-nums">{Math.round(p.predictedDemand)}</td>
                    <td className="py-2.5 text-right tabular-nums">${p.inventoryValue.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Latest AI Recommendations & Recent Campaigns */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-display font-semibold text-slate-900">Latest AI Recommendations & Campaigns</h2>
            <Link to="/campaigns" className="text-xs font-medium text-indigo-600 hover:underline">
              Campaigns
            </Link>
          </div>
          <div className="space-y-3">
            {summary.latestRecommendations.slice(0, 3).map((rec) => (
              <div key={rec.id} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0">
                <div className="min-w-0 pr-3">
                  <div className="text-sm font-medium text-slate-900 truncate">
                    {rec.recommendedDiscountPct}% off {rec.productName}
                  </div>
                  <div className="text-xs text-slate-500">
                    {rec.targetSegment} · Score {rec.promotionScore}/100 · Est. Profit ${rec.expectedProfit.toLocaleString()}
                  </div>
                </div>
                <span className="text-xs font-medium text-indigo-600 shrink-0">{rec.status}</span>
              </div>
            ))}
            {summary.recentCampaigns.slice(0, 2).map((cmp) => (
              <div key={cmp.id} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0">
                <div className="min-w-0 pr-3">
                  <div className="text-sm font-medium text-slate-900 truncate">{cmp.name}</div>
                  <div className="text-xs text-slate-500">
                    {cmp.targetSegment} · {cmp.discountPct}% discount · Est. Rev ${cmp.expectedRevenue.toLocaleString()}
                  </div>
                </div>
                <span className="text-xs font-medium text-emerald-700 shrink-0">{cmp.status}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
