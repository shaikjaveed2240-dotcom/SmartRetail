import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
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
  users,
} from './src/db/schema.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  classifyStockStatus,
  generatePromotionRecommendations,
  getActiveDatasetMeta,
  getSettingsMap,
  initializeDemoWorkspaceIfEmpty,
  revalidateAndUpdateRecommendationDiscount,
  runAllProductForecasts,
  runCustomerSegmentationML,
  runDemandForecastForProduct,
  runProductAffinityML,
  switchBuiltinDataset,
  updateSettingsMap,
} from './src/services/retailService.ts';
import { type BuiltinDatasetId } from './src/services/realDatasetPresets.ts';
import {
  finalizeKaggleImportAndRunML,
  importKaggleBatch,
  resetWorkspaceForKaggleImport,
  type KaggleNormalizedRow,
} from './src/services/kaggleImportService.ts';

dotenv.config();

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '12mb' }));

// Health endpoint (public)
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'SmartRetail AI API' });
});

// Sync authenticated Firebase user and ensure initial synthetic workspace exists
app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? 'planner@smartretail.ai';
    const name = req.user!.name ?? email.split('@')[0];

    const upserted = await db
      .insert(users)
      .values({ uid, email, name, role: 'Retail Merchandising Lead' })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, name },
      })
      .returning();

    await initializeDemoWorkspaceIfEmpty();

    res.json({ user: upserted[0] });
  } catch (error) {
    console.error('Auth user sync failed:', error);
    res.status(500).json({ error: 'Failed to authenticate and load profile.' });
  }
});

// Dashboard Summary, Sales, Inventory
app.get('/api/dashboard/summary', requireAuth, async (_req, res) => {
  try {
    await initializeDemoWorkspaceIfEmpty();

    const [prodStats] = await db
      .select({
        totalProducts: sql<number>`count(*)::int`,
        avgMargin: sql<number>`coalesce(avg(${products.profitMarginPct}), 0)::float`,
      })
      .from(products);

    const [custStats] = await db
      .select({ totalCustomers: sql<number>`count(*)::int` })
      .from(customers);

    const [invStats] = await db
      .select({
        totalUnits: sql<number>`coalesce(sum(${inventory.availableStock}), 0)::int`,
        totalValue: sql<number>`coalesce(sum(${inventory.inventoryValue}), 0)::float`,
        lowStockCount: sql<number>`count(*) filter (where ${inventory.stockStatus} in ('Low Stock', 'Out of Stock'))::int`,
        excessStockCount: sql<number>`count(*) filter (where ${inventory.stockStatus} = 'Excess Stock')::int`,
      })
      .from(inventory);

    const [campStats] = await db
      .select({
        activeCampaigns: sql<number>`count(*) filter (where ${campaigns.status} in ('Active', 'Approved'))::int`,
      })
      .from(campaigns);

    const [recStats] = await db
      .select({
        recommendedPromotions: sql<number>`count(*) filter (where ${campaignRecommendations.feasible} = true and ${campaignRecommendations.status} = 'Pending')::int`,
      })
      .from(campaignRecommendations);

    const topSelling = await db
      .select({
        id: products.id,
        sku: products.sku,
        name: products.name,
        categoryName: products.categoryName,
        sellingPrice: products.sellingPrice,
        historicalSales: products.historicalSales,
        predictedDemand: products.predictedDemand,
        availableStock: inventory.availableStock,
        stockStatus: inventory.stockStatus,
      })
      .from(products)
      .leftJoin(inventory, eq(products.id, inventory.productId))
      .orderBy(desc(products.historicalSales))
      .limit(6);

    const excessProducts = await db
      .select({
        id: products.id,
        sku: products.sku,
        name: products.name,
        categoryName: products.categoryName,
        availableStock: inventory.availableStock,
        predictedDemand: products.predictedDemand,
        inventoryValue: inventory.inventoryValue,
      })
      .from(products)
      .innerJoin(inventory, eq(products.id, inventory.productId))
      .where(eq(inventory.stockStatus, 'Excess Stock'))
      .orderBy(desc(inventory.availableStock))
      .limit(6);

    const shortageRisks = await db
      .select({
        id: products.id,
        sku: products.sku,
        name: products.name,
        categoryName: products.categoryName,
        availableStock: inventory.availableStock,
        predictedDemand: products.predictedDemand,
        stockStatus: inventory.stockStatus,
      })
      .from(products)
      .innerJoin(inventory, eq(products.id, inventory.productId))
      .where(sql`${inventory.availableStock} < ${products.predictedDemand} or ${inventory.stockStatus} in ('Low Stock', 'Out of Stock')`)
      .orderBy(asc(inventory.availableStock))
      .limit(6);

    const recentCampaigns = await db
      .select({
        id: campaigns.id,
        externalId: campaigns.externalId,
        name: campaigns.name,
        productName: products.name,
        targetSegment: campaigns.targetSegment,
        discountPct: campaigns.discountPct,
        expectedRevenue: campaigns.expectedRevenue,
        status: campaigns.status,
      })
      .from(campaigns)
      .innerJoin(products, eq(campaigns.productId, products.id))
      .orderBy(desc(campaigns.createdAt))
      .limit(5);

    const latestRecommendations = await db
      .select({
        id: campaignRecommendations.id,
        productId: campaignRecommendations.productId,
        productName: products.name,
        categoryName: products.categoryName,
        targetSegment: campaignRecommendations.targetSegment,
        recommendedDiscountPct: campaignRecommendations.recommendedDiscountPct,
        promotionScore: campaignRecommendations.promotionScore,
        expectedProfit: campaignRecommendations.expectedProfit,
        feasible: campaignRecommendations.feasible,
        status: campaignRecommendations.status,
      })
      .from(campaignRecommendations)
      .innerJoin(products, eq(campaignRecommendations.productId, products.id))
      .where(eq(campaignRecommendations.feasible, true))
      .orderBy(desc(campaignRecommendations.promotionScore))
      .limit(5);

    res.json({
      kpis: {
        totalProducts: prodStats?.totalProducts ?? 0,
        totalCustomers: custStats?.totalCustomers ?? 0,
        totalInventoryUnits: invStats?.totalUnits ?? 0,
        totalInventoryValue: Number((invStats?.totalValue ?? 0).toFixed(2)),
        lowStockProducts: invStats?.lowStockCount ?? 0,
        excessStockProducts: invStats?.excessStockCount ?? 0,
        activeCampaigns: campStats?.activeCampaigns ?? 0,
        recommendedPromotions: recStats?.recommendedPromotions ?? 0,
        avgMarginPct: Number((prodStats?.avgMargin ?? 0).toFixed(1)),
      },
      topSelling,
      excessProducts,
      shortageRisks,
      recentCampaigns,
      latestRecommendations,
    });
  } catch (error) {
    console.error('Dashboard summary error:', error);
    res.status(500).json({ error: 'Unable to load dashboard summary.' });
  }
});

app.get('/api/dashboard/sales', requireAuth, async (_req, res) => {
  try {
    const salesTrends = await db
      .select({
        date: sql<string>`to_char(${transactions.transactionDate}, 'YYYY-MM-DD')`,
        revenue: sql<number>`coalesce(sum(${transactions.totalAmount}), 0)::float`,
        orders: sql<number>`count(*)::int`,
        discounts: sql<number>`coalesce(sum(${transactions.discountApplied}), 0)::float`,
      })
      .from(transactions)
      .groupBy(sql`to_char(${transactions.transactionDate}, 'YYYY-MM-DD')`)
      .orderBy(sql`to_char(${transactions.transactionDate}, 'YYYY-MM-DD')`);

    const categoryPerf = await db
      .select({
        category: products.categoryName,
        revenue: sql<number>`coalesce(sum(${transactionItems.lineTotal}), 0)::float`,
        units: sql<number>`coalesce(sum(${transactionItems.quantity}), 0)::int`,
      })
      .from(transactionItems)
      .innerJoin(products, eq(transactionItems.productId, products.id))
      .groupBy(products.categoryName)
      .orderBy(desc(sql`sum(${transactionItems.lineTotal})`));

    const segmentDist = await db
      .select({
        name: customerSegments.name,
        value: customerSegments.customerCount,
        avgSpend: customerSegments.avgSpend,
      })
      .from(customerSegments);

    const promoPerf = await db
      .select({
        name: promotions.name,
        startDate: promotions.startDate,
        revenue: promotions.revenueGenerated,
        profit: promotions.profitGenerated,
        uplift: promotions.historicalUpliftPct,
      })
      .from(promotions)
      .orderBy(asc(promotions.startDate));

    const sampleForecast = await db
      .select({
        productName: products.name,
        seriesJson: demandForecasts.seriesJson,
        mae: demandForecasts.mae,
        rmse: demandForecasts.rmse,
      })
      .from(demandForecasts)
      .innerJoin(products, eq(demandForecasts.productId, products.id))
      .orderBy(desc(demandForecasts.createdAt))
      .limit(1);

    let forecastSeries = [];
    if (sampleForecast[0]?.seriesJson) {
      try {
        forecastSeries = JSON.parse(sampleForecast[0].seriesJson).slice(-35);
      } catch {
        forecastSeries = [];
      }
    }

    res.json({
      salesTrends,
      categoryPerformance: categoryPerf,
      segmentDistribution: segmentDist,
      promotionPerformance: promoPerf,
      demandForecastPreview: {
        productName: sampleForecast[0]?.productName ?? 'Top Product',
        mae: sampleForecast[0]?.mae ?? null,
        rmse: sampleForecast[0]?.rmse ?? null,
        series: forecastSeries,
      },
    });
  } catch (error) {
    console.error('Dashboard sales error:', error);
    res.status(500).json({ error: 'Unable to load sales analytics.' });
  }
});

