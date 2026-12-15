import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  categories,
  customers,
  inventory,
  products,
  transactionItems,
  transactions,
} from '../db/schema.ts';
import {
  classifyStockStatus,
  generatePromotionRecommendations,
  runAllProductForecasts,
  runCustomerSegmentationML,
  runProductAffinityML,
  updateSettingsMap,
} from './retailService.ts';
import { clearAllRetailTables } from './realDatasetPresets.ts';

export interface KaggleNormalizedRow {
  transactionId: string;
  transactionDate: string;
  customerExternalId: string;
  customerName: string;
  location: string;
  sku: string;
  productName: string;
  categoryName: string;
  quantity: number;
  unitPrice?: number;
  lineSales?: number;
  costPrice?: number;
  profit?: number;
  discountPct?: number;
  availableStock?: number;
  channel?: string;
}

function parseFlexibleDate(raw: string): Date {
  const trimmed = raw.trim();
  if (!trimmed) return new Date();

  const direct = new Date(trimmed);
  if (!Number.isNaN(direct.getTime())) return direct;

  const parts = trimmed.split(/[\sT]+/);
  const dateParts = parts[0].split(/[/-]/).map(Number);
  if (dateParts.length === 3 && dateParts.every(Number.isFinite)) {
    const [a, b, c] = dateParts;
    if (c > 1900) {
      const month = a > 12 ? b : a;
      const day = a > 12 ? a : b;
      const d = new Date(Date.UTC(c, Math.max(0, month - 1), day));
      if (!Number.isNaN(d.getTime())) return d;
    }
  }
  return new Date();
}

export async function resetWorkspaceForKaggleImport() {
  await clearAllRetailTables();
}

