export interface SampleCustomerSpec {
  externalId: string;
  name: string;
  email: string;
  location: string;
  preferredCategory: string;
  archetype: 'premium' | 'frequent' | 'budget' | 'inactive';
  totalPurchasesEstimate: number;
  totalSpendingEstimate: number;
  recencyDays: number;
  discountUsageRate: number;
}

export interface SampleProductSpec {
  sku: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  stock: number;
  reorder: number;
  excess: number;
}

export interface SamplePromotionSpec {
  externalId: string;
  name: string;
  productSku: string;
  targetSegment: string;
  discountPct: number;
  startDate: string;
  endDate: string;
  historicalUpliftPct: number;
  revenueGenerated: number;
  profitGenerated: number;
}

export interface SampleTransactionCsvRow {
  externalId: string;
  customerExternalId: string;
  productSku: string;
  quantity: number;
  unitPrice: number;
  discountPct: number;
  transactionDate: string;
  channel: string;
}

class DeterministicRng {
  private seed: number;
  constructor(seed = 20260415) {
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

export const SAMPLE_CATEGORY_DEFS = [
  { name: 'Electronics', prefix: 'ELC', description: 'Consumer audio, mobile accessories, and smart desk devices' },
  { name: 'Footwear', prefix: 'FTW', description: 'Athletic running shoes, trail trainers, and everyday sneakers' },
  { name: 'Watches & Accessories', prefix: 'WTC', description: 'Chronographs, minimalist watches, leather straps, and wallets' },
  { name: 'Apparel', prefix: 'APR', description: 'Performance outerwear, knitwear, and everyday essentials' },
  { name: 'Home & Kitchen', prefix: 'HMK', description: 'Espresso tools, smart lighting, and minimalist homeware' },
  { name: 'Fitness & Gear', prefix: 'FIT', description: 'Hydration flasks, recovery rollers, and training packs' },
];

const BASE_PRODUCTS: Array<{
  sku: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  stock: number;
  reorder: number;
  excess: number;
}> = [
  { sku: 'ELC-001', name: 'NovaPhone 15 Pro', category: 'Electronics', price: 899, cost: 640, stock: 95, reorder: 20, excess: 160 },
  { sku: 'ELC-002', name: 'PulsePods ANC Earbuds', category: 'Electronics', price: 149, cost: 74, stock: 260, reorder: 30, excess: 180 },
  { sku: 'ELC-003', name: 'ProNoise Over-Ear Headphones', category: 'Electronics', price: 249, cost: 138, stock: 16, reorder: 25, excess: 150 },
  { sku: 'ELC-004', name: 'Tactile Mechanical Keyboard', category: 'Electronics', price: 129, cost: 62, stock: 210, reorder: 25, excess: 170 },
  { sku: 'ELC-005', name: 'Precision Wireless Mouse', category: 'Electronics', price: 69, cost: 29, stock: 245, reorder: 30, excess: 180 },
  { sku: 'FTW-001', name: 'AeroStride Running Shoes', category: 'Footwear', price: 135, cost: 68, stock: 15, reorder: 25, excess: 150 },
  { sku: 'FTW-002', name: 'Merino Cushioned Running Socks', category: 'Footwear', price: 24, cost: 8, stock: 310, reorder: 40, excess: 200 },
  { sku: 'FTW-003', name: 'TrailGrip All-Terrain Boots', category: 'Footwear', price: 175, cost: 92, stock: 240, reorder: 20, excess: 160 },
  { sku: 'FTW-004', name: 'Urban Court Low Sneakers', category: 'Footwear', price: 110, cost: 52, stock: 140, reorder: 25, excess: 180 },
  { sku: 'WTC-001', name: 'Chronograph Heritage Watch', category: 'Watches & Accessories', price: 265, cost: 118, stock: 300, reorder: 20, excess: 160 },
  { sku: 'WTC-002', name: 'Minimalist Titanium Watch', category: 'Watches & Accessories', price: 195, cost: 88, stock: 255, reorder: 20, excess: 150 },
  { sku: 'WTC-003', name: 'Italian Leather Watch Strap', category: 'Watches & Accessories', price: 45, cost: 16, stock: 280, reorder: 30, excess: 180 },
  { sku: 'APR-001', name: 'StormShield Packable Jacket', category: 'Apparel', price: 145, cost: 72, stock: 230, reorder: 25, excess: 160 },
  { sku: 'APR-002', name: 'Merino Crewneck Sweater', category: 'Apparel', price: 115, cost: 54, stock: 195, reorder: 25, excess: 160 },
  { sku: 'HMK-001', name: 'Barista Precision Espresso Scale', category: 'Home & Kitchen', price: 68, cost: 31, stock: 225, reorder: 20, excess: 160 },
  { sku: 'HMK-002', name: 'Pour-Over Gooseneck Kettle', category: 'Home & Kitchen', price: 94, cost: 46, stock: 112, reorder: 20, excess: 150 },
  { sku: 'HMK-003', name: 'Ceramic Matte Coffee Mug Set', category: 'Home & Kitchen', price: 44, cost: 18, stock: 270, reorder: 30, excess: 180 },
  { sku: 'FIT-001', name: 'Insulated Trail Flask 32oz', category: 'Fitness & Gear', price: 38, cost: 14, stock: 195, reorder: 30, excess: 180 },
  { sku: 'FIT-002', name: 'GripPro Eco Yoga Mat', category: 'Fitness & Gear', price: 78, cost: 35, stock: 230, reorder: 25, excess: 165 },
];

const ADJECTIVES: Record<string, string[]> = {
  Electronics: ['Studio', 'Ultra', 'ProMax', 'Smart', 'Quantum', 'Apex', 'Nano'],
  Footwear: ['Velocity', 'Summit', 'Cloud', 'Stride', 'Terra', 'Pulse', 'Kinetic'],
  'Watches & Accessories': ['Heritage', 'Sovereign', 'Nordic', 'Classic', 'Horizon', 'Vanguard', 'Atelier'],
  Apparel: ['Alpine', 'Core', 'Essential', 'Metro', 'Breeze', 'Thermal', 'Tailored'],
  'Home & Kitchen': ['Artisan', 'Barista', 'Hearth', 'Modern', 'Pure', 'Chef', 'Lumina'],
  'Fitness & Gear': ['Enduro', 'Flex', 'Aero', 'Summit', 'Prime', 'Recovery', 'Active'],
};

const NOUNS: Record<string, string[]> = {
  Electronics: ['USB-C Hub', 'Desktop Mic', 'GaN Charger', 'Monitor Light', 'Power Bank', 'Bluetooth Speaker', 'Charging Pad'],
  Footwear: ['Road Trainer', 'Trail Shoe', 'Recovery Slide', 'Knit Sneaker', 'Arch Insole', 'Court Shoe', 'Weather Boot'],
  'Watches & Accessories': ['Field Watch', 'Card Wallet', 'Sunglasses', 'Watch Roll', 'Steel Bracelet', 'Weekender Bag', 'Key Organizer'],
  Apparel: ['Zip Hoodie', 'Chino Pant', 'Crew Tee', 'Fleece Pullover', 'Training Short', 'Linen Shirt', 'Knit Beanie'],
  'Home & Kitchen': ['Coffee Grinder', 'Cutting Board', 'Table Lamp', 'Santoku Knife', 'Glass Carafe', 'Bath Towel Set', 'Air Filter'],
  'Fitness & Gear': ['Foam Roller', 'Resistance Kit', 'Jump Rope', 'Daypack 24L', 'Gym Duffel', 'Protein Shaker', 'Massage Gun'],
};

export function generateSampleCatalog() {
  const rng = new DeterministicRng(20260415);

  // 1. Generate 210 products (35 per category across 6 categories)
  const products: SampleProductSpec[] = [];
  for (const cat of SAMPLE_CATEGORY_DEFS) {
    const existingForCat = BASE_PRODUCTS.filter((p) => p.category === cat.name);
    for (const bp of existingForCat) {
      products.push(bp);
    }

    const adjList = ADJECTIVES[cat.name];
    const nounList = NOUNS[cat.name];
    let seq = existingForCat.length + 1;
    while (seq <= 35) {
      const sku = `${cat.prefix}-${String(seq).padStart(3, '0')}`;
      const adj = adjList[(seq - 1) % adjList.length];
      const noun = nounList[Math.floor((seq - 1) / adjList.length) % nounList.length];
      const edition = seq > 14 ? ` V${Math.ceil(seq / 14)}` : '';
      const price = Number((28 + rng.int(0, 220)).toFixed(2));
      const marginTarget = 0.28 + rng.next() * 0.34;
      const cost = Number((price * (1 - marginTarget)).toFixed(2));

      // Deliberate mix of low, out, healthy, and excess stock profiles
      const roll = seq % 10;
      const stock =
        roll === 0
          ? 0
          : roll <= 2
            ? rng.int(8, 22)
            : roll <= 5
              ? rng.int(65, 145)
              : rng.int(185, 340);

      products.push({
        sku,
        name: `${adj} ${noun}${edition}`,
        category: cat.name,
        price,
        cost,
        stock,
        reorder: 25,
        excess: 170,
      });
      seq++;
    }
  }

  // 2. Generate 220 customers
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
  const catNames = SAMPLE_CATEGORY_DEFS.map((c) => c.name);

  const customers: SampleCustomerSpec[] = [];
  for (let i = 1; i <= 220; i++) {
    const mod = i % 10;
    const archetype: SampleCustomerSpec['archetype'] =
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

    const totalPurchasesEstimate =
      archetype === 'premium' ? rng.int(8, 18) : archetype === 'frequent' ? rng.int(10, 22) : archetype === 'budget' ? rng.int(4, 11) : rng.int(1, 4);
    const totalSpendingEstimate = Number((totalPurchasesEstimate * rng.int(45, 210)).toFixed(2));

    customers.push({
      externalId: `CUST-${String(i).padStart(4, '0')}`,
      name: `${fn} ${ln}`,
      email: `${fn.toLowerCase()}.${ln.toLowerCase()}.${i}@retaildemo.local`,
      location: cities[i % cities.length],
      preferredCategory: prefCat,
      archetype,
      totalPurchasesEstimate,
      totalSpendingEstimate,
      recencyDays,
      discountUsageRate,
    });
  }

  // 3. Generate 210 historical promotions
  const segments = ['Budget Shoppers', 'Frequent Buyers', 'Premium Customers', 'Inactive Customers'];
  const promoThemes = ['Seasonal Refresh', 'Member Exclusive', 'Bundle Uplift', 'Clearance Boost', 'Weekend Flash', 'Category Spotlight'];
  const promotions: SamplePromotionSpec[] = [];
  for (let i = 1; i <= 210; i++) {
    const prod = products[(i - 1) % products.length];
    const seg = segments[i % segments.length];
    const disc = [5, 10, 15, 20, 25][i % 5];
    const uplift = Number((12 + (disc * 1.1) + rng.int(0, 12)).toFixed(1));
    const unitsMoved = rng.int(22, 95);
    const revenue = Number((unitsMoved * prod.price * (1 - disc / 100)).toFixed(2));
    const profit = Number((unitsMoved * (prod.price * (1 - disc / 100) - prod.cost)).toFixed(2));

    const startMonth = 6 + ((i - 1) % 6);
    const startDay = 1 + ((i * 3) % 14);
    const startDate = `2026-${String(startMonth).padStart(2, '0')}-${String(startDay).padStart(2, '0')}`;
    const endDate = `2026-${String(startMonth).padStart(2, '0')}-${String(startDay + 12).padStart(2, '0')}`;

    promotions.push({
      externalId: `PRM-${String(i).padStart(4, '0')}`,
      name: `${prod.name} ${promoThemes[i % promoThemes.length]}`,
      productSku: prod.sku,
      targetSegment: seg,
      discountPct: disc,
      startDate,
      endDate,
      historicalUpliftPct: uplift,
      revenueGenerated: Math.max(250, revenue),
      profitGenerated: Math.max(80, profit),
    });
  }

  // 4. Generate 1,400 consistent CSV transaction rows (used for CSV export)
  const csvTransactions: SampleTransactionCsvRow[] = [];
  const now = new Date('2026-12-14T12:00:00Z');
  for (let t = 1; t <= 1400; t++) {
    const cust = customers[(t * 13) % customers.length];
    const prod = products[(t * 17) % products.length];
    const daysAgo = rng.int(0, 89);
    const dt = new Date(now.getTime() - daysAgo * 86400000);
    const useDisc = rng.next() < cust.discountUsageRate;
    const discPct = useDisc ? rng.pick([10, 15, 20]) : 0;

    csvTransactions.push({
      externalId: `TXN-${String(t).padStart(5, '0')}`,
      customerExternalId: cust.externalId,
      productSku: prod.sku,
      quantity: rng.int(1, 3),
      unitPrice: prod.price,
      discountPct: discPct,
      transactionDate: dt.toISOString().slice(0, 10),
      channel: rng.pick(['Online', 'Mobile App', 'In-Store']),
    });
  }

  return { products, customers, promotions, csvTransactions };
}

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildSampleCsvString(type: 'customers' | 'products' | 'inventory' | 'transactions' | 'promotions'): string {
  const { products, customers, promotions, csvTransactions } = generateSampleCatalog();

  if (type === 'customers') {
    const header = 'external_id,name,email,location,preferred_category,total_purchases,total_spending,recency_days,discount_usage_rate';
    const lines = customers.map((c) =>
      [
        c.externalId,
        c.name,
        c.email,
        c.location,
        c.preferredCategory,
        c.totalPurchasesEstimate,
        c.totalSpendingEstimate,
        c.recencyDays,
        c.discountUsageRate,
      ]
        .map(csvEscape)
        .join(','),
    );
    return [header, ...lines].join('\n');
  }

  if (type === 'products') {
    const header = 'sku,name,category_name,selling_price,cost_price,available_stock,reorder_level,excess_threshold';
    const lines = products.map((p) =>
      [p.sku, p.name, p.category, p.price, p.cost, p.stock, p.reorder, p.excess].map(csvEscape).join(','),
    );
    return [header, ...lines].join('\n');
  }

  if (type === 'inventory') {
    const header = 'sku,available_stock,reorder_level,excess_threshold';
    const lines = products.map((p) => [p.sku, p.stock, p.reorder, p.excess].map(csvEscape).join(','));
    return [header, ...lines].join('\n');
  }

  if (type === 'transactions') {
    const header = 'external_id,customer_external_id,product_sku,quantity,unit_price,discount_pct,transaction_date,channel';
    const lines = csvTransactions.map((t) =>
      [
        t.externalId,
        t.customerExternalId,
        t.productSku,
        t.quantity,
        t.unitPrice,
        t.discountPct,
        t.transactionDate,
        t.channel,
      ]
        .map(csvEscape)
        .join(','),
    );
    return [header, ...lines].join('\n');
  }

  const header = 'external_id,name,product_sku,target_segment,discount_pct,start_date,end_date,historical_uplift_pct,revenue_generated,profit_generated';
  const lines = promotions.map((pr) =>
    [
      pr.externalId,
      pr.name,
      pr.productSku,
      pr.targetSegment,
      pr.discountPct,
      pr.startDate,
      pr.endDate,
      pr.historicalUpliftPct,
      pr.revenueGenerated,
      pr.profitGenerated,
    ]
      .map(csvEscape)
      .join(','),
  );
  return [header, ...lines].join('\n');
}
