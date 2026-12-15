import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Papa from 'papaparse';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  PlusCircle,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { api, extractErrorMessage } from '../services/api.ts';

type EntityType = 'customers' | 'products' | 'inventory' | 'transactions' | 'promotions';

interface ProductOption {
  id: number;
  sku: string;
  name: string;
  sellingPrice: number;
  availableStock: number | null;
  reorderLevel: number | null;
  excessThreshold: number | null;
}

interface CustomerOption {
  id: number;
  externalId: string;
  name: string;
}

const REQUIRED_COLUMNS: Record<EntityType, string[]> = {
  customers: ['external_id', 'name', 'location', 'preferred_category'],
  products: ['sku', 'name', 'category_name', 'selling_price', 'cost_price'],
  inventory: ['sku', 'available_stock'],
  transactions: ['external_id', 'customer_external_id', 'product_sku', 'quantity', 'unit_price'],
  promotions: ['external_id', 'name', 'discount_pct'],
};

const UNIQUE_KEY: Record<EntityType, string> = {
  customers: 'external_id',
  products: 'sku',
  inventory: 'sku',
  transactions: 'external_id',
  promotions: 'external_id',
};

const CATEGORIES = [
  'Electronics',
  'Footwear',
  'Watches & Accessories',
  'Apparel',
  'Home & Kitchen',
  'Fitness & Gear',
];

const SEGMENTS = [
  'Budget Shoppers',
  'Frequent Buyers',
  'Premium Customers',
  'Inactive Customers',
];

