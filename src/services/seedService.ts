import { count, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  appSettings,
  categories,
  customers,
  inventory,
  products,
  promotions,
  transactionItems,
  transactions,
} from '../db/schema.ts';
import { generateSampleCatalog, SAMPLE_CATEGORY_DEFS } from './sampleDatasets.ts';

class SeededRandom {
  private seed: number;
  constructor(seed = 20260401) {
    this.seed = seed;
  }
  next(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }
  int(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }
  pick<T>(arr: T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
}

export function classifyStockStatus(
  availableStock: number,
  reorderLevel: number,
  excessThreshold: number,
): string {
  if (availableStock <= 0) return 'Out of Stock';
  if (availableStock <= reorderLevel) return 'Low Stock';
  if (availableStock >= excessThreshold) return 'Excess Stock';
  return 'Healthy Stock';
}

export async function ensureDefaultSettings() {
  const defaults: Array<[string, string]> = [
    ['minProfitMarginPct', '15'],
    ['defaultReorderLevel', '25'],
    ['defaultExcessThreshold', '180'],
    ['maxPromoInventoryRatio', '0.90'],
    ['forecastDefaultHorizon', '30'],
  ];

  for (const [key, value] of defaults) {
    await db
      .insert(appSettings)
      .values({ key, value })
      .onConflictDoNothing({ target: appSettings.key });
  }
}

export async function seedSyntheticDataset(forceReset = false): Promise<{ seeded: boolean; counts: Record<string, number> }> {
  await ensureDefaultSettings();

  const existingProducts = await db.select({ value: count() }).from(products);
  if (!forceReset && Number(existingProducts[0]?.value ?? 0) > 0) {
    return {
      seeded: false,
      counts: { products: Number(existingProducts[0]?.value ?? 0) },
    };
  }

  if (forceReset) {
    await db.delete(transactionItems);
    await db.delete(transactions);
    await db.delete(promotions);
    await db.delete(inventory);
    await db.delete(products);
    await db.delete(customers);
    await db.delete(categories);
  }

  const rng = new SeededRandom(987654);
  const catalog = generateSampleCatalog();

  const insertedCats = await db
    .insert(categories)
    .values(SAMPLE_CATEGORY_DEFS.map((c) => ({ name: c.name, description: c.description })))
    .onConflictDoUpdate({
      target: categories.name,
      set: { description: categories.description },
    })
    .returning();

  const catIdByName = new Map(insertedCats.map((c) => [c.name, c.id]));

  // 210 synthetic products (35 per category across 6 categories)
  const insertedProducts = await db
    .insert(products)
    .values(
      catalog.products.map((p) => {
        const marginPct = Number((((p.price - p.cost) / p.price) * 100).toFixed(2));
        return {
          sku: p.sku,
          name: p.name,
          categoryId: catIdByName.get(p.category) ?? null,
          categoryName: p.category,
          sellingPrice: p.price,
          costPrice: p.cost,
          profitMarginPct: marginPct,
          historicalSales: 0,
          predictedDemand: 0,
          status: p.stock <= 0 ? 'Out of Stock' : 'Active',
          isSynthetic: true,
        };
      }),
    )
    .returning();

  const productBySku = new Map(insertedProducts.map((p, idx) => [p.sku, { row: p, meta: catalog.products[idx] }]));

  await db.insert(inventory).values(
    insertedProducts.map((p, idx) => {
      const meta = catalog.products[idx];
      const status = classifyStockStatus(meta.stock, meta.reorder, meta.excess);
      return {
        productId: p.id,
        availableStock: meta.stock,
        reorderLevel: meta.reorder,
        excessThreshold: meta.excess,
        stockStatus: status,
        inventoryValue: Number((meta.stock * meta.cost).toFixed(2)),
      };
    }),
  );

  // 220 synthetic customers
  const insertedCustomers = await db
    .insert(customers)
    .values(
      catalog.customers.map((c) => ({
        externalId: c.externalId,
        name: c.name,
        email: c.email,
        location: c.location,
        preferredCategory: c.preferredCategory,
        recencyDays: c.recencyDays,
        discountUsageRate: c.discountUsageRate,
        segmentName: 'Unassigned',
        isSynthetic: true,
      })),
    )
    .returning();

  // 2,100 chronological transactions over the past 90 days covering all 210 products + Apriori co-purchase baskets
  const now = new Date();
  const txValues: Array<{
    externalId: string;
    customerId: number;
    transactionDate: Date;
    totalAmount: number;
    discountApplied: number;
    promoCode: string | null;
    channel: string;
    isSynthetic: boolean;
  }> = [];

  const draftItems: Array<{
    txIdx: number;
    productId: number;
    quantity: number;
    unitPrice: number;
    discountPct: number;
    lineTotal: number;
  }> = [];

  const custSpend = new Map<number, { count: number; total: number; minRecency: number; promoCount: number }>();
  const prodSalesCount = new Map<number, number>();
  const productsByCat = new Map<string, typeof insertedProducts>();
  for (const p of insertedProducts) {
    const arr = productsByCat.get(p.categoryName) ?? [];
    arr.push(p);
    productsByCat.set(p.categoryName, arr);
  }

  const phone = productBySku.get('ELC-001')!.row;
  const earbuds = productBySku.get('ELC-002')!.row;
  const keyboard = productBySku.get('ELC-004')!.row;
  const mouse = productBySku.get('ELC-005')!.row;
  const shoes = productBySku.get('FTW-001')!.row;
  const socks = productBySku.get('FTW-002')!.row;
  const kettle = productBySku.get('HMK-002')!.row;
  const scale = productBySku.get('HMK-001')!.row;
  const mug = productBySku.get('HMK-003')!.row;
  const watch = productBySku.get('WTC-001')!.row;
  const strap = productBySku.get('WTC-003')!.row;

  const totalTxTarget = 2100;
  for (let t = 0; t < totalTxTarget; t++) {
    let custIdx = rng.int(0, insertedCustomers.length - 1);
    const meta = catalog.customers[custIdx];
    if (meta.archetype === 'inactive' && rng.next() < 0.72) {
      custIdx = rng.int(0, insertedCustomers.length - 1);
    }
    const cust = insertedCustomers[custIdx];
    const custMeta = catalog.customers[custIdx];

    const daysAgo =
      custMeta.archetype === 'inactive'
        ? rng.int(55, 89)
        : Math.max(0, Math.min(89, custMeta.recencyDays + rng.int(0, 55)));
    const txDate = new Date(now.getTime() - daysAgo * 86400000 - rng.int(0, 43200) * 1000);

    const isWeekend = txDate.getUTCDay() === 0 || txDate.getUTCDay() === 6;
    const useDiscount = rng.next() < custMeta.discountUsageRate;
    const discPct = useDiscount ? rng.pick([10, 15, 20]) : 0;

    const chosenItems: Array<{ prod: typeof insertedProducts[number]; qty: number }> = [];
    const bundleRoll = rng.next();

    if (bundleRoll < 0.11) {
      chosenItems.push({ prod: phone, qty: 1 }, { prod: earbuds, qty: 1 });
    } else if (bundleRoll < 0.21) {
      chosenItems.push({ prod: shoes, qty: 1 }, { prod: socks, qty: rng.int(1, 2) });
    } else if (bundleRoll < 0.30) {
      chosenItems.push({ prod: keyboard, qty: 1 }, { prod: mouse, qty: 1 });
    } else if (bundleRoll < 0.38) {
      chosenItems.push({ prod: kettle, qty: 1 }, { prod: scale, qty: 1 }, { prod: mug, qty: 1 });
    } else if (bundleRoll < 0.44) {
      chosenItems.push({ prod: watch, qty: 1 }, { prod: strap, qty: 1 });
    } else {
      // Ensure every one of the 210 products gets steady transaction activity
      const p1 =
        t < insertedProducts.length * 4
          ? insertedProducts[t % insertedProducts.length]
          : rng.pick(productsByCat.get(custMeta.preferredCategory) ?? insertedProducts);
      const qty1 =
        custMeta.archetype === 'premium' && p1.sellingPrice < 100
          ? rng.int(1, 3)
          : isWeekend && rng.next() < 0.35
            ? 2
            : 1;
      chosenItems.push({ prod: p1, qty: qty1 });

      if (rng.next() < 0.35) {
        const pool = productsByCat.get(custMeta.preferredCategory) ?? insertedProducts;
        const p2 = rng.pick(pool);
        if (p2.id !== p1.id) {
          chosenItems.push({ prod: p2, qty: 1 });
        }
      }
    }

    let txTotal = 0;
    let txDiscountAmount = 0;

    for (const item of chosenItems) {
      const gross = item.prod.sellingPrice * item.qty;
      const net = Number((gross * (1 - discPct / 100)).toFixed(2));
      txTotal += net;
      txDiscountAmount += gross - net;

      draftItems.push({
        txIdx: t,
        productId: item.prod.id,
        quantity: item.qty,
        unitPrice: item.prod.sellingPrice,
        discountPct: discPct,
        lineTotal: net,
      });

      prodSalesCount.set(item.prod.id, (prodSalesCount.get(item.prod.id) ?? 0) + item.qty);
    }

    txValues.push({
      externalId: `TXN-${String(t + 1).padStart(5, '0')}`,
      customerId: cust.id,
      transactionDate: txDate,
      totalAmount: Number(txTotal.toFixed(2)),
      discountApplied: Number(txDiscountAmount.toFixed(2)),
      promoCode: discPct > 0 ? `PROMO${discPct}` : null,
      channel: rng.pick(['Online', 'Mobile App', 'In-Store']),
      isSynthetic: true,
    });

    const stat = custSpend.get(cust.id) ?? { count: 0, total: 0, minRecency: 999, promoCount: 0 };
    stat.count += 1;
    stat.total += txTotal;
    stat.minRecency = Math.min(stat.minRecency, daysAgo);
    if (discPct > 0) stat.promoCount += 1;
    custSpend.set(cust.id, stat);
  }

  const insertedTxIds: number[] = [];
  const chunkSize = 350;
  for (let i = 0; i < txValues.length; i += chunkSize) {
    const chunk = txValues.slice(i, i + chunkSize);
    const res = await db.insert(transactions).values(chunk).returning({ id: transactions.id });
    for (const r of res) insertedTxIds.push(r.id);
  }

  const itemRecords = draftItems.map((it) => ({
    transactionId: insertedTxIds[it.txIdx],
    productId: it.productId,
    quantity: it.quantity,
    unitPrice: it.unitPrice,
    discountPct: it.discountPct,
    lineTotal: it.lineTotal,
  }));

  for (let i = 0; i < itemRecords.length; i += 500) {
    await db.insert(transactionItems).values(itemRecords.slice(i, i + 500));
  }

  for (let i = 0; i < insertedCustomers.length; i++) {
    const c = insertedCustomers[i];
    const meta = catalog.customers[i];
    const stat = custSpend.get(c.id);
    if (stat && stat.count > 0) {
      const aov = Number((stat.total / stat.count).toFixed(2));
      const freq = Number(((stat.count / 90) * 365).toFixed(2));
      await db
        .update(customers)
        .set({
          totalPurchases: stat.count,
          totalSpending: Number(stat.total.toFixed(2)),
          avgOrderValue: aov,
          purchaseFrequency: freq,
          recencyDays: stat.minRecency < 999 ? stat.minRecency : meta.recencyDays,
          discountUsageRate: Number((stat.promoCount / stat.count).toFixed(2)),
        })
        .where(eq(customers.id, c.id));
    }
  }

  for (const p of insertedProducts) {
    const sales = prodSalesCount.get(p.id) ?? 0;
    await db
      .update(products)
      .set({ historicalSales: sales })
      .where(eq(products.id, p.id));
  }

  // 210 historical promotions
  await db.insert(promotions).values(
    catalog.promotions.map((pr) => ({
      externalId: pr.externalId,
      name: pr.name,
      productId: productBySku.get(pr.productSku)?.row.id ?? null,
      targetSegment: pr.targetSegment,
      discountPct: pr.discountPct,
      startDate: pr.startDate,
      endDate: pr.endDate,
      historicalUpliftPct: pr.historicalUpliftPct,
      revenueGenerated: pr.revenueGenerated,
      profitGenerated: pr.profitGenerated,
      status: 'Completed',
      isSynthetic: true,
    })),
  );

  return {
    seeded: true,
    counts: {
      categories: insertedCats.length,
      products: insertedProducts.length,
      inventory: insertedProducts.length,
      customers: insertedCustomers.length,
      transactions: insertedTxIds.length,
      transactionItems: itemRecords.length,
      promotions: catalog.promotions.length,
    },
  };
}
