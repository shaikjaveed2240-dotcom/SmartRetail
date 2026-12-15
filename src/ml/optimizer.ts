export interface OptimizerProductInput {
  id: number;
  name: string;
  categoryName: string;
  sellingPrice: number;
  costPrice: number;
  availableStock: number;
  reorderLevel: number;
  excessThreshold: number;
  predictedDemand30d: number;
  historicalSales: number;
  historicalPromoUplift: number;
  hasAffinitySupport: boolean;
}

export interface OptimizerSegmentInput {
  segmentName: string;
  customerCount: number;
  avgDiscountUsage: number;
  categoryShare: number; // 0..1 share of this segment preferring product's category
}

export interface OptimizerConstraints {
  minProfitMarginPct: number; // default 15
  maxInventoryRatio: number; // default 0.90 (cannot exceed 90% of available stock or 100%)
}

export interface DiscountSimulation {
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

export interface PromotionRecommendationOutput {
  productId: number;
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
  discountOptions: DiscountSimulation[];
  riskIndicators: {
    inventoryRisk: 'Low' | 'Moderate' | 'High';
    demandRisk: 'Low' | 'Moderate' | 'High';
    profitabilityRisk: 'Low' | 'Moderate' | 'High';
    customerRelevance: 'High' | 'Moderate' | 'Low';
  };
  reasons: string[];
  feasible: boolean;
  constraintMessage: string | null;
}

const DISCOUNT_TIERS = [5, 10, 15, 20, 25];

function clamp(val: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, val));
}

export function evaluateDiscountTier(
  product: OptimizerProductInput,
  segment: OptimizerSegmentInput,
  discountPct: number,
  constraints: OptimizerConstraints,
): DiscountSimulation {
  const discountedPrice = Number((product.sellingPrice * (1 - discountPct / 100)).toFixed(2));
  const profitPerUnit = Number((discountedPrice - product.costPrice).toFixed(2));
  const marginAfterDiscountPct =
    discountedPrice > 0 ? Number(((profitPerUnit / discountedPrice) * 100).toFixed(2)) : 0;

  // Elasticity uplift: combines discount tier, segment discount sensitivity, and historical promo lift
  const elasticity = 1.15 + segment.avgDiscountUsage * 0.9 + Math.min(0.4, product.historicalPromoUplift * 0.5);
  const upliftMultiplier = 1 + (discountPct / 100) * elasticity;
  const baseDemand = Math.max(5, product.predictedDemand30d);
  const estimatedPromoDemand = Number((baseDemand * upliftMultiplier).toFixed(1));
  const requiredInventory = Math.ceil(estimatedPromoDemand);

  const expectedRevenue = Number((discountedPrice * estimatedPromoDemand).toFixed(2));
  const expectedProfit = Number((profitPerUnit * estimatedPromoDemand).toFixed(2));

  const passesMargin = marginAfterDiscountPct >= constraints.minProfitMarginPct && profitPerUnit > 0;
  const passesInventory =
    product.availableStock > 0 && requiredInventory <= Math.floor(product.availableStock * constraints.maxInventoryRatio);

  return {
    discountPct,
    discountedPrice,
    profitPerUnit,
    marginAfterDiscountPct,
    estimatedPromoDemand,
    expectedRevenue,
    expectedProfit,
    requiredInventory,
    passesMargin,
    passesInventory,
    feasible: passesMargin && passesInventory,
  };
}