app.get('/api/dashboard/inventory', requireAuth, async (_req, res) => {
  try {
    const dist = await db
      .select({
        category: products.categoryName,
        totalStock: sql<number>`coalesce(sum(${inventory.availableStock}), 0)::int`,
        totalValue: sql<number>`coalesce(sum(${inventory.inventoryValue}), 0)::float`,
      })
      .from(products)
      .innerJoin(inventory, eq(products.id, inventory.productId))
      .groupBy(products.categoryName);

    const statusBreakdown = await db
      .select({
        status: inventory.stockStatus,
        count: sql<number>`count(*)::int`,
      })
      .from(inventory)
      .groupBy(inventory.stockStatus);

    res.json({ distributionByCategory: dist, statusBreakdown });
  } catch (error) {
    console.error('Dashboard inventory error:', error);
    res.status(500).json({ error: 'Unable to load inventory breakdown.' });
  }
});

// Customers CRUD & Segmentation
app.get('/api/customers', requireAuth, async (req, res) => {
  try {
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const segment = String(req.query.segment ?? '').trim();
    const category = String(req.query.category ?? '').trim();

    const rows = await db.select().from(customers).orderBy(desc(customers.totalSpending));
    const segments = await db.select().from(customerSegments).orderBy(desc(customerSegments.avgSpend));

    const filtered = rows.filter((c) => {
      if (segment && segment !== 'All' && c.segmentName !== segment) return false;
      if (category && category !== 'All' && c.preferredCategory !== category) return false;
      if (search) {
        const hay = `${c.externalId} ${c.name} ${c.location} ${c.preferredCategory} ${c.segmentName}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({ customers: filtered, segments });
  } catch (error) {
    console.error('Fetch customers error:', error);
    res.status(500).json({ error: 'Unable to fetch customers.' });
  }
});

app.post('/api/customers', requireAuth, async (req, res) => {
  try {
    const { name, email, location, preferredCategory, totalPurchases, totalSpending, recencyDays, discountUsageRate } =
      req.body;
    if (!name || !location || !preferredCategory) {
      res.status(400).json({ error: 'Name, location, and preferred category are required.' });
      return;
    }

    const purchases = Number(totalPurchases ?? 0);
    const spending = Number(totalSpending ?? 0);
    const aov = purchases > 0 ? Number((spending / purchases).toFixed(2)) : 0;
    const freq = Number(((purchases / 90) * 365).toFixed(2));
    const externalId = `CUST-${Date.now().toString().slice(-5)}`;

    const created = await db
      .insert(customers)
      .values({
        externalId,
        name: String(name),
        email: email ? String(email) : null,
        location: String(location),
        preferredCategory: String(preferredCategory),
        totalPurchases: purchases,
        totalSpending: spending,
        avgOrderValue: aov,
        purchaseFrequency: freq,
        recencyDays: Number(recencyDays ?? 15),
        discountUsageRate: Number(discountUsageRate ?? 0.2),
        segmentName: 'Unassigned',
        isSynthetic: false,
      })
      .returning();

    res.status(201).json({ customer: created[0] });
  } catch (error) {
    console.error('Create customer error:', error);
    res.status(500).json({ error: 'Unable to create customer.' });
  }
});

app.get('/api/customers/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid customer ID' });
      return;
    }

    const rows = await db.select().from(customers).where(eq(customers.id, id));
    const customer = rows[0];
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    const history = await db
      .select({
        id: transactions.id,
        externalId: transactions.externalId,
        transactionDate: transactions.transactionDate,
        totalAmount: transactions.totalAmount,
        discountApplied: transactions.discountApplied,
        channel: transactions.channel,
      })
      .from(transactions)
      .where(eq(transactions.customerId, id))
      .orderBy(desc(transactions.transactionDate));

    const purchasedItems = await db
      .select({
        productId: products.id,
        productName: products.name,
        categoryName: products.categoryName,
        quantity: transactionItems.quantity,
        lineTotal: transactionItems.lineTotal,
        transactionDate: transactions.transactionDate,
      })
      .from(transactionItems)
      .innerJoin(transactions, eq(transactionItems.transactionId, transactions.id))
      .innerJoin(products, eq(transactionItems.productId, products.id))
      .where(eq(transactions.customerId, id))
      .orderBy(desc(transactions.transactionDate));

    const suggestions = await db
      .select({
        id: products.id,
        name: products.name,
        categoryName: products.categoryName,
        sellingPrice: products.sellingPrice,
        availableStock: inventory.availableStock,
      })
      .from(products)
      .innerJoin(inventory, eq(products.id, inventory.productId))
      .where(eq(products.categoryName, customer.preferredCategory))
      .orderBy(desc(inventory.availableStock))
      .limit(5);

    res.json({ customer, history, purchasedItems, personalizedSuggestions: suggestions });
  } catch (error) {
    console.error('Customer details error:', error);
    res.status(500).json({ error: 'Unable to fetch customer details.' });
  }
});

app.put('/api/customers/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, email, location, preferredCategory, recencyDays, discountUsageRate } = req.body;
    const updated = await db
      .update(customers)
      .set({
        ...(name !== undefined ? { name: String(name) } : {}),
        ...(email !== undefined ? { email: String(email) } : {}),
        ...(location !== undefined ? { location: String(location) } : {}),
        ...(preferredCategory !== undefined ? { preferredCategory: String(preferredCategory) } : {}),
        ...(recencyDays !== undefined ? { recencyDays: Number(recencyDays) } : {}),
        ...(discountUsageRate !== undefined ? { discountUsageRate: Number(discountUsageRate) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(customers.id, id))
      .returning();

    if (!updated[0]) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    res.json({ customer: updated[0] });
  } catch (error) {
    console.error('Update customer error:', error);
    res.status(500).json({ error: 'Unable to update customer.' });
  }
});

app.delete('/api/customers/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(customers).where(eq(customers.id, id));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete customer error:', error);
    res.status(500).json({ error: 'Unable to delete customer.' });
  }
});

// Products CRUD
app.get('/api/products', requireAuth, async (req, res) => {
  try {
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const category = String(req.query.category ?? '').trim();
    const stockStatus = String(req.query.stockStatus ?? '').trim();

    const rows = await db
      .select({
        id: products.id,
        sku: products.sku,
        name: products.name,
        categoryName: products.categoryName,
        sellingPrice: products.sellingPrice,
        costPrice: products.costPrice,
        profitMarginPct: products.profitMarginPct,
        historicalSales: products.historicalSales,
        predictedDemand: products.predictedDemand,
        status: products.status,
        isSynthetic: products.isSynthetic,
        availableStock: inventory.availableStock,
        reorderLevel: inventory.reorderLevel,
        excessThreshold: inventory.excessThreshold,
        stockStatus: inventory.stockStatus,
        inventoryValue: inventory.inventoryValue,
      })
      .from(products)
      .leftJoin(inventory, eq(products.id, inventory.productId))
      .orderBy(asc(products.id));

    const filtered = rows.filter((p) => {
      if (category && category !== 'All' && p.categoryName !== category) return false;
      if (stockStatus && stockStatus !== 'All' && p.stockStatus !== stockStatus) return false;
      if (search) {
        const hay = `${p.sku} ${p.name} ${p.categoryName}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const cats = await db.select().from(categories).orderBy(asc(categories.name));
    res.json({ products: filtered, categories: cats });
  } catch (error) {
    console.error('Fetch products error:', error);
    res.status(500).json({ error: 'Unable to fetch products.' });
  }
});

app.get('/api/products/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db
      .select({
        id: products.id,
        sku: products.sku,
        name: products.name,
        categoryName: products.categoryName,
        sellingPrice: products.sellingPrice,
        costPrice: products.costPrice,
        profitMarginPct: products.profitMarginPct,
        historicalSales: products.historicalSales,
        predictedDemand: products.predictedDemand,
        status: products.status,
        availableStock: inventory.availableStock,
        reorderLevel: inventory.reorderLevel,
        excessThreshold: inventory.excessThreshold,
        stockStatus: inventory.stockStatus,
        inventoryValue: inventory.inventoryValue,
      })
      .from(products)
      .leftJoin(inventory, eq(products.id, inventory.productId))
      .where(eq(products.id, id));

    if (!rows[0]) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const salesHistory = await db
      .select({
        date: sql<string>`to_char(${transactions.transactionDate}, 'YYYY-MM-DD')`,
        units: sql<number>`sum(${transactionItems.quantity})::int`,
        revenue: sql<number>`sum(${transactionItems.lineTotal})::float`,
      })
      .from(transactionItems)
      .innerJoin(transactions, eq(transactionItems.transactionId, transactions.id))
      .where(eq(transactionItems.productId, id))
      .groupBy(sql`to_char(${transactions.transactionDate}, 'YYYY-MM-DD')`)
      .orderBy(sql`to_char(${transactions.transactionDate}, 'YYYY-MM-DD')`);

    const forecasts = await db
      .select()
      .from(demandForecasts)
      .where(eq(demandForecasts.productId, id))
      .orderBy(desc(demandForecasts.createdAt))
      .limit(1);

    const recs = await db
      .select()
      .from(campaignRecommendations)
      .where(eq(campaignRecommendations.productId, id))
      .orderBy(desc(campaignRecommendations.createdAt))
      .limit(3);

    res.json({
      product: rows[0],
      salesHistory,
      latestForecast: forecasts[0] ?? null,
      recommendations: recs,
    });
  } catch (error) {
    console.error('Product details error:', error);
    res.status(500).json({ error: 'Unable to fetch product details.' });
  }
});

app.post('/api/products', requireAuth, async (req, res) => {
  try {
    const { sku, name, categoryName, sellingPrice, costPrice, availableStock, reorderLevel, excessThreshold } = req.body;
    const price = Number(sellingPrice);
    const cost = Number(costPrice);
    if (!name || !categoryName || !Number.isFinite(price) || price <= 0 || !Number.isFinite(cost) || cost < 0) {
      res.status(400).json({ error: 'Valid name, category, sellingPrice (>0), and costPrice (>=0) are required.' });
      return;
    }

    const catRow = await db
      .insert(categories)
      .values({ name: String(categoryName) })
      .onConflictDoUpdate({ target: categories.name, set: { name: String(categoryName) } })
      .returning();

    const marginPct = Number((((price - cost) / price) * 100).toFixed(2));
    const stock = Number(availableStock ?? 50);
    const reorder = Number(reorderLevel ?? 25);
    const excess = Number(excessThreshold ?? 180);

    const created = await db
      .insert(products)
      .values({
        sku: sku ? String(sku) : `PRD-${Date.now().toString().slice(-5)}`,
        name: String(name),
        categoryId: catRow[0].id,
        categoryName: String(categoryName),
        sellingPrice: price,
        costPrice: cost,
        profitMarginPct: marginPct,
        status: stock <= 0 ? 'Out of Stock' : 'Active',
        isSynthetic: false,
      })
      .returning();

    await db.insert(inventory).values({
      productId: created[0].id,
      availableStock: stock,
      reorderLevel: reorder,
      excessThreshold: excess,
      stockStatus: classifyStockStatus(stock, reorder, excess),
      inventoryValue: Number((stock * cost).toFixed(2)),
    });

    res.status(201).json({ product: created[0] });
  } catch (error) {
    console.error('Create product error:', error);
    res.status(500).json({ error: 'Unable to create product.' });
  }
});

app.put('/api/products/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, categoryName, sellingPrice, costPrice, status, availableStock } = req.body;

    const existing = await db.select().from(products).where(eq(products.id, id));
    if (!existing[0]) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const nextPrice = sellingPrice !== undefined ? Number(sellingPrice) : existing[0].sellingPrice;
    const nextCost = costPrice !== undefined ? Number(costPrice) : existing[0].costPrice;
    const marginPct = nextPrice > 0 ? Number((((nextPrice - nextCost) / nextPrice) * 100).toFixed(2)) : 0;

    const updated = await db
      .update(products)
      .set({
        ...(name !== undefined ? { name: String(name) } : {}),
        ...(categoryName !== undefined ? { categoryName: String(categoryName) } : {}),
        sellingPrice: nextPrice,
        costPrice: nextCost,
        profitMarginPct: marginPct,
        ...(status !== undefined ? { status: String(status) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(products.id, id))
      .returning();

    if (availableStock !== undefined) {
      const invRows = await db.select().from(inventory).where(eq(inventory.productId, id));
      const inv = invRows[0];
      const stock = Number(availableStock);
      if (inv) {
        await db
          .update(inventory)
          .set({
            availableStock: stock,
            stockStatus: classifyStockStatus(stock, inv.reorderLevel, inv.excessThreshold),
            inventoryValue: Number((stock * nextCost).toFixed(2)),
            updatedAt: new Date(),
          })
          .where(eq(inventory.productId, id));
      }
    }

    res.json({ product: updated[0] });
  } catch (error) {
    console.error('Update product error:', error);
    res.status(500).json({ error: 'Unable to update product.' });
  }
});

app.delete('/api/products/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(products).where(eq(products.id, id));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete product error:', error);
    res.status(500).json({ error: 'Unable to delete product.' });
  }
});

