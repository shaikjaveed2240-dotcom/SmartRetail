import { desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  appSettings,
  campaignRecommendations,
  campaigns,
  customerSegments,
  customers,
  demandForecasts,
  inventory,
  productAssociations,
  products,
  promotions,
  transactionItems,
  transactions,
} from '../db/schema.ts';
import { runAprioriRules, type BasketRecord, type ProductLookup } from '../ml/apriori.ts';
import { runCustomerKMeans } from '../ml/kmeans.ts';
import {
  evaluateDiscountTier,
  optimizeProductPromotion,
  type OptimizerConstraints,
  type OptimizerSegmentInput,
} from '../ml/optimizer.ts';
import { runRandomForestForecast, type DailySalesPoint } from '../ml/randomForest.ts';
import { classifyStockStatus, ensureDefaultSettings, seedSyntheticDataset } from './seedService.ts';
import {
  BUILTIN_DATASETS,
  clearAllRetailTables,
  seedKaggleSuperstoreDataset,
  seedUciOnlineRetailDataset,
  type BuiltinDatasetId,
} from './realDatasetPresets.ts';

function wrapDbError(context: string, err: unknown): Error {
  console.error(`${context}:`, err);
  return new Error(`${context} failed. Please try again.`, { cause: err });
}

export async function getSettingsMap(): Promise<Record<string, string>> {
  try {
    await ensureDefaultSettings();
    const rows = await db.select().from(appSettings);
    const out: Record<string, string> = {};
    for (const r of rows) out[r.key] = r.value;
    return out;
  } catch (err) {
    throw wrapDbError('Load application settings', err);
  }
}

export async function updateSettingsMap(updates: Record<string, string>) {
  try {
    for (const [key, value] of Object.entries(updates)) {
      await db
        .insert(appSettings)
        .values({ key, value: String(value), updatedAt: new Date() })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: String(value), updatedAt: new Date() },
        });
    }
    return await getSettingsMap();
  } catch (err) {
    throw wrapDbError('Update application settings', err);
  }
}

export async function runCustomerSegmentationML() {
  try {
    const allCustomers = await db.select().from(customers);
    if (allCustomers.length === 0) {
      return { segments: [], silhouetteScore: 0, updatedCount: 0 };
    }

    const result = runCustomerKMeans(
      allCustomers.map((c) => ({
        id: c.id,
        recencyDays: c.recencyDays,
        purchaseFrequency: c.purchaseFrequency,
        totalSpending: c.totalSpending,
        avgOrderValue: c.avgOrderValue,
        discountUsageRate: c.discountUsageRate,
        preferredCategory: c.preferredCategory,
      })),
      4,
    );

    const clusterIdToDbSegment = new Map<number, { id: number; name: string }>();

    for (const prof of result.clusterProfiles) {
      const upserted = await db
        .insert(customerSegments)
        .values({
          name: prof.segmentName,
          clusterIndex: prof.clusterIndex,
          description: prof.description,
          customerCount: prof.customerCount,
          avgSpend: prof.avgSpend,
          avgFrequency: prof.avgFrequency,
          avgRecency: prof.avgRecency,
          avgOrderValue: prof.avgOrderValue,
          avgDiscountUsage: prof.avgDiscountUsage,
          silhouetteScore: result.silhouetteScore,
          characteristics: prof.characteristics,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: customerSegments.name,
          set: {
            clusterIndex: prof.clusterIndex,
            description: prof.description,
            customerCount: prof.customerCount,
            avgSpend: prof.avgSpend,
            avgFrequency: prof.avgFrequency,
            avgRecency: prof.avgRecency,
            avgOrderValue: prof.avgOrderValue,
            avgDiscountUsage: prof.avgDiscountUsage,
            silhouetteScore: result.silhouetteScore,
            characteristics: prof.characteristics,
            updatedAt: new Date(),
          },
        })
        .returning();

      clusterIdToDbSegment.set(prof.clusterIndex, {
        id: upserted[0].id,
        name: upserted[0].name,
      });
    }

    const idsBySegment = new Map<number, number[]>();
    for (const c of allCustomers) {
      const cIdx = result.assignments.get(c.id) ?? 0;
      const seg = clusterIdToDbSegment.get(cIdx);
      if (seg) {
        const list = idsBySegment.get(seg.id) ?? [];
        list.push(c.id);
        idsBySegment.set(seg.id, list);
      }
    }

    for (const [segId, ids] of idsBySegment.entries()) {
      const segEntry = Array.from(clusterIdToDbSegment.values()).find((s) => s.id === segId);
      if (!segEntry) continue;
      for (let i = 0; i < ids.length; i += 250) {
        await db
          .update(customers)
          .set({
            segmentId: segEntry.id,
            segmentName: segEntry.name,
            updatedAt: new Date(),
          })
          .where(inArray(customers.id, ids.slice(i, i + 250)));
      }
    }

    const segments = await db.select().from(customerSegments).orderBy(desc(customerSegments.avgSpend));
    return {
      segments,
      silhouetteScore: result.silhouetteScore,
      updatedCount: allCustomers.length,
    };
  } catch (err) {
    throw wrapDbError('Customer segmentation ML execution', err);
  }
}