export async function importKaggleBatch(
  rows: KaggleNormalizedRow[],
  options: { defaultStock?: number; defaultMarginFallback?: number } = {},
) {
  const defaultStock = Number.isFinite(options.defaultStock) ? Math.max(0, Number(options.defaultStock)) : 120;
  const fallbackCostRatio = 1 - (options.defaultMarginFallback ?? 35) / 100;

  let importedRows = 0;
  let skippedRows = 0;
  const errors: string[] = [];

  const existingCats = await db.select().from(categories);
  const catMap = new Map(existingCats.map((c) => [c.name, c.id]));

  const existingCusts = await db.select({ id: customers.id, externalId: customers.externalId }).from(customers);
  const custMap = new Map(existingCusts.map((c) => [c.externalId, c.id]));

  const existingProds = await db
    .select({ id: products.id, sku: products.sku, costPrice: products.costPrice, sellingPrice: products.sellingPrice })
    .from(products);
  const prodMap = new Map(existingProds.map((p) => [p.sku, p]));

  const existingTxs = await db.select({ id: transactions.id, externalId: transactions.externalId }).from(transactions);
  const txMap = new Map(existingTxs.map((t) => [t.externalId, t.id]));

  const pendingItems: Array<{
    transactionId: number;
    productId: number;
    quantity: number;
    unitPrice: number;
    discountPct: number;
    lineTotal: number;
  }> = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const qty = Number(r.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      skippedRows++;
      continue;
    }

    const sku = String(r.sku ?? '').trim().slice(0, 64);
    const productName = String(r.productName ?? '').trim().slice(0, 160) || `Product ${sku}`;
    const custExt = String(r.customerExternalId ?? '').trim().slice(0, 64) || 'GUEST-001';
    const custName = String(r.customerName ?? '').trim().slice(0, 120) || `Customer ${custExt}`;
    const location = String(r.location ?? '').trim().slice(0, 120) || 'Unknown';
    const categoryName = String(r.categoryName ?? '').trim().slice(0, 80) || 'General Retail';
    const txExt = String(r.transactionId ?? '').trim().slice(0, 64) || `KGL-${Date.now()}-${i}`;

    if (!sku) {
      skippedRows++;
      if (errors.length < 10) errors.push(`Row ${i + 1}: missing Product SKU / ID.`);
      continue;
    }

    let discPct = Number(r.discountPct ?? 0);
    if (!Number.isFinite(discPct) || discPct < 0) discPct = 0;
    if (discPct > 0 && discPct < 1) discPct = Number((discPct * 100).toFixed(2));
    if (discPct > 90) discPct = 90;

    let unitPrice = Number(r.unitPrice);
    const lineSales = Number(r.lineSales);
    if ((!Number.isFinite(unitPrice) || unitPrice <= 0) && Number.isFinite(lineSales) && lineSales > 0) {
      const denom = qty * (1 - discPct / 100);
      unitPrice = denom > 0 ? Number((lineSales / denom).toFixed(2)) : Number((lineSales / qty).toFixed(2));
    }
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      skippedRows++;
      if (errors.length < 10) errors.push(`Row ${i + 1}: missing valid unit price or sales amount.`);
      continue;
    }

    const grossAmount = unitPrice * qty;
    const lineTotal =
      Number.isFinite(lineSales) && lineSales > 0
        ? Number(lineSales.toFixed(2))
        : Number((grossAmount * (1 - discPct / 100)).toFixed(2));
    const discountApplied = Number(Math.max(0, grossAmount - lineTotal).toFixed(2));

    let costPrice = Number(r.costPrice);
    if (!Number.isFinite(costPrice) || costPrice < 0) {
      const profitVal = Number(r.profit);
      if (Number.isFinite(profitVal)) {
        costPrice = Number(Math.max(0.25, (lineTotal - profitVal) / qty).toFixed(2));
      } else {
        costPrice = Number((unitPrice * fallbackCostRatio).toFixed(2));
      }
    }

    let catId = catMap.get(categoryName);
    if (!catId) {
      const catRows = await db
        .insert(categories)
        .values({ name: categoryName })
        .onConflictDoUpdate({ target: categories.name, set: { name: categoryName } })
        .returning({ id: categories.id });
      catId = catRows[0].id;
      catMap.set(categoryName, catId);
    }

    let custId = custMap.get(custExt);
    if (!custId) {
      const custRows = await db
        .insert(customers)
        .values({
          externalId: custExt,
          name: custName,
          location,
          preferredCategory: categoryName,
          segmentName: 'Unassigned',
          isSynthetic: false,
        })
        .onConflictDoUpdate({
          target: customers.externalId,
          set: { name: custName, location, updatedAt: new Date() },
        })
        .returning({ id: customers.id });
      custId = custRows[0].id;
      custMap.set(custExt, custId);
    }

    let prod = prodMap.get(sku);
    if (!prod) {
      const marginPct = unitPrice > 0 ? Number((((unitPrice - costPrice) / unitPrice) * 100).toFixed(2)) : 0;
      const stock =
        r.availableStock !== undefined && Number.isFinite(Number(r.availableStock))
          ? Math.max(0, Math.round(Number(r.availableStock)))
          : defaultStock;

      const prodRows = await db
        .insert(products)
        .values({
          sku,
          name: productName,
          categoryId: catId,
          categoryName,
          sellingPrice: unitPrice,
          costPrice,
          profitMarginPct: marginPct,
          status: stock <= 0 ? 'Out of Stock' : 'Active',
          isSynthetic: false,
        })
        .onConflictDoUpdate({
          target: products.sku,
          set: {
            name: productName,
            categoryName,
            sellingPrice: unitPrice,
            costPrice,
            profitMarginPct: marginPct,
            updatedAt: new Date(),
          },
        })
        .returning({ id: products.id, sku: products.sku, costPrice: products.costPrice, sellingPrice: products.sellingPrice });

      prod = prodRows[0];
      prodMap.set(sku, prod);

      await db
        .insert(inventory)
        .values({
          productId: prod.id,
          availableStock: stock,
          reorderLevel: 25,
          excessThreshold: 180,
          stockStatus: classifyStockStatus(stock, 25, 180),
          inventoryValue: Number((stock * costPrice).toFixed(2)),
        })
        .onConflictDoNothing({ target: inventory.productId });
    }

    let txId = txMap.get(txExt);
    const txDate = parseFlexibleDate(String(r.transactionDate ?? ''));
    if (!txId) {
      const txRows = await db
        .insert(transactions)
        .values({
          externalId: txExt,
          customerId: custId,
          transactionDate: txDate,
          totalAmount: lineTotal,
          discountApplied,
          promoCode: discPct > 0 ? `PROMO${Math.round(discPct)}` : null,
          channel: String(r.channel ?? 'Online').slice(0, 40) || 'Online',
          isSynthetic: false,
        })
        .onConflictDoNothing({ target: transactions.externalId })
        .returning({ id: transactions.id });

      if (txRows[0]) {
        txId = txRows[0].id;
        txMap.set(txExt, txId);
      } else {
        const lookup = await db
          .select({ id: transactions.id })
          .from(transactions)
          .where(eq(transactions.externalId, txExt));
        txId = lookup[0]?.id;
        if (txId) txMap.set(txExt, txId);
      }
    } else {
      await db
        .update(transactions)
        .set({
          totalAmount: sql`${transactions.totalAmount} + ${lineTotal}`,
          discountApplied: sql`${transactions.discountApplied} + ${discountApplied}`,
        })
        .where(eq(transactions.id, txId));
    }

    if (txId) {
      pendingItems.push({
        transactionId: txId,
        productId: prod.id,
        quantity: Math.round(qty),
        unitPrice,
        discountPct: discPct,
        lineTotal,
      });
      importedRows++;
    }
  }

  for (let i = 0; i < pendingItems.length; i += 200) {
    await db.insert(transactionItems).values(pendingItems.slice(i, i + 200));
  }

  return { importedRows, skippedRows, errors };
}