// Inventory Monitoring & Dynamic Alerts
app.get('/api/inventory', requireAuth, async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: inventory.id,
        productId: products.id,
        sku: products.sku,
        productName: products.name,
        categoryName: products.categoryName,
        sellingPrice: products.sellingPrice,
        costPrice: products.costPrice,
        predictedDemand: products.predictedDemand,
        availableStock: inventory.availableStock,
        reorderLevel: inventory.reorderLevel,
        excessThreshold: inventory.excessThreshold,
        stockStatus: inventory.stockStatus,
        inventoryValue: inventory.inventoryValue,
        updatedAt: inventory.updatedAt,
      })
      .from(inventory)
      .innerJoin(products, eq(inventory.productId, products.id))
      .orderBy(asc(inventory.availableStock));

    const summary = {
      totalAvailableUnits: rows.reduce((s, r) => s + r.availableStock, 0),
      totalInventoryValue: Number(rows.reduce((s, r) => s + r.inventoryValue, 0).toFixed(2)),
      healthyCount: rows.filter((r) => r.stockStatus === 'Healthy Stock').length,
      lowStockCount: rows.filter((r) => r.stockStatus === 'Low Stock').length,
      outOfStockCount: rows.filter((r) => r.stockStatus === 'Out of Stock').length,
      excessStockCount: rows.filter((r) => r.stockStatus === 'Excess Stock').length,
    };

    res.json({ inventory: rows, summary });
  } catch (error) {
    console.error('Inventory list error:', error);
    res.status(500).json({ error: 'Unable to fetch inventory.' });
  }
});

app.get('/api/inventory/alerts', requireAuth, async (_req, res) => {
  try {
    const rows = await db
      .select({
        productId: products.id,
        sku: products.sku,
        productName: products.name,
        categoryName: products.categoryName,
        availableStock: inventory.availableStock,
        reorderLevel: inventory.reorderLevel,
        excessThreshold: inventory.excessThreshold,
        stockStatus: inventory.stockStatus,
        predictedDemand: products.predictedDemand,
      })
      .from(inventory)
      .innerJoin(products, eq(inventory.productId, products.id));

    const alerts = rows
      .filter((r) => r.availableStock < r.predictedDemand || r.stockStatus !== 'Healthy Stock')
      .map((r) => {
        const isShortage = r.availableStock < r.predictedDemand || r.stockStatus === 'Out of Stock' || r.stockStatus === 'Low Stock';
        const severity =
          r.stockStatus === 'Out of Stock' || r.availableStock < r.predictedDemand * 0.5
            ? 'Critical'
            : isShortage
              ? 'Warning'
              : 'Opportunity';
        const message = isShortage
          ? `Potential stock shortage: ${r.availableStock} units available vs ${Math.round(r.predictedDemand)} predicted 30-day demand. Hold large promotions.`
          : `Excess inventory detected: ${r.availableStock} units on hand vs ${Math.round(r.predictedDemand)} predicted demand. Suitable for promotional clearance.`;
        return {
          ...r,
          alertType: isShortage ? 'Shortage Risk' : 'Excess Stock',
          severity,
          message,
        };
      });

    res.json({ alerts });
  } catch (error) {
    console.error('Inventory alerts error:', error);
    res.status(500).json({ error: 'Unable to compute inventory alerts.' });
  }
});