export function optimizeProductPromotion(
  product: OptimizerProductInput,
  segments: OptimizerSegmentInput[],
  constraints: OptimizerConstraints,
): PromotionRecommendationOutput {
  // Choose best-aligned target segment with highest combined category preference & promo responsiveness
  const sortedSegments = [...segments].sort((a, b) => {
    const scoreA = a.categoryShare * 0.65 + a.avgDiscountUsage * 0.35;
    const scoreB = b.categoryShare * 0.65 + b.avgDiscountUsage * 0.35;
    return scoreB - scoreA;
  });

  const bestSegment: OptimizerSegmentInput = sortedSegments[0] ?? {
    segmentName: 'Frequent Buyers',
    customerCount: 25,
    avgDiscountUsage: 0.3,
    categoryShare: 0.25,
  };

  // 1. Customer Preference Score (0..100)
  const customerPrefScore = Number(
    clamp(bestSegment.categoryShare * 160 + bestSegment.avgDiscountUsage * 45 + (product.hasAffinitySupport ? 15 : 0)).toFixed(1),
  );

  // 2. Demand Opportunity Score (0..100)
  // Avoid unnecessary discounts on products already experiencing strong organic demand vs stock
  const demandToStockRatio = product.availableStock > 0 ? product.predictedDemand30d / product.availableStock : 2;
  let demandOppScore = 0;
  if (product.availableStock <= 0 || demandToStockRatio >= 0.85) {
    // High organic demand or stock deficit -> poor candidate for discounting
    demandOppScore = 15;
  } else if (demandToStockRatio < 0.35) {
    // Slow-moving relative to stock -> high opportunity to stimulate demand
    demandOppScore = 92;
  } else {
    demandOppScore = clamp(100 - demandToStockRatio * 95);
  }
  demandOppScore = Number(demandOppScore.toFixed(1));

  // 3. Inventory Suitability Score (0..100)
  let inventorySuitScore = 0;
  if (product.availableStock <= product.reorderLevel) {
    inventorySuitScore = 5;
  } else if (product.availableStock >= product.excessThreshold || demandToStockRatio < 0.4) {
    const coverageRatio = Math.min(4, product.availableStock / Math.max(1, product.predictedDemand30d));
    inventorySuitScore = clamp(65 + coverageRatio * 9);
  } else {
    inventorySuitScore = clamp(40 + ((product.availableStock - product.predictedDemand30d) / Math.max(1, product.availableStock)) * 50);
  }
  inventorySuitScore = Number(inventorySuitScore.toFixed(1));

  // Simulate all 5 discount tiers
  const discountOptions = DISCOUNT_TIERS.map((d) => evaluateDiscountTier(product, bestSegment, d, constraints));

  // Business Rule Check: avoid discounting if stock shortage or already experiencing strong demand
  const stockShortage = product.availableStock <= product.reorderLevel || product.availableStock < product.predictedDemand30d;
  const strongOrganicDemand = demandToStockRatio >= 0.72 && product.availableStock < product.excessThreshold;

  const feasibleOptions = discountOptions.filter((opt) => opt.feasible);

  // Pick feasible tier maximizing expected gross profit while clearing meaningful inventory
  let selected = feasibleOptions.sort((a, b) => b.expectedProfit - a.expectedProfit)[0];

  const isFeasible = Boolean(selected) && !stockShortage && !strongOrganicDemand;

  if (!selected) {
    selected = discountOptions[0]; // fallback preview row for diagnostics
  }

  // 4. Profitability Score (0..100)
  const marginBuffer = selected.marginAfterDiscountPct - constraints.minProfitMarginPct;
  const profitabilityScore = Number(
    (selected.passesMargin ? clamp(45 + marginBuffer * 2.2) : clamp(selected.marginAfterDiscountPct * 1.5, 0, 35)).toFixed(1),
  );

  // Weighted Promotion Score
  const promotionScore = Number(
    (
      0.3 * customerPrefScore +
      0.25 * demandOppScore +
      0.25 * inventorySuitScore +
      0.2 * profitabilityScore
    ).toFixed(1),
  );

  const inventoryRisk: 'Low' | 'Moderate' | 'High' =
    stockShortage || !selected.passesInventory
      ? 'High'
      : product.availableStock < selected.requiredInventory * 1.25
        ? 'Moderate'
        : 'Low';

  const demandRisk: 'Low' | 'Moderate' | 'High' = strongOrganicDemand ? 'High' : demandOppScore < 45 ? 'Moderate' : 'Low';

  const profitabilityRisk: 'Low' | 'Moderate' | 'High' = !selected.passesMargin
    ? 'High'
    : selected.marginAfterDiscountPct < constraints.minProfitMarginPct + 5
      ? 'Moderate'
      : 'Low';

  const customerRelevance: 'High' | 'Moderate' | 'Low' =
    customerPrefScore >= 65 ? 'High' : customerPrefScore >= 40 ? 'Moderate' : 'Low';

  const reasons: string[] = [];
  let constraintMessage: string | null = null;

  if (!isFeasible) {
    constraintMessage = 'No suitable promotion recommended under current business constraints.';
    if (stockShortage) {
      reasons.push(
        `Insufficient inventory: ${product.availableStock} units available vs ${Math.round(product.predictedDemand30d)} predicted 30-day demand.`,
      );
    }
    if (strongOrganicDemand) {
      reasons.push(
        `Strong organic demand detected (${Math.round(product.predictedDemand30d)} predicted units); discounting would erode margin unnecessarily.`,
      );
    }
    if (feasibleOptions.length === 0) {
      reasons.push(
        `All discount tiers (5%-25%) either breach the ${constraints.minProfitMarginPct}% minimum profit margin or exceed available stock.`,
      );
    }
  } else {
    if (product.availableStock >= product.excessThreshold || demandToStockRatio < 0.4) {
      reasons.push(`Excess inventory detected (${product.availableStock} units on hand vs ${Math.round(product.predictedDemand30d)} forecast).`);
    } else {
      reasons.push(`Healthy stock capacity (${product.availableStock} units) safely covers projected promotional demand (${selected.requiredInventory} units).`);
    }
    if (demandOppScore >= 60) {
      reasons.push(`Organic demand is moderate/slow relative to stock, creating strong uplift headroom.`);
    }
    reasons.push(
      `Target segment "${bestSegment.segmentName}" shows ${(bestSegment.categoryShare * 100).toFixed(0)}% preference alignment in ${product.categoryName}.`,
    );
    reasons.push(
      `At ${selected.discountPct}% off ($${selected.discountedPrice.toFixed(2)}), post-discount margin is ${selected.marginAfterDiscountPct.toFixed(1)}% (satisfies >= ${constraints.minProfitMarginPct}% constraint).`,
    );
    if (product.hasAffinitySupport) {
      reasons.push(`Supported by Apriori co-purchase affinity rules to drive basket expansion.`);
    }
  }

  return {
    productId: product.id,
    targetSegment: bestSegment.segmentName,
    recommendedDiscountPct: isFeasible ? selected.discountPct : 0,
    promotionScore,
    customerPrefScore,
    demandOppScore,
    inventorySuitScore,
    profitabilityScore,
    availableInventory: product.availableStock,
    predictedDemand: Number(product.predictedDemand30d.toFixed(1)),
    discountedPrice: selected.discountedPrice,
    profitPerUnit: selected.profitPerUnit,
    estimatedPromoDemand: selected.estimatedPromoDemand,
    expectedRevenue: isFeasible ? selected.expectedRevenue : 0,
    expectedProfit: isFeasible ? selected.expectedProfit : 0,
    requiredInventory: selected.requiredInventory,
    discountOptions,
    riskIndicators: {
      inventoryRisk,
      demandRisk,
      profitabilityRisk,
      customerRelevance,
    },
    reasons,
    feasible: isFeasible,
    constraintMessage,
  };
}