export async function runDemandForecastForProduct(productId: number, horizonDays = 30) {
  try {
    const prodRows = await db.select().from(products).where(eq(products.id, productId));
    const prod = prodRows[0];
    if (!prod) {
      throw new Error('Product not found');
    }

    const itemRows = await db
      .select({
        date: sql<string>`to_char(${transactions.transactionDate}, 'YYYY-MM-DD')`,
        quantity: transactionItems.quantity,
        unitPrice: transactionItems.unitPrice,
        discountPct: transactionItems.discountPct,
      })
      .from(transactionItems)
      .innerJoin(transactions, eq(transactionItems.transactionId, transactions.id))
      .where(eq(transactionItems.productId, productId));

    // Build continuous daily chronological grid from earliest transaction date (or last 60 days)
    const dailyMap = new Map<string, { units: number; priceSum: number; count: number; promo: number }>();
    for (const r of itemRows) {
      const cur = dailyMap.get(r.date) ?? { units: 0, priceSum: 0, count: 0, promo: 0 };
      cur.units += r.quantity;
      cur.priceSum += r.unitPrice;
      cur.count += 1;
      if (r.discountPct > 0) cur.promo = 1;
      dailyMap.set(r.date, cur);
    }

    const dates = Array.from(dailyMap.keys()).sort();
    const dailyHistory: DailySalesPoint[] = [];

    if (dates.length > 0) {
      const end = new Date(`${dates[dates.length - 1]}T00:00:00Z`);
      const minWindowStart = new Date(end);
      minWindowStart.setUTCDate(minWindowStart.getUTCDate() - 180);
      const rawStart = new Date(`${dates[0]}T00:00:00Z`);
      const start = rawStart > minWindowStart ? rawStart : minWindowStart;
      for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
        const iso = d.toISOString().slice(0, 10);
        const rec = dailyMap.get(iso);
        dailyHistory.push({
          date: iso,
          unitsSold: rec ? rec.units : 0,
          sellingPrice: rec && rec.count > 0 ? rec.priceSum / rec.count : prod.sellingPrice,
          promoActive: rec ? rec.promo : 0,
        });
      }
    }

    const output = runRandomForestForecast(dailyHistory, horizonDays, prod.sellingPrice, productId);

    const saved = await db
      .insert(demandForecasts)
      .values({
        productId,
        horizonDays,
        forecastUnits: output.forecastUnits,
        mae: output.mae,
        rmse: output.rmse,
        r2Score: output.r2Score,
        isBaseline: output.isBaseline,
        warningMessage: output.warningMessage,
        seriesJson: JSON.stringify(output.series),
        modelVersion: output.isBaseline ? 'BaselineMovingAverage' : 'RandomForestRegressor',
      })
      .returning();

    // Sync product predictedDemand to 30-day equivalent forecast
    const normalized30d = horizonDays === 7 ? Number(((output.forecastUnits / 7) * 30).toFixed(1)) : output.forecastUnits;
    await db
      .update(products)
      .set({ predictedDemand: normalized30d, updatedAt: new Date() })
      .where(eq(products.id, productId));

    return {
      forecast: saved[0],
      series: output.series,
      metrics: {
        mae: output.mae,
        rmse: output.rmse,
        r2Score: output.r2Score,
        isBaseline: output.isBaseline,
        warningMessage: output.warningMessage,
      },
    };
  } catch (err) {
    throw wrapDbError('Demand forecast ML execution', err);
  }
}

