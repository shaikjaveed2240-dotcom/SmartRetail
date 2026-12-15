import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  name: text('name'),
  role: text('role').notNull().default('Retail Planner'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const customerSegments = pgTable('customer_segments', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  clusterIndex: integer('cluster_index').notNull().default(0),
  description: text('description').notNull(),
  customerCount: integer('customer_count').notNull().default(0),
  avgSpend: doublePrecision('avg_spend').notNull().default(0),
  avgFrequency: doublePrecision('avg_frequency').notNull().default(0),
  avgRecency: doublePrecision('avg_recency').notNull().default(0),
  avgOrderValue: doublePrecision('avg_order_value').notNull().default(0),
  avgDiscountUsage: doublePrecision('avg_discount_usage').notNull().default(0),
  silhouetteScore: doublePrecision('silhouette_score'),
  characteristics: text('characteristics').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const customers = pgTable(
  'customers',
  {
    id: serial('id').primaryKey(),
    externalId: text('external_id').notNull().unique(),
    name: text('name').notNull(),
    email: text('email'),
    location: text('location').notNull(),
    totalPurchases: integer('total_purchases').notNull().default(0),
    totalSpending: doublePrecision('total_spending').notNull().default(0),
    avgOrderValue: doublePrecision('avg_order_value').notNull().default(0),
    purchaseFrequency: doublePrecision('purchase_frequency').notNull().default(0),
    recencyDays: integer('recency_days').notNull().default(30),
    discountUsageRate: doublePrecision('discount_usage_rate').notNull().default(0),
    preferredCategory: text('preferred_category').notNull(),
    segmentId: integer('segment_id').references(() => customerSegments.id, { onDelete: 'set null' }),
    segmentName: text('segment_name').notNull().default('Unassigned'),
    isSynthetic: boolean('is_synthetic').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_customers_segment').on(table.segmentId),
    index('idx_customers_category').on(table.preferredCategory),
  ],
);

export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    sku: text('sku').notNull().unique(),
    name: text('name').notNull(),
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
    categoryName: text('category_name').notNull(),
    sellingPrice: doublePrecision('selling_price').notNull(),
    costPrice: doublePrecision('cost_price').notNull(),
    profitMarginPct: doublePrecision('profit_margin_pct').notNull(),
    historicalSales: integer('historical_sales').notNull().default(0),
    predictedDemand: doublePrecision('predicted_demand').notNull().default(0),
    status: text('status').notNull().default('Active'),
    isSynthetic: boolean('is_synthetic').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_products_category').on(table.categoryName)],
);

export const inventory = pgTable(
  'inventory',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .notNull()
      .unique()
      .references(() => products.id, { onDelete: 'cascade' }),
    availableStock: integer('available_stock').notNull().default(0),
    reorderLevel: integer('reorder_level').notNull().default(25),
    excessThreshold: integer('excess_threshold').notNull().default(180),
    stockStatus: text('stock_status').notNull().default('Healthy Stock'),
    inventoryValue: doublePrecision('inventory_value').notNull().default(0),
    lastRestockedAt: timestamp('last_restocked_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_inventory_status').on(table.stockStatus)],
);

export const transactions = pgTable(
  'transactions',
  {
    id: serial('id').primaryKey(),
    externalId: text('external_id').notNull().unique(),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    transactionDate: timestamp('transaction_date').notNull(),
    totalAmount: doublePrecision('total_amount').notNull(),
    discountApplied: doublePrecision('discount_applied').notNull().default(0),
    promoCode: text('promo_code'),
    channel: text('channel').notNull().default('Online'),
    isSynthetic: boolean('is_synthetic').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_transactions_customer').on(table.customerId),
    index('idx_transactions_date').on(table.transactionDate),
  ],
);

