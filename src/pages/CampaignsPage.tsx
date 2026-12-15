import { useEffect, useState } from 'react';
import { Check, Eye, Play, Plus, Square, X } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api.ts';

interface CampaignRow {
  id: number;
  externalId: string;
  name: string;
  productId: number;
  productName: string;
  categoryName: string;
  targetSegment: string;
  discountPct: number;
  startDate: string;
  endDate: string;
  expectedRevenue: number;
  expectedProfit: number;
  actualRevenue: number;
  actualProfit: number;
  status: string;
  approvedBy: string | null;
  notes: string | null;
}

interface ProductOpt {
  id: number;
  sku: string;
  name: string;
}

const STATUSES = ['All', 'Draft', 'Pending Approval', 'Approved', 'Active', 'Completed', 'Rejected'];

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detailCampaign, setDetailCampaign] = useState<CampaignRow | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [form, setForm] = useState({
    name: '',
    productId: '',
    targetSegment: 'Budget Shoppers',
    discountPct: 15,
    startDate: '2026-12-15',
    endDate: '2026-12-30',
    notes: '',
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [cmpRes, prodRes] = await Promise.all([
        api.get<{ campaigns: CampaignRow[] }>('/campaigns'),
        api.get<{ products: ProductOpt[] }>('/products'),
      ]);
      setCampaigns(cmpRes.data.campaigns);
      setProducts(prodRes.data.products);
      if (!form.productId && prodRes.data.products.length > 0) {
        setForm((f) => ({ ...f, productId: String(prodRes.data.products[0].id) }));
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load campaigns.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const updateStatus = async (id: number, status: string) => {
    try {
      setError(null);
      await api.put(`/campaigns/${id}`, { status });
      await loadData();
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to update campaign status.'));
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      await api.post('/campaigns', {
        ...form,
        productId: Number(form.productId),
        discountPct: Number(form.discountPct),
      });
      setCreateOpen(false);
      await loadData();
    } catch (err) {
      setError(extractErrorMessage(err, 'Campaign violates business constraints.'));
    }
  };

  const filtered = campaigns.filter((c) => statusFilter === 'All' || c.status === statusFilter);

  const statusColor = (st: string) => {
    if (st === 'Active' || st === 'Approved') return 'text-emerald-700';
    if (st === 'Pending Approval') return 'text-amber-700';
    if (st === 'Rejected') return 'text-red-600';
    return 'text-slate-600';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">Campaign Management</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Internal approval workflow and lifecycle governance for retail promotions (stored in PostgreSQL).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg self-start"
        >
          <Plus className="w-4 h-4" />
          <span>Create Campaign</span>
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {STATUSES.map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
              statusFilter === st
                ? 'bg-indigo-600 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading campaigns...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No campaigns in "{statusFilter}" state. Approve an AI recommendation or create a campaign.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 text-left">
                <tr>
                  <th className="py-3 px-4 font-medium">Campaign</th>
                  <th className="py-3 px-4 font-medium">Product</th>
                  <th className="py-3 px-4 font-medium">Segment</th>
                  <th className="py-3 px-4 font-medium text-right">Discount</th>
                  <th className="py-3 px-4 font-medium">Schedule</th>
                  <th className="py-3 px-4 font-medium text-right">Est. Revenue</th>
                  <th className="py-3 px-4 font-medium text-right">Est. Profit</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{c.name}</div>
                      <div className="text-xs font-mono text-slate-500">{c.externalId}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{c.productName}</td>
                    <td className="py-3 px-4 text-slate-600">{c.targetSegment}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium">{c.discountPct}%</td>
                    <td className="py-3 px-4 text-xs text-slate-500 tabular-nums">
                      {c.startDate} to {c.endDate}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">${c.expectedRevenue.toLocaleString()}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium">${c.expectedProfit.toLocaleString()}</td>
                    <td className={`py-3 px-4 text-xs font-semibold ${statusColor(c.status)}`}>{c.status}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailCampaign(c)}
                          className="p-1.5 text-slate-500 hover:text-indigo-600"
                          title="View details"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {(c.status === 'Draft' || c.status === 'Pending Approval') && (
                          <>
                            <button
                              type="button"
                              onClick={() => updateStatus(c.id, 'Approved')}
                              className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded"
                              title="Approve"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => updateStatus(c.id, 'Rejected')}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                              title="Reject"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        {c.status === 'Approved' && (
                          <button
                            type="button"
                            onClick={() => updateStatus(c.id, 'Active')}
                            className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded"
                            title="Activate campaign"
                          >
                            <Play className="w-4 h-4" />
                          </button>
                        )}
                        {c.status === 'Active' && (
                          <button
                            type="button"
                            onClick={() => updateStatus(c.id, 'Completed')}
                            className="p-1.5 text-amber-600 hover:bg-amber-50 rounded"
                            title="End campaign"
                          >
                            <Square className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Campaign Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <h2 className="text-lg font-display font-semibold text-slate-900">Create Promotion Campaign</h2>
            <div className="space-y-3">
              <input
                required
                type="text"
                placeholder="Campaign Name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <select
                value={form.productId}
                onChange={(e) => setForm({ ...form, productId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={form.targetSegment}
                  onChange={(e) => setForm({ ...form, targetSegment: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Budget Shoppers">Budget Shoppers</option>
                  <option value="Frequent Buyers">Frequent Buyers</option>
                  <option value="Premium Customers">Premium Customers</option>
                  <option value="Inactive Customers">Inactive Customers</option>
                </select>
                <select
                  value={form.discountPct}
                  onChange={(e) => setForm({ ...form, discountPct: Number(e.target.value) })}
                  className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {[5, 10, 15, 20, 25].map((d) => (
                    <option key={d} value={d}>
                      {d}% Discount
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-slate-600">
                  Start Date
                  <input
                    required
                    type="date"
                    value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  End Date
                  <input
                    required
                    type="date"
                    value={form.endDate}
                    onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                    className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </label>
              </div>
              <textarea
                placeholder="Internal planning notes..."
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                rows={2}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
              >
                Submit for Approval
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Campaign Detail Modal */}
      {detailCampaign && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-display font-bold text-slate-900">{detailCampaign.name}</h2>
                <p className="text-xs text-slate-500">
                  {detailCampaign.externalId} · {detailCampaign.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailCampaign(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm border-y border-slate-100 py-4">
              <div>
                <div className="text-xs text-slate-500">Product</div>
                <div className="font-medium">{detailCampaign.productName}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Target Segment</div>
                <div className="font-medium">{detailCampaign.targetSegment}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Estimated Revenue (Projected)</div>
                <div className="font-semibold tabular-nums">${detailCampaign.expectedRevenue.toLocaleString()}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Actual Recorded Revenue</div>
                <div className="font-semibold tabular-nums">${detailCampaign.actualRevenue.toLocaleString()}</div>
              </div>
            </div>
            {detailCampaign.notes && <p className="text-xs text-slate-600">{detailCampaign.notes}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
