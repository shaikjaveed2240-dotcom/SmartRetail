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

  const categoryDefs = [
    { name: 'Electronics', description: 'Consumer audio, mobile accessories, and smart desk devices' },
    { name: 'Footwear', description: 'Athletic running shoes, trail trainers, and everyday sneakers' },
    { name: 'Watches & Accessories', description: 'Chronographs, minimalist watches, leather straps, and wallets' },
    { name: 'Apparel', description: 'Performance outerwear, knitwear, and everyday essentials' },
    { name: 'Home & Kitchen', description: 'Espresso tools, smart lighting, and minimalist homeware' },
    { name: 'Fitness & Gear', description: 'Hydration flasks, recovery rollers, and training packs' },
  ];

  const insertedCats = await db
    .insert(categories)
    .values(categoryDefs)
    .onConflictDoUpdate({
      target: categories.name,
      set: { description: categories.description },
    })
    .returning();

  const catIdByName = new Map(insertedCats.map((c) => [c.name, c.id]));

  // 54 realistic products with varied stock & margin profiles for genuine optimizer testing
  const productCatalog: Array<{
    sku: string;
    name: string;
    category: string;
    price: number;
    cost: number;
    stock: number;
    reorder: number;
    excess: number;
    demandWeight: number;
  }> = [
    // Electronics (10)
    { sku: 'ELC-101', name: 'NovaPhone 15 Pro', category: 'Electronics', price: 899, cost: 640, stock: 95, reorder: 20, excess: 160, demandWeight: 1.6 },
    { sku: 'ELC-102', name: 'PulsePods ANC Earbuds', category: 'Electronics', price: 149, cost: 74, stock: 260, reorder: 30, excess: 180, demandWeight: 1.4 },
    { sku: 'ELC-103', name: 'ProNoise Over-Ear Headphones', category: 'Electronics', price: 249, cost: 138, stock: 16, reorder: 25, excess: 150, demandWeight: 1.5 },
    { sku: 'ELC-104', name: 'Tactile Mechanical Keyboard', category: 'Electronics', price: 129, cost: 62, stock: 210, reorder: 25, excess: 170, demandWeight: 0.9 },
    { sku: 'ELC-105', name: 'Precision Wireless Mouse', category: 'Electronics', price: 69, cost: 29, stock: 245, reorder: 30, excess: 180, demandWeight: 1.1 },
    { sku: 'ELC-106', name: 'MagCharge 3-in-1 Dock', category: 'Electronics', price: 79, cost: 34, stock: 195, reorder: 25, excess: 165, demandWeight: 0.7 },
    { sku: 'ELC-107', name: 'USB-C 100W GaN Charger', category: 'Electronics', price: 59, cost: 28, stock: 120, reorder: 25, excess: 180, demandWeight: 1.0 },
    { sku: 'ELC-108', name: '4K Studio Webcam', category: 'Electronics', price: 139, cost: 72, stock: 220, reorder: 20, excess: 160, demandWeight: 0.5 },
    { sku: 'ELC-109', name: 'UltraSlim Power Bank 20K', category: 'Electronics', price: 65, cost: 35, stock: 0, reorder: 20, excess: 160, demandWeight: 1.2 },
    { sku: 'ELC-110', name: 'Smart Desk Monitor Light', category: 'Electronics', price: 89, cost: 41, stock: 235, reorder: 20, excess: 160, demandWeight: 0.6 },

    // Footwear (9)
    { sku: 'FTW-201', name: 'AeroStride Running Shoes', category: 'Footwear', price: 135, cost: 68, stock: 15, reorder: 25, excess: 150, demandWeight: 1.8 },
    { sku: 'FTW-202', name: 'Merino Cushioned Running Socks', category: 'Footwear', price: 24, cost: 8, stock: 310, reorder: 40, excess: 200, demandWeight: 1.5 },
    { sku: 'FTW-203', name: 'TrailGrip All-Terrain Boots', category: 'Footwear', price: 175, cost: 92, stock: 240, reorder: 20, excess: 160, demandWeight: 0.6 },
    { sku: 'FTW-204', name: 'Urban Court Low Sneakers', category: 'Footwear', price: 110, cost: 52, stock: 140, reorder: 25, excess: 180, demandWeight: 1.2 },
    { sku: 'FTW-205', name: 'CloudWalk Recovery Slides', category: 'Footwear', price: 48, cost: 19, stock: 275, reorder: 30, excess: 180, demandWeight: 0.8 },
    { sku: 'FTW-206', name: 'CarbonPlate Marathon Racer', category: 'Footwear', price: 220, cost: 145, stock: 19, reorder: 20, excess: 120, demandWeight: 1.1 },
    { sku: 'FTW-207', name: 'Canvas Everyday Slip-Ons', category: 'Footwear', price: 64, cost: 31, stock: 210, reorder: 25, excess: 170, demandWeight: 0.7 },
    { sku: 'FTW-208', name: 'Waterproof Commuter Chelsea', category: 'Footwear', price: 160, cost: 84, stock: 88, reorder: 20, excess: 150, demandWeight: 0.8 },
    { sku: 'FTW-209', name: 'Orthotic Arch Insoles', category: 'Footwear', price: 38, cost: 14, stock: 290, reorder: 35, excess: 190, demandWeight: 0.9 },

    // Watches & Accessories (9)
    { sku: 'WTC-301', name: 'Chronograph Heritage Watch', category: 'Watches & Accessories', price: 265, cost: 118, stock: 300, reorder: 20, excess: 160, demandWeight: 0.55 },
    { sku: 'WTC-302', name: 'Minimalist Titanium Watch', category: 'Watches & Accessories', price: 195, cost: 88, stock: 255, reorder: 20, excess: 150, demandWeight: 0.6 },
    { sku: 'WTC-303', name: 'Italian Leather Watch Strap', category: 'Watches & Accessories', price: 45, cost: 16, stock: 280, reorder: 30, excess: 180, demandWeight: 0.7 },
    { sku: 'WTC-304', name: 'RFID Slim Card Wallet', category: 'Watches & Accessories', price: 55, cost: 21, stock: 145, reorder: 25, excess: 180, demandWeight: 0.9 },
    { sku: 'WTC-305', name: 'Polarized Aviator Sunglasses', category: 'Watches & Accessories', price: 120, cost: 49, stock: 215, reorder: 20, excess: 160, demandWeight: 0.65 },
    { sku: 'WTC-306', name: 'Travel Watch Roll Case', category: 'Watches & Accessories', price: 68, cost: 26, stock: 230, reorder: 20, excess: 160, demandWeight: 0.45 },
    { sku: 'WTC-307', name: 'Automatic Diver Steel Watch', category: 'Watches & Accessories', price: 340, cost: 178, stock: 72, reorder: 15, excess: 140, demandWeight: 0.7 },
    { sku: 'WTC-308', name: 'Braided Magnetic Watch Band', category: 'Watches & Accessories', price: 39, cost: 14, stock: 12, reorder: 25, excess: 160, demandWeight: 1.0 },
    { sku: 'WTC-309', name: 'Weekender Leather Duffel', category: 'Watches & Accessories', price: 210, cost: 108, stock: 190, reorder: 20, excess: 150, demandWeight: 0.5 },

    // Apparel (9)
    { sku: 'APR-401', name: 'StormShield Packable Jacket', category: 'Apparel', price: 145, cost: 72, stock: 230, reorder: 25, excess: 160, demandWeight: 0.7 },
    { sku: 'APR-402', name: 'Merino Crewneck Sweater', category: 'Apparel', price: 115, cost: 54, stock: 195, reorder: 25, excess: 160, demandWeight: 0.75 },
    { sku: 'APR-403', name: 'Organic Cotton Heavy Tee', category: 'Apparel', price: 36, cost: 14, stock: 160, reorder: 35, excess: 200, demandWeight: 1.5 },
    { sku: 'APR-404', name: 'Stretch Commuter Chinos', category: 'Apparel', price: 88, cost: 41, stock: 125, reorder: 25, excess: 180, demandWeight: 1.0 },
    { sku: 'APR-405', name: 'Thermal Fleece Half-Zip', category: 'Apparel', price: 78, cost: 36, stock: 265, reorder: 25, excess: 170, demandWeight: 0.65 },
    { sku: 'APR-406', name: 'DryFit Training Shorts', category: 'Apparel', price: 46, cost: 19, stock: 18, reorder: 30, excess: 180, demandWeight: 1.35 },
    { sku: 'APR-407', name: 'Linen Summer Camp Shirt', category: 'Apparel', price: 74, cost: 34, stock: 240, reorder: 20, excess: 160, demandWeight: 0.55 },
    { sku: 'APR-408', name: 'Ribbed Cashmere Beanie', category: 'Apparel', price: 42, cost: 18, stock: 210, reorder: 25, excess: 170, demandWeight: 0.6 },
    { sku: 'APR-409', name: 'Essential Zip Hoodie', category: 'Apparel', price: 84, cost: 42, stock: 95, reorder: 25, excess: 180, demandWeight: 1.15 },

    // Home & Kitchen (9)
    { sku: 'HMK-501', name: 'Barista Precision Espresso Scale', category: 'Home & Kitchen', price: 68, cost: 31, stock: 225, reorder: 20, excess: 160, demandWeight: 0.65 },
    { sku: 'HMK-502', name: 'Pour-Over Gooseneck Kettle', category: 'Home & Kitchen', price: 94, cost: 46, stock: 112, reorder: 20, excess: 150, demandWeight: 0.9 },
    { sku: 'HMK-503', name: 'Ceramic Matte Coffee Mug Set', category: 'Home & Kitchen', price: 44, cost: 18, stock: 270, reorder: 30, excess: 180, demandWeight: 0.8 },
    { sku: 'HMK-504', name: 'Chef Carbon Santoku Knife', category: 'Home & Kitchen', price: 118, cost: 58, stock: 14, reorder: 20, excess: 140, demandWeight: 1.0 },
    { sku: 'HMK-505', name: 'Walnut End-Grain Cutting Board', category: 'Home & Kitchen', price: 76, cost: 35, stock: 205, reorder: 20, excess: 160, demandWeight: 0.6 },
    { sku: 'HMK-506', name: 'AirPurify HEPA Compact Filter', category: 'Home & Kitchen', price: 155, cost: 118, stock: 185, reorder: 20, excess: 150, demandWeight: 0.7 }, // Tight margin (~23.9%) to test margin constraint
    { sku: 'HMK-507', name: 'Smart LED Ambient Table Lamp', category: 'Home & Kitchen', price: 82, cost: 37, stock: 245, reorder: 25, excess: 165, demandWeight: 0.55 },
    { sku: 'HMK-508', name: 'Vacuum Insulated Carafe', category: 'Home & Kitchen', price: 54, cost: 24, stock: 0, reorder: 20, excess: 160, demandWeight: 0.9 },
    { sku: 'HMK-509', name: 'Linen Waffle Bath Towel Bundle', category: 'Home & Kitchen', price: 92, cost: 43, stock: 215, reorder: 20, excess: 160, demandWeight: 0.65 },

    // Fitness & Gear (8)
    { sku: 'FIT-601', name: 'Insulated Trail Flask 32oz', category: 'Fitness & Gear', price: 38, cost: 14, stock: 195, reorder: 30, excess: 180, demandWeight: 1.3 },
    { sku: 'FIT-602', name: 'GripPro Eco Yoga Mat', category: 'Fitness & Gear', price: 78, cost: 35, stock: 230, reorder: 25, excess: 165, demandWeight: 0.75 },
    { sku: 'FIT-603', name: 'DeepTissue Foam Roller', category: 'Fitness & Gear', price: 42, cost: 17, stock: 255, reorder: 25, excess: 170, demandWeight: 0.7 },
    { sku: 'FIT-604', name: 'Resistance Fabric Band Kit', category: 'Fitness & Gear', price: 34, cost: 12, stock: 150, reorder: 30, excess: 180, demandWeight: 1.1 },
    { sku: 'FIT-605', name: 'Modular Commuter Daypack 24L', category: 'Fitness & Gear', price: 128, cost: 61, stock: 215, reorder: 20, excess: 160, demandWeight: 0.7 },
    { sku: 'FIT-606', name: 'Weighted Speed Jump Rope', category: 'Fitness & Gear', price: 29, cost: 11, stock: 13, reorder: 25, excess: 170, demandWeight: 1.15 },
    { sku: 'FIT-607', name: 'Percussion Recovery Massager', category: 'Fitness & Gear', price: 165, cost: 92, stock: 198, reorder: 20, excess: 150, demandWeight: 0.6 },
    { sku: 'FIT-608', name: 'Stainless Protein Shaker', category: 'Fitness & Gear', price: 26, cost: 10, stock: 128, reorder: 30, excess: 180, demandWeight: 1.0 },
  ];

  const insertedProducts = await db
    .insert(products)
    .values(
      productCatalog.map((p) => {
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

  const productBySku = new Map(insertedProducts.map((p, idx) => [p.sku, { row: p, meta: productCatalog[idx] }]));

  await db.insert(inventory).values(
    insertedProducts.map((p, idx) => {
      const meta = productCatalog[idx];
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

  // 220 synthetic customers distributed across 4 natural behavioral profiles for K-Means discovery
  const firstNames = [
    'Aarav', 'Maya', 'Liam', 'Sophia', 'Noah', 'Olivia', 'Ethan', 'Ava', 'Lucas', 'Emma',
    'Rohan', 'Priya', 'Daniel', 'Chloe', 'Mateo', 'Zoe', 'Kiran', 'Hannah', 'Julian', 'Nadia',
    'Victor', 'Elena', 'Arjun', 'Grace', 'Leo', 'Amara', 'Caleb', 'Sienna', 'Nikhil', 'Clara',
  ];
  const lastNames = [
    'Patel', 'Chen', 'Morgan', 'Rodriguez', 'Kim', 'Bennett', 'Sharma', 'Foster', 'Rivera', 'Hayes',
    'Nair', 'Brooks', 'Alvarez', 'Singh', 'Coleman', 'Park', 'Reed', 'Iyer', 'Sullivan', 'Mehta',
  ];
  const cities = [
    'Austin, TX', 'Seattle, WA', 'Chicago, IL', 'Boston, MA', 'Denver, CO',
    'San Diego, CA', 'Atlanta, GA', 'Portland, OR', 'New York, NY', 'Minneapolis, MN',
  ];
  const catNames = categoryDefs.map((c) => c.name);

  type Archetype = 'premium' | 'frequent' | 'budget' | 'inactive';
  const customerRows: Array<{
    externalId: string;
    name: string;
    email: string;
    location: string;
    preferredCategory: string;
    archetype: Archetype;
    recencyDays: number;
    discountUsageRate: number;
  }> = [];

  for (let i = 1; i <= 220; i++) {
    const mod = i % 10;
    const archetype: Archetype =
      mod <= 1 ? 'premium' : mod <= 4 ? 'frequent' : mod <= 7 ? 'budget' : 'inactive';

    const fn = firstNames[(i * 7 + rng.int(0, 10)) % firstNames.length];
    const ln = lastNames[(i * 11 + rng.int(0, 10)) % lastNames.length];
    const prefCat =
      archetype === 'premium'
        ? rng.pick(['Watches & Accessories', 'Electronics', 'Home & Kitchen'])
        : archetype === 'frequent'
          ? rng.pick(['Footwear', 'Apparel', 'Fitness & Gear'])
          : catNames[i % catNames.length];

    const recencyDays =
      archetype === 'premium'
        ? rng.int(3, 24)
        : archetype === 'frequent'
          ? rng.int(2, 18)
          : archetype === 'budget'
            ? rng.int(10, 48)
            : rng.int(58, 125);

    const discountUsageRate =
      archetype === 'premium'
        ? Number((0.05 + rng.next() * 0.15).toFixed(2))
        : archetype === 'frequent'
          ? Number((0.18 + rng.next() * 0.25).toFixed(2))
          : archetype === 'budget'
            ? Number((0.55 + rng.next() * 0.35).toFixed(2))
            : Number((0.25 + rng.next() * 0.35).toFixed(2));

    customerRows.push({
      externalId: `CUST-${String(i).padStart(4, '0')}`,
      name: `${fn} ${ln}`,
      email: `${fn.toLowerCase()}.${ln.toLowerCase()}.${i}@retaildemo.local`,
      location: cities[i % cities.length],
      preferredCategory: prefCat,
      archetype,
      recencyDays,
      discountUsageRate,
    });
  }

  const insertedCustomers = await db
    .insert(customers)
    .values(
      customerRows.map((c) => ({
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

  // Build 1,250 chronological transactions over the past 90 days with strong co-purchase baskets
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

  const phone = productBySku.get('ELC-101')!.row;
  const earbuds = productBySku.get('ELC-102')!.row;
  const keyboard = productBySku.get('ELC-104')!.row;
  const mouse = productBySku.get('ELC-105')!.row;
  const shoes = productBySku.get('FTW-201')!.row;
  const socks = productBySku.get('FTW-202')!.row;
  const kettle = productBySku.get('HMK-502')!.row;
  const scale = productBySku.get('HMK-501')!.row;
  const mug = productBySku.get('HMK-503')!.row;
  const watch = productBySku.get('WTC-301')!.row;
  const strap = productBySku.get('WTC-303')!.row;

  const totalTxTarget = 1250;
  for (let t = 0; t < totalTxTarget; t++) {
    // Pick customer weighted by archetype frequency
    let custIdx = rng.int(0, insertedCustomers.length - 1);
    const meta = customerRows[custIdx];
    if (meta.archetype === 'inactive' && rng.next() < 0.72) {
      custIdx = rng.int(0, insertedCustomers.length - 1);
    }
    const cust = insertedCustomers[custIdx];
    const custMeta = customerRows[custIdx];

    const daysAgo =
      custMeta.archetype === 'inactive'
        ? rng.int(55, 89)
        : Math.max(0, Math.min(89, custMeta.recencyDays + rng.int(0, 55)));
    const txDate = new Date(now.getTime() - daysAgo * 86400000 - rng.int(0, 43200) * 1000);

    const isWeekend = txDate.getUTCDay() === 0 || txDate.getUTCDay() === 6;
    const useDiscount = rng.next() < custMeta.discountUsageRate;
    const discPct = useDiscount ? rng.pick([10, 15, 20]) : 0;

    // Pick primary product aligned with preferred category or affinity bundle
    const chosenItems: Array<{ prod: typeof insertedProducts[number]; qty: number }> = [];
    const bundleRoll = rng.next();

    if (bundleRoll < 0.14) {
      chosenItems.push({ prod: phone, qty: 1 }, { prod: earbuds, qty: 1 });
    } else if (bundleRoll < 0.27) {
      chosenItems.push({ prod: shoes, qty: 1 }, { prod: socks, qty: rng.int(1, 2) });
    } else if (bundleRoll < 0.39) {
      chosenItems.push({ prod: keyboard, qty: 1 }, { prod: mouse, qty: 1 });
    } else if (bundleRoll < 0.49) {
      chosenItems.push({ prod: kettle, qty: 1 }, { prod: scale, qty: 1 }, { prod: mug, qty: 1 });
    } else if (bundleRoll < 0.56) {
      chosenItems.push({ prod: watch, qty: 1 }, { prod: strap, qty: 1 });
    } else {
      const pool = productsByCat.get(custMeta.preferredCategory) ?? insertedProducts;
      const p1 = rng.pick(pool);
      const qty1 =
        custMeta.archetype === 'premium' && p1.sellingPrice < 100
          ? rng.int(1, 3)
          : isWeekend && rng.next() < 0.35
            ? 2
            : 1;
      chosenItems.push({ prod: p1, qty: qty1 });

      if (rng.next() < 0.35) {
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

  // Insert transactions in chunks
  const insertedTxIds: number[] = [];
  const chunkSize = 250;
  for (let i = 0; i < txValues.length; i += chunkSize) {
    const chunk = txValues.slice(i, i + chunkSize);
    const res = await db.insert(transactions).values(chunk).returning({ id: transactions.id });
    for (const r of res) insertedTxIds.push(r.id);
  }

  // Insert transaction items in chunks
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

  // Update customer aggregates from real transaction rows
  for (let i = 0; i < insertedCustomers.length; i++) {
    const c = insertedCustomers[i];
    const meta = customerRows[i];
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

  // Update product historicalSales from real transaction items
  for (const p of insertedProducts) {
    const sales = prodSalesCount.get(p.id) ?? 0;
    await db
      .update(products)
      .set({ historicalSales: sales })
      .where(eq(products.id, p.id));
  }

  // Historical promotions (16 records)
  const promoSpecs = [
    { name: 'Audio Spring Refresh', sku: 'ELC-102', seg: 'Budget Shoppers', disc: 15, uplift: 32, rev: 14820, prof: 5410, start: '2026-09-01', end: '2026-09-14' },
    { name: 'Heritage Timepiece Showcase', sku: 'WTC-301', seg: 'Premium Customers', disc: 10, uplift: 24, rev: 18400, prof: 8120, start: '2026-09-10', end: '2026-09-24' },
    { name: 'Workstation Peripheral Bundle', sku: 'ELC-104', seg: 'Frequent Buyers', disc: 15, uplift: 28, rev: 9640, prof: 3890, start: '2026-09-18', end: '2026-10-02' },
    { name: 'Autumn Runner Kickoff', sku: 'FTW-204', seg: 'Frequent Buyers', disc: 10, uplift: 21, rev: 11250, prof: 4680, start: '2026-10-01', end: '2026-10-15' },
    { name: 'Morning Brew Essentials', sku: 'HMK-502', seg: 'Premium Customers', disc: 10, uplift: 19, rev: 8150, prof: 3420, start: '2026-10-05', end: '2026-10-19' },
    { name: 'Winback Fleece Offer', sku: 'APR-405', seg: 'Inactive Customers', disc: 20, uplift: 38, rev: 7420, prof: 2610, start: '2026-10-12', end: '2026-10-26' },
    { name: 'Recovery & Mobility Week', sku: 'FIT-603', seg: 'Budget Shoppers', disc: 15, uplift: 29, rev: 5180, prof: 2340, start: '2026-10-20', end: '2026-11-03' },
    { name: 'Minimalist Leather Re-Engage', sku: 'WTC-303', seg: 'Inactive Customers', disc: 20, uplift: 35, rev: 4120, prof: 1890, start: '2026-11-01', end: '2026-11-15' },
    { name: 'Merino Warmth Event', sku: 'APR-402', seg: 'Premium Customers', disc: 10, uplift: 18, rev: 10680, prof: 4590, start: '2026-11-08', end: '2026-11-22' },
    { name: 'Trail Boot Clearance', sku: 'FTW-203', seg: 'Budget Shoppers', disc: 20, uplift: 41, rev: 13200, prof: 4410, start: '2026-11-15', end: '2026-11-29' },
    { name: 'Smart Desk Illumination', sku: 'ELC-110', seg: 'Frequent Buyers', disc: 15, uplift: 27, rev: 6890, prof: 2920, start: '2026-11-20', end: '2026-12-04' },
    { name: 'Commuter Pack Flash', sku: 'FIT-605', seg: 'Frequent Buyers', disc: 15, uplift: 25, rev: 8420, prof: 3480, start: '2026-11-25', end: '2026-12-09' },
  ];

  await db.insert(promotions).values(
    promoSpecs.map((pr, idx) => ({
      externalId: `PRM-${String(idx + 1).padStart(4, '0')}`,
      name: pr.name,
      productId: productBySku.get(pr.sku)?.row.id ?? null,
      targetSegment: pr.seg,
      discountPct: pr.disc,
      startDate: pr.start,
      endDate: pr.end,
      historicalUpliftPct: pr.uplift,
      revenueGenerated: pr.rev,
      profitGenerated: pr.prof,
      status: 'Completed',
      isSynthetic: true,
    })),
  );

  return {
    seeded: true,
    counts: {
      categories: insertedCats.length,
      products: insertedProducts.length,
      customers: insertedCustomers.length,
      transactions: insertedTxIds.length,
      transactionItems: itemRecords.length,
      promotions: promoSpecs.length,
    },
  };
}
