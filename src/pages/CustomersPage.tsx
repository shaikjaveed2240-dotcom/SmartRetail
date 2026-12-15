import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Cpu, Plus, Search, Trash2 } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api.ts';

interface CustomerRow {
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
}

interface SegmentRow {
  id: number;
  name: string;
  description: string;
  customerCount: number;
  avgSpend: number;
  avgFrequency: number;
  avgRecency: number;
  avgOrderValue: number;
  avgDiscountUsage: number;
  silhouetteScore: number | null;
  characteristics: string;
}

export default function CustomersPage() {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [segments, setSegments] = useState<SegmentRow[]>([]);
  const [search, setSearch] = useState('');
  const [segmentFilter, setSegmentFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [sortBy, setSortBy] = useState<'totalSpending' | 'totalPurchases' | 'avgOrderValue'>('totalSpending');
  const [loading, setLoading] = useState(true);
  const [runningMl, setRunningMl] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newCustomer, setNewCustomer] = useState({
    name: '',
    email: '',
    location: '',
    preferredCategory: 'Electronics',
    totalPurchases: 4,
    totalSpending: 320,
    recencyDays: 14,
    discountUsageRate: 0.25,
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await api.get<{ customers: CustomerRow[]; segments: SegmentRow[] }>('/customers');
      setCustomers(res.data.customers);
      setSegments(res.data.segments);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load customers.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRunKMeans = async () => {
    try {
      setRunningMl(true);
      setError(null);
      const res = await api.post<{ segments: SegmentRow[]; silhouetteScore: number; updatedCount: number }>(
        '/ml/segment-customers',
      );
      setStatusMsg(
        `K-Means clustering completed for ${res.data.updatedCount} customers (Silhouette Score: ${res.data.silhouetteScore}).`,
      );
      await loadData();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to run K-Means segmentation.'));
    } finally {
      setRunningMl(false);
    }
  };

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      await api.post('/customers', newCustomer);
      setShowAdd(false);
      setNewCustomer({
        name: '',
        email: '',
        location: '',
        preferredCategory: 'Electronics',
        totalPurchases: 4,
        totalSpending: 320,
        recencyDays: 14,
        discountUsageRate: 0.25,
      });
      await loadData();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create customer.'));
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.delete(`/customers/${id}`);
      await loadData();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to delete customer.'));
    }
  };

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(customers.map((c) => c.preferredCategory))).sort()],
    [customers],
  );

  const filtered = useMemo(() => {
    return customers
      .filter((c) => {
        if (segmentFilter !== 'All' && c.segmentName !== segmentFilter) return false;
        if (categoryFilter !== 'All' && c.preferredCategory !== categoryFilter) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          return `${c.externalId} ${c.name} ${c.location} ${c.preferredCategory}`.toLowerCase().includes(q);
        }
        return true;
      })
      .sort((a, b) => b[sortBy] - a[sortBy]);
  }, [customers, segmentFilter, categoryFilter, search, sortBy]);

  const silhouette = segments[0]?.silhouetteScore;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            Customer Management & K-Means Segmentation
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            RFM + discount sensitivity clustering with Z-score feature scaling
            {silhouette !== null && silhouette !== undefined && (
              <span className="font-mono text-indigo-700 ml-2">· Silhouette Score: {silhouette}</span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleRunKMeans}
            disabled={runningMl}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Cpu className="w-4 h-4" />
            <span>{runningMl ? 'Clustering...' : 'Run K-Means Clustering'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-3 rounded-lg">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
      )}

      {/* Segment Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {segments.map((seg) => (
          <div key={seg.id} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-display font-semibold text-slate-900">{seg.name}</h3>
              <span className="text-xs font-mono font-semibold text-indigo-600 tabular-nums">
                {seg.customerCount} customers
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">{seg.description}</p>
            <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-600 tabular-nums">
              {seg.characteristics}
            </div>
          </div>
        ))}
      </div>

      {/* Search & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-52">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by ID, name, or location..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
        <select
          value={segmentFilter}
          onChange={(e) => setSegmentFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="All">All Segments</option>
          {segments.map((s) => (
            <option key={s.id} value={s.name}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat === 'All' ? 'All Categories' : cat}
            </option>
          ))}
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="totalSpending">Sort: Total Spending</option>
          <option value="totalPurchases">Sort: Total Purchases</option>
          <option value="avgOrderValue">Sort: Average Order Value</option>
        </select>
      </div>

      {/* Customers Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading customers...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No customers match the current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 text-left">
                <tr>
                  <th className="py-3 px-4 font-medium">Customer</th>
                  <th className="py-3 px-4 font-medium">Location</th>
                  <th className="py-3 px-4 font-medium text-right">Purchases</th>
                  <th className="py-3 px-4 font-medium text-right">Total Spend</th>
                  <th className="py-3 px-4 font-medium text-right">AOV</th>
                  <th className="py-3 px-4 font-medium text-right">Freq / Yr</th>
                  <th className="py-3 px-4 font-medium">Preferred Category</th>
                  <th className="py-3 px-4 font-medium">Segment</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.slice(0, 100).map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <Link to={`/customers/${c.id}`} className="font-medium text-slate-900 hover:text-indigo-600">
                        {c.name}
                      </Link>
                      <div className="text-xs text-slate-500 font-mono">{c.externalId}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{c.location}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{c.totalPurchases}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium">${c.totalSpending.toFixed(2)}</td>
                    <td className="py-3 px-4 text-right tabular-nums">${c.avgOrderValue.toFixed(2)}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{c.purchaseFrequency.toFixed(1)}</td>
                    <td className="py-3 px-4 text-slate-600">{c.preferredCategory}</td>
                    <td className="py-3 px-4 font-medium text-indigo-700">{c.segmentName}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(c.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                        title="Delete customer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Customer Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleAddCustomer} className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <h2 className="text-lg font-display font-semibold text-slate-900">Add New Customer</h2>
            <div className="space-y-3">
              <input
                required
                type="text"
                placeholder="Full Name"
                value={newCustomer.name}
                onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <input
                type="email"
                placeholder="Email address"
                value={newCustomer.email}
                onChange={(e) => setNewCustomer({ ...newCustomer, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <input
                required
                type="text"
                placeholder="City, State"
                value={newCustomer.location}
                onChange={(e) => setNewCustomer({ ...newCustomer, location: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <select
                value={newCustomer.preferredCategory}
                onChange={(e) => setNewCustomer({ ...newCustomer, preferredCategory: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="Electronics">Electronics</option>
                <option value="Footwear">Footwear</option>
                <option value="Watches & Accessories">Watches & Accessories</option>
                <option value="Apparel">Apparel</option>
                <option value="Home & Kitchen">Home & Kitchen</option>
                <option value="Fitness & Gear">Fitness & Gear</option>
              </select>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-slate-600">
                  Total Purchases
                  <input
                    type="number"
                    min={0}
                    value={newCustomer.totalPurchases}
                    onChange={(e) => setNewCustomer({ ...newCustomer, totalPurchases: Number(e.target.value) })}
                    className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  Total Spend ($)
                  <input
                    type="number"
                    min={0}
                    value={newCustomer.totalSpending}
                    onChange={(e) => setNewCustomer({ ...newCustomer, totalSpending: Number(e.target.value) })}
                    className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
              >
                Save Customer
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