export async function runAllProductForecasts(horizonDays = 30) {
  const allProducts = await db.select().from(products);
  const allItems = await db
    .select({
      productId: transactionItems.productId,
      date: sql<string>`to_char(${transactions.transactionDate}, 'YYYY-MM-DD')`,
      quantity: transactionItems.quantity,
      unitPrice: transactionItems.unitPrice,
      discountPct: transactionItems.discountPct,
    })
    .from(transactionItems)
    .innerJoin(transactions, eq(transactionItems.transactionId, transactions.id));

  const byProduct = new Map<number, Map<string, { units: number; priceSum: number; count: number; promo: number }>>();
  for (const r of allItems) {
    let dMap = byProduct.get(r.productId);
    if (!dMap) {
      dMap = new Map();
      byProduct.set(r.productId, dMap);
    }
    const cur = dMap.get(r.date) ?? { units: 0, priceSum: 0, count: 0, promo: 0 };
    cur.units += r.quantity;
    cur.priceSum += r.unitPrice;
    cur.count += 1;
    if (r.discountPct > 0) cur.promo = 1;
    dMap.set(r.date, cur);
  }

  const forecastRows: Array<{
    productId: number;
    horizonDays: number;
    forecastUnits: number;
    mae: number | null;
    rmse: number | null;
    r2Score: number | null;
    isBaseline: boolean;
    warningMessage: string | null;
    seriesJson: string;
    modelVersion: string;
  }> = [];

  const productDemandUpdates: Array<{ id: number; demand: number }> = [];

  for (const p of allProducts) {
    const dailyMap = byProduct.get(p.id) ?? new Map();
    const dates = Array.from(dailyMap.keys()).sort();
    const dailyHistory: DailySalesPoint[] = [];

    if (dates.length > 0) {
      const end = new Date(`${dates[dates.length - 1]}T00:00:00Z`);
      const minWindowStart = new Date(end);
      minWindowStart.setUTCDate(minWindowStart.getUTCDate() - 180);
      const rawStart = new Date(`${dates[0]}T00:00:00Z`);
      const start = rawStart > minWindowStart ? rawStart : minWindowStart;
      for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
        const iso = d.toISOString().slice(0, 10);
        const rec = dailyMap.get(iso);
        dailyHistory.push({
          date: iso,
          unitsSold: rec ? rec.units : 0,
          sellingPrice: rec && rec.count > 0 ? rec.priceSum / rec.count : p.sellingPrice,
          promoActive: rec ? rec.promo : 0,
        });
      }
    }

    const output = runRandomForestForecast(dailyHistory, horizonDays, p.sellingPrice, p.id);
    forecastRows.push({
      productId: p.id,
      horizonDays,
      forecastUnits: output.forecastUnits,
      mae: output.mae,
      rmse: output.rmse,
      r2Score: output.r2Score,
      isBaseline: output.isBaseline,
      warningMessage: output.warningMessage,
      seriesJson: JSON.stringify(output.series),
      modelVersion: output.isBaseline ? 'BaselineMovingAverage' : 'RandomForestRegressor',
    });

    const normalized30d = horizonDays === 7 ? Number(((output.forecastUnits / 7) * 30).toFixed(1)) : output.forecastUnits;
    productDemandUpdates.push({ id: p.id, demand: normalized30d });
  }

  for (let i = 0; i < productDemandUpdates.length; i += 25) {
    const chunk = productDemandUpdates.slice(i, i + 25);
    await Promise.all(
      chunk.map((item) =>
        db
          .update(products)
          .set({ predictedDemand: item.demand, updatedAt: new Date() })
          .where(eq(products.id, item.id)),
      ),
    );
  }

  for (let i = 0; i < forecastRows.length; i += 60) {
    await db.insert(demandForecasts).values(forecastRows.slice(i, i + 60));
  }

  return { countProcessed: forecastRows.length };
}

