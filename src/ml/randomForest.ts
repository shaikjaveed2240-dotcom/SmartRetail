export interface DailySalesPoint {
  date: string; // YYYY-MM-DD
  unitsSold: number;
  sellingPrice: number;
  promoActive: number; // 0 or 1
}

export interface ForecastSeriesPoint {
  date: string;
  actual: number | null;
  predicted: number | null;
  forecast: number | null;
  split: 'train' | 'test' | 'future';
}

export interface DemandForecastOutput {
  horizonDays: number;
  forecastUnits: number;
  mae: number | null;
  rmse: number | null;
  r2Score: number | null;
  isBaseline: boolean;
  warningMessage: string | null;
  series: ForecastSeriesPoint[];
}

interface TreeNode {
  isLeaf: boolean;
  value?: number;
  featureIdx?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
}

class SeededRng {
  private state: number;
  constructor(seed: number) {
    this.state = seed % 2147483647;
    if (this.state <= 0) this.state += 2147483646;
  }
  next(): number {
    this.state = (this.state * 16807) % 2147483647;
    return (this.state - 1) / 2147483646;
  }
}

function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function variance(arr: number[]): number {
  if (arr.length <= 1) return 0;
  const m = mean(arr);
  return arr.reduce((s, v) => s + (v - m) * (v - m), 0) / arr.length;
}

function buildRegressionTree(
  X: number[][],
  y: number[],
  indices: number[],
  depth: number,
  maxDepth: number,
  minSamplesLeaf: number,
  maxFeatures: number,
  rng: SeededRng,
): TreeNode {
  const ys = indices.map((i) => y[i]);
  if (depth >= maxDepth || indices.length <= minSamplesLeaf * 2 || variance(ys) < 1e-6) {
    return { isLeaf: true, value: mean(ys) };
  }

  const totalFeatures = X[0].length;
  const featureOrder = Array.from({ length: totalFeatures }, (_, i) => i);
  for (let i = featureOrder.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [featureOrder[i], featureOrder[j]] = [featureOrder[j], featureOrder[i]];
  }
  const candidateFeatures = featureOrder.slice(0, maxFeatures);

  let bestFeature = -1;
  let bestThreshold = 0;
  let bestScore = Infinity;
  let bestLeft: number[] = [];
  let bestRight: number[] = [];

  for (const f of candidateFeatures) {
    const vals = Array.from(new Set(indices.map((idx) => X[idx][f]))).sort((a, b) => a - b);
    if (vals.length <= 1) continue;

    // Sample up to 12 candidate thresholds for speed & regularity
    const step = Math.max(1, Math.floor(vals.length / 12));
    for (let t = 0; t < vals.length - 1; t += step) {
      const thr = (vals[t] + vals[t + 1]) / 2;
      const leftIdx: number[] = [];
      const rightIdx: number[] = [];
      for (const idx of indices) {
        if (X[idx][f] <= thr) leftIdx.push(idx);
        else rightIdx.push(idx);
      }
      if (leftIdx.length < minSamplesLeaf || rightIdx.length < minSamplesLeaf) continue;

      const leftY = leftIdx.map((i) => y[i]);
      const rightY = rightIdx.map((i) => y[i]);
      const weightedVar = leftIdx.length * variance(leftY) + rightIdx.length * variance(rightY);
      if (weightedVar < bestScore) {
        bestScore = weightedVar;
        bestFeature = f;
        bestThreshold = thr;
        bestLeft = leftIdx;
        bestRight = rightIdx;
      }
    }
  }

  if (bestFeature === -1) {
    return { isLeaf: true, value: mean(ys) };
  }

  return {
    isLeaf: false,
    featureIdx: bestFeature,
    threshold: bestThreshold,
    left: buildRegressionTree(X, y, bestLeft, depth + 1, maxDepth, minSamplesLeaf, maxFeatures, rng),
    right: buildRegressionTree(X, y, bestRight, depth + 1, maxDepth, minSamplesLeaf, maxFeatures, rng),
  };
}

function predictTree(node: TreeNode, row: number[]): number {
  if (node.isLeaf) return node.value ?? 0;
  if (row[node.featureIdx!] <= node.threshold!) {
    return predictTree(node.left!, row);
  }
  return predictTree(node.right!, row);
}

