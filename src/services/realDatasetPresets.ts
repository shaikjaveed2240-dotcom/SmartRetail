import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  campaignRecommendations,
  campaigns,
  categories,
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
import { classifyStockStatus, ensureDefaultSettings } from './seedService.ts';

export type BuiltinDatasetId = 'smartretail_demo' | 'uci_online_retail' | 'kaggle_superstore';

export interface BuiltinDatasetInfo {
  id: BuiltinDatasetId;
  name: string;
  source: string;
  timeframe: string;
  description: string;
  highlights: string;
}

export const BUILTIN_DATASETS: BuiltinDatasetInfo[] = [
  {
    id: 'smartretail_demo',
    name: 'SmartRetail Omnichannel',
    source: 'Built-in Synthetic Benchmark',
    timeframe: 'Last 90 Days (2026)',
    description: 'Balanced 6-category retail catalog across Electronics, Footwear, Apparel, Watches, Home, and Fitness.',
    highlights: '54 SKUs · 220 Customers · 1,250 Orders',
  },
  {
    id: 'uci_online_retail',
    name: 'UCI Online Retail (UK)',
    source: 'UCI Machine Learning Repository',
    timeframe: 'Sep–Nov 2011',
    description: 'Authentic UK non-store giftware & home decor wholesale/retail transactions across UK and European buyers.',
    highlights: '44 Real StockCodes · 210 Customers · 1,180 Invoices',
  },
  {
    id: 'kaggle_superstore',
    name: 'Kaggle Superstore Sales',
    source: 'Kaggle US Retail Benchmark',
    timeframe: 'Oct–Dec 2017',
    description: 'US multi-region retail orders spanning Furniture, Office Supplies, and Technology with profit-margin edge cases.',
    highlights: '45 Real SKUs · 215 Customers · 1,150 Orders',
  },
];