export default function DataManagementPage() {
  const [entityType, setEntityType] = useState<EntityType>('products');
  const [quickTab, setQuickTab] = useState<EntityType>('customers');
  const [templates, setTemplates] = useState<Record<string, string>>({});
  const [productOptions, setProductOptions] = useState<ProductOption[]>([]);
  const [customerOptions, setCustomerOptions] = useState<CustomerOption[]>([]);

  const [parsedRows, setParsedRows] = useState<Array<Record<string, unknown>>>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [validationIssues, setValidationIssues] = useState<string[]>([]);
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [missingCount, setMissingCount] = useState(0);
  const [importing, setImporting] = useState(false);
  const [reseeding, setReseeding] = useState(false);
  const [importResult, setImportResult] = useState<{ imported: number; errors: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [submittingQuick, setSubmittingQuick] = useState(false);
  const [quickSuccess, setQuickSuccess] = useState<{ text: string; linkTo: string; linkLabel: string } | null>(null);

  const [customerForm, setCustomerForm] = useState({
    name: '',
    email: '',
    location: '',
    preferredCategory: 'Electronics',
    totalPurchases: 1,
    totalSpending: 120,
  });

  const [productForm, setProductForm] = useState({
    sku: '',
    name: '',
    categoryName: 'Electronics',
    sellingPrice: 99,
    costPrice: 45,
    availableStock: 100,
  });

  const [inventoryForm, setInventoryForm] = useState({
    productId: '',
    availableStock: 100,
    reorderLevel: 25,
    excessThreshold: 180,
  });

  const [txForm, setTxForm] = useState({
    customerId: '',
    productId: '',
    quantity: 1,
    discountPct: 0,
    channel: 'Online',
    transactionDate: new Date().toISOString().slice(0, 10),
  });

  const [promoForm, setPromoForm] = useState({
    name: '',
    productId: '',
    targetSegment: 'Budget Shoppers',
    discountPct: 15,
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    historicalUpliftPct: 20,
    revenueGenerated: 0,
  });

  const loadLookups = async () => {
    try {
      const [prodRes, custRes] = await Promise.all([
        api.get<{ products: ProductOption[] }>('/products'),
        api.get<{ customers: CustomerOption[] }>('/customers'),
      ]);
      const prods = prodRes.data.products;
      const custs = custRes.data.customers;
      setProductOptions(prods);
      setCustomerOptions(custs);

      if (prods.length > 0) {
        const first = prods[0];
        setInventoryForm((prev) =>
          prev.productId
            ? prev
            : {
                productId: String(first.id),
                availableStock: first.availableStock ?? 0,
                reorderLevel: first.reorderLevel ?? 25,
                excessThreshold: first.excessThreshold ?? 180,
              },
        );
        setTxForm((prev) => (prev.productId ? prev : { ...prev, productId: String(first.id) }));
      }
      if (custs.length > 0) {
        setTxForm((prev) => (prev.customerId ? prev : { ...prev, customerId: String(custs[0].id) }));
      }
    } catch {
      // Lookups are supplementary; ignore silent errors
    }
  };

  useEffect(() => {
    api
      .get<{ templates: Record<string, string> }>('/data/templates')
      .then((res) => setTemplates(res.data.templates))
      .catch(() => {});
    loadLookups();
  }, []);

  const handleInventoryProductSelect = (pidStr: string) => {
    const found = productOptions.find((p) => String(p.id) === pidStr);
    setInventoryForm({
      productId: pidStr,
      availableStock: found?.availableStock ?? 0,
      reorderLevel: found?.reorderLevel ?? 25,
      excessThreshold: found?.excessThreshold ?? 180,
    });
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmittingQuick(true);
      setError(null);
      setQuickSuccess(null);

      if (quickTab === 'customers') {
        const res = await api.post<{ customer: { id: number; externalId: string; name: string } }>(
          '/customers',
          customerForm,
        );
        setQuickSuccess({
          text: `Customer "${res.data.customer.name}" (${res.data.customer.externalId}) saved to PostgreSQL.`,
          linkTo: `/customers/${res.data.customer.id}`,
          linkLabel: 'View Customer',
        });
        setCustomerForm({
          name: '',
          email: '',
          location: '',
          preferredCategory: 'Electronics',
          totalPurchases: 1,
          totalSpending: 120,
        });
      } else if (quickTab === 'products') {
        const res = await api.post<{ product: { id: number; sku: string; name: string } }>('/products', productForm);
        setQuickSuccess({
          text: `Product "${res.data.product.name}" (${res.data.product.sku}) and its initial inventory saved.`,
          linkTo: `/products/${res.data.product.id}`,
          linkLabel: 'View Product',
        });
        setProductForm({
          sku: '',
          name: '',
          categoryName: 'Electronics',
          sellingPrice: 99,
          costPrice: 45,
          availableStock: 100,
        });
      } else if (quickTab === 'inventory') {
        if (!inventoryForm.productId) {
          setError('Select a product to update inventory.');
          return;
        }
        await api.put(`/inventory/${inventoryForm.productId}`, {
          availableStock: inventoryForm.availableStock,
          reorderLevel: inventoryForm.reorderLevel,
          excessThreshold: inventoryForm.excessThreshold,
        });
        const prod = productOptions.find((p) => String(p.id) === inventoryForm.productId);
        setQuickSuccess({
          text: `Inventory updated for "${prod?.name ?? 'Product'}" (${inventoryForm.availableStock} units).`,
          linkTo: '/inventory',
          linkLabel: 'Open Inventory',
        });
      } else if (quickTab === 'transactions') {
        const res = await api.post<{ transaction: { externalId: string; totalAmount: number } }>('/transactions', {
          customerId: Number(txForm.customerId),
          productId: Number(txForm.productId),
          quantity: Number(txForm.quantity),
          discountPct: Number(txForm.discountPct),
          channel: txForm.channel,
          transactionDate: txForm.transactionDate,
        });
        setQuickSuccess({
          text: `Transaction ${res.data.transaction.externalId} ($${res.data.transaction.totalAmount.toFixed(2)}) recorded.`,
          linkTo: '/analytics',
          linkLabel: 'View Analytics',
        });
      } else if (quickTab === 'promotions') {
        const res = await api.post<{ promotion: { externalId: string; name: string } }>('/promotions', {
          ...promoForm,
          productId: promoForm.productId ? Number(promoForm.productId) : null,
        });
        setQuickSuccess({
          text: `Historical promotion "${res.data.promotion.name}" (${res.data.promotion.externalId}) recorded.`,
          linkTo: '/recommendations',
          linkLabel: 'View Recommendations',
        });
        setPromoForm((prev) => ({ ...prev, name: '', revenueGenerated: 0 }));
      }

      await loadLookups();
    } catch (err) {
      setError(extractErrorMessage(err, `Unable to save ${quickTab} record.`));
    } finally {
      setSubmittingQuick(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setImportResult(null);

    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const rows = results.data;
        const fields = results.meta.fields ?? [];
        setColumns(fields);
        setParsedRows(rows);

        const issues: string[] = [];
        const req = REQUIRED_COLUMNS[entityType];
        for (const col of req) {
          if (!fields.includes(col)) {
            issues.push(`Missing required column: "${col}"`);
          }
        }

        let missing = 0;
        let dupes = 0;
        const seenKeys = new Set<string>();
        const keyCol = UNIQUE_KEY[entityType];

        rows.forEach((row, idx) => {
          for (const col of req) {
            const val = row[col];
            if (val === undefined || val === null || String(val).trim() === '') {
              missing++;
              if (issues.length < 8) issues.push(`Row ${idx + 1}: empty required value for "${col}".`);
            }
          }
          const keyVal = String(row[keyCol] ?? '').trim();
          if (keyVal) {
            if (seenKeys.has(keyVal)) dupes++;
            seenKeys.add(keyVal);
          }
        });

        setMissingCount(missing);
        setDuplicateCount(dupes);
        setValidationIssues(issues);
      },
      error: (err) => {
        setError(`Failed to parse CSV: ${err.message}`);
      },
    });
  };

  const handleConfirmImport = async () => {
    if (parsedRows.length === 0) return;
    try {
      setImporting(true);
      setError(null);
      const res = await api.post<{ imported: number; errors: string[] }>('/data/upload', {
        entityType,
        rows: parsedRows,
      });
      setImportResult(res.data);
      await loadLookups();
    } catch (err) {
      setError(extractErrorMessage(err, 'CSV import failed.'));
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadTemplate = (type: EntityType) => {
    const content = templates[type];
    if (!content) return;
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${type}_template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReseedSynthetic = async () => {
    try {
      setReseeding(true);
      setError(null);
      await api.post('/data/seed-synthetic');
      setImportResult({
        imported: 1540,
        errors: [],
      });
      await loadLookups();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to regenerate synthetic sample dataset.'));
    } finally {
      setReseeding(false);
    }
  };

  const inputClass =
    'mt-1 w-full px-3 py-2 text-sm text-slate-900 border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500';

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">Data Management & CSV Ingestion</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Add individual records directly or upload retail CSV datasets with validation before PostgreSQL commit.
          </p>
        </div>

        <button
          type="button"
          onClick={handleReseedSynthetic}
          disabled={reseeding}
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg self-start"
        >
          <RefreshCw className={`w-4 h-4 ${reseeding ? 'animate-spin' : ''}`} />
          <span>{reseeding ? 'Regenerating Demo Data...' : 'Reset Synthetic Sample Dataset'}</span>
        </button>
      </div>

      {/* Clear Synthetic Data Disclosure */}
      <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 text-xs text-slate-700">
        <strong>Synthetic Demonstration Dataset Notice:</strong> Initial workspace records (220 customers, 54 products,
        1,250 transactions, inventory levels, and 12 historical promotions) are clearly labeled synthetic sample data
        generated for demonstration. Add records below or upload your own CSV files to augment workspace data.
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
      )}

      {quickSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-3 rounded-lg flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{quickSuccess.text}</span>
          </div>
          <Link to={quickSuccess.linkTo} className="text-xs font-semibold text-indigo-700 hover:underline">
            {quickSuccess.linkLabel}
          </Link>
        </div>
      )}

      {importResult && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-3 rounded-lg space-y-1">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4" />
            <span>Imported {importResult.imported} records successfully into PostgreSQL.</span>
          </div>
          {importResult.errors.length > 0 && (
            <ul className="text-xs text-amber-800 list-disc pl-5 pt-1">
              {importResult.errors.slice(0, 6).map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Quick Add / Update Any Record */}
      <form onSubmit={handleQuickSubmit} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900">Quick Add Record</h2>
            <p className="text-xs text-slate-500">
              Select a record type and save directly to PostgreSQL without preparing a CSV file.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {(
                [
                  { id: 'customers', label: 'Customer' },
                  { id: 'products', label: 'Product' },
                  { id: 'inventory', label: 'Inventory' },
                  { id: 'transactions', label: 'Transaction' },
                  { id: 'promotions', label: 'Promotion' },
                ] as Array<{ id: EntityType; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setQuickTab(tab.id);
                    setError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    quickTab === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={submittingQuick}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <PlusCircle className="w-4 h-4" />
              <span>
                {submittingQuick
                  ? 'Saving...'
                  : quickTab === 'inventory'
                    ? 'Update Stock'
                    : `Save ${quickTab.slice(0, -1).replace(/^\w/, (c) => c.toUpperCase())}`}
              </span>
            </button>
          </div>
        </div>

        {quickTab === 'customers' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <label className="block text-xs text-slate-600">
              Full Name *
              <input
                required
                type="text"
                placeholder="e.g. Jordan Rivera"
                value={customerForm.name}
                onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                className={inputClass}
              />
            </label>
            <label className="block text-xs text-slate-600">
              Email
              <input
                type="email"
                placeholder="jordan@example.com"
                value={customerForm.email}
                onChange={(e) => setCustomerForm({ ...customerForm, email: e.target.value })}
                className={inputClass}
              />
            </label>
            <label className="block text-xs text-slate-600">
              Location *
              <input
                required
                type="text"
                placeholder="e.g. Austin, TX"
                value={customerForm.location}
                onChange={(e) => setCustomerForm({ ...customerForm, location: e.target.value })}
                className={inputClass}
              />
            </label>
            <label className="block text-xs text-slate-600">
              Preferred Category *
              <select
                value={customerForm.preferredCategory}
                onChange={(e) => setCustomerForm({ ...customerForm, preferredCategory: e.target.value })}
                className={inputClass}
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-600">
              Total Purchases
              <input
                type="number"
                min={0}
                value={customerForm.totalPurchases}
                onChange={(e) => setCustomerForm({ ...customerForm, totalPurchases: Number(e.target.value) })}
                className={`${inputClass} tabular-nums`}
              />
            </label>
            <label className="block text-xs text-slate-600">
              Total Spend ($)
              <input
                type="number"
                min={0}
                step="0.01"
                value={customerForm.totalSpending}
                onChange={(e) => setCustomerForm({ ...customerForm, totalSpending: Number(e.target.value) })}
                className={`${inputClass} tabular-nums`}
              />
            </label>
          </div>
        )}

        {quickTab === 'products' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <label className="block text-xs text-slate-600">
              SKU (optional)
              <input
                type="text"
                placeholder="Auto if blank"
                value={productForm.sku}
                onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })}
                className={inputClass}
              />
            </label>
            <label className="block text-xs text-slate-600 lg:col-span-2">
              Product Name *
              <input
                required
                type="text"
                placeholder="e.g. Studio Wireless Speaker"
                value={productForm.name}
                onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                className={inputClass}
              />
            </label>
            <label className="block text-xs text-slate-600">
              Category *
              <select
                value={productForm.categoryName}
                onChange={(e) => setProductForm({ ...productForm, categoryName: e.target.value })}
                className={inputClass}
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-600">
              Selling Price ($) *
              <input
                required
                type="number"
                min={1}
                step="0.01"
                value={productForm.sellingPrice}
                onChange={(e) => setProductForm({ ...productForm, sellingPrice: Number(e.target.value) })}
                className={`${inputClass} tabular-nums`}
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs text-slate-600">
                Cost ($) *
                <input
                  required
                  type="number"
                  min={0}
                  step="0.01"
                  value={productForm.costPrice}
                  onChange={(e) => setProductForm({ ...productForm, costPrice: Number(e.target.value) })}
                  className={`${inputClass} tabular-nums`}
                />
              </label>
              <label className="block text-xs text-slate-600">
                Stock *
                <input
                  required
                  type="number"
                  min={0}
                  value={productForm.availableStock}
                  onChange={(e) => setProductForm({ ...productForm, availableStock: Number(e.target.value) })}
                  className={`${inputClass} tabular-nums`}
                />
              </label>
            </div>
          </div>
        )}

        {quickTab === 'inventory' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block text-xs text-slate-600">
              Select Product *
              <select
                required
                value={inventoryForm.productId}
                onChange={(e) => handleInventoryProductSelect(e.target.value)}
                className={inputClass}
              >
                {productOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-600">
              Available Stock (units) *
              <input
                required
                type="number"
                min={0}
                value={inventoryForm.availableStock}
                onChange={(e) => setInventoryForm({ ...inventoryForm, availableStock: Number(e.target.value) })}
                className={`${inputClass} tabular-nums`}
              />
            </label>
            <label className="block text-xs text-slate-600">
              Low-Stock Reorder Level *
              <input
                required
                type="number"
                min={1}
                value={inventoryForm.reorderLevel}
                onChange={(e) => setInventoryForm({ ...inventoryForm, reorderLevel: Number(e.target.value) })}
                className={`${inputClass} tabular-nums`}
              />
            </label>
            <label className="block text-xs text-slate-600">
              Excess Stock Threshold *
              <input
                required
                type="number"
                min={10}
                value={inventoryForm.excessThreshold}
                onChange={(e) => setInventoryForm({ ...inventoryForm, excessThreshold: Number(e.target.value) })}
                className={`${inputClass} tabular-nums`}
              />
            </label>
          </div>
        )}

        {quickTab === 'transactions' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <label className="block text-xs text-slate-600">
              Customer *
              <select
                required
                value={txForm.customerId}
                onChange={(e) => setTxForm({ ...txForm, customerId: e.target.value })}
                className={inputClass}
              >
                {customerOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.externalId} · {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-600 lg:col-span-2">
              Product *
              <select
                required
                value={txForm.productId}
                onChange={(e) => setTxForm({ ...txForm, productId: e.target.value })}
                className={inputClass}
              >
                {productOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.name} (${p.sellingPrice})
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-600">
              Quantity *
              <input
                required
                type="number"
                min={1}
                value={txForm.quantity}
                onChange={(e) => setTxForm({ ...txForm, quantity: Number(e.target.value) })}
                className={`${inputClass} tabular-nums`}
              />
            </label>
            <label className="block text-xs text-slate-600">
              Discount (%)
              <input
                type="number"
                min={0}
                max={90}
                value={txForm.discountPct}
                onChange={(e) => setTxForm({ ...txForm, discountPct: Number(e.target.value) })}
                className={`${inputClass} tabular-nums`}
              />
            </label>
            <label className="block text-xs text-slate-600">
              Date & Channel
              <div className="mt-1 grid grid-cols-2 gap-1.5">
                <input
                  required
                  type="date"
                  value={txForm.transactionDate}
                  onChange={(e) => setTxForm({ ...txForm, transactionDate: e.target.value })}
                  className="px-2 py-2 text-xs text-slate-900 border border-slate-200 rounded-lg bg-white"
                />
                <select
                  value={txForm.channel}
                  onChange={(e) => setTxForm({ ...txForm, channel: e.target.value })}
                  className="px-2 py-2 text-xs text-slate-900 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Online">Online</option>
                  <option value="Mobile App">App</option>
                  <option value="In-Store">Store</option>
                </select>
              </div>
            </label>
          </div>
        )}

        {quickTab === 'promotions' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <label className="block text-xs text-slate-600 lg:col-span-2">
              Promotion Name *
              <input
                required
                type="text"
                placeholder="e.g. Holiday Clearance Event"
                value={promoForm.name}
                onChange={(e) => setPromoForm({ ...promoForm, name: e.target.value })}
                className={inputClass}
              />
            </label>
            <label className="block text-xs text-slate-600">
              Product (optional)
              <select
                value={promoForm.productId}
                onChange={(e) => setPromoForm({ ...promoForm, productId: e.target.value })}
                className={inputClass}
              >
                <option value="">All / General</option>
                {productOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-600">
              Target Segment *
              <select
                value={promoForm.targetSegment}
                onChange={(e) => setPromoForm({ ...promoForm, targetSegment: e.target.value })}
                className={inputClass}
              >
                {SEGMENTS.map((seg) => (
                  <option key={seg} value={seg}>
                    {seg}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs text-slate-600">
                Discount % *
                <input
                  required
                  type="number"
                  min={1}
                  max={90}
                  value={promoForm.discountPct}
                  onChange={(e) => setPromoForm({ ...promoForm, discountPct: Number(e.target.value) })}
                  className={`${inputClass} tabular-nums`}
                />
              </label>
              <label className="block text-xs text-slate-600">
                Uplift %
                <input
                  type="number"
                  min={0}
                  value={promoForm.historicalUpliftPct}
                  onChange={(e) => setPromoForm({ ...promoForm, historicalUpliftPct: Number(e.target.value) })}
                  className={`${inputClass} tabular-nums`}
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs text-slate-600">
                Start Date *
                <input
                  required
                  type="date"
                  value={promoForm.startDate}
                  onChange={(e) => setPromoForm({ ...promoForm, startDate: e.target.value })}
                  className="mt-1 w-full px-2 py-2 text-xs text-slate-900 border border-slate-200 rounded-lg bg-white"
                />
              </label>
              <label className="block text-xs text-slate-600">
                End Date *
                <input
                  required
                  type="date"
                  value={promoForm.endDate}
                  onChange={(e) => setPromoForm({ ...promoForm, endDate: e.target.value })}
                  className="mt-1 w-full px-2 py-2 text-xs text-slate-900 border border-slate-200 rounded-lg bg-white"
                />
              </label>
            </div>
          </div>
        )}
      </form>

      {/* Bulk CSV Upload */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Upload Controls */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-display font-semibold text-slate-900">1. Select Dataset Type & Upload CSV</h2>

          <div className="space-y-2">
            {(['customers', 'products', 'inventory', 'transactions', 'promotions'] as EntityType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setEntityType(t);
                  setParsedRows([]);
                  setValidationIssues([]);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium capitalize flex items-center justify-between ${
                  entityType === t
                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                    : 'border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{t}</span>
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDownloadTemplate(t);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline"
                >
                  <Download className="w-3.5 h-3.5" /> Template
                </span>
              </button>
            ))}
          </div>

          <label className="block border-2 border-dashed border-slate-300 rounded-xl p-6 text-center cursor-pointer hover:border-indigo-400 transition-colors">
            <Upload className="w-6 h-6 text-slate-400 mx-auto mb-2" />
            <div className="text-sm font-medium text-slate-700">Choose {entityType}.csv file</div>
            <div className="text-xs text-slate-500 mt-1">
              Required: {REQUIRED_COLUMNS[entityType].join(', ')}
            </div>
            <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
          </label>
        </div>

        {/* Validation & Preview */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-display font-semibold text-slate-900">
              2. Validation Summary & Data Preview
            </h2>
            {parsedRows.length > 0 && (
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={importing || validationIssues.some((i) => i.startsWith('Missing required column'))}
                className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
              >
                {importing ? 'Importing...' : `Confirm Import (${parsedRows.length} rows)`}
              </button>
            )}
          </div>

          {parsedRows.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Upload a CSV file on the left to inspect column validation, missing values, and duplicate keys.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="p-3 bg-slate-50 rounded-lg">
                  <div className="text-slate-500">Parsed Rows</div>
                  <div className="text-lg font-bold tabular-nums">{parsedRows.length}</div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg">
                  <div className="text-slate-500">Missing Required Cells</div>
                  <div className={`text-lg font-bold tabular-nums ${missingCount > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                    {missingCount}
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg">
                  <div className="text-slate-500">Duplicate Keys</div>
                  <div className={`text-lg font-bold tabular-nums ${duplicateCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                    {duplicateCount}
                  </div>
                </div>
              </div>

              {validationIssues.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-800 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertCircle className="w-4 h-4" />
                    <span>Validation Warnings</span>
                  </div>
                  <ul className="list-disc pl-5">
                    {validationIssues.map((iss, idx) => (
                      <li key={idx}>{iss}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                    <tr>
                      {columns.map((c) => (
                        <th key={c} className="py-2 px-3 font-medium">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedRows.slice(0, 8).map((row, rIdx) => (
                      <tr key={rIdx}>
                        {columns.map((c) => (
                          <td key={c} className="py-2 px-3 text-slate-700 whitespace-nowrap">
                            {String(row[c] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
