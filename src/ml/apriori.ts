export interface BasketRecord {
  transactionId: number;
  segmentName: string;
  productIds: number[];
}

export interface ProductLookup {
  id: number;
  name: string;
  categoryName: string;
}

export interface AssociationRuleOutput {
  antecedentProductId: number;
  consequentProductId: number;
  antecedentName: string;
  consequentName: string;
  support: number;
  confidence: number;
  lift: number;
  supportingCount: number;
  targetSegment: string;
  explanation: string;
}

export function runAprioriRules(
  baskets: BasketRecord[],
  productMap: Map<number, ProductLookup>,
  minSupport = 0.015,
  minConfidence = 0.2,
  maxRules = 24,
): AssociationRuleOutput[] {
  const totalTx = baskets.length;
  if (totalTx < 5) return [];

  // Count 1-itemsets
  const itemCounts = new Map<number, number>();
  const uniqueBaskets = baskets.map((b) => ({
    ...b,
    uniqueItems: Array.from(new Set(b.productIds)),
  }));

  for (const b of uniqueBaskets) {
    for (const pid of b.uniqueItems) {
      itemCounts.set(pid, (itemCounts.get(pid) ?? 0) + 1);
    }
  }

  const frequentItems = Array.from(itemCounts.entries())
    .filter(([, count]) => count / totalTx >= minSupport)
    .map(([pid]) => pid);

  if (frequentItems.length < 2) return [];

  const freqSet = new Set(frequentItems);

  // Count 2-itemsets and segment co-occurrences
  const pairCounts = new Map<string, number>();
  const pairSegments = new Map<string, Map<string, number>>();

  for (const b of uniqueBaskets) {
    const items = b.uniqueItems.filter((id) => freqSet.has(id)).sort((a, c) => a - c);
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const key = `${items[i]}|${items[j]}`;
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);

        const segMap = pairSegments.get(key) ?? new Map<string, number>();
        segMap.set(b.segmentName, (segMap.get(b.segmentName) ?? 0) + 1);
        pairSegments.set(key, segMap);
      }
    }
  }

  const rules: AssociationRuleOutput[] = [];

  for (const [key, pairCount] of pairCounts.entries()) {
    const support = pairCount / totalTx;
    if (support < minSupport || pairCount < 3) continue;

    const [aStr, bStr] = key.split('|');
    const a = Number(aStr);
    const b = Number(bStr);

    const prodA = productMap.get(a);
    const prodB = productMap.get(b);
    if (!prodA || !prodB) continue;

    // Dominant segment for this pair
    const segMap = pairSegments.get(key)!;
    let topSeg = 'Frequent Buyers';
    let topSegCount = -1;
    for (const [seg, cnt] of segMap.entries()) {
      if (cnt > topSegCount) {
        topSegCount = cnt;
        topSeg = seg;
      }
    }

    const supA = (itemCounts.get(a) ?? 1) / totalTx;
    const supB = (itemCounts.get(b) ?? 1) / totalTx;

    // Rule A -> B
    const confAB = pairCount / (itemCounts.get(a) ?? 1);
    const liftAB = confAB / supB;
    if (confAB >= minConfidence && liftAB > 1.05) {
      rules.push({
        antecedentProductId: a,
        consequentProductId: b,
        antecedentName: prodA.name,
        consequentName: prodB.name,
        support: Number(support.toFixed(4)),
        confidence: Number(confAB.toFixed(4)),
        lift: Number(liftAB.toFixed(2)),
        supportingCount: pairCount,
        targetSegment: topSeg,
        explanation: `Customers purchasing ${prodA.name} frequently also purchase ${prodB.name} (${(confAB * 100).toFixed(1)}% confidence, ${liftAB.toFixed(2)}x lift across ${pairCount} transactions).`,
      });
    }

    // Rule B -> A
    const confBA = pairCount / (itemCounts.get(b) ?? 1);
    const liftBA = confBA / supA;
    if (confBA >= minConfidence && liftBA > 1.05) {
      rules.push({
        antecedentProductId: b,
        consequentProductId: a,
        antecedentName: prodB.name,
        consequentName: prodA.name,
        support: Number(support.toFixed(4)),
        confidence: Number(confBA.toFixed(4)),
        lift: Number(liftBA.toFixed(2)),
        supportingCount: pairCount,
        targetSegment: topSeg,
        explanation: `Customers purchasing ${prodB.name} frequently also purchase ${prodA.name} (${(confBA * 100).toFixed(1)}% confidence, ${liftBA.toFixed(2)}x lift across ${pairCount} transactions).`,
      });
    }
  }

  return rules.sort((x, y) => y.lift * y.confidence - x.lift * x.confidence).slice(0, maxRules);
}
