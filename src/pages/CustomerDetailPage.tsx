import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api.ts';

interface CustomerDetailResponse {
  customer: {
    id: number;
    externalId: string;
    name: string;
    email: string | null;
    location: string;
    totalPurchases: number;
    totalSpending: number;
    avgOrderValue: number;
    purchaseFrequency: number;
    recencyDays: number;
    discountUsageRate: number;
    preferredCategory: string;
    segmentName: string;
  };
  history: Array<{
    id: number;
    externalId: string;
    transactionDate: string;
    totalAmount: number;
    discountApplied: number;
    channel: string;
  }>;
  purchasedItems: Array<{
    productId: number;
    productName: string;
    categoryName: string;
    quantity: number;
    lineTotal: number;
    transactionDate: string;
  }>;
  personalizedSuggestions: Array<{
    id: number;
    name: string;
    categoryName: string;
    sellingPrice: number;
    availableStock: number;
  }>;
}

export default function CustomerDetailPage() {
  const { id } = useParams();
  const [data, setData] = useState<CustomerDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .get<CustomerDetailResponse>(`/customers/${id}`)
      .then((res) => active && setData(res.data))
      .catch((err) => active && setError(extractErrorMessage(err, 'Failed to load customer details.')))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading customer profile...</div>;
  if (error || !data) return <div className="p-6 text-sm text-red-600">{error ?? 'Customer not found'}</div>;

  const { customer, history, personalizedSuggestions } = data;

  return (
    <div className="space-y-6">
      <Link to="/customers" className="inline-flex items-center gap-1.5 text-sm text-indigo-600 hover:underline">
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Customers</span>
      </Link>

      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-display font-bold text-slate-900">{customer.name}</h1>
            <p className="text-sm text-slate-500 mt-1">
              {customer.externalId} · {customer.location} · {customer.email ?? 'No email on file'}
            </p>
          </div>
          <div className="text-sm font-medium text-indigo-700">{customer.segmentName}</div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 mt-6 pt-6 border-t border-slate-100">
          <div>
            <div className="text-xs text-slate-500">Total Spending</div>
            <div className="text-lg font-display font-bold tabular-nums">${customer.totalSpending.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Orders</div>
            <div className="text-lg font-display font-bold tabular-nums">{customer.totalPurchases}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Avg Order Value</div>
            <div className="text-lg font-display font-bold tabular-nums">${customer.avgOrderValue.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Recency</div>
            <div className="text-lg font-display font-bold tabular-nums">{customer.recencyDays} days</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Promo Sensitivity</div>
            <div className="text-lg font-display font-bold tabular-nums">{(customer.discountUsageRate * 100).toFixed(0)}%</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-display font-semibold text-slate-900 mb-4">Purchase History</h2>
          {history.length === 0 ? (
            <p className="text-sm text-slate-500">No recorded transactions yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500 text-left">
                <tr>
                  <th className="pb-2 font-medium">Transaction ID</th>
                  <th className="pb-2 font-medium">Date</th>
                  <th className="pb-2 font-medium">Channel</th>
                  <th className="pb-2 font-medium text-right">Discount</th>
                  <th className="pb-2 font-medium text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 font-mono text-xs">{h.externalId}</td>
                    <td className="py-2.5 text-slate-600 tabular-nums">{String(h.transactionDate).slice(0, 10)}</td>
                    <td className="py-2.5 text-slate-600">{h.channel}</td>
                    <td className="py-2.5 text-right tabular-nums">${h.discountApplied.toFixed(2)}</td>
                    <td className="py-2.5 text-right tabular-nums font-medium">${h.totalAmount.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-display font-semibold text-slate-900 mb-1">Personalized Suggestions</h2>
          <p className="text-xs text-slate-500 mb-4">
            In-stock items matching {customer.preferredCategory} affinity
          </p>
          <div className="space-y-3">
            {personalizedSuggestions.map((s) => (
              <Link
                key={s.id}
                to={`/products/${s.id}`}
                className="block p-3 border border-slate-200 rounded-lg hover:border-indigo-300 transition-colors"
              >
                <div className="text-sm font-medium text-slate-900">{s.name}</div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  ${s.sellingPrice.toFixed(2)} · {s.availableStock} units available
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
