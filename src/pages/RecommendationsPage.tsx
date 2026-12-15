import { useEffect, useState } from 'react';
import { Check, Edit2, Eye, RefreshCw, Sparkles, X } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api.ts';

interface DiscountSimulation {
  discountPct: number;
  discountedPrice: number;
  profitPerUnit: number;
  marginAfterDiscountPct: number;
  estimatedPromoDemand: number;
  expectedRevenue: number;
  expectedProfit: number;
  requiredInventory: number;
  passesMargin: boolean;
  passesInventory: boolean;
  feasible: boolean;
}

interface RecommendationRow {
  id: number;
  productId: number;
  productName: string;
  sku: string;
  categoryName: string;
  sellingPrice: number;
  costPrice: number;
  targetSegment: string;
  recommendedDiscountPct: number;
  promotionScore: number;
  customerPrefScore: number;
  demandOppScore: number;
  inventorySuitScore: number;
  profitabilityScore: number;
  availableInventory: number;
  predictedDemand: number;
  discountedPrice: number;
  profitPerUnit: number;
  estimatedPromoDemand: number;
  expectedRevenue: number;
  expectedProfit: number;
  requiredInventory: number;
  discountOptionsJson: string;
  riskIndicatorsJson: string;
  reasonsJson: string;
  feasible: boolean;
  constraintMessage: string | null;
  status: string;
}

interface AffinityRule {
  id: number;
  antecedentName: string;
  consequentName: string;
  support: number;
  confidence: number;
  lift: number;
  targetSegment: string;
  supportingCount: number;
  explanation: string;
}

