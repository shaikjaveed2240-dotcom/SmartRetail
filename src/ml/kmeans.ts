export interface CustomerFeatureInput {
  id: number;
  recencyDays: number;
  purchaseFrequency: number;
  totalSpending: number;
  avgOrderValue: number;
  discountUsageRate: number;
  preferredCategory: string;
}

export interface ClusterResult {
  assignments: Map<number, number>;
  clusterProfiles: Array<{
    clusterIndex: number;
    segmentName: string;
    description: string;
    characteristics: string;
    customerCount: number;
    avgSpend: number;
    avgFrequency: number;
    avgRecency: number;
    avgOrderValue: number;
    avgDiscountUsage: number;
  }>;
  silhouetteScore: number;
}

function euclideanDistSq(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return sum;
}

function euclideanDist(a: number[], b: number[]): number {
  return Math.sqrt(euclideanDistSq(a, b));
}

export function runCustomerKMeans(customers: CustomerFeatureInput[], k = 4): ClusterResult {
  if (customers.length === 0) {
    return {
      assignments: new Map(),
      clusterProfiles: [],
      silhouetteScore: 0,
    };
  }

  const categories = Array.from(new Set(customers.map((c) => c.preferredCategory))).sort();
  const catIndex = new Map<string, number>(categories.map((c, idx) => [c, idx]));

  // Build raw feature vectors: RFM + AOV + discount usage + scaled category affinity index
  const rawVectors = customers.map((c) => {
    const catVec = new Array<number>(categories.length).fill(0);
    const idx = catIndex.get(c.preferredCategory) ?? 0;
    catVec[idx] = 1;
    return [
      c.recencyDays,
      c.purchaseFrequency,
      c.totalSpending,
      c.avgOrderValue,
      c.discountUsageRate,
      ...catVec,
    ];
  });

  const dims = rawVectors[0].length;
  const n = rawVectors.length;
  const means = new Array<number>(dims).fill(0);
  const stds = new Array<number>(dims).fill(0);

  for (let d = 0; d < dims; d++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += rawVectors[i][d];
    means[d] = sum / n;
  }

  for (let d = 0; d < dims; d++) {
    let sq = 0;
    for (let i = 0; i < n; i++) {
      const diff = rawVectors[i][d] - means[d];
      sq += diff * diff;
    }
    stds[d] = Math.sqrt(sq / n) || 1;
  }

  // Standardize with Z-score scaling; give category one-hot smaller weight so RFM+Discount dominates cleanly
  const scaled = rawVectors.map((vec) =>
    vec.map((val, d) => {
      const z = (val - means[d]) / stds[d];
      return d >= 5 ? z * 0.35 : z;
    }),
  );

  const effectiveK = Math.min(k, n);

  // Deterministic K-Means++ initialization
  const centroids: number[][] = [];
  centroids.push([...scaled[0]]);

  for (let c = 1; c < effectiveK; c++) {
    const dists = scaled.map((pt) => {
      let minD = Infinity;
      for (const cent of centroids) {
        const d = euclideanDistSq(pt, cent);
        if (d < minD) minD = d;
      }
      return minD;
    });
    let maxIdx = 0;
    for (let i = 1; i < dists.length; i++) {
      if (dists[i] > dists[maxIdx]) maxIdx = i;
    }
    centroids.push([...scaled[maxIdx]]);
  }

  const labels = new Array<number>(n).fill(0);
  const maxIter = 100;

  for (let iter = 0; iter < maxIter; iter++) {
    let changed = false;

    for (let i = 0; i < n; i++) {
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < effectiveK; c++) {
        const d = euclideanDistSq(scaled[i], centroids[c]);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      if (labels[i] !== bestC) {
        labels[i] = bestC;
        changed = true;
      }
    }

    const sums = Array.from({ length: effectiveK }, () => new Array<number>(dims).fill(0));
    const counts = new Array<number>(effectiveK).fill(0);

    for (let i = 0; i < n; i++) {
      const c = labels[i];
      counts[c]++;
      for (let d = 0; d < dims; d++) {
        sums[c][d] += scaled[i][d];
      }
    }

    for (let c = 0; c < effectiveK; c++) {
      if (counts[c] > 0) {
        for (let d = 0; d < dims; d++) {
          centroids[c][d] = sums[c][d] / counts[c];
        }
      }
    }

    if (!changed) break;
  }

  // Compute Silhouette Score
  let silhouetteSum = 0;
  if (effectiveK > 1 && n > effectiveK) {
    for (let i = 0; i < n; i++) {
      const myCluster = labels[i];
      let aSum = 0;
      let aCount = 0;
      const bSums = new Map<number, { sum: number; count: number }>();

      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const d = euclideanDist(scaled[i], scaled[j]);
        if (labels[j] === myCluster) {
          aSum += d;
          aCount++;
        } else {
          const entry = bSums.get(labels[j]) ?? { sum: 0, count: 0 };
          entry.sum += d;
          entry.count++;
          bSums.set(labels[j], entry);
        }
      }

      const a = aCount > 0 ? aSum / aCount : 0;
      let b = Infinity;
      for (const entry of bSums.values()) {
        if (entry.count > 0) {
          const meanB = entry.sum / entry.count;
          if (meanB < b) b = meanB;
        }
      }
      if (!isFinite(b)) b = 0;
      const s = Math.max(a, b) > 0 ? (b - a) / Math.max(a, b) : 0;
      silhouetteSum += s;
    }
  }
  const silhouetteScore = n > effectiveK ? Number((silhouetteSum / n).toFixed(4)) : 0;

  // Compute raw statistics per cluster to label segments semantically from cluster characteristics
  const clusterGroups = new Map<number, CustomerFeatureInput[]>();
  for (let i = 0; i < n; i++) {
    const c = labels[i];
    const list = clusterGroups.get(c) ?? [];
    list.push(customers[i]);
    clusterGroups.set(c, list);
  }

  const rawStats = Array.from(clusterGroups.entries()).map(([clusterIndex, members]) => {
    const len = members.length || 1;
    const avgSpend = members.reduce((s, m) => s + m.totalSpending, 0) / len;
    const avgFrequency = members.reduce((s, m) => s + m.purchaseFrequency, 0) / len;
    const avgRecency = members.reduce((s, m) => s + m.recencyDays, 0) / len;
    const avgOrderValue = members.reduce((s, m) => s + m.avgOrderValue, 0) / len;
    const avgDiscountUsage = members.reduce((s, m) => s + m.discountUsageRate, 0) / len;
    return {
      clusterIndex,
      customerCount: members.length,
      avgSpend,
      avgFrequency,
      avgRecency,
      avgOrderValue,
      avgDiscountUsage,
    };
  });

  // Assign understandable labels dynamically from centroid characteristics
  const assignedLabels = new Map<number, { name: string; description: string; characteristics: string }>();
  const remaining = [...rawStats];

  if (remaining.length > 0) {
    // 1. Highest spending/AOV cluster -> Premium Customers
    remaining.sort((a, b) => b.avgSpend + b.avgOrderValue * 2 - (a.avgSpend + a.avgOrderValue * 2));
    const premium = remaining.shift()!;
    assignedLabels.set(premium.clusterIndex, {
      name: 'Premium Customers',
      description: 'High lifetime spend and elevated average order values with low discount dependency.',
      characteristics: `Avg Spend $${premium.avgSpend.toFixed(0)} · AOV $${premium.avgOrderValue.toFixed(0)} · ${premium.avgRecency.toFixed(0)}d recency`,
    });
  }

  if (remaining.length > 0) {
    // 2. Highest recency days (longest since last purchase) -> Inactive Customers
    remaining.sort((a, b) => b.avgRecency - a.avgRecency);
    const inactive = remaining.shift()!;
    assignedLabels.set(inactive.clusterIndex, {
      name: 'Inactive Customers',
      description: 'At-risk or lapsed shoppers with high recency gaps requiring targeted re-engagement.',
      characteristics: `${inactive.avgRecency.toFixed(0)}d since last order · ${inactive.avgFrequency.toFixed(1)} orders/yr · ${(inactive.avgDiscountUsage * 100).toFixed(0)}% promo rate`,
    });
  }

  if (remaining.length > 0) {
    // 3. Highest purchase frequency -> Frequent Buyers
    remaining.sort((a, b) => b.avgFrequency - a.avgFrequency);
    const frequent = remaining.shift()!;
    assignedLabels.set(frequent.clusterIndex, {
      name: 'Frequent Buyers',
      description: 'Consistent repeat shoppers with steady order cadence and strong category loyalty.',
      characteristics: `${frequent.avgFrequency.toFixed(1)} orders/yr · Avg Spend $${frequent.avgSpend.toFixed(0)} · ${frequent.avgRecency.toFixed(0)}d recency`,
    });
  }

  // 4. Remaining -> Budget Shoppers
  for (const rem of remaining) {
    assignedLabels.set(rem.clusterIndex, {
      name: 'Budget Shoppers',
      description: 'Price-sensitive customers responding strongly to targeted discounts and bundle offers.',
      characteristics: `${(rem.avgDiscountUsage * 100).toFixed(0)}% promo usage · AOV $${rem.avgOrderValue.toFixed(0)} · ${rem.avgFrequency.toFixed(1)} orders/yr`,
    });
  }

  const assignments = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    assignments.set(customers[i].id, labels[i]);
  }

  const clusterProfiles = rawStats.map((stat) => {
    const meta = assignedLabels.get(stat.clusterIndex)!;
    return {
      clusterIndex: stat.clusterIndex,
      segmentName: meta.name,
      description: meta.description,
      characteristics: meta.characteristics,
      customerCount: stat.customerCount,
      avgSpend: Number(stat.avgSpend.toFixed(2)),
      avgFrequency: Number(stat.avgFrequency.toFixed(2)),
      avgRecency: Number(stat.avgRecency.toFixed(1)),
      avgOrderValue: Number(stat.avgOrderValue.toFixed(2)),
      avgDiscountUsage: Number(stat.avgDiscountUsage.toFixed(3)),
    };
  });

  return {
    assignments,
    clusterProfiles,
    silhouetteScore,
  };
}