function dateFeatures(dateStr: string): { dayOfWeek: number; month: number; season: number } {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const dayOfWeek = d.getUTCDay();
  const month = d.getUTCMonth() + 1;
  const season = month === 12 || month <= 2 ? 0 : month <= 5 ? 1 : month <= 8 ? 2 : 3;
  return { dayOfWeek, month, season };
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function runRandomForestForecast(
  dailyHistory: DailySalesPoint[],
  horizonDays: number,
  defaultPrice: number,
  seedId = 42,
): DemandForecastOutput {
  const sorted = [...dailyHistory].sort((a, b) => a.date.localeCompare(b.date));
  const activeSalesDays = sorted.filter((d) => d.unitsSold > 0).length;

  // Explicit insufficient-data guard
  if (sorted.length < 14 || activeSalesDays < 5) {
    const avgDaily = sorted.length > 0 ? mean(sorted.map((s) => s.unitsSold)) : 1;
    const forecastUnits = Number((avgDaily * horizonDays).toFixed(1));
    const lastDate = sorted.length > 0 ? sorted[sorted.length - 1].date : new Date().toISOString().slice(0, 10);

    const series: ForecastSeriesPoint[] = sorted.map((pt) => ({
      date: pt.date,
      actual: pt.unitsSold,
      predicted: Number(avgDaily.toFixed(2)),
      forecast: null,
      split: 'train',
    }));

    for (let h = 1; h <= horizonDays; h++) {
      series.push({
        date: addDays(lastDate, h),
        actual: null,
        predicted: null,
        forecast: Number(avgDaily.toFixed(2)),
        split: 'future',
      });
    }

    return {
      horizonDays,
      forecastUnits,
      mae: null,
      rmse: null,
      r2Score: null,
      isBaseline: true,
      warningMessage:
        'Insufficient historical transaction volume (< 14 chronological days or < 5 active sales days). Showing an explicit moving-average baseline forecast instead of a trained Random Forest model.',
      series,
    };
  }

  // Build lag-engineered chronological feature matrix starting at index 7
  const X: number[][] = [];
  const y: number[] = [];
  const metaDates: string[] = [];

  for (let i = 7; i < sorted.length; i++) {
    const pt = sorted[i];
    const { dayOfWeek, month, season } = dateFeatures(pt.date);
    const lag1 = sorted[i - 1].unitsSold;
    const lag7Window = sorted.slice(i - 7, i).map((p) => p.unitsSold);
    const lag7Avg = mean(lag7Window);
    const prevPromo = sorted[i - 1].promoActive;

    X.push([dayOfWeek, month, season, pt.sellingPrice || defaultPrice, pt.promoActive, prevPromo, lag1, lag7Avg]);
    y.push(pt.unitsSold);
    metaDates.push(pt.date);
  }

  // Chronological 80/20 train/test split (prevents future data leakage)
  const splitIdx = Math.max(4, Math.floor(X.length * 0.8));
  const trainIndices = Array.from({ length: splitIdx }, (_, i) => i);
  const testIndices = Array.from({ length: X.length - splitIdx }, (_, i) => i + splitIdx);

  const nTrees = 24;
  const maxFeatures = Math.max(2, Math.round(Math.sqrt(X[0].length)));
  const rng = new SeededRng(seedId + 101);
  const forest: TreeNode[] = [];

  for (let t = 0; t < nTrees; t++) {
    const bootstrap: number[] = [];
    for (let b = 0; b < trainIndices.length; b++) {
      const pick = trainIndices[Math.floor(rng.next() * trainIndices.length)];
      bootstrap.push(pick);
    }
    forest.push(buildRegressionTree(X, y, bootstrap, 0, 6, 2, maxFeatures, rng));
  }

  const predictForest = (row: number[]) => {
    const preds = forest.map((tree) => predictTree(tree, row));
    return Math.max(0, mean(preds));
  };

  // Evaluate strictly on chronological test holdout
  const testActuals: number[] = [];
  const testPreds: number[] = [];
  const series: ForecastSeriesPoint[] = [];

  for (let i = 0; i < X.length; i++) {
    const pred = Number(predictForest(X[i]).toFixed(2));
    const isTest = i >= splitIdx;
    if (isTest) {
      testActuals.push(y[i]);
      testPreds.push(pred);
    }
    series.push({
      date: metaDates[i],
      actual: y[i],
      predicted: pred,
      forecast: null,
      split: isTest ? 'test' : 'train',
    });
  }

  let mae = 0;
  let rmse = 0;
  let r2Score = 0;
  if (testActuals.length > 0) {
    const absErrors = testActuals.map((a, idx) => Math.abs(a - testPreds[idx]));
    const sqErrors = testActuals.map((a, idx) => (a - testPreds[idx]) ** 2);
    mae = Number(mean(absErrors).toFixed(3));
    rmse = Number(Math.sqrt(mean(sqErrors)).toFixed(3));
    const yMean = mean(testActuals);
    const ssTot = testActuals.reduce((s, a) => s + (a - yMean) ** 2, 0);
    const ssRes = sqErrors.reduce((s, e) => s + e, 0);
    r2Score = ssTot > 1e-6 ? Number((1 - ssRes / ssTot).toFixed(3)) : 0;
  }

  // Iterative future forecast for horizonDays
  const rollingSales = sorted.slice(-7).map((s) => s.unitsSold);
  let lastDate = sorted[sorted.length - 1].date;
  let lastPrice = sorted[sorted.length - 1].sellingPrice || defaultPrice;
  let lastPromo = sorted[sorted.length - 1].promoActive;
  let forecastUnits = 0;

  for (let h = 1; h <= horizonDays; h++) {
    const nextDate = addDays(lastDate, 1);
    const { dayOfWeek, month, season } = dateFeatures(nextDate);
    const lag1 = rollingSales[rollingSales.length - 1];
    const lag7Avg = mean(rollingSales.slice(-7));

    const row = [dayOfWeek, month, season, lastPrice, 0, lastPromo, lag1, lag7Avg];
    const pred = Number(predictForest(row).toFixed(2));
    forecastUnits += pred;

    series.push({
      date: nextDate,
      actual: null,
      predicted: null,
      forecast: pred,
      split: 'future',
    });

    rollingSales.push(pred);
    lastDate = nextDate;
    lastPromo = 0;
  }

  return {
    horizonDays,
    forecastUnits: Number(forecastUnits.toFixed(1)),
    mae,
    rmse,
    r2Score,
    isBaseline: false,
    warningMessage: null,
    series,
  };
}