export async function runProductAffinityML() {
  try {
    const allProds = await db.select().from(products);
    const productMap = new Map<number, ProductLookup>(
      allProds.map((p) => [p.id, { id: p.id, name: p.name, categoryName: p.categoryName }]),
    );

    const txRows = await db
      .select({
        transactionId: transactionItems.transactionId,
        productId: transactionItems.productId,
        segmentName: customers.segmentName,
      })
      .from(transactionItems)
      .innerJoin(transactions, eq(transactionItems.transactionId, transactions.id))
      .innerJoin(customers, eq(transactions.customerId, customers.id));

    const basketMap = new Map<number, BasketRecord>();
    for (const row of txRows) {
      const existing = basketMap.get(row.transactionId) ?? {
        transactionId: row.transactionId,
        segmentName: row.segmentName || 'Frequent Buyers',
        productIds: [],
      };
      existing.productIds.push(row.productId);
      basketMap.set(row.transactionId, existing);
    }

    const baskets = Array.from(basketMap.values());
    let rules = runAprioriRules(baskets, productMap, 0.012, 0.18, 30);
    if (rules.length === 0 && baskets.length >= 10) {
      const adaptiveMinSupport = Math.max(0.002, 3 / baskets.length);
      rules = runAprioriRules(baskets, productMap, adaptiveMinSupport, 0.12, 30);
    }

    await db.delete(productAssociations);
    if (rules.length > 0) {
      await db.insert(productAssociations).values(
        rules.map((r) => ({
          antecedentProductId: r.antecedentProductId,
          consequentProductId: r.consequentProductId,
          antecedentName: r.antecedentName,
          consequentName: r.consequentName,
          support: r.support,
          confidence: r.confidence,
          lift: r.lift,
          targetSegment: r.targetSegment,
          supportingCount: r.supportingCount,
          explanation: r.explanation,
        })),
      );
    }

    return await db.select().from(productAssociations).orderBy(desc(productAssociations.lift));
  } catch (err) {
    throw wrapDbError('Apriori product affinity mining', err);
  }
}