app.put('/api/inventory/:productId', requireAuth, async (req, res) => {
  try {
    const productId = Number(req.params.productId);
    const { availableStock, reorderLevel, excessThreshold } = req.body;

    const existingInv = await db.select().from(inventory).where(eq(inventory.productId, productId));
    const existingProd = await db.select().from(products).where(eq(products.id, productId));
    if (!existingInv[0] || !existingProd[0]) {
      res.status(404).json({ error: 'Inventory record not found' });
      return;
    }

    const stock = availableStock !== undefined ? Number(availableStock) : existingInv[0].availableStock;
    const reorder = reorderLevel !== undefined ? Number(reorderLevel) : existingInv[0].reorderLevel;
    const excess = excessThreshold !== undefined ? Number(excessThreshold) : existingInv[0].excessThreshold;
    const stockStatus = classifyStockStatus(stock, reorder, excess);

    const updated = await db
      .update(inventory)
      .set({
        availableStock: stock,
        reorderLevel: reorder,
        excessThreshold: excess,
        stockStatus,
        inventoryValue: Number((stock * existingProd[0].costPrice).toFixed(2)),
        updatedAt: new Date(),
      })
      .where(eq(inventory.productId, productId))
      .returning();

    res.json({ inventory: updated[0] });
  } catch (error) {
    console.error('Update inventory error:', error);
    res.status(500).json({ error: 'Unable to update inventory thresholds.' });
  }
});

// Single-record Transaction & Promotion creation
app.post('/api/transactions', requireAuth, async (req, res) => {
  try {
    const { customerId, productId, quantity, discountPct, channel, transactionDate } = req.body;
    const cid = Number(customerId);
    const pid = Number(productId);
    const qty = Number(quantity ?? 1);
    const disc = Number(discountPct ?? 0);

    if (!Number.isFinite(cid) || !Number.isFinite(pid) || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(disc) || disc < 0 || disc > 90) {
      res.status(400).json({ error: 'Valid customer, product, positive quantity, and discount (0-90%) are required.' });
      return;
    }

    const custRows = await db.select().from(customers).where(eq(customers.id, cid));
    const prodRows = await db.select().from(products).where(eq(products.id, pid));
    const cust = custRows[0];
    const prod = prodRows[0];

    if (!cust || !prod) {
      res.status(404).json({ error: 'Selected customer or product was not found.' });
      return;
    }

    const unitPrice = prod.sellingPrice;
    const gross = qty * unitPrice;
    const lineTotal = Number((gross * (1 - disc / 100)).toFixed(2));
    const discountApplied = Number((gross - lineTotal).toFixed(2));
    const txDate = transactionDate ? new Date(String(transactionDate)) : new Date();
    const externalId = `TXN-${Date.now().toString().slice(-5)}`;

    const createdTx = await db
      .insert(transactions)
      .values({
        externalId,
        customerId: cid,
        transactionDate: Number.isNaN(txDate.getTime()) ? new Date() : txDate,
        totalAmount: lineTotal,
        discountApplied,
        promoCode: disc > 0 ? `PROMO${Math.round(disc)}` : null,
        channel: String(channel ?? 'Online'),
        isSynthetic: false,
      })
      .returning();

    await db.insert(transactionItems).values({
      transactionId: createdTx[0].id,
      productId: pid,
      quantity: qty,
      unitPrice,
      discountPct: disc,
      lineTotal,
    });

    const newPurchases = cust.totalPurchases + 1;
    const newSpending = Number((cust.totalSpending + lineTotal).toFixed(2));
    await db
      .update(customers)
      .set({
        totalPurchases: newPurchases,
        totalSpending: newSpending,
        avgOrderValue: Number((newSpending / newPurchases).toFixed(2)),
        recencyDays: 0,
        updatedAt: new Date(),
      })
      .where(eq(customers.id, cid));

    await db
      .update(products)
      .set({
        historicalSales: prod.historicalSales + qty,
        updatedAt: new Date(),
      })
      .where(eq(products.id, pid));

    res.status(201).json({ transaction: createdTx[0] });
  } catch (error) {
    console.error('Create transaction error:', error);
    res.status(500).json({ error: 'Unable to record transaction.' });
  }
});

app.post('/api/promotions', requireAuth, async (req, res) => {
  try {
    const {
      name,
      productId,
      targetSegment,
      discountPct,
      startDate,
      endDate,
      historicalUpliftPct,
      revenueGenerated,
      profitGenerated,
    } = req.body;

    const disc = Number(discountPct);
    if (!name || !targetSegment || !startDate || !endDate || !Number.isFinite(disc) || disc <= 0 || disc > 90) {
      res.status(400).json({ error: 'Name, target segment, valid dates, and discount (1-90%) are required.' });
      return;
    }

    const externalId = `PRM-${Date.now().toString().slice(-5)}`;
    const created = await db
      .insert(promotions)
      .values({
        externalId,
        name: String(name).trim(),
        productId: productId ? Number(productId) : null,
        targetSegment: String(targetSegment),
        discountPct: disc,
        startDate: String(startDate),
        endDate: String(endDate),
        historicalUpliftPct: Number(historicalUpliftPct ?? 0),
        revenueGenerated: Number(revenueGenerated ?? 0),
        profitGenerated: Number(profitGenerated ?? 0),
        status: 'Completed',
        isSynthetic: false,
      })
      .returning();

    res.status(201).json({ promotion: created[0] });
  } catch (error) {
    console.error('Create promotion error:', error);
    res.status(500).json({ error: 'Unable to record promotion.' });
  }
});

// ML Endpoints
app.post('/api/ml/segment-customers', requireAuth, async (_req, res) => {
  try {
    const result = await runCustomerSegmentationML();
    res.json(result);
  } catch (error) {
    console.error('ML segment error:', error);
    res.status(500).json({ error: 'Customer segmentation failed.' });
  }
});

app.post('/api/ml/forecast-demand', requireAuth, async (req, res) => {
  try {
    const productId = Number(req.body.productId);
    const horizonDays = Number(req.body.horizonDays ?? 30) === 7 ? 7 : 30;
    if (!Number.isFinite(productId)) {
      res.status(400).json({ error: 'Valid productId is required.' });
      return;
    }
    const result = await runDemandForecastForProduct(productId, horizonDays);
    res.json(result);
  } catch (error) {
    console.error('ML forecast error:', error);
    res.status(500).json({ error: 'Demand forecasting failed.' });
  }
});

app.post('/api/ml/product-affinity', requireAuth, async (_req, res) => {
  try {
    const rules = await runProductAffinityML();
    res.json({ rules });
  } catch (error) {
    console.error('ML affinity error:', error);
    res.status(500).json({ error: 'Product affinity mining failed.' });
  }
});

app.get('/api/ml/product-affinity', requireAuth, async (_req, res) => {
  try {
    const rules = await db.select().from(productAssociations).orderBy(desc(productAssociations.lift));
    res.json({ rules });
  } catch (error) {
    console.error('Fetch affinity error:', error);
    res.status(500).json({ error: 'Unable to load product associations.' });
  }
});