export default function RecommendationsPage() {
  const [tab, setTab] = useState<'optimizer' | 'affinity'>('optimizer');
  const [recs, setRecs] = useState<RecommendationRow[]>([]);
  const [rules, setRules] = useState<AffinityRule[]>([]);
  const [filterFeasible, setFilterFeasible] = useState<'all' | 'feasible' | 'constrained'>('all');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [detailRec, setDetailRec] = useState<RecommendationRow | null>(null);
  const [modifyRec, setModifyRec] = useState<RecommendationRow | null>(null);
  const [newDiscount, setNewDiscount] = useState<number>(10);

  const loadAll = async () => {
    try {
      setLoading(true);
      const [recRes, ruleRes] = await Promise.all([
        api.get<{ recommendations: RecommendationRow[] }>('/recommendations'),
        api.get<{ rules: AffinityRule[] }>('/ml/product-affinity'),
      ]);
      setRecs(recRes.data.recommendations);
      setRules(ruleRes.data.rules);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load AI recommendations.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleRegenerate = async () => {
    try {
      setBusy(true);
      setError(null);
      const res = await api.post<{ recommendations: RecommendationRow[] }>('/recommendations/generate');
      setRecs(res.data.recommendations);
      setMessage('Promotion recommendations recalculated against live inventory, demand, and margin rules.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to regenerate recommendations.'));
    } finally {
      setBusy(false);
    }
  };

  const handleMineAffinity = async () => {
    try {
      setBusy(true);
      setError(null);
      const res = await api.post<{ rules: AffinityRule[] }>('/ml/product-affinity');
      setRules(res.data.rules);
      setMessage(`Apriori mined ${res.data.rules.length} association rules from transaction baskets.`);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to run Apriori mining.'));
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async (id: number) => {
    try {
      setError(null);
      const res = await api.post<{ campaign: { externalId: string; name: string } }>(`/recommendations/${id}/approve`);
      setMessage(`Approved and created campaign ${res.data.campaign.externalId} (${res.data.campaign.name}).`);
      await loadAll();
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to approve recommendation.'));
    }
  };

  const handleReject = async (id: number) => {
    try {
      setError(null);
      await api.post(`/recommendations/${id}/reject`);
      setMessage('Recommendation marked as Rejected.');
      await loadAll();
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to reject recommendation.'));
    }
  };

  const handleModifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modifyRec) return;
    try {
      setError(null);
      await api.put(`/recommendations/${modifyRec.id}/modify-discount`, { discountPct: newDiscount });
      setMessage(`Revalidated and updated ${modifyRec.productName} to ${newDiscount}% discount.`);
      setModifyRec(null);
      await loadAll();
    } catch (err) {
      setError(extractErrorMessage(err, 'Modified discount violates business constraints.'));
    }
  };

  const filteredRecs = recs.filter((r) => {
    if (filterFeasible === 'feasible') return r.feasible;
    if (filterFeasible === 'constrained') return !r.feasible;
    return true;
  });

  const parseJson = <T,>(raw: string, fallback: T): T => {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            AI Promotion Optimization & Product Affinity
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Weighted score: 0.30 Preference + 0.25 Demand Opportunity + 0.25 Inventory Suitability + 0.20 Profitability.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('optimizer')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                tab === 'optimizer' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Promotion Optimizer
            </button>
            <button
              type="button"
              onClick={() => setTab('affinity')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                tab === 'affinity' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Apriori Product Affinity
            </button>
          </div>

          {tab === 'optimizer' ? (
            <button
              type="button"
              onClick={handleRegenerate}
              disabled={busy}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
            >
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
              <span>Recalculate Promotions</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleMineAffinity}
              disabled={busy}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
            >
              <Sparkles className="w-4 h-4" />
              <span>Mine Apriori Rules</span>
            </button>
          )}
        </div>
      </div>

      {message && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-3 rounded-lg">
          {message}
        </div>
      )}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
      )}

      {tab === 'optimizer' ? (
        <>
          <div className="flex items-center gap-2">
            {[
              { id: 'all', label: `All Evaluated (${recs.length})` },
              { id: 'feasible', label: `Recommended (${recs.filter((r) => r.feasible).length})` },
              { id: 'constrained', label: `Blocked by Constraints (${recs.filter((r) => !r.feasible).length})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterFeasible(f.id as typeof filterFeasible)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                  filterFeasible === f.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Evaluating promotion opportunities...</div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {filteredRecs.map((rec) => {
                const reasons = parseJson<string[]>(rec.reasonsJson, []);
                const risks = parseJson<{
                  inventoryRisk: string;
                  demandRisk: string;
                  profitabilityRisk: string;
                  customerRelevance: string;
                }>(rec.riskIndicatorsJson, {
                  inventoryRisk: 'Low',
                  demandRisk: 'Low',
                  profitabilityRisk: 'Low',
                  customerRelevance: 'High',
                });

                return (
                  <div key={rec.id} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-base font-display font-semibold text-slate-900">
                            {rec.productName}
                          </h3>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {rec.categoryName} · Target: {rec.targetSegment} · Status: {rec.status}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-lg font-display font-bold text-indigo-700 tabular-nums">
                            {rec.promotionScore}/100
                          </div>
                          <div className="text-[11px] text-slate-500">Promotion Score</div>
                        </div>
                      </div>

                      {!rec.feasible ? (
                        <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs font-medium text-amber-800">
                          {rec.constraintMessage ?? 'No suitable promotion recommended under current business constraints.'}
                        </div>
                      ) : (
                        <div className="grid grid-cols-4 gap-3 mt-4 py-3 border-y border-slate-100 text-xs">
                          <div>
                            <div className="text-slate-500">Discount</div>
                            <div className="text-sm font-bold text-emerald-700 tabular-nums">
                              {rec.recommendedDiscountPct}% Off
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">Stock / Demand</div>
                            <div className="font-semibold tabular-nums">
                              {rec.availableInventory} / {Math.round(rec.predictedDemand)}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">Est. Revenue</div>
                            <div className="font-semibold tabular-nums">${rec.expectedRevenue.toLocaleString()}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">Est. Profit</div>
                            <div className="font-semibold tabular-nums text-indigo-700">
                              ${rec.expectedProfit.toLocaleString()}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Risk & Relevance Line */}
                      <div className="mt-3 text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                        <span>
                          Inventory Risk: <strong className={risks.inventoryRisk === 'High' ? 'text-red-600' : ''}>{risks.inventoryRisk}</strong>
                        </span>
                        <span>·</span>
                        <span>
                          Demand Risk: <strong className={risks.demandRisk === 'High' ? 'text-amber-700' : ''}>{risks.demandRisk}</strong>
                        </span>
                        <span>·</span>
                        <span>
                          Profit Risk: <strong className={risks.profitabilityRisk === 'High' ? 'text-red-600' : ''}>{risks.profitabilityRisk}</strong>
                        </span>
                        <span>·</span>
                        <span>
                          Relevance: <strong>{risks.customerRelevance}</strong>
                        </span>
                      </div>

                      <ul className="mt-3 space-y-1 text-xs text-slate-600 list-disc pl-4">
                        {reasons.slice(0, 3).map((rs, idx) => (
                          <li key={idx}>{rs}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setDetailRec(rec)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-indigo-600"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View Details & Simulations</span>
                      </button>

                      {rec.feasible && rec.status === 'Pending' && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setModifyRec(rec);
                              setNewDiscount(rec.recommendedDiscountPct);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg"
                          >
                            <Edit2 className="w-3 h-3" />
                            <span>Modify</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReject(rec.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 border border-red-200 hover:bg-red-50 rounded-lg"
                          >
                            <X className="w-3 h-3" />
                            <span>Reject</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApprove(rec.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
                          >
                            <Check className="w-3 h-3" />
                            <span>Approve</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h2 className="text-base font-display font-semibold text-slate-900">
              Apriori Product Co-Purchase Association Rules
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Generated dynamically from multi-item transaction baskets in PostgreSQL.
            </p>
          </div>
          {rules.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No association rules mined yet. Click "Mine Apriori Rules" above.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 text-left">
                  <tr>
                    <th className="py-3 px-4 font-medium">Purchased Product</th>
                    <th className="py-3 px-4 font-medium">Recommended Add-On</th>
                    <th className="py-3 px-4 font-medium">Target Segment</th>
                    <th className="py-3 px-4 font-medium text-right">Support</th>
                    <th className="py-3 px-4 font-medium text-right">Confidence</th>
                    <th className="py-3 px-4 font-medium text-right">Lift</th>
                    <th className="py-3 px-4 font-medium">Explanation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rules.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-medium text-slate-900">{r.antecedentName}</td>
                      <td className="py-3 px-4 font-medium text-indigo-700">{r.consequentName}</td>
                      <td className="py-3 px-4 text-slate-600">{r.targetSegment}</td>
                      <td className="py-3 px-4 text-right tabular-nums">{(r.support * 100).toFixed(1)}%</td>
                      <td className="py-3 px-4 text-right tabular-nums">{(r.confidence * 100).toFixed(1)}%</td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold">{r.lift.toFixed(2)}x</td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-md">{r.explanation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Detail Simulation Modal */}
      {detailRec && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl p-6 max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-display font-bold text-slate-900">
                  {detailRec.productName} · Score Breakdown & Discount Matrix
                </h2>
                <p className="text-xs text-slate-500">
                  Target Segment: {detailRec.targetSegment} · Selling ${detailRec.sellingPrice.toFixed(2)} · Cost $
                  {detailRec.costPrice.toFixed(2)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailRec(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-lg">
                <div className="text-slate-500">Preference (30%)</div>
                <div className="text-base font-bold tabular-nums">{detailRec.customerPrefScore}/100</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <div className="text-slate-500">Demand Opp (25%)</div>
                <div className="text-base font-bold tabular-nums">{detailRec.demandOppScore}/100</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <div className="text-slate-500">Inventory Suit (25%)</div>
                <div className="text-base font-bold tabular-nums">{detailRec.inventorySuitScore}/100</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <div className="text-slate-500">Profitability (20%)</div>
                <div className="text-base font-bold tabular-nums">{detailRec.profitabilityScore}/100</div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 text-slate-500 text-left">
                  <tr>
                    <th className="py-2 font-medium">Discount</th>
                    <th className="py-2 font-medium text-right">Promo Price</th>
                    <th className="py-2 font-medium text-right">Unit Profit</th>
                    <th className="py-2 font-medium text-right">Margin %</th>
                    <th className="py-2 font-medium text-right">Est. Demand</th>
                    <th className="py-2 font-medium text-right">Req. Stock</th>
                    <th className="py-2 font-medium text-right">Exp. Revenue</th>
                    <th className="py-2 font-medium text-right">Exp. Profit</th>
                    <th className="py-2 font-medium text-right">Constraints</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parseJson<DiscountSimulation[]>(detailRec.discountOptionsJson, []).map((opt) => (
                    <tr key={opt.discountPct} className={opt.discountPct === detailRec.recommendedDiscountPct ? 'bg-indigo-50/50' : ''}>
                      <td className="py-2 font-semibold tabular-nums">{opt.discountPct}%</td>
                      <td className="py-2 text-right tabular-nums">${opt.discountedPrice.toFixed(2)}</td>
                      <td className="py-2 text-right tabular-nums">${opt.profitPerUnit.toFixed(2)}</td>
                      <td className="py-2 text-right tabular-nums">{opt.marginAfterDiscountPct.toFixed(1)}%</td>
                      <td className="py-2 text-right tabular-nums">{opt.estimatedPromoDemand}</td>
                      <td className="py-2 text-right tabular-nums">{opt.requiredInventory}</td>
                      <td className="py-2 text-right tabular-nums">${opt.expectedRevenue.toLocaleString()}</td>
                      <td className="py-2 text-right tabular-nums font-medium">${opt.expectedProfit.toLocaleString()}</td>
                      <td className={`py-2 text-right font-medium ${opt.feasible ? 'text-emerald-700' : 'text-red-600'}`}>
                        {opt.feasible ? 'Valid' : !opt.passesMargin ? 'Margin Violation' : 'Stock Violation'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modify Discount Modal */}
      {modifyRec && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleModifySubmit} className="bg-white border border-slate-200 rounded-xl w-full max-w-sm p-6 space-y-4">
            <h2 className="text-lg font-display font-semibold text-slate-900">Modify & Revalidate Discount</h2>
            <p className="text-xs text-slate-500">
              {modifyRec.productName} · Available stock: {modifyRec.availableInventory} units
            </p>
            <label className="block text-xs text-slate-600">
              Discount Percentage (%)
              <select
                value={newDiscount}
                onChange={(e) => setNewDiscount(Number(e.target.value))}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {[5, 10, 15, 20, 25].map((d) => (
                  <option key={d} value={d}>
                    {d}%
                  </option>
                ))}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModifyRec(null)}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
              >
                Validate & Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