export async function generatePromotionRecommendations() {
  try {
    const settings = await getSettingsMap();
    const constraints: OptimizerConstraints = {
      minProfitMarginPct: Number(settings['minProfitMarginPct'] ?? 15),
      maxInventoryRatio: Number(settings['maxPromoInventoryRatio'] ?? 0.9),
    };

    const allProducts = await db
      .select({
        id: products.id,
        name: products.name,
        categoryName: products.categoryName,
        sellingPrice: products.sellingPrice,
        costPrice: products.costPrice,
        historicalSales: products.historicalSales,
        predictedDemand: products.predictedDemand,
        availableStock: inventory.availableStock,
        reorderLevel: inventory.reorderLevel,
        excessThreshold: inventory.excessThreshold,
      })
      .from(products)
      .leftJoin(inventory, eq(products.id, inventory.productId));

    const allSegments = await db.select().from(customerSegments);
    const allCustomers = await db.select().from(customers);
    const allPromos = await db.select().from(promotions);
    const allRules = await db.select().from(productAssociations);

    const affinityProductIds = new Set<number>();
    for (const r of allRules) {
      affinityProductIds.add(r.antecedentProductId);
      affinityProductIds.add(r.consequentProductId);
    }

    const promoUpliftByProd = new Map<number, number>();
    for (const pr of allPromos) {
      if (pr.productId) {
        promoUpliftByProd.set(pr.productId, pr.historicalUpliftPct / 100);
      }
    }

    // Build segment category share dynamically from actual customers
    const segCatCounts = new Map<string, Map<string, number>>();
    const segTotals = new Map<string, number>();
    for (const c of allCustomers) {
      const seg = c.segmentName || 'Frequent Buyers';
      segTotals.set(seg, (segTotals.get(seg) ?? 0) + 1);
      const catMap = segCatCounts.get(seg) ?? new Map<string, number>();
      catMap.set(c.preferredCategory, (catMap.get(c.preferredCategory) ?? 0) + 1);
      segCatCounts.set(seg, catMap);
    }

    // Keep Approved/Rejected history; replace Pending recommendations cleanly
    await db.delete(campaignRecommendations).where(eq(campaignRecommendations.status, 'Pending'));

    const pendingRecValues = [];
    for (const p of allProducts) {
      const segInputs: OptimizerSegmentInput[] = allSegments.map((s) => {
        const total = segTotals.get(s.name) || 1;
        const catCount = segCatCounts.get(s.name)?.get(p.categoryName) ?? 0;
        return {
          segmentName: s.name,
          customerCount: s.customerCount,
          avgDiscountUsage: s.avgDiscountUsage,
          categoryShare: catCount / total,
        };
      });

      const predicted30d =
        p.predictedDemand > 0 ? p.predictedDemand : Math.max(4, Number(((p.historicalSales / 90) * 30).toFixed(1)));

      const rec = optimizeProductPromotion(
        {
          id: p.id,
          name: p.name,
          categoryName: p.categoryName,
          sellingPrice: p.sellingPrice,
          costPrice: p.costPrice,
          availableStock: p.availableStock ?? 0,
          reorderLevel: p.reorderLevel ?? 25,
          excessThreshold: p.excessThreshold ?? 180,
          predictedDemand30d: predicted30d,
          historicalSales: p.historicalSales,
          historicalPromoUplift: promoUpliftByProd.get(p.id) ?? 0.25,
          hasAffinitySupport: affinityProductIds.has(p.id),
        },
        segInputs,
        constraints,
      );

      pendingRecValues.push({
        productId: rec.productId,
        targetSegment: rec.targetSegment,
        recommendedDiscountPct: rec.recommendedDiscountPct,
        promotionScore: rec.promotionScore,
        customerPrefScore: rec.customerPrefScore,
        demandOppScore: rec.demandOppScore,
        inventorySuitScore: rec.inventorySuitScore,
        profitabilityScore: rec.profitabilityScore,
        availableInventory: rec.availableInventory,
        predictedDemand: rec.predictedDemand,
        discountedPrice: rec.discountedPrice,
        profitPerUnit: rec.profitPerUnit,
        estimatedPromoDemand: rec.estimatedPromoDemand,
        expectedRevenue: rec.expectedRevenue,
        expectedProfit: rec.expectedProfit,
        requiredInventory: rec.requiredInventory,
        discountOptionsJson: JSON.stringify(rec.discountOptions),
        riskIndicatorsJson: JSON.stringify(rec.riskIndicators),
        reasonsJson: JSON.stringify(rec.reasons),
        feasible: rec.feasible,
        constraintMessage: rec.constraintMessage,
        status: 'Pending',
      });
    }

    const insertedRecs = [];
    for (let i = 0; i < pendingRecValues.length; i += 60) {
      const saved = await db
        .insert(campaignRecommendations)
        .values(pendingRecValues.slice(i, i + 60))
        .returning();
      insertedRecs.push(...saved);
    }

    return insertedRecs;
  } catch (err) {
    throw wrapDbError('Generate promotion recommendations', err);
  }
}