export const transactionItems = pgTable(
  'transaction_items',
  {
    id: serial('id').primaryKey(),
    transactionId: integer('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    quantity: integer('quantity').notNull(),
    unitPrice: doublePrecision('unit_price').notNull(),
    discountPct: doublePrecision('discount_pct').notNull().default(0),
    lineTotal: doublePrecision('line_total').notNull(),
  },
  (table) => [
    index('idx_tx_items_tx').on(table.transactionId),
    index('idx_tx_items_product').on(table.productId),
  ],
);

export const promotions = pgTable('promotions', {
  id: serial('id').primaryKey(),
  externalId: text('external_id').notNull().unique(),
  name: text('name').notNull(),
  productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
  targetSegment: text('target_segment').notNull(),
  discountPct: doublePrecision('discount_pct').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  historicalUpliftPct: doublePrecision('historical_uplift_pct').notNull().default(0),
  revenueGenerated: doublePrecision('revenue_generated').notNull().default(0),
  profitGenerated: doublePrecision('profit_generated').notNull().default(0),
  status: text('status').notNull().default('Completed'),
  isSynthetic: boolean('is_synthetic').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const demandForecasts = pgTable(
  'demand_forecasts',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    horizonDays: integer('horizon_days').notNull(),
    forecastUnits: doublePrecision('forecast_units').notNull(),
    mae: doublePrecision('mae'),
    rmse: doublePrecision('rmse'),
    r2Score: doublePrecision('r2_score'),
    isBaseline: boolean('is_baseline').notNull().default(false),
    warningMessage: text('warning_message'),
    seriesJson: text('series_json').notNull(),
    modelVersion: text('model_version').notNull().default('RandomForestRegressor'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_forecasts_product').on(table.productId)],
);

export const campaignRecommendations = pgTable(
  'campaign_recommendations',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    targetSegment: text('target_segment').notNull(),
    recommendedDiscountPct: doublePrecision('recommended_discount_pct').notNull(),
    promotionScore: doublePrecision('promotion_score').notNull(),
    customerPrefScore: doublePrecision('customer_pref_score').notNull(),
    demandOppScore: doublePrecision('demand_opp_score').notNull(),
    inventorySuitScore: doublePrecision('inventory_suit_score').notNull(),
    profitabilityScore: doublePrecision('profitability_score').notNull(),
    availableInventory: integer('available_inventory').notNull(),
    predictedDemand: doublePrecision('predicted_demand').notNull(),
    discountedPrice: doublePrecision('discounted_price').notNull(),
    profitPerUnit: doublePrecision('profit_per_unit').notNull(),
    estimatedPromoDemand: doublePrecision('estimated_promo_demand').notNull(),
    expectedRevenue: doublePrecision('expected_revenue').notNull(),
    expectedProfit: doublePrecision('expected_profit').notNull(),
    requiredInventory: integer('required_inventory').notNull(),
    discountOptionsJson: text('discount_options_json').notNull(),
    riskIndicatorsJson: text('risk_indicators_json').notNull(),
    reasonsJson: text('reasons_json').notNull(),
    feasible: boolean('feasible').notNull().default(true),
    constraintMessage: text('constraint_message'),
    status: text('status').notNull().default('Pending'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_recommendations_status').on(table.status)],
);

export const campaigns = pgTable(
  'campaigns',
  {
    id: serial('id').primaryKey(),
    externalId: text('external_id').notNull().unique(),
    name: text('name').notNull(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    recommendationId: integer('recommendation_id').references(() => campaignRecommendations.id, {
      onDelete: 'set null',
    }),
    targetSegment: text('target_segment').notNull(),
    discountPct: doublePrecision('discount_pct').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    expectedRevenue: doublePrecision('expected_revenue').notNull().default(0),
    expectedProfit: doublePrecision('expected_profit').notNull().default(0),
    actualRevenue: doublePrecision('actual_revenue').notNull().default(0),
    actualProfit: doublePrecision('actual_profit').notNull().default(0),
    status: text('status').notNull().default('Draft'),
    approvedBy: text('approved_by'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_campaigns_status').on(table.status)],
);

export const productAssociations = pgTable('product_associations', {
  id: serial('id').primaryKey(),
  antecedentProductId: integer('antecedent_product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  consequentProductId: integer('consequent_product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  antecedentName: text('antecedent_name').notNull(),
  consequentName: text('consequent_name').notNull(),
  support: doublePrecision('support').notNull(),
  confidence: doublePrecision('confidence').notNull(),
  lift: doublePrecision('lift').notNull(),
  targetSegment: text('target_segment').notNull(),
  supportingCount: integer('supporting_count').notNull().default(0),
  explanation: text('explanation').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const appSettings = pgTable('app_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const customersRelations = relations(customers, ({ one, many }) => ({
  segment: one(customerSegments, {
    fields: [customers.segmentId],
    references: [customerSegments.id],
  }),
  transactions: many(transactions),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(categories, {
    fields: [products.categoryId],
    references: [categories.id],
  }),
  inventory: one(inventory, {
    fields: [products.id],
    references: [inventory.productId],
  }),
  forecasts: many(demandForecasts),
  recommendations: many(campaignRecommendations),
  campaigns: many(campaigns),
}));

export const transactionsRelations = relations(transactions, ({ one, many }) => ({
  customer: one(customers, {
    fields: [transactions.customerId],
    references: [customers.id],
  }),
  items: many(transactionItems),
}));

export const transactionItemsRelations = relations(transactionItems, ({ one }) => ({
  transaction: one(transactions, {
    fields: [transactionItems.transactionId],
    references: [transactions.id],
  }),
  product: one(products, {
    fields: [transactionItems.productId],
    references: [products.id],
  }),
}));