// Recommendations Engine
app.post('/api/recommendations/generate', requireAuth, async (_req, res) => {
  try {
    await generatePromotionRecommendations();
    const rows = await db
      .select({
        id: campaignRecommendations.id,
        productId: campaignRecommendations.productId,
        productName: products.name,
        sku: products.sku,
        categoryName: products.categoryName,
        sellingPrice: products.sellingPrice,
        costPrice: products.costPrice,
        targetSegment: campaignRecommendations.targetSegment,
        recommendedDiscountPct: campaignRecommendations.recommendedDiscountPct,
        promotionScore: campaignRecommendations.promotionScore,
        customerPrefScore: campaignRecommendations.customerPrefScore,
        demandOppScore: campaignRecommendations.demandOppScore,
        inventorySuitScore: campaignRecommendations.inventorySuitScore,
        profitabilityScore: campaignRecommendations.profitabilityScore,
        availableInventory: campaignRecommendations.availableInventory,
        predictedDemand: campaignRecommendations.predictedDemand,
        discountedPrice: campaignRecommendations.discountedPrice,
        profitPerUnit: campaignRecommendations.profitPerUnit,
        estimatedPromoDemand: campaignRecommendations.estimatedPromoDemand,
        expectedRevenue: campaignRecommendations.expectedRevenue,
        expectedProfit: campaignRecommendations.expectedProfit,
        requiredInventory: campaignRecommendations.requiredInventory,
        discountOptionsJson: campaignRecommendations.discountOptionsJson,
        riskIndicatorsJson: campaignRecommendations.riskIndicatorsJson,
        reasonsJson: campaignRecommendations.reasonsJson,
        feasible: campaignRecommendations.feasible,
        constraintMessage: campaignRecommendations.constraintMessage,
        status: campaignRecommendations.status,
      })
      .from(campaignRecommendations)
      .innerJoin(products, eq(campaignRecommendations.productId, products.id))
      .orderBy(desc(campaignRecommendations.feasible), desc(campaignRecommendations.promotionScore));

    res.json({ recommendations: rows });
  } catch (error) {
    console.error('Generate recommendations error:', error);
    res.status(500).json({ error: 'Failed to generate promotion recommendations.' });
  }
});

app.get('/api/recommendations', requireAuth, async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: campaignRecommendations.id,
        productId: campaignRecommendations.productId,
        productName: products.name,
        sku: products.sku,
        categoryName: products.categoryName,
        sellingPrice: products.sellingPrice,
        costPrice: products.costPrice,
        targetSegment: campaignRecommendations.targetSegment,
        recommendedDiscountPct: campaignRecommendations.recommendedDiscountPct,
        promotionScore: campaignRecommendations.promotionScore,
        customerPrefScore: campaignRecommendations.customerPrefScore,
        demandOppScore: campaignRecommendations.demandOppScore,
        inventorySuitScore: campaignRecommendations.inventorySuitScore,
        profitabilityScore: campaignRecommendations.profitabilityScore,
        availableInventory: campaignRecommendations.availableInventory,
        predictedDemand: campaignRecommendations.predictedDemand,
        discountedPrice: campaignRecommendations.discountedPrice,
        profitPerUnit: campaignRecommendations.profitPerUnit,
        estimatedPromoDemand: campaignRecommendations.estimatedPromoDemand,
        expectedRevenue: campaignRecommendations.expectedRevenue,
        expectedProfit: campaignRecommendations.expectedProfit,
        requiredInventory: campaignRecommendations.requiredInventory,
        discountOptionsJson: campaignRecommendations.discountOptionsJson,
        riskIndicatorsJson: campaignRecommendations.riskIndicatorsJson,
        reasonsJson: campaignRecommendations.reasonsJson,
        feasible: campaignRecommendations.feasible,
        constraintMessage: campaignRecommendations.constraintMessage,
        status: campaignRecommendations.status,
      })
      .from(campaignRecommendations)
      .innerJoin(products, eq(campaignRecommendations.productId, products.id))
      .orderBy(desc(campaignRecommendations.feasible), desc(campaignRecommendations.promotionScore));

    res.json({ recommendations: rows });
  } catch (error) {
    console.error('Get recommendations error:', error);
    res.status(500).json({ error: 'Unable to load recommendations.' });
  }
});

app.get('/api/recommendations/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db
      .select({
        id: campaignRecommendations.id,
        productId: campaignRecommendations.productId,
        productName: products.name,
        categoryName: products.categoryName,
        sellingPrice: products.sellingPrice,
        costPrice: products.costPrice,
        targetSegment: campaignRecommendations.targetSegment,
        recommendedDiscountPct: campaignRecommendations.recommendedDiscountPct,
        promotionScore: campaignRecommendations.promotionScore,
        customerPrefScore: campaignRecommendations.customerPrefScore,
        demandOppScore: campaignRecommendations.demandOppScore,
        inventorySuitScore: campaignRecommendations.inventorySuitScore,
        profitabilityScore: campaignRecommendations.profitabilityScore,
        availableInventory: campaignRecommendations.availableInventory,
        predictedDemand: campaignRecommendations.predictedDemand,
        discountedPrice: campaignRecommendations.discountedPrice,
        profitPerUnit: campaignRecommendations.profitPerUnit,
        estimatedPromoDemand: campaignRecommendations.estimatedPromoDemand,
        expectedRevenue: campaignRecommendations.expectedRevenue,
        expectedProfit: campaignRecommendations.expectedProfit,
        requiredInventory: campaignRecommendations.requiredInventory,
        discountOptionsJson: campaignRecommendations.discountOptionsJson,
        riskIndicatorsJson: campaignRecommendations.riskIndicatorsJson,
        reasonsJson: campaignRecommendations.reasonsJson,
        feasible: campaignRecommendations.feasible,
        constraintMessage: campaignRecommendations.constraintMessage,
        status: campaignRecommendations.status,
      })
      .from(campaignRecommendations)
      .innerJoin(products, eq(campaignRecommendations.productId, products.id))
      .where(eq(campaignRecommendations.id, id));

    if (!rows[0]) {
      res.status(404).json({ error: 'Recommendation not found' });
      return;
    }
    res.json({ recommendation: rows[0] });
  } catch (error) {
    console.error('Get recommendation detail error:', error);
    res.status(500).json({ error: 'Unable to load recommendation detail.' });
  }
});

app.put('/api/recommendations/:id/modify-discount', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const discountPct = Number(req.body.discountPct);
    if (!Number.isFinite(discountPct) || discountPct < 1 || discountPct > 50) {
      res.status(400).json({ error: 'Discount must be between 1% and 50%.' });
      return;
    }
    const result = await revalidateAndUpdateRecommendationDiscount(id, discountPct);
    if (!result.valid) {
      res.status(422).json({ error: result.message, simulation: result.simulation });
      return;
    }
    res.json(result);
  } catch (error) {
    console.error('Modify recommendation discount error:', error);
    res.status(500).json({ error: 'Unable to revalidate discount.' });
  }
});

app.post('/api/recommendations/:id/approve', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const recRows = await db.select().from(campaignRecommendations).where(eq(campaignRecommendations.id, id));
    const rec = recRows[0];
    if (!rec) {
      res.status(404).json({ error: 'Recommendation not found' });
      return;
    }
    if (!rec.feasible) {
      res.status(422).json({ error: 'Cannot approve an infeasible recommendation under current constraints.' });
      return;
    }

    const prodRows = await db.select().from(products).where(eq(products.id, rec.productId));
    const startDate = new Date().toISOString().slice(0, 10);
    const endDt = new Date();
    endDt.setUTCDate(endDt.getUTCDate() + 14);
    const endDate = endDt.toISOString().slice(0, 10);

    await db
      .update(campaignRecommendations)
      .set({ status: 'Approved', updatedAt: new Date() })
      .where(eq(campaignRecommendations.id, id));

    const createdCampaign = await db
      .insert(campaigns)
      .values({
        externalId: `CMP-${Date.now().toString().slice(-5)}`,
        name: `${prodRows[0]?.name ?? 'Product'} ${rec.recommendedDiscountPct}% Promo`,
        productId: rec.productId,
        recommendationId: rec.id,
        targetSegment: rec.targetSegment,
        discountPct: rec.recommendedDiscountPct,
        startDate,
        endDate,
        expectedRevenue: rec.expectedRevenue,
        expectedProfit: rec.expectedProfit,
        status: 'Approved',
        approvedBy: req.user?.email ?? 'Planner',
        notes: 'Created from AI Promotion Optimization recommendation.',
      })
      .returning();

    res.json({ approved: true, campaign: createdCampaign[0] });
  } catch (error) {
    console.error('Approve recommendation error:', error);
    res.status(500).json({ error: 'Unable to approve recommendation.' });
  }
});

app.post('/api/recommendations/:id/reject', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const updated = await db
      .update(campaignRecommendations)
      .set({ status: 'Rejected', updatedAt: new Date() })
      .where(eq(campaignRecommendations.id, id))
      .returning();

    if (!updated[0]) {
      res.status(404).json({ error: 'Recommendation not found' });
      return;
    }
    res.json({ rejected: true, recommendation: updated[0] });
  } catch (error) {
    console.error('Reject recommendation error:', error);
    res.status(500).json({ error: 'Unable to reject recommendation.' });
  }
});