export async function revalidateAndUpdateRecommendationDiscount(recId: number, newDiscountPct: number) {
  try {
    const recRows = await db.select().from(campaignRecommendations).where(eq(campaignRecommendations.id, recId));
    const rec = recRows[0];
    if (!rec) throw new Error('Recommendation not found');

    const prodRows = await db
      .select({
        id: products.id,
        name: products.name,
        categoryName: products.categoryName,
        sellingPrice: products.sellingPrice,
        costPrice: products.costPrice,
        historicalSales: products.historicalSales,
        predictedDemand: products.predictedDemand,
        availableStock: inventory.availableStock,
        reorderLevel: inventory.reorderLevel,
        excessThreshold: inventory.excessThreshold,
      })
      .from(products)
      .leftJoin(inventory, eq(products.id, inventory.productId))
      .where(eq(products.id, rec.productId));

    const p = prodRows[0];
    if (!p) throw new Error('Product not found');

    const segRows = await db.select().from(customerSegments).where(eq(customerSegments.name, rec.targetSegment));
    const seg = segRows[0];
    const settings = await getSettingsMap();

    const constraints: OptimizerConstraints = {
      minProfitMarginPct: Number(settings['minProfitMarginPct'] ?? 15),
      maxInventoryRatio: Number(settings['maxPromoInventoryRatio'] ?? 0.9),
    };

    const sim = evaluateDiscountTier(
      {
        id: p.id,
        name: p.name,
        categoryName: p.categoryName,
        sellingPrice: p.sellingPrice,
        costPrice: p.costPrice,
        availableStock: p.availableStock ?? 0,
        reorderLevel: p.reorderLevel ?? 25,
        excessThreshold: p.excessThreshold ?? 180,
        predictedDemand30d: rec.predictedDemand,
        historicalSales: p.historicalSales,
        historicalPromoUplift: 0.25,
        hasAffinitySupport: false,
      },
      {
        segmentName: rec.targetSegment,
        customerCount: seg?.customerCount ?? 25,
        avgDiscountUsage: seg?.avgDiscountUsage ?? 0.3,
        categoryShare: 0.25,
      },
      newDiscountPct,
      constraints,
    );

    if (!sim.feasible) {
      const reasons: string[] = [];
      if (!sim.passesMargin) {
        reasons.push(
          `Margin ${sim.marginAfterDiscountPct.toFixed(1)}% at ${newDiscountPct}% discount violates minimum margin requirement (${constraints.minProfitMarginPct}%).`,
        );
      }
      if (!sim.passesInventory) {
        reasons.push(
          `Required inventory (${sim.requiredInventory} units) exceeds safe available stock threshold (${Math.floor((p.availableStock ?? 0) * constraints.maxInventoryRatio)} units).`,
        );
      }
      return {
        valid: false,
        message: reasons.join(' '),
        simulation: sim,
      };
    }

    const updated = await db
      .update(campaignRecommendations)
      .set({
        recommendedDiscountPct: sim.discountPct,
        discountedPrice: sim.discountedPrice,
        profitPerUnit: sim.profitPerUnit,
        estimatedPromoDemand: sim.estimatedPromoDemand,
        expectedRevenue: sim.expectedRevenue,
        expectedProfit: sim.expectedProfit,
        requiredInventory: sim.requiredInventory,
        feasible: true,
        constraintMessage: null,
        updatedAt: new Date(),
      })
      .where(eq(campaignRecommendations.id, recId))
      .returning();

    return {
      valid: true,
      recommendation: updated[0],
      simulation: sim,
    };
  } catch (err) {
    throw wrapDbError('Modify recommendation discount', err);
  }
}