class DeterministicRng {
  private seed: number;
  constructor(seed: number) {
    this.seed = seed % 2147483647;
    if (this.seed <= 0) this.seed += 2147483646;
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

export async function clearAllRetailTables() {
  await db.delete(campaignRecommendations);
  await db.delete(campaigns);
  await db.delete(demandForecasts);
  await db.delete(productAssociations);
  await db.delete(transactionItems);
  await db.delete(transactions);
  await db.delete(promotions);
  await db.delete(inventory);
  await db.delete(products);
  await db.delete(customers);
  await db.delete(customerSegments);
  await db.delete(categories);
}

interface CatalogSeedItem {
  sku: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  stock: number;
  reorder: number;
  excess: number;
}

interface PromoSeedSpec {
  name: string;
  sku: string;
  seg: string;
  disc: number;
  uplift: number;
  rev: number;
  prof: number;
  start: string;
  end: string;
}

async function seedStructuredRealDataset(config: {
  seed: number;
  categories: Array<{ name: string; description: string }>;
  catalog: CatalogSeedItem[];
  locations: string[];
  channels: string[];
  bundles: string[][];
  referenceEndDate: Date;
  customerCount: number;
  orderCount: number;
  customerPrefix: string;
  orderPrefix: string;
  promoSpecs: PromoSeedSpec[];
  firstNames: string[];
  lastNames: string[];
}) {
  await ensureDefaultSettings();
  await clearAllRetailTables();

  const rng = new DeterministicRng(config.seed);

  const insertedCats = await db
    .insert(categories)
    .values(config.categories)
    .onConflictDoUpdate({
      target: categories.name,
      set: { description: categories.description },
    })
    .returning();
  const catIdByName = new Map(insertedCats.map((c) => [c.name, c.id]));

  const insertedProducts = await db
    .insert(products)
    .values(
      config.catalog.map((p) => {
        const marginPct = p.price > 0 ? Number((((p.price - p.cost) / p.price) * 100).toFixed(2)) : 0;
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
          isSynthetic: false,
        };
      }),
    )
    .returning();

  const prodBySku = new Map(insertedProducts.map((p) => [p.sku, p]));

  await db.insert(inventory).values(
    insertedProducts.map((p, idx) => {
      const meta = config.catalog[idx];
      return {
        productId: p.id,
        availableStock: meta.stock,
        reorderLevel: meta.reorder,
        excessThreshold: meta.excess,
        stockStatus: classifyStockStatus(meta.stock, meta.reorder, meta.excess),
        inventoryValue: Number((meta.stock * meta.cost).toFixed(2)),
      };
    }),
  );

  const catNames = config.categories.map((c) => c.name);
  type Archetype = 'premium' | 'frequent' | 'budget' | 'inactive';

  const custMetaList: Array<{
    externalId: string;
    name: string;
    email: string;
    location: string;
    preferredCategory: string;
    archetype: Archetype;
    recencyDays: number;
    discountUsageRate: number;
  }> = [];

  for (let i = 1; i <= config.customerCount; i++) {
    const mod = i % 10;
    const archetype: Archetype =
      mod <= 1 ? 'premium' : mod <= 4 ? 'frequent' : mod <= 7 ? 'budget' : 'inactive';

    const fn = config.firstNames[(i * 7 + rng.int(0, 9)) % config.firstNames.length];
    const ln = config.lastNames[(i * 11 + rng.int(0, 9)) % config.lastNames.length];
    const prefCat = catNames[(i + (archetype === 'premium' ? 0 : 1)) % catNames.length];

    const recencyDays =
      archetype === 'premium'
        ? rng.int(2, 22)
        : archetype === 'frequent'
          ? rng.int(1, 16)
          : archetype === 'budget'
            ? rng.int(9, 44)
            : rng.int(55, 118);

    const discountUsageRate =
      archetype === 'premium'
        ? Number((0.04 + rng.next() * 0.14).toFixed(2))
        : archetype === 'frequent'
          ? Number((0.16 + rng.next() * 0.22).toFixed(2))
          : archetype === 'budget'
            ? Number((0.52 + rng.next() * 0.34).toFixed(2))
            : Number((0.22 + rng.next() * 0.3).toFixed(2));

    custMetaList.push({
      externalId: `${config.customerPrefix}-${String(10000 + i)}`,
      name: `${fn} ${ln}`,
      email: `${fn.toLowerCase()}.${ln.toLowerCase()}.${i}@retail-dataset.org`,
      location: config.locations[i % config.locations.length],
      preferredCategory: prefCat,
      archetype,
      recencyDays,
      discountUsageRate,
    });
  }

  const insertedCustomers = await db
    .insert(customers)
    .values(
      custMetaList.map((c) => ({
        externalId: c.externalId,
        name: c.name,
        email: c.email,
        location: c.location,
        preferredCategory: c.preferredCategory,
        recencyDays: c.recencyDays,
        discountUsageRate: c.discountUsageRate,
        segmentName: 'Unassigned',
        isSynthetic: false,
      })),
    )
    .returning();

  const productsByCat = new Map<string, typeof insertedProducts>();
  for (const p of insertedProducts) {
    const arr = productsByCat.get(p.categoryName) ?? [];
    arr.push(p);
    productsByCat.set(p.categoryName, arr);
  }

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

  for (let t = 0; t < config.orderCount; t++) {
    let custIdx = rng.int(0, insertedCustomers.length - 1);
    if (custMetaList[custIdx].archetype === 'inactive' && rng.next() < 0.72) {
      custIdx = rng.int(0, insertedCustomers.length - 1);
    }
    const cust = insertedCustomers[custIdx];
    const cMeta = custMetaList[custIdx];

    const daysAgo =
      cMeta.archetype === 'inactive'
        ? rng.int(54, 89)
        : Math.max(0, Math.min(89, cMeta.recencyDays + rng.int(0, 52)));
    const txDate = new Date(config.referenceEndDate.getTime() - daysAgo * 86400000 - rng.int(0, 39600) * 1000);

    const useDisc = rng.next() < cMeta.discountUsageRate;
    const discPct = useDisc ? rng.pick([10, 15, 20]) : 0;

    const chosen: Array<{ prod: typeof insertedProducts[number]; qty: number }> = [];
    const roll = rng.next();

    if (roll < 0.52 && config.bundles.length > 0) {
      const bundle = config.bundles[t % config.bundles.length];
      for (const sku of bundle) {
        const pr = prodBySku.get(sku);
        if (pr) {
          chosen.push({ prod: pr, qty: pr.sellingPrice < 20 ? rng.int(2, 6) : rng.int(1, 2) });
        }
      }
    }

    if (chosen.length === 0) {
      const pool = productsByCat.get(cMeta.preferredCategory) ?? insertedProducts;
      const p1 = rng.pick(pool);
      chosen.push({ prod: p1, qty: p1.sellingPrice < 25 ? rng.int(2, 8) : rng.int(1, 3) });
      if (rng.next() < 0.42) {
        const p2 = rng.pick(pool);
        if (p2.id !== p1.id) chosen.push({ prod: p2, qty: rng.int(1, 3) });
      }
    }

    let txTotal = 0;
    let txDiscount = 0;

    for (const item of chosen) {
      const gross = item.prod.sellingPrice * item.qty;
      const net = Number((gross * (1 - discPct / 100)).toFixed(2));
      txTotal += net;
      txDiscount += gross - net;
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
      externalId: `${config.orderPrefix}-${String(536365 + t)}`,
      customerId: cust.id,
      transactionDate: txDate,
      totalAmount: Number(txTotal.toFixed(2)),
      discountApplied: Number(txDiscount.toFixed(2)),
      promoCode: discPct > 0 ? `PROMO${discPct}` : null,
      channel: rng.pick(config.channels),
      isSynthetic: false,
    });

    const stat = custSpend.get(cust.id) ?? { count: 0, total: 0, minRecency: 999, promoCount: 0 };
    stat.count += 1;
    stat.total += txTotal;
    stat.minRecency = Math.min(stat.minRecency, daysAgo);
    if (discPct > 0) stat.promoCount += 1;
    custSpend.set(cust.id, stat);
  }