// Campaigns CRUD & Lifecycle
app.get('/api/campaigns', requireAuth, async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: campaigns.id,
        externalId: campaigns.externalId,
        name: campaigns.name,
        productId: campaigns.productId,
        productName: products.name,
        categoryName: products.categoryName,
        targetSegment: campaigns.targetSegment,
        discountPct: campaigns.discountPct,
        startDate: campaigns.startDate,
        endDate: campaigns.endDate,
        expectedRevenue: campaigns.expectedRevenue,
        expectedProfit: campaigns.expectedProfit,
        actualRevenue: campaigns.actualRevenue,
        actualProfit: campaigns.actualProfit,
        status: campaigns.status,
        approvedBy: campaigns.approvedBy,
        notes: campaigns.notes,
        createdAt: campaigns.createdAt,
      })
      .from(campaigns)
      .innerJoin(products, eq(campaigns.productId, products.id))
      .orderBy(desc(campaigns.createdAt));

    res.json({ campaigns: rows });
  } catch (error) {
    console.error('Get campaigns error:', error);
    res.status(500).json({ error: 'Unable to fetch campaigns.' });
  }
});

app.post('/api/campaigns', requireAuth, async (req, res) => {
  try {
    const { name, productId, targetSegment, discountPct, startDate, endDate, notes } = req.body;
    const pid = Number(productId);
    const disc = Number(discountPct);

    const prodRows = await db
      .select({
        id: products.id,
        sellingPrice: products.sellingPrice,
        costPrice: products.costPrice,
        predictedDemand: products.predictedDemand,
        availableStock: inventory.availableStock,
      })
      .from(products)
      .leftJoin(inventory, eq(products.id, inventory.productId))
      .where(eq(products.id, pid));

    const prod = prodRows[0];
    if (!prod || !name || !targetSegment || !startDate || !endDate) {
      res.status(400).json({ error: 'Complete campaign name, product, segment, discount, and date range are required.' });
      return;
    }

    const discountedPrice = prod.sellingPrice * (1 - disc / 100);
    const unitProfit = discountedPrice - prod.costPrice;
    const marginAfter = discountedPrice > 0 ? (unitProfit / discountedPrice) * 100 : 0;
    const settings = await getSettingsMap();
    const minMargin = Number(settings['minProfitMarginPct'] ?? 15);

    if (marginAfter < minMargin) {
      res.status(422).json({
        error: `Discount violates minimum margin rule (${marginAfter.toFixed(1)}% < ${minMargin}%).`,
      });
      return;
    }

    const estDemand = Math.max(5, prod.predictedDemand) * (1 + (disc / 100) * 1.4);
    if ((prod.availableStock ?? 0) < Math.ceil(estDemand)) {
      res.status(422).json({
        error: `Insufficient stock (${prod.availableStock ?? 0} available vs ${Math.ceil(estDemand)} estimated promotional demand).`,
      });
      return;
    }

    const created = await db
      .insert(campaigns)
      .values({
        externalId: `CMP-${Date.now().toString().slice(-5)}`,
        name: String(name),
        productId: pid,
        targetSegment: String(targetSegment),
        discountPct: disc,
        startDate: String(startDate),
        endDate: String(endDate),
        expectedRevenue: Number((discountedPrice * estDemand).toFixed(2)),
        expectedProfit: Number((unitProfit * estDemand).toFixed(2)),
        status: 'Pending Approval',
        notes: notes ? String(notes) : null,
      })
      .returning();

    res.status(201).json({ campaign: created[0] });
  } catch (error) {
    console.error('Create campaign error:', error);
    res.status(500).json({ error: 'Unable to create campaign.' });
  }
});

app.put('/api/campaigns/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { name, discountPct, startDate, endDate, status, notes } = req.body;

    const existing = await db.select().from(campaigns).where(eq(campaigns.id, id));
    if (!existing[0]) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    const updated = await db
      .update(campaigns)
      .set({
        ...(name !== undefined ? { name: String(name) } : {}),
        ...(discountPct !== undefined ? { discountPct: Number(discountPct) } : {}),
        ...(startDate !== undefined ? { startDate: String(startDate) } : {}),
        ...(endDate !== undefined ? { endDate: String(endDate) } : {}),
        ...(status !== undefined ? { status: String(status) } : {}),
        ...(notes !== undefined ? { notes: String(notes) } : {}),
        ...(status === 'Approved' || status === 'Active' ? { approvedBy: req.user?.email ?? 'Planner' } : {}),
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    res.json({ campaign: updated[0] });
  } catch (error) {
    console.error('Update campaign error:', error);
    res.status(500).json({ error: 'Unable to update campaign.' });
  }
});

app.get('/api/campaigns/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db
      .select({
        id: campaigns.id,
        externalId: campaigns.externalId,
        name: campaigns.name,
        productId: campaigns.productId,
        productName: products.name,
        targetSegment: campaigns.targetSegment,
        discountPct: campaigns.discountPct,
        startDate: campaigns.startDate,
        endDate: campaigns.endDate,
        expectedRevenue: campaigns.expectedRevenue,
        expectedProfit: campaigns.expectedProfit,
        actualRevenue: campaigns.actualRevenue,
        actualProfit: campaigns.actualProfit,
        status: campaigns.status,
        approvedBy: campaigns.approvedBy,
        notes: campaigns.notes,
      })
      .from(campaigns)
      .innerJoin(products, eq(campaigns.productId, products.id))
      .where(eq(campaigns.id, id));

    if (!rows[0]) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    res.json({ campaign: rows[0] });
  } catch (error) {
    console.error('Get campaign detail error:', error);
    res.status(500).json({ error: 'Unable to fetch campaign details.' });
  }
});

// Analytics & Reports
app.get('/api/analytics/overview', requireAuth, async (req, res) => {
  try {
    const categoryFilter = String(req.query.category ?? '').trim();
    const daysFilter = Number(req.query.days ?? 90);
    const [maxTx] = await db
      .select({ maxDate: sql<Date>`coalesce(max(${transactions.transactionDate}), now())` })
      .from(transactions);
    const sinceDate = maxTx?.maxDate ? new Date(maxTx.maxDate) : new Date();
    sinceDate.setUTCDate(sinceDate.getUTCDate() - (Number.isFinite(daysFilter) ? daysFilter : 90));

    const rows = await db
      .select({
        date: sql<string>`to_char(${transactions.transactionDate}, 'YYYY-MM-DD')`,
        revenue: sql<number>`coalesce(sum(${transactionItems.lineTotal}), 0)::float`,
        cost: sql<number>`coalesce(sum(${transactionItems.quantity} * ${products.costPrice}), 0)::float`,
        units: sql<number>`coalesce(sum(${transactionItems.quantity}), 0)::int`,
      })
      .from(transactionItems)
      .innerJoin(transactions, eq(transactionItems.transactionId, transactions.id))
      .innerJoin(products, eq(transactionItems.productId, products.id))
      .where(
        categoryFilter && categoryFilter !== 'All'
          ? sql`${transactions.transactionDate} >= ${sinceDate} and ${products.categoryName} = ${categoryFilter}`
          : sql`${transactions.transactionDate} >= ${sinceDate}`,
      )
      .groupBy(sql`to_char(${transactions.transactionDate}, 'YYYY-MM-DD')`)
      .orderBy(sql`to_char(${transactions.transactionDate}, 'YYYY-MM-DD')`);

    const timeline = rows.map((r) => ({
      date: r.date,
      actualRevenue: Number(r.revenue.toFixed(2)),
      actualGrossProfit: Number((r.revenue - r.cost).toFixed(2)),
      unitsSold: r.units,
    }));

    const totalActualRevenue = timeline.reduce((s, t) => s + t.actualRevenue, 0);
    const totalActualProfit = timeline.reduce((s, t) => s + t.actualGrossProfit, 0);

    const estimatedPipeline = await db
      .select({
        estimatedRevenue: sql<number>`coalesce(sum(${campaigns.expectedRevenue}), 0)::float`,
        estimatedProfit: sql<number>`coalesce(sum(${campaigns.expectedProfit}), 0)::float`,
      })
      .from(campaigns)
      .where(sql`${campaigns.status} in ('Approved', 'Active')`);

    const forecastTotals = await db
      .select({
        predictedRevenue30d: sql<number>`coalesce(sum(${products.predictedDemand} * ${products.sellingPrice}), 0)::float`,
        predictedUnits30d: sql<number>`coalesce(sum(${products.predictedDemand}), 0)::float`,
      })
      .from(products)
      .where(categoryFilter && categoryFilter !== 'All' ? eq(products.categoryName, categoryFilter) : sql`1=1`);

    res.json({
      actualSummary: {
        totalActualRevenue: Number(totalActualRevenue.toFixed(2)),
        totalActualProfit: Number(totalActualProfit.toFixed(2)),
      },
      estimatedCampaignSummary: {
        estimatedRevenue: Number((estimatedPipeline[0]?.estimatedRevenue ?? 0).toFixed(2)),
        estimatedProfit: Number((estimatedPipeline[0]?.estimatedProfit ?? 0).toFixed(2)),
      },
      predictedSummary: {
        predictedRevenue30d: Number((forecastTotals[0]?.predictedRevenue30d ?? 0).toFixed(2)),
        predictedUnits30d: Number((forecastTotals[0]?.predictedUnits30d ?? 0).toFixed(1)),
      },
      timeline,
    });
  } catch (error) {
    console.error('Analytics overview error:', error);
    res.status(500).json({ error: 'Unable to fetch analytics overview.' });
  }
});

