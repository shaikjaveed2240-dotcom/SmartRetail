import { useEffect, useState } from 'react';
import { Check, Database, RefreshCw } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api.ts';

export type BuiltinDatasetId = 'smartretail_demo' | 'uci_online_retail' | 'kaggle_superstore';

export interface BuiltinDatasetInfo {
  id: BuiltinDatasetId;
  name: string;
  source: string;
  timeframe: string;
  description: string;
  highlights: string;
}

export interface SwitchDatasetResult {
  datasetId: BuiltinDatasetId;
  datasetName: string;
  counts: Record<string, number>;
  silhouetteScore: number;
  forecastsComputed: number;
  affinityRulesFound: number;
  recommendationsGenerated: number;
}

interface DatasetsResponse {
  activeDatasetId: string;
  activeDatasetName: string;
  datasets: BuiltinDatasetInfo[];
}

export default function DatasetSwitcherBar({
  variant = 'compact',
  onSwitched,
}: {
  variant?: 'compact' | 'full';
  onSwitched?: (result: SwitchDatasetResult) => Promise<void> | void;
}) {
  const [activeId, setActiveId] = useState<string>('smartretail_demo');
  const [activeName, setActiveName] = useState<string>('SmartRetail Omnichannel');
  const [datasets, setDatasets] = useState<BuiltinDatasetInfo[]>([]);
  const [switchingId, setSwitchingId] = useState<BuiltinDatasetId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<SwitchDatasetResult | null>(null);

  useEffect(() => {
    let active = true;
    api
      .get<DatasetsResponse>('/data/datasets')
      .then((res) => {
        if (!active) return;
        setActiveId(res.data.activeDatasetId);
        setActiveName(res.data.activeDatasetName);
        setDatasets(res.data.datasets);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSwitch = async (datasetId: BuiltinDatasetId) => {
    if (switchingId) return;
    try {
      setSwitchingId(datasetId);
      setError(null);
      setLastResult(null);
      const res = await api.post<SwitchDatasetResult>('/data/switch-dataset', { datasetId }, { timeout: 120000 });
      setActiveId(res.data.datasetId);
      setActiveName(res.data.datasetName);
      setLastResult(res.data);
      if (onSwitched) {
        await onSwitched(res.data);
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to switch dataset.'));
    } finally {
      setSwitchingId(null);
    }
  };

  if (datasets.length === 0) return null;

  if (variant === 'compact') {
    const activeMeta = datasets.find((d) => d.id === activeId);
    return (
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 space-y-2">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-slate-600 min-w-0">
            <Database className="w-4 h-4 text-indigo-600 shrink-0" />
            <span className="font-semibold text-slate-900 whitespace-nowrap">Active Dataset:</span>
            <span className="font-medium text-slate-800 truncate">{activeName}</span>
            {activeMeta && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-500 hidden sm:inline whitespace-nowrap">{activeMeta.timeframe}</span>
                <span aria-hidden="true" className="hidden md:inline">·</span>
                <span className="text-slate-500 hidden md:inline tabular-nums whitespace-nowrap">
                  {activeMeta.highlights}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start lg:self-auto">
            {datasets.map((ds) => {
              const isSelected = activeId === ds.id;
              const isBusy = switchingId === ds.id;
              return (
                <button
                  key={ds.id}
                  type="button"
                  disabled={switchingId !== null}
                  onClick={() => handleSwitch(ds.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                    isSelected ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isBusy ? <RefreshCw className="w-3 h-3 animate-spin" /> : isSelected ? <Check className="w-3 h-3" /> : null}
                  <span>{ds.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {error && <div className="text-xs text-red-600">{error}</div>}
        {lastResult && (
          <div className="text-xs text-emerald-700 tabular-nums">
            Switched to {lastResult.datasetName} — Silhouette {lastResult.silhouetteScore.toFixed(3)}, {lastResult.forecastsComputed} forecasts, {lastResult.affinityRulesFound} Apriori rules, {lastResult.recommendationsGenerated} promotion recommendations computed.
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-base font-display font-semibold text-slate-900 flex items-center gap-2">
            <Database className="w-4 h-4 text-indigo-600" />
            <span>Built-In Retail Datasets (One-Click Switch)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Switch between the benchmark synthetic workspace, UCI Online Retail (UK), and Kaggle Superstore Sales. Switching commits records to PostgreSQL and retrains all ML models automatically.
          </p>
        </div>
        <div className="text-xs text-slate-600 whitespace-nowrap shrink-0">
          Active: <strong className="text-slate-900">{activeName}</strong>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-lg">{error}</div>}

      {lastResult && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs px-3.5 py-2.5 rounded-lg tabular-nums">
          Loaded <strong>{lastResult.datasetName}</strong> ({lastResult.counts.products ?? 0} SKUs, {lastResult.counts.customers ?? 0} customers, {lastResult.counts.transactions ?? 0} transactions) — K-Means Silhouette {lastResult.silhouetteScore.toFixed(3)} · {lastResult.forecastsComputed} forecasts · {lastResult.affinityRulesFound} affinity rules · {lastResult.recommendationsGenerated} promotion scores.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {datasets.map((ds) => {
          const isCurrent = activeId === ds.id;
          const isBusy = switchingId === ds.id;
          return (
            <div
              key={ds.id}
              className={`border rounded-xl p-4 flex flex-col justify-between gap-4 transition-colors ${
                isCurrent ? 'border-indigo-300 bg-indigo-50/40' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="space-y-1.5">
                <div className="text-xs text-slate-500 flex items-center gap-1.5">
                  <span>{ds.source}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{ds.timeframe}</span>
                </div>
                <div className="text-sm font-display font-semibold text-slate-900">{ds.name}</div>
                <p className="text-xs text-slate-600 leading-relaxed">{ds.description}</p>
                <div className="text-xs font-medium text-slate-700 pt-1 tabular-nums">{ds.highlights}</div>
              </div>

              <button
                type="button"
                disabled={switchingId !== null}
                onClick={() => handleSwitch(ds.id)}
                className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap disabled:opacity-60 ${
                  isCurrent
                    ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {isBusy ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Loading & Training ML...</span>
                  </>
                ) : isCurrent ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Active (Reload & Retrain)</span>
                  </>
                ) : (
                  <span>Switch to {ds.name}</span>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