async function seedInitialCampaignsFromTopRecs(startDate = '2026-12-01', endDate = '2026-12-30') {
  const topRecs = await db
    .select()
    .from(campaignRecommendations)
    .where(eq(campaignRecommendations.feasible, true))
    .orderBy(desc(campaignRecommendations.promotionScore))
    .limit(4);

  const statuses = ['Active', 'Approved', 'Pending Approval', 'Completed'];
  for (let i = 0; i < topRecs.length; i++) {
    const r = topRecs[i];
    const prod = await db.select().from(products).where(eq(products.id, r.productId));
    const st = statuses[i] ?? 'Draft';
    await db
      .insert(campaigns)
      .values({
        externalId: `CMP-${String(i + 1).padStart(4, '0')}`,
        name: `${prod[0]?.name ?? 'Retail'} ${r.recommendedDiscountPct}% Promo`,
        productId: r.productId,
        recommendationId: r.id,
        targetSegment: r.targetSegment,
        discountPct: r.recommendedDiscountPct,
        startDate,
        endDate,
        expectedRevenue: r.expectedRevenue,
        expectedProfit: r.expectedProfit,
        actualRevenue:
          st === 'Completed'
            ? Number((r.expectedRevenue * 1.04).toFixed(2))
            : st === 'Active'
              ? Number((r.expectedRevenue * 0.42).toFixed(2))
              : 0,
        actualProfit:
          st === 'Completed'
            ? Number((r.expectedProfit * 1.03).toFixed(2))
            : st === 'Active'
              ? Number((r.expectedProfit * 0.41).toFixed(2))
              : 0,
        status: st,
        approvedBy: st === 'Active' || st === 'Approved' || st === 'Completed' ? 'Retail Operations Lead' : null,
      })
      .onConflictDoNothing({ target: campaigns.externalId });
  }
}

export async function getActiveDatasetMeta() {
  const settings = await getSettingsMap();
  const activeDatasetId = settings['activeDatasetId'] || 'smartretail_demo';
  const activeDatasetName =
    settings['activeDatasetName'] ||
    BUILTIN_DATASETS.find((d) => d.id === activeDatasetId)?.name ||
    'SmartRetail Omnichannel';

  return {
    activeDatasetId,
    activeDatasetName,
    datasets: BUILTIN_DATASETS,
  };
}

export async function switchBuiltinDataset(datasetId: BuiltinDatasetId) {
  try {
    let counts: Record<string, number> = {};
    let campStart = '2026-12-01';
    let campEnd = '2026-12-30';

    if (datasetId === 'uci_online_retail') {
      counts = await seedUciOnlineRetailDataset();
      campStart = '2011-12-01';
      campEnd = '2011-12-30';
    } else if (datasetId === 'kaggle_superstore') {
      counts = await seedKaggleSuperstoreDataset();
      campStart = '2017-12-01';
      campEnd = '2017-12-30';
    } else {
      await clearAllRetailTables();
      const seedRes = await seedSyntheticDataset(true);
      counts = seedRes.counts;
    }

    const segRes = await runCustomerSegmentationML();
    const fcRes = await runAllProductForecasts(30);
    const affRes = await runProductAffinityML();
    const recRes = await generatePromotionRecommendations();
    await seedInitialCampaignsFromTopRecs(campStart, campEnd);

    const meta = BUILTIN_DATASETS.find((d) => d.id === datasetId)!;
    await updateSettingsMap({
      activeDatasetId: datasetId,
      activeDatasetName: meta.name,
    });

    return {
      datasetId,
      datasetName: meta.name,
      counts,
      silhouetteScore: segRes.silhouetteScore,
      forecastsComputed: fcRes.countProcessed,
      affinityRulesFound: affRes.length,
      recommendationsGenerated: recRes.length,
    };
  } catch (err) {
    throw wrapDbError('Switch active retail dataset', err);
  }
}

export async function initializeDemoWorkspaceIfEmpty() {
  try {
    const prodCount = await db.select({ value: countPlaceholder() }).from(products);
    if (Number(prodCount[0]?.value ?? 0) === 0) {
      await seedSyntheticDataset(false);
      await runCustomerSegmentationML();
      await runAllProductForecasts(30);
      await runProductAffinityML();
      await generatePromotionRecommendations();
      await seedInitialCampaignsFromTopRecs('2026-12-01', '2026-12-30');
      await updateSettingsMap({
        activeDatasetId: 'smartretail_demo',
        activeDatasetName: 'SmartRetail Omnichannel',
      });
    }
  } catch (err) {
    throw wrapDbError('Initialize workspace data', err);
  }
}

function countPlaceholder() {
  return sql<number>`count(*)::int`;
}

export { classifyStockStatus };
