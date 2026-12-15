import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api.ts';

export default function SettingsPage() {
  const [settings, setSettings] = useState({
    minProfitMarginPct: '15',
    defaultReorderLevel: '25',
    defaultExcessThreshold: '180',
    maxPromoInventoryRatio: '0.90',
    forecastDefaultHorizon: '30',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ settings: Record<string, string> }>('/settings')
      .then((res) => setSettings((prev) => ({ ...prev, ...res.data.settings })))
      .catch((err) => setError(extractErrorMessage(err, 'Failed to load settings.')))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      setError(null);
      setSavedMsg(null);
      await api.put('/settings', { settings });
      setSavedMsg('Business constraints and inventory thresholds saved to PostgreSQL.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to save settings.'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading configuration...</div>;

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-display font-bold text-slate-900">Optimization & Threshold Settings</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Configure profitability guardrails and inventory alert thresholds used by the AI Promotion Optimizer.
        </p>
      </div>

      {savedMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-3 rounded-lg">
          {savedMsg}
        </div>
      )}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
      )}

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <label className="block text-sm font-medium text-slate-900">
            Minimum Profit Margin Constraint (%)
          </label>
          <p className="text-xs text-slate-500 mb-1.5">
            Any discount tier resulting in a post-discount margin below this floor is automatically rejected.
          </p>
          <input
            type="number"
            min={1}
            max={80}
            step={0.5}
            value={settings.minProfitMarginPct}
            onChange={(e) => setSettings({ ...settings, minProfitMarginPct: e.target.value })}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-900">
            Max Promotional Inventory Allocation Ratio
          </label>
          <p className="text-xs text-slate-500 mb-1.5">
            Maximum fraction of available stock that a single promotional campaign may consume (e.g., 0.90 = 90%).
          </p>
          <input
            type="number"
            min={0.1}
            max={1}
            step={0.05}
            value={settings.maxPromoInventoryRatio}
            onChange={(e) => setSettings({ ...settings, maxPromoInventoryRatio: e.target.value })}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-900">Default Low-Stock Reorder Level</label>
            <input
              type="number"
              min={1}
              value={settings.defaultReorderLevel}
              onChange={(e) => setSettings({ ...settings, defaultReorderLevel: e.target.value })}
              className="mt-1.5 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-900">Default Excess Stock Threshold</label>
            <input
              type="number"
              min={20}
              value={settings.defaultExcessThreshold}
              onChange={(e) => setSettings({ ...settings, defaultExcessThreshold: e.target.value })}
              className="mt-1.5 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
            />
          </div>
        </div>

        <div className="pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