app.get('/api/analytics/products', requireAuth, async (req, res) => {
  try {
    const categoryFilter = String(req.query.category ?? '').trim();
    const rows = await db
      .select({
        id: products.id,
        sku: products.sku,
        name: products.name,
        categoryName: products.categoryName,
        historicalSales: products.historicalSales,
        predictedDemand: products.predictedDemand,
        availableStock: inventory.availableStock,
        stockStatus: inventory.stockStatus,
        sellingPrice: products.sellingPrice,
        costPrice: products.costPrice,
        profitMarginPct: products.profitMarginPct,
      })
      .from(products)
      .innerJoin(inventory, eq(products.id, inventory.productId))
      .where(categoryFilter && categoryFilter !== 'All' ? eq(products.categoryName, categoryFilter) : sql`1=1`)
      .orderBy(desc(products.historicalSales));

    const enriched = rows.map((r) => ({
      ...r,
      actualRevenue: Number((r.historicalSales * r.sellingPrice).toFixed(2)),
      turnoverRatio: r.availableStock > 0 ? Number((r.historicalSales / r.availableStock).toFixed(2)) : 0,
    }));

    res.json({ products: enriched });
  } catch (error) {
    console.error('Analytics products error:', error);
    res.status(500).json({ error: 'Unable to fetch product analytics.' });
  }
});

app.get('/api/analytics/customers', requireAuth, async (_req, res) => {
  try {
    const segments = await db.select().from(customerSegments).orderBy(desc(customerSegments.avgSpend));
    res.json({ segments });
  } catch (error) {
    console.error('Analytics customers error:', error);
    res.status(500).json({ error: 'Unable to fetch customer segment analytics.' });
  }
});

app.get('/api/analytics/campaigns', requireAuth, async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: campaigns.id,
        externalId: campaigns.externalId,
        name: campaigns.name,
        productName: products.name,
        targetSegment: campaigns.targetSegment,
        discountPct: campaigns.discountPct,
        expectedRevenue: campaigns.expectedRevenue,
        expectedProfit: campaigns.expectedProfit,
        actualRevenue: campaigns.actualRevenue,
        actualProfit: campaigns.actualProfit,
        status: campaigns.status,
      })
      .from(campaigns)
      .innerJoin(products, eq(campaigns.productId, products.id))
      .orderBy(desc(campaigns.createdAt));

    res.json({ campaigns: rows });
  } catch (error) {
    console.error('Analytics campaigns error:', error);
    res.status(500).json({ error: 'Unable to fetch campaign analytics.' });
  }
});

// Data Management: CSV Upload, Templates, and Synthetic Reseed
app.get('/api/data/templates', requireAuth, (_req, res) => {
  res.json({
    templates: {
      customers: 'external_id,name,email,location,preferred_category,total_purchases,total_spending,recency_days,discount_usage_rate\nCUST-9001,Elena Vance,elena@example.com,Seattle WA,Electronics,6,840.00,14,0.25',
      products: 'sku,name,category_name,selling_price,cost_price,available_stock,reorder_level,excess_threshold\nPRD-9001,Studio Wireless Earbuds,Electronics,129.00,58.00,190,25,160',
      inventory: 'sku,available_stock,reorder_level,excess_threshold\nELC-101,110,20,160',
      transactions: 'external_id,customer_external_id,product_sku,quantity,unit_price,discount_pct,transaction_date,channel\nTXN-90001,CUST-0001,ELC-101,1,899.00,0,2026-12-10,Online',
      promotions: 'external_id,name,product_sku,target_segment,discount_pct,start_date,end_date,historical_uplift_pct,revenue_generated,profit_generated\nPRM-9001,Winter Clearout,WTC-301,Inactive Customers,15,2026-12-01,2026-12-15,28,9400,4100',
    },
  });
});