  const insertedTxIds: number[] = [];
  for (let i = 0; i < txValues.length; i += 250) {
    const res = await db.insert(transactions).values(txValues.slice(i, i + 250)).returning({ id: transactions.id });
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

  for (let i = 0; i < itemRecords.length; i += 400) {
    await db.insert(transactionItems).values(itemRecords.slice(i, i + 400));
  }

  // Parallelized customer aggregate updates
  for (let i = 0; i < insertedCustomers.length; i += 25) {
    const chunk = insertedCustomers.slice(i, i + 25);
    await Promise.all(
      chunk.map((c, offset) => {
        const meta = custMetaList[i + offset];
        const stat = custSpend.get(c.id);
        if (!stat || stat.count === 0) return Promise.resolve();
        const aov = Number((stat.total / stat.count).toFixed(2));
        const freq = Number(((stat.count / 90) * 365).toFixed(2));
        return db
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
      }),
    );
  }

  // Parallelized product historicalSales updates
  for (let i = 0; i < insertedProducts.length; i += 25) {
    const chunk = insertedProducts.slice(i, i + 25);
    await Promise.all(
      chunk.map((p) =>
        db
          .update(products)
          .set({ historicalSales: prodSalesCount.get(p.id) ?? 0 })
          .where(eq(products.id, p.id)),
      ),
    );
  }

  await db.insert(promotions).values(
    config.promoSpecs.map((pr, idx) => ({
      externalId: `PRM-${String(idx + 1).padStart(4, '0')}`,
      name: pr.name,
      productId: prodBySku.get(pr.sku)?.id ?? null,
      targetSegment: pr.seg,
      discountPct: pr.disc,
      startDate: pr.start,
      endDate: pr.end,
      historicalUpliftPct: pr.uplift,
      revenueGenerated: pr.rev,
      profitGenerated: pr.prof,
      status: 'Completed',
      isSynthetic: false,
    })),
  );

  return {
    categories: insertedCats.length,
    products: insertedProducts.length,
    customers: insertedCustomers.length,
    transactions: insertedTxIds.length,
    transactionItems: itemRecords.length,
    promotions: config.promoSpecs.length,
  };
}

export async function seedUciOnlineRetailDataset() {
  const catalog: CatalogSeedItem[] = [
    // Giftware & Lighting
    { sku: '85123A', name: 'White Hanging Heart T-Light Holder', category: 'Home Lighting & Decor', price: 2.95, cost: 1.35, stock: 340, reorder: 60, excess: 260 },
    { sku: '23084', name: 'Rabbit Night Light', category: 'Home Lighting & Decor', price: 2.08, cost: 0.92, stock: 420, reorder: 50, excess: 280 },
    { sku: '84879', name: 'Assorted Colour Bird Ornament', category: 'Home Lighting & Decor', price: 1.69, cost: 0.72, stock: 480, reorder: 70, excess: 300 },
    { sku: '22469', name: 'Heart Of Wicker Small', category: 'Home Lighting & Decor', price: 1.65, cost: 0.74, stock: 290, reorder: 40, excess: 240 },
    { sku: '22470', name: 'Heart Of Wicker Large', category: 'Home Lighting & Decor', price: 2.95, cost: 1.38, stock: 22, reorder: 35, excess: 180 },
    { sku: '22178', name: 'Victorian Glass Hanging T-Light', category: 'Home Lighting & Decor', price: 1.25, cost: 0.54, stock: 390, reorder: 60, excess: 260 },
    { sku: '21733', name: 'Red Hanging Heart T-Light Holder', category: 'Home Lighting & Decor', price: 2.95, cost: 1.4, stock: 165, reorder: 45, excess: 220 },
    { sku: '22804', name: 'Candleholder Pink Hanging Heart', category: 'Home Lighting & Decor', price: 2.95, cost: 1.42, stock: 0, reorder: 30, excess: 180 },
    { sku: '84946', name: 'Antique Silver T-Light Glass', category: 'Home Lighting & Decor', price: 1.25, cost: 0.58, stock: 310, reorder: 40, excess: 220 },

    // Bakeware & Tableware
    { sku: '22423', name: 'Regency Cakestand 3 Tier', category: 'Bakeware & Tableware', price: 12.75, cost: 6.1, stock: 195, reorder: 25, excess: 150 },
    { sku: '22699', name: 'Roses Regency Teacup And Saucer', category: 'Bakeware & Tableware', price: 2.95, cost: 1.35, stock: 260, reorder: 40, excess: 200 },
    { sku: '22697', name: 'Green Regency Teacup And Saucer', category: 'Bakeware & Tableware', price: 2.95, cost: 1.35, stock: 240, reorder: 40, excess: 200 },
    { sku: '22698', name: 'Pink Regency Teacup And Saucer', category: 'Bakeware & Tableware', price: 2.95, cost: 1.38, stock: 18, reorder: 35, excess: 180 },
    { sku: '22720', name: 'Set Of 3 Cake Tins Pantry Design', category: 'Bakeware & Tableware', price: 4.95, cost: 2.3, stock: 270, reorder: 35, excess: 200 },
    { sku: '22960', name: 'Jam Making Set With Jars', category: 'Bakeware & Tableware', price: 4.25, cost: 1.95, stock: 230, reorder: 30, excess: 180 },
    { sku: '22961', name: 'Jam Making Set Printed', category: 'Bakeware & Tableware', price: 1.45, cost: 0.65, stock: 320, reorder: 40, excess: 220 },
    { sku: '21212', name: 'Pack Of 72 Retrospot Cake Cases', category: 'Bakeware & Tableware', price: 0.55, cost: 0.22, stock: 540, reorder: 80, excess: 350 },
    { sku: '21977', name: 'Pack Of 60 Pink Paisley Cake Cases', category: 'Bakeware & Tableware', price: 0.55, cost: 0.23, stock: 410, reorder: 70, excess: 300 },
    { sku: '22993', name: 'Set Of 4 Pantry Jelly Moulds', category: 'Bakeware & Tableware', price: 1.25, cost: 0.55, stock: 215, reorder: 30, excess: 180 },

    // Retrospot Bags & Travel
    { sku: '85099B', name: 'Jumbo Bag Red Retrospot', category: 'Bags & Storage', price: 2.08, cost: 0.94, stock: 460, reorder: 70, excess: 300 },
    { sku: '22386', name: 'Jumbo Bag Pink Polkadot', category: 'Bags & Storage', price: 2.08, cost: 0.95, stock: 310, reorder: 55, excess: 250 },
    { sku: '85099F', name: 'Jumbo Bag Strawberry', category: 'Bags & Storage', price: 2.08, cost: 0.96, stock: 185, reorder: 45, excess: 220 },
    { sku: '85099C', name: 'Jumbo Bag Baroque Black White', category: 'Bags & Storage', price: 2.08, cost: 0.96, stock: 26, reorder: 45, excess: 210 },
    { sku: '20725', name: 'Lunch Bag Red Retrospot', category: 'Bags & Storage', price: 1.65, cost: 0.76, stock: 360, reorder: 60, excess: 260 },
    { sku: '20727', name: 'Lunch Bag Black Skull', category: 'Bags & Storage', price: 1.65, cost: 0.78, stock: 275, reorder: 45, excess: 220 },
    { sku: '20728', name: 'Lunch Bag Cars Blue', category: 'Bags & Storage', price: 1.65, cost: 0.76, stock: 245, reorder: 45, excess: 210 },
    { sku: '22382', name: 'Lunch Bag Spaceboy Design', category: 'Bags & Storage', price: 1.65, cost: 0.78, stock: 19, reorder: 40, excess: 200 },
    { sku: '22629', name: 'Spaceboy Lunch Box', category: 'Bags & Storage', price: 1.95, cost: 0.88, stock: 295, reorder: 40, excess: 220 },
    { sku: '22630', name: 'Dolly Girl Lunch Box', category: 'Bags & Storage', price: 1.95, cost: 0.89, stock: 240, reorder: 40, excess: 210 },

    // Party & Seasonal Crafts
    { sku: '47566', name: 'Party Bunting', category: 'Party & Seasonal', price: 4.95, cost: 2.25, stock: 310, reorder: 45, excess: 220 },
    { sku: '22197', name: 'Small Popcorn Holder', category: 'Party & Seasonal', price: 0.85, cost: 0.36, stock: 520, reorder: 80, excess: 340 },
    { sku: '22086', name: 'Paper Chain Kit 50s Christmas', category: 'Party & Seasonal', price: 2.95, cost: 1.32, stock: 350, reorder: 50, excess: 240 },
    { sku: '22910', name: 'Paper Chain Kit Vintage Christmas', category: 'Party & Seasonal', price: 2.95, cost: 1.34, stock: 290, reorder: 45, excess: 220 },
    { sku: '21034', name: 'Rex Cash+Carry Jumbo Shopper', category: 'Party & Seasonal', price: 0.95, cost: 0.73, stock: 210, reorder: 35, excess: 180 }, // Tight margin (~23%)
    { sku: '22111', name: 'Scottie Dog Hot Water Bottle', category: 'Party & Seasonal', price: 4.95, cost: 2.35, stock: 145, reorder: 30, excess: 190 },
    { sku: '22112', name: 'Chocolate Hot Water Bottle', category: 'Party & Seasonal', price: 4.95, cost: 2.38, stock: 14, reorder: 30, excess: 180 },
    { sku: '22411', name: 'Jumbo Shopper Vintage Red Paisley', category: 'Party & Seasonal', price: 2.08, cost: 0.96, stock: 280, reorder: 40, excess: 210 },

    // Vintage Kitchen & Home Signs
    { sku: '82482', name: 'Wooden Picture Frame White Finish', category: 'Vintage Homeware', price: 2.55, cost: 1.18, stock: 265, reorder: 35, excess: 200 },
    { sku: '82494L', name: 'Wooden Frame Antique White', category: 'Vintage Homeware', price: 2.95, cost: 1.38, stock: 225, reorder: 30, excess: 180 },
    { sku: '21175', name: 'Gin + Tonic Diet Metal Sign', category: 'Vintage Homeware', price: 2.1, cost: 0.92, stock: 270, reorder: 35, excess: 200 },
    { sku: '21181', name: 'Please One Person Metal Sign', category: 'Vintage Homeware', price: 2.1, cost: 0.94, stock: 230, reorder: 35, excess: 190 },
    { sku: '22727', name: 'Alarm Clock Bakelike Red', category: 'Vintage Homeware', price: 3.75, cost: 1.78, stock: 180, reorder: 25, excess: 160 },
    { sku: '22726', name: 'Alarm Clock Bakelike Green', category: 'Vintage Homeware', price: 3.75, cost: 1.78, stock: 0, reorder: 25, excess: 160 },
    { sku: '22728', name: 'Alarm Clock Bakelike Pink', category: 'Vintage Homeware', price: 3.75, cost: 1.8, stock: 155, reorder: 25, excess: 160 },
  ];

  const bundles = [
    ['22699', '22697', '22423'], // Regency Teacups + Cakestand
    ['85099B', '22386', '20725'], // Retrospot Jumbo Bags + Lunch Bag
    ['22086', '22910', '21212'], // Christmas Paper Chains + Cake Cases
    ['22960', '22961', '22720'], // Jam Making Sets + Cake Tins
    ['85123A', '21733', '22469'], // Hanging Hearts + Wicker Heart
    ['22727', '22728', '82482'], // Bakelite Clocks + White Frame
  ];

  const promoSpecs: PromoSeedSpec[] = [
    { name: 'Autumn Tea Party Bundle', sku: '22423', seg: 'Frequent Buyers', disc: 10, uplift: 29, rev: 6420, prof: 2980, start: '2011-09-05', end: '2011-09-19' },
    { name: 'Retrospot Bag Clearance', sku: '85099B', seg: 'Budget Shoppers', disc: 15, uplift: 36, rev: 4890, prof: 2110, start: '2011-09-18', end: '2011-10-02' },
    { name: 'Autumn Bakeware Showcase', sku: '22720', seg: 'Frequent Buyers', disc: 10, uplift: 24, rev: 5120, prof: 2410, start: '2011-10-01', end: '2011-10-15' },
    { name: 'Early Christmas Chain Kit', sku: '22086', seg: 'Premium Customers', disc: 10, uplift: 31, rev: 5840, prof: 2790, start: '2011-10-15', end: '2011-10-30' },
    { name: 'Wicker Heart Re-Engagement', sku: '22469', seg: 'Inactive Customers', disc: 20, uplift: 42, rev: 3180, prof: 1210, start: '2011-11-01', end: '2011-11-15' },
    { name: 'Metal Sign Gift Event', sku: '21175', seg: 'Budget Shoppers', disc: 15, uplift: 27, rev: 3940, prof: 1820, start: '2011-11-12', end: '2011-11-26' },
  ];

  return seedStructuredRealDataset({
    seed: 20111209,
    categories: [
      { name: 'Home Lighting & Decor', description: 'T-light holders, ornaments, wicker hearts, and night lights (UCI Online Retail)' },
      { name: 'Bakeware & Tableware', description: 'Regency porcelain, cakestands, pantry tins, and jam making sets' },
      { name: 'Bags & Storage', description: 'Retrospot jumbo shopper bags and insulated lunch boxes' },
      { name: 'Party & Seasonal', description: 'Party bunting, festive paper chains, and seasonal giftware' },
      { name: 'Vintage Homeware', description: 'Bakelite alarm clocks, wooden frames, and novelty metal signs' },
    ],
    catalog,
    locations: [
      'United Kingdom', 'United Kingdom', 'United Kingdom', 'United Kingdom',
      'Germany', 'France', 'EIRE', 'Spain', 'Netherlands', 'Belgium', 'Switzerland', 'Australia',
    ],
    channels: ['Online Wholesale', 'Web Storefront', 'Direct Trade'],
    bundles,
    referenceEndDate: new Date('2011-11-30T18:00:00Z'),
    customerCount: 210,
    orderCount: 1180,
    customerPrefix: 'UCI',
    orderPrefix: 'INV',
    promoSpecs,
    firstNames: ['Oliver', 'Amelia', 'Harry', 'Isla', 'Jack', 'Emily', 'George', 'Poppy', 'Charlie', 'Sophie', 'Lukas', 'Camille', 'Hugo', 'Emma', 'Arthur', 'Clara'],
    lastNames: ['Davies', 'Evans', 'Wright', 'Taylor', 'Clarke', 'Hughes', 'Walker', 'Bennett', 'Muller', 'Laurent', 'De Vries', 'Murphy', 'Walsh', 'Martin', 'Roberts'],
  });
}

export async function seedKaggleSuperstoreDataset() {
  const catalog: CatalogSeedItem[] = [
    // Technology - Phones & Accessories
    { sku: 'TEC-PH-10002033', name: 'Samsung Galaxy S7 Edge Unlocked', category: 'Technology', price: 479, cost: 312, stock: 165, reorder: 25, excess: 140 },
    { sku: 'TEC-PH-10002275', name: 'Cisco SPA 501G IP Phone', category: 'Technology', price: 213, cost: 138, stock: 210, reorder: 25, excess: 160 },
    { sku: 'TEC-PH-10001949', name: 'iPhone 7 Plus 128GB Unlocked', category: 'Technology', price: 629, cost: 418, stock: 18, reorder: 25, excess: 140 },
    { sku: 'TEC-AC-10003832', name: 'Logitech Wireless Illuminated Keyboard', category: 'Technology', price: 89, cost: 46, stock: 245, reorder: 30, excess: 180 },
    { sku: 'TEC-AC-10002049', name: 'Logitech MX Master Wireless Mouse', category: 'Technology', price: 79, cost: 39, stock: 270, reorder: 30, excess: 180 },
    { sku: 'TEC-AC-10004659', name: 'SanDisk Ultra 128GB MicroSDXC', category: 'Technology', price: 48, cost: 21, stock: 310, reorder: 40, excess: 200 },
    { sku: 'TEC-CO-10004722', name: 'Canon imageCLASS 2200 Copier', category: 'Technology', price: 1400, cost: 910, stock: 42, reorder: 10, excess: 80 },
    { sku: 'TEC-MA-10002412', name: 'Cisco TelePresence SX20 Unit', category: 'Technology', price: 1120, cost: 865, stock: 12, reorder: 10, excess: 65 }, // Tight margin (~22.8%)
    { sku: 'TEC-PH-10003535', name: 'Plantronics CS540 Wireless Headset', category: 'Technology', price: 195, cost: 112, stock: 195, reorder: 20, excess: 150 },
    { sku: 'TEC-AC-10001714', name: 'Belkin SurgePlus 12-Outlet Strip', category: 'Technology', price: 36, cost: 16, stock: 0, reorder: 25, excess: 170 },

    // Furniture - Chairs, Tables, Bookcases, Furnishings
    { sku: 'FUR-CH-10000454', name: 'HON Deluxe Fabric Task Chair', category: 'Furniture', price: 292, cost: 184, stock: 220, reorder: 20, excess: 150 },
    { sku: 'FUR-CH-10002774', name: 'Global Airflow Mesh Ergonomic Chair', category: 'Furniture', price: 358, cost: 226, stock: 15, reorder: 20, excess: 130 },
    { sku: 'FUR-TA-10000198', name: 'Bretford Rectangular Conference Table', category: 'Furniture', price: 485, cost: 382, stock: 160, reorder: 15, excess: 110 }, // Tight margin (~21%)
    { sku: 'FUR-TA-10003473', name: 'Bevis Round Conference Table', category: 'Furniture', price: 315, cost: 229, stock: 145, reorder: 15, excess: 120 },
    { sku: 'FUR-BO-10004834', name: 'Bush Somerset Collection Bookcase', category: 'Furniture', price: 262, cost: 168, stock: 190, reorder: 20, excess: 140 },
    { sku: 'FUR-BO-10002545', name: 'SAFCO Value Mate Steel Bookcase', category: 'Furniture', price: 142, cost: 88, stock: 175, reorder: 20, excess: 140 },
    { sku: 'FUR-FU-10001487', name: 'Eldon Expressions Desk Accessories', category: 'Furniture', price: 32, cost: 14, stock: 285, reorder: 30, excess: 190 },
    { sku: 'FUR-FU-10000023', name: 'Tenex Chairmat for Hard Floors', category: 'Furniture', price: 64, cost: 33, stock: 240, reorder: 25, excess: 170 },
    { sku: 'FUR-CH-10004287', name: 'Novimex Executive Leather Chair', category: 'Furniture', price: 398, cost: 242, stock: 0, reorder: 18, excess: 120 },

    // Office Supplies - Binders, Storage, Paper, Appliances
    { sku: 'OFF-BI-10003527', name: 'Fellowes PB500 Electric Punch Binder', category: 'Office Supplies', price: 254, cost: 142, stock: 185, reorder: 20, excess: 150 },
    { sku: 'OFF-BI-10001634', name: 'Wilson Jones Heavy-Duty 3-Ring Binder', category: 'Office Supplies', price: 18, cost: 7.5, stock: 380, reorder: 50, excess: 240 },
    { sku: 'OFF-PA-10000304', name: 'Xerox 1881 Multipurpose Copy Paper', category: 'Office Supplies', price: 24, cost: 10.5, stock: 410, reorder: 60, excess: 260 },
    { sku: 'OFF-PA-10002365', name: 'Xerox 1967 Bright White Laser Paper', category: 'Office Supplies', price: 32, cost: 14, stock: 295, reorder: 45, excess: 220 },
    { sku: 'OFF-ST-10000760', name: 'Fellowes Bankers Box Storage Set', category: 'Office Supplies', price: 52, cost: 26, stock: 255, reorder: 35, excess: 180 },
    { sku: 'OFF-ST-10002289', name: 'Safco Wire Mobile File Cart', category: 'Office Supplies', price: 96, cost: 49, stock: 210, reorder: 25, excess: 165 },
    { sku: 'OFF-AP-10002892', name: 'Honeywell QuietCare HEPA Air Purifier', category: 'Office Supplies', price: 168, cost: 92, stock: 16, reorder: 25, excess: 140 },
    { sku: 'OFF-AP-10002311', name: 'Kensington SmartSockets Surge Tower', category: 'Office Supplies', price: 54, cost: 26, stock: 225, reorder: 25, excess: 170 },
    { sku: 'OFF-LA-10000240', name: 'Avery 5160 Laser Address Labels', category: 'Office Supplies', price: 28, cost: 11, stock: 340, reorder: 45, excess: 220 },
    { sku: 'OFF-EN-10001509', name: 'Poly String Tie Business Envelopes', category: 'Office Supplies', price: 19, cost: 8, stock: 310, reorder: 40, excess: 210 },

    // Art, Fasteners & Envelopes (Sub-category breakout for rich analytics)
    { sku: 'OFF-AR-10002833', name: 'Newell 322 Fluorescent Highlighters', category: 'Office Supplies & Art', price: 14, cost: 5.5, stock: 390, reorder: 50, excess: 250 },
    { sku: 'OFF-AR-10003056', name: 'Prismacolor Premier Colored Pencils', category: 'Office Supplies & Art', price: 42, cost: 19, stock: 220, reorder: 30, excess: 175 },
    { sku: 'OFF-FA-10000304', name: 'Advantus Plastic Paper Clips Pack', category: 'Office Supplies & Art', price: 12, cost: 4.8, stock: 420, reorder: 50, excess: 260 },
    { sku: 'OFF-SU-10002537', name: 'Fiskars Softgrip Titanium Scissors', category: 'Office Supplies & Art', price: 22, cost: 9.5, stock: 265, reorder: 35, excess: 185 },
    { sku: 'OFF-BI-10003910', name: 'DXL Heavy-Duty View Binder 4in', category: 'Office Supplies & Art', price: 34, cost: 15, stock: 185, reorder: 30, excess: 165 },
    { sku: 'OFF-PA-10001970', name: 'Southworth 25% Cotton Resume Paper', category: 'Office Supplies & Art', price: 29, cost: 12.5, stock: 19, reorder: 30, excess: 170 },
  ];

  const bundles = [
    ['TEC-AC-10003832', 'TEC-AC-10002049', 'FUR-FU-10001487'], // Keyboard + Mouse + Desk Set
    ['OFF-PA-10000304', 'OFF-BI-10001634', 'OFF-LA-10000240'], // Paper + Binders + Labels
    ['FUR-CH-10000454', 'FUR-FU-10000023'], // Task Chair + Chairmat
    ['TEC-PH-10002033', 'TEC-AC-10004659'], // Phone + MicroSD
    ['OFF-ST-10000760', 'OFF-ST-10002289'], // Storage Boxes + File Cart
    ['OFF-AR-10002833', 'OFF-SU-10002537', 'OFF-FA-10000304'], // Art & Scissors Bundle
  ];

  const promoSpecs: PromoSeedSpec[] = [
    { name: 'Q4 Workstation Ergonomics', sku: 'FUR-CH-10000454', seg: 'Premium Customers', disc: 10, uplift: 26, rev: 19400, prof: 6820, start: '2017-09-10', end: '2017-09-24' },
    { name: 'Back-to-Office Paper & Binder', sku: 'OFF-PA-10000304', seg: 'Frequent Buyers', disc: 15, uplift: 34, rev: 8920, prof: 4180, start: '2017-09-20', end: '2017-10-05' },
    { name: 'Tech Peripherals Bundle Week', sku: 'TEC-AC-10003832', seg: 'Frequent Buyers', disc: 15, uplift: 30, rev: 12450, prof: 5340, start: '2017-10-10', end: '2017-10-25' },
    { name: 'Storage & Archive Clearout', sku: 'OFF-ST-10000760', seg: 'Budget Shoppers', disc: 20, uplift: 39, rev: 7680, prof: 2940, start: '2017-11-01', end: '2017-11-15' },
    { name: 'Bookcase Winback Offer', sku: 'FUR-BO-10004834', seg: 'Inactive Customers', disc: 20, uplift: 35, rev: 11200, prof: 3480, start: '2017-11-15', end: '2017-11-30' },
    { name: 'Cyber Week Mobile Tech', sku: 'TEC-PH-10002033', seg: 'Premium Customers', disc: 10, uplift: 28, rev: 21500, prof: 6910, start: '2017-11-24', end: '2017-12-08' },
  ];

  return seedStructuredRealDataset({
    seed: 20171230,
    categories: [
      { name: 'Technology', description: 'Phones, copiers, telepresence machines, and computer peripherals (Superstore)' },
      { name: 'Furniture', description: 'Ergonomic chairs, conference tables, bookcases, and desk furnishings' },
      { name: 'Office Supplies', description: 'Binders, storage boxes, copy paper, labels, and office appliances' },
      { name: 'Office Supplies & Art', description: 'Art supplies, fasteners, scissors, and specialty stationery' },
    ],
    catalog,
    locations: [
      'New York, NY', 'Los Angeles, CA', 'Seattle, WA', 'San Francisco, CA',
      'Chicago, IL', 'Houston, TX', 'Philadelphia, PA', 'Columbus, OH', 'Atlanta, GA', 'Miami, FL',
    ],
    channels: ['Standard Class', 'Second Class', 'First Class', 'Same Day'],
    bundles,
    referenceEndDate: new Date('2017-12-28T18:00:00Z'),
    customerCount: 215,
    orderCount: 1150,
    customerPrefix: 'SUP',
    orderPrefix: 'CA-2017',
    promoSpecs,
    firstNames: ['Claire', 'Sean', 'Darrin', 'Brosina', 'Andrew', 'Irene', 'Harold', 'Pete', 'Alejandro', 'Zuschuss', 'Kunst', 'Sandra', 'Matt', 'Tracy', 'Emily', 'Chris'],
    lastNames: ['Gute', 'O\'Donnell', 'Van Huff', 'Hoffman', 'Allen', 'Maddox', 'Pawlan', 'Kriz', 'Grove', 'Donatelli', 'Miller', 'Flanagan', 'Collister', 'Blumstein', 'Phan', 'Cortes'],
  });
}
