import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Edit3, PackageCheck } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api.ts';

interface InventoryRow {
  id: number;
  productId: number;
  sku: string;
  productName: string;
  categoryName: string;
  predictedDemand: number;
  availableStock: number;
  reorderLevel: number;
  excessThreshold: number;
  stockStatus: string;
  inventoryValue: number;
}

interface InventorySummary {
  totalAvailableUnits: number;
  totalInventoryValue: number;
  healthyCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  excessStockCount: number;
}

interface AlertRow {
  productId: number;
  productName: string;
  availableStock: number;
  predictedDemand: number;
  alertType: string;
  severity: string;
  message: string;
}

export default function InventoryPage() {
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [summary, setSummary] = useState<InventorySummary | null>(null);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingRow, setEditingRow] = useState<InventoryRow | null>(null);
  const [editValues, setEditValues] = useState({ availableStock: 0, reorderLevel: 25, excessThreshold: 180 });

  const loadInventory = async () => {
    try {
      setLoading(true);
      const [invRes, alertRes] = await Promise.all([
        api.get<{ inventory: InventoryRow[]; summary: InventorySummary }>('/inventory'),
        api.get<{ alerts: AlertRow[] }>('/inventory/alerts'),
      ]);
      setRows(invRes.data.inventory);
      setSummary(invRes.data.summary);
      setAlerts(alertRes.data.alerts);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load inventory data.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInventory();
  }, []);

  const openEdit = (row: InventoryRow) => {
    setEditingRow(row);
    setEditValues({
      availableStock: row.availableStock,
      reorderLevel: row.reorderLevel,
      excessThreshold: row.excessThreshold,
    });
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    try {
      await api.put(`/inventory/${editingRow.productId}`, editValues);
      setEditingRow(null);
      await loadInventory();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update inventory thresholds.'));
    }
  };

  const filtered = rows.filter((r) => statusFilter === 'All' || r.stockStatus === statusFilter);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-display font-bold text-slate-900">Inventory Risk & Stock Monitor</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Dynamic comparison of on-hand stock against predicted 30-day demand and configurable thresholds.
        </p>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
      )}

      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Total Units</div>
            <div className="text-xl font-display font-bold tabular-nums mt-1">
              {summary.totalAvailableUnits.toLocaleString()}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Inventory Cost Value</div>
            <div className="text-xl font-display font-bold tabular-nums mt-1">
              ${summary.totalInventoryValue.toLocaleString()}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-emerald-700 font-medium">Healthy Stock</div>
            <div className="text-xl font-display font-bold tabular-nums mt-1">{summary.healthyCount} SKUs</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-amber-700 font-medium">Excess Stock</div>
            <div className="text-xl font-display font-bold tabular-nums mt-1">{summary.excessStockCount} SKUs</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-red-600 font-medium">Low Stock</div>
            <div className="text-xl font-display font-bold tabular-nums mt-1">{summary.lowStockCount} SKUs</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-red-700 font-medium">Out of Stock</div>
            <div className="text-xl font-display font-bold tabular-nums mt-1">{summary.outOfStockCount} SKUs</div>
          </div>
        </div>
      )}

      {/* Dynamic Risk Detection Feed */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h2 className="text-base font-display font-semibold text-slate-900 mb-3">
          Dynamic Inventory Risk & Opportunity Detection
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-64 overflow-y-auto">
          {alerts.map((a) => (
            <div key={a.productId} className="p-3 border border-slate-200 rounded-lg flex items-start gap-3">
              {a.alertType === 'Shortage Risk' ? (
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              ) : (
                <PackageCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900">
                  {a.productName}{' '}
                  <span className={a.alertType === 'Shortage Risk' ? 'text-red-600 text-xs' : 'text-amber-700 text-xs'}>
                    · {a.alertType}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5">{a.message}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Status Filter */}
      <div className="flex flex-wrap items-center gap-2">
        {['All', 'Healthy Stock', 'Low Stock', 'Out of Stock', 'Excess Stock'].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
              statusFilter === st
                ? 'bg-indigo-600 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {/* Inventory Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading inventory...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 text-left">
                <tr>
                  <th className="py-3 px-4 font-medium">Product</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium text-right">Available</th>
                  <th className="py-3 px-4 font-medium text-right">Predicted 30d</th>
                  <th className="py-3 px-4 font-medium text-right">Reorder Lvl</th>
                  <th className="py-3 px-4 font-medium text-right">Excess Lvl</th>
                  <th className="py-3 px-4 font-medium text-right">Value ($)</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Adjust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => {
                  const shortage = r.availableStock < r.predictedDemand;
                  return (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{r.productName}</div>
                        <div className="text-xs font-mono text-slate-500">{r.sku}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-600">{r.categoryName}</td>
                      <td className={`py-3 px-4 text-right tabular-nums font-medium ${shortage ? 'text-red-600' : ''}`}>
                        {r.availableStock}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">{Math.round(r.predictedDemand)}</td>
                      <td className="py-3 px-4 text-right tabular-nums text-slate-500">{r.reorderLevel}</td>
                      <td className="py-3 px-4 text-right tabular-nums text-slate-500">{r.excessThreshold}</td>
                      <td className="py-3 px-4 text-right tabular-nums">${r.inventoryValue.toLocaleString()}</td>
                      <td className="py-3 px-4 text-xs font-medium">
                        {r.stockStatus === 'Healthy Stock' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Healthy Stock
                          </span>
                        ) : r.stockStatus === 'Excess Stock' ? (
                          <span className="text-amber-700">Excess Stock</span>
                        ) : (
                          <span className="text-red-600">{r.stockStatus}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(r)}
                          className="p-1.5 text-slate-500 hover:text-indigo-600 rounded"
                          title="Configure stock & thresholds"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editingRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={saveEdit} className="bg-white border border-slate-200 rounded-xl w-full max-w-sm p-6 space-y-4">
            <h2 className="text-lg font-display font-semibold text-slate-900">
              Update Stock Thresholds
            </h2>
            <p className="text-xs text-slate-500">{editingRow.productName}</p>
            <div className="space-y-3">
              <label className="block text-xs text-slate-600">
                Available Stock (units)
                <input
                  type="number"
                  min={0}
                  value={editValues.availableStock}
                  onChange={(e) => setEditValues({ ...editValues, availableStock: Number(e.target.value) })}
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </label>
              <label className="block text-xs text-slate-600">
                Low Stock Reorder Level
                <input
                  type="number"
                  min={1}
                  value={editValues.reorderLevel}
                  onChange={(e) => setEditValues({ ...editValues, reorderLevel: Number(e.target.value) })}
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </label>
              <label className="block text-xs text-slate-600">
                Excess Inventory Threshold
                <input
                  type="number"
                  min={10}
                  value={editValues.excessThreshold}
                  onChange={(e) => setEditValues({ ...editValues, excessThreshold: Number(e.target.value) })}
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