app.post('/api/data/upload', requireAuth, async (req, res) => {
  try {
    const { entityType, rows } = req.body as {
      entityType: 'customers' | 'products' | 'inventory' | 'transactions' | 'promotions';
      rows: Array<Record<string, unknown>>;
    };

    if (!entityType || !Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'Entity type and non-empty parsed rows are required.' });
      return;
    }

    let imported = 0;
    const errors: string[] = [];

    if (entityType === 'customers') {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const externalId = String(r.external_id ?? '').trim();
        const name = String(r.name ?? '').trim();
        const location = String(r.location ?? '').trim();
        const preferredCategory = String(r.preferred_category ?? '').trim();
        if (!externalId || !name || !location || !preferredCategory) {
          errors.push(`Row ${i + 1}: missing required customer columns.`);
          continue;
        }
        const purchases = Number(r.total_purchases ?? 0);
        const spending = Number(r.total_spending ?? 0);
        await db
          .insert(customers)
          .values({
            externalId,
            name,
            email: r.email ? String(r.email) : null,
            location,
            preferredCategory,
            totalPurchases: purchases,
            totalSpending: spending,
            avgOrderValue: purchases > 0 ? Number((spending / purchases).toFixed(2)) : 0,
            purchaseFrequency: Number(((purchases / 90) * 365).toFixed(2)),
            recencyDays: Number(r.recency_days ?? 20),
            discountUsageRate: Number(r.discount_usage_rate ?? 0.2),
            isSynthetic: false,
          })
          .onConflictDoUpdate({
            target: customers.externalId,
            set: { name, location, preferredCategory, totalPurchases: purchases, totalSpending: spending, updatedAt: new Date() },
          });
        imported++;
      }
    } else if (entityType === 'products') {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const sku = String(r.sku ?? '').trim();
        const name = String(r.name ?? '').trim();
        const categoryName = String(r.category_name ?? '').trim();
        const sellingPrice = Number(r.selling_price);
        const costPrice = Number(r.cost_price);
        if (!sku || !name || !categoryName || !Number.isFinite(sellingPrice) || !Number.isFinite(costPrice)) {
          errors.push(`Row ${i + 1}: missing or invalid product columns.`);
          continue;
        }
        const cat = await db
          .insert(categories)
          .values({ name: categoryName })
          .onConflictDoUpdate({ target: categories.name, set: { name: categoryName } })
          .returning();
        const marginPct = sellingPrice > 0 ? Number((((sellingPrice - costPrice) / sellingPrice) * 100).toFixed(2)) : 0;
        const prod = await db
          .insert(products)
          .values({
            sku,
            name,
            categoryId: cat[0].id,
            categoryName,
            sellingPrice,
            costPrice,
            profitMarginPct: marginPct,
            isSynthetic: false,
          })
          .onConflictDoUpdate({
            target: products.sku,
            set: { name, categoryName, sellingPrice, costPrice, profitMarginPct: marginPct, updatedAt: new Date() },
          })
          .returning();

        const stock = Number(r.available_stock ?? 50);
        const reorder = Number(r.reorder_level ?? 25);
        const excess = Number(r.excess_threshold ?? 180);
        await db
          .insert(inventory)
          .values({
            productId: prod[0].id,
            availableStock: stock,
            reorderLevel: reorder,
            excessThreshold: excess,
            stockStatus: classifyStockStatus(stock, reorder, excess),
            inventoryValue: Number((stock * costPrice).toFixed(2)),
          })
          .onConflictDoUpdate({
            target: inventory.productId,
            set: {
              availableStock: stock,
              reorderLevel: reorder,
              excessThreshold: excess,
              stockStatus: classifyStockStatus(stock, reorder, excess),
              inventoryValue: Number((stock * costPrice).toFixed(2)),
              updatedAt: new Date(),
            },
          });
        imported++;
      }
    } else if (entityType === 'inventory') {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const sku = String(r.sku ?? '').trim();
        const stock = Number(r.available_stock);
        const prodRows = await db.select().from(products).where(eq(products.sku, sku));
        if (!prodRows[0] || !Number.isFinite(stock)) {
          errors.push(`Row ${i + 1}: unknown product SKU "${sku}" or invalid stock.`);
          continue;
        }
        const reorder = Number(r.reorder_level ?? 25);
        const excess = Number(r.excess_threshold ?? 180);
        await db
          .insert(inventory)
          .values({
            productId: prodRows[0].id,
            availableStock: stock,
            reorderLevel: reorder,
            excessThreshold: excess,
            stockStatus: classifyStockStatus(stock, reorder, excess),
            inventoryValue: Number((stock * prodRows[0].costPrice).toFixed(2)),
          })
          .onConflictDoUpdate({
            target: inventory.productId,
            set: {
              availableStock: stock,
              reorderLevel: reorder,
              excessThreshold: excess,
              stockStatus: classifyStockStatus(stock, reorder, excess),
              inventoryValue: Number((stock * prodRows[0].costPrice).toFixed(2)),
              updatedAt: new Date(),
            },
          });
        imported++;
      }
    } else if (entityType === 'transactions') {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const externalId = String(r.external_id ?? '').trim();
        const custExt = String(r.customer_external_id ?? '').trim();
        const prodSku = String(r.product_sku ?? '').trim();
        const qty = Number(r.quantity ?? 1);
        const unitPrice = Number(r.unit_price);
        const discPct = Number(r.discount_pct ?? 0);
        const txDate = new Date(String(r.transaction_date ?? new Date().toISOString()));

        const custRows = await db.select().from(customers).where(eq(customers.externalId, custExt));
        const prodRows = await db.select().from(products).where(eq(products.sku, prodSku));
        if (!externalId || !custRows[0] || !prodRows[0] || !Number.isFinite(unitPrice)) {
          errors.push(`Row ${i + 1}: missing valid transaction, customer_external_id, or product_sku.`);
          continue;
        }

        const lineTotal = Number((qty * unitPrice * (1 - discPct / 100)).toFixed(2));
        const txRow = await db
          .insert(transactions)
          .values({
            externalId,
            customerId: custRows[0].id,
            transactionDate: txDate,
            totalAmount: lineTotal,
            discountApplied: Number((qty * unitPrice - lineTotal).toFixed(2)),
            channel: String(r.channel ?? 'Online'),
            isSynthetic: false,
          })
          .onConflictDoNothing({ target: transactions.externalId })
          .returning();

        if (txRow[0]) {
          await db.insert(transactionItems).values({
            transactionId: txRow[0].id,
            productId: prodRows[0].id,
            quantity: qty,
            unitPrice,
            discountPct: discPct,
            lineTotal,
          });
          imported++;
        } else {
          errors.push(`Row ${i + 1}: duplicate external_id "${externalId}" skipped.`);
        }
      }
    } else if (entityType === 'promotions') {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const externalId = String(r.external_id ?? '').trim();
        const name = String(r.name ?? '').trim();
        const sku = String(r.product_sku ?? '').trim();
        const prodRows = sku ? await db.select().from(products).where(eq(products.sku, sku)) : [];
        if (!externalId || !name) {
          errors.push(`Row ${i + 1}: missing external_id or name.`);
          continue;
        }
        await db
          .insert(promotions)
          .values({
            externalId,
            name,
            productId: prodRows[0]?.id ?? null,
            targetSegment: String(r.target_segment ?? 'Budget Shoppers'),
            discountPct: Number(r.discount_pct ?? 10),
            startDate: String(r.start_date ?? '2026-12-01'),
            endDate: String(r.end_date ?? '2026-12-15'),
            historicalUpliftPct: Number(r.historical_uplift_pct ?? 20),
            revenueGenerated: Number(r.revenue_generated ?? 0),
            profitGenerated: Number(r.profit_generated ?? 0),
            status: 'Completed',
            isSynthetic: false,
          })
          .onConflictDoNothing({ target: promotions.externalId });
        imported++;
      }
    }

    res.json({ imported, errors });
  } catch (error) {
    console.error('CSV upload error:', error);
    res.status(500).json({ error: 'CSV import failed.' });
  }
});

app.get('/api/data/datasets', requireAuth, async (_req, res) => {
  try {
    const meta = await getActiveDatasetMeta();
    res.json(meta);
  } catch (error) {
    console.error('Get datasets meta error:', error);
    res.status(500).json({ error: 'Unable to load available datasets.' });
  }
});

app.post('/api/data/switch-dataset', requireAuth, async (req, res) => {
  try {
    const datasetId = String(req.body?.datasetId ?? '').trim() as BuiltinDatasetId;
    const allowed: BuiltinDatasetId[] = ['smartretail_demo', 'uci_online_retail', 'kaggle_superstore'];
    if (!allowed.includes(datasetId)) {
      res.status(400).json({ error: 'Invalid dataset selected.' });
      return;
    }
    const result = await switchBuiltinDataset(datasetId);
    res.json({ switched: true, ...result });
  } catch (error) {
    console.error('Switch dataset error:', error);
    res.status(500).json({ error: 'Unable to switch dataset and run ML pipeline.' });
  }
});

app.post('/api/data/seed-synthetic', requireAuth, async (_req, res) => {
  try {
    const result = await switchBuiltinDataset('smartretail_demo');
    res.json({ reseeded: true, ...result });
  } catch (error) {
    console.error('Reseed synthetic error:', error);
    res.status(500).json({ error: 'Unable to reseed synthetic dataset.' });
  }
});

app.post('/api/data/import-kaggle', requireAuth, async (req, res) => {
  try {
    const { resetExisting, rows, defaultStock, defaultMarginFallback } = req.body as {
      resetExisting?: boolean;
      rows?: KaggleNormalizedRow[];
      defaultStock?: number;
      defaultMarginFallback?: number;
    };

    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'Non-empty mapped rows array is required.' });
      return;
    }

    if (rows.length > 1000) {
      res.status(400).json({ error: 'Batch size exceeds limit (max 1,000 rows per request).' });
      return;
    }

    const safeStock =
      defaultStock !== undefined && Number.isFinite(Number(defaultStock))
        ? Math.min(100000, Math.max(0, Number(defaultStock)))
        : 120;
    const safeMargin =
      defaultMarginFallback !== undefined && Number.isFinite(Number(defaultMarginFallback))
        ? Math.min(90, Math.max(5, Number(defaultMarginFallback)))
        : 35;

    if (resetExisting === true) {
      await resetWorkspaceForKaggleImport();
    }

    const result = await importKaggleBatch(rows, {
      defaultStock: safeStock,
      defaultMarginFallback: safeMargin,
    });

    res.json(result);
  } catch (error) {
    console.error('Kaggle batch import error:', error);
    res.status(500).json({ error: 'Failed to import Kaggle dataset batch.' });
  }
});

app.post('/api/data/finalize-kaggle', requireAuth, async (req, res) => {
  try {
    const datasetLabel = String(req.body?.datasetLabel ?? 'Custom Kaggle / UCI CSV').trim().slice(0, 80);
    const summary = await finalizeKaggleImportAndRunML(datasetLabel || 'Custom Kaggle / UCI CSV');
    res.json(summary);
  } catch (error) {
    console.error('Kaggle finalize ML error:', error);
    res.status(500).json({ error: 'Failed to finalize dataset aggregates and ML training.' });
  }
});

// Settings
app.get('/api/settings', requireAuth, async (_req, res) => {
  try {
    const settings = await getSettingsMap();
    res.json({ settings });
  } catch (error) {
    console.error('Get settings error:', error);
    res.status(500).json({ error: 'Unable to load settings.' });
  }
});

app.put('/api/settings', requireAuth, async (req, res) => {
  try {
    const settings = await updateSettingsMap(req.body.settings ?? {});
    res.json({ settings });
  } catch (error) {
    console.error('Update settings error:', error);
    res.status(500).json({ error: 'Unable to update settings.' });
  }
});

async function startServer() {
  const PORT = 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SmartRetail AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