export async function finalizeKaggleImportAndRunML(datasetLabel = 'Custom Kaggle / UCI CSV') {
  const custAgg = await db
    .select({
      customerId: transactions.customerId,
      txCount: sql<number>`count(distinct ${transactions.id})::int`,
      totalSpend: sql<number>`coalesce(sum(${transactions.totalAmount}), 0)::float`,
      promoCount: sql<number>`count(*) filter (where ${transactions.discountApplied} > 0)::int`,
      latestTxDate: sql<Date>`max(${transactions.transactionDate})`,
      earliestTxDate: sql<Date>`min(${transactions.transactionDate})`,
    })
    .from(transactions)
    .groupBy(transactions.customerId);

  const catPrefs = await db
    .select({
      customerId: transactions.customerId,
      categoryName: products.categoryName,
      spend: sql<number>`sum(${transactionItems.lineTotal})::float`,
    })
    .from(transactionItems)
    .innerJoin(transactions, eq(transactionItems.transactionId, transactions.id))
    .innerJoin(products, eq(transactionItems.productId, products.id))
    .groupBy(transactions.customerId, products.categoryName);

  const topCatByCust = new Map<number, { category: string; spend: number }>();
  for (const row of catPrefs) {
    const prev = topCatByCust.get(row.customerId);
    if (!prev || row.spend > prev.spend) {
      topCatByCust.set(row.customerId, { category: row.categoryName, spend: row.spend });
    }
  }

  const [maxDateRow] = await db
    .select({ maxDate: sql<Date>`coalesce(max(${transactions.transactionDate}), now())` })
    .from(transactions);
  const refDate = maxDateRow?.maxDate ? new Date(maxDateRow.maxDate) : new Date();

  for (let i = 0; i < custAgg.length; i += 25) {
    const chunk = custAgg.slice(i, i + 25);
    await Promise.all(
      chunk.map((agg) => {
        const aov = agg.txCount > 0 ? Number((agg.totalSpend / agg.txCount).toFixed(2)) : 0;
        const latest = agg.latestTxDate ? new Date(agg.latestTxDate) : refDate;
        const earliest = agg.earliestTxDate ? new Date(agg.earliestTxDate) : refDate;
        const spanDays = Math.max(30, Math.round((refDate.getTime() - earliest.getTime()) / 86400000));
        const recencyDays = Math.max(0, Math.round((refDate.getTime() - latest.getTime()) / 86400000));
        const freq = Number(((agg.txCount / spanDays) * 365).toFixed(2));
        const discRate = agg.txCount > 0 ? Number((agg.promoCount / agg.txCount).toFixed(2)) : 0;
        const prefCat = topCatByCust.get(agg.customerId)?.category;

        return db
          .update(customers)
          .set({
            totalPurchases: agg.txCount,
            totalSpending: Number(agg.totalSpend.toFixed(2)),
            avgOrderValue: aov,
            purchaseFrequency: freq,
            recencyDays,
            discountUsageRate: discRate,
            ...(prefCat ? { preferredCategory: prefCat } : {}),
            updatedAt: new Date(),
          })
          .where(eq(customers.id, agg.customerId));
      }),
    );
  }

  const prodAgg = await db
    .select({
      productId: transactionItems.productId,
      units: sql<number>`coalesce(sum(${transactionItems.quantity}), 0)::int`,
    })
    .from(transactionItems)
    .groupBy(transactionItems.productId);

  for (let i = 0; i < prodAgg.length; i += 25) {
    const chunk = prodAgg.slice(i, i + 25);
    await Promise.all(
      chunk.map((pa) =>
        db
          .update(products)
          .set({ historicalSales: pa.units, updatedAt: new Date() })
          .where(eq(products.id, pa.productId)),
      ),
    );
  }

  const segRes = await runCustomerSegmentationML();
  const fcRes = await runAllProductForecasts(30);
  const affRes = await runProductAffinityML();
  const recRes = await generatePromotionRecommendations();

  await updateSettingsMap({
    activeDatasetId: 'custom_csv',
    activeDatasetName: datasetLabel,
  });

  return {
    customersUpdated: custAgg.length,
    productsUpdated: prodAgg.length,
    silhouetteScore: segRes.silhouetteScore,
    forecastsComputed: fcRes.countProcessed,
    affinityRulesFound: affRes.length,
    recommendationsGenerated: recRes.length,
  };
}
