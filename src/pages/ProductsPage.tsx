import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api.ts';

interface ProductRow {
  id: number;
  sku: string;
  name: string;
  categoryName: string;
  sellingPrice: number;
  costPrice: number;
  profitMarginPct: number;
  historicalSales: number;
  predictedDemand: number;
  status: string;
  availableStock: number | null;
  stockStatus: string | null;
}

export default function ProductsPage() {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [stockFilter, setStockFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [form, setForm] = useState({
    sku: '',
    name: '',
    categoryName: 'Electronics',
    sellingPrice: 99,
    costPrice: 45,
    availableStock: 100,
    reorderLevel: 25,
    excessThreshold: 180,
  });

  const loadProducts = async () => {
    try {
      setLoading(true);
      const res = await api.get<{ products: ProductRow[]; categories: Array<{ id: number; name: string }> }>('/products');
      setProducts(res.data.products);
      setCategories(res.data.categories);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load products.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({
      sku: '',
      name: '',
      categoryName: categories[0]?.name ?? 'Electronics',
      sellingPrice: 99,
      costPrice: 45,
      availableStock: 100,
      reorderLevel: 25,
      excessThreshold: 180,
    });
    setModalOpen(true);
  };

  const openEdit = (p: ProductRow) => {
    setEditing(p);
    setForm({
      sku: p.sku,
      name: p.name,
      categoryName: p.categoryName,
      sellingPrice: p.sellingPrice,
      costPrice: p.costPrice,
      availableStock: p.availableStock ?? 0,
      reorderLevel: 25,
      excessThreshold: 180,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      if (editing) {
        await api.put(`/products/${editing.id}`, {
          name: form.name,
          categoryName: form.categoryName,
          sellingPrice: form.sellingPrice,
          costPrice: form.costPrice,
          availableStock: form.availableStock,
        });
      } else {
        await api.post('/products', form);
      }
      setModalOpen(false);
      await loadProducts();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save product.'));
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.delete(`/products/${id}`);
      await loadProducts();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to delete product.'));
    }
  };

  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (categoryFilter !== 'All' && p.categoryName !== categoryFilter) return false;
      if (stockFilter !== 'All' && p.stockStatus !== stockFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return `${p.sku} ${p.name} ${p.categoryName}`.toLowerCase().includes(q);
      }
      return true;
    });
  }, [products, categoryFilter, stockFilter, search]);

  const statusTone = (st: string | null) => {
    if (st === 'Out of Stock' || st === 'Low Stock') return 'text-red-600';
    if (st === 'Excess Stock') return 'text-amber-700';
    return 'text-emerald-700';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">Product Catalog</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manage SKUs, pricing, profit margins, stock availability, and 30-day predicted demand.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap self-start"
        >
          <Plus className="w-4 h-4" />
          <span>Add Product</span>
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-52">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by SKU, product name, or category..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="All">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={stockFilter}
          onChange={(e) => setStockFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="All">All Stock Statuses</option>
          <option value="Healthy Stock">Healthy Stock</option>
          <option value="Low Stock">Low Stock</option>
          <option value="Out of Stock">Out of Stock</option>
          <option value="Excess Stock">Excess Stock</option>
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading products...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No products match your filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 text-left">
                <tr>
                  <th className="py-3 px-4 font-medium">SKU / Product</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium text-right">Price</th>
                  <th className="py-3 px-4 font-medium text-right">Cost</th>
                  <th className="py-3 px-4 font-medium text-right">Margin</th>
                  <th className="py-3 px-4 font-medium text-right">Stock</th>
                  <th className="py-3 px-4 font-medium text-right">Sales</th>
                  <th className="py-3 px-4 font-medium text-right">30d Demand</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <Link to={`/products/${p.id}`} className="font-medium text-slate-900 hover:text-indigo-600">
                        {p.name}
                      </Link>
                      <div className="text-xs font-mono text-slate-500">{p.sku}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{p.categoryName}</td>
                    <td className="py-3 px-4 text-right tabular-nums">${p.sellingPrice.toFixed(2)}</td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-600">${p.costPrice.toFixed(2)}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium">{p.profitMarginPct.toFixed(1)}%</td>
                    <td className="py-3 px-4 text-right tabular-nums">{p.availableStock ?? 0}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{p.historicalSales}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{Math.round(p.predictedDemand)}</td>
                    <td className={`py-3 px-4 text-xs font-medium ${statusTone(p.stockStatus)}`}>
                      {p.stockStatus ?? p.status}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="p-1.5 text-slate-400 hover:text-indigo-600 rounded"
                        title="Edit product"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(p.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded ml-1"
                        title="Delete product"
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

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <h2 className="text-lg font-display font-semibold text-slate-900">
              {editing ? 'Edit Product' : 'Add New Product'}
            </h2>
            <div className="space-y-3">
              {!editing && (
                <input
                  type="text"
                  placeholder="SKU (optional auto-generated)"
                  value={form.sku}
                  onChange={(e) => setForm({ ...form, sku: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              )}
              <input
                required
                type="text"
                placeholder="Product Name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <select
                value={form.categoryName}
                onChange={(e) => setForm({ ...form, categoryName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="Electronics">Electronics</option>
                <option value="Footwear">Footwear</option>
                <option value="Watches & Accessories">Watches & Accessories</option>
                <option value="Apparel">Apparel</option>
                <option value="Home & Kitchen">Home & Kitchen</option>
                <option value="Fitness & Gear">Fitness & Gear</option>
              </select>
              <div className="grid grid-cols-3 gap-3">
                <label className="text-xs text-slate-600">
                  Price ($)
                  <input
                    required
                    type="number"
                    step="0.01"
                    min={1}
                    value={form.sellingPrice}
                    onChange={(e) => setForm({ ...form, sellingPrice: Number(e.target.value) })}
                    className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  Cost ($)
                  <input
                    required
                    type="number"
                    step="0.01"
                    min={0}
                    value={form.costPrice}
                    onChange={(e) => setForm({ ...form, costPrice: Number(e.target.value) })}
                    className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  Stock Units
                  <input
                    required
                    type="number"
                    min={0}
                    value={form.availableStock}
                    onChange={(e) => setForm({ ...form, availableStock: Number(e.target.value) })}
                    className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
              >
                {editing ? 'Update Product' : 'Create Product'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
