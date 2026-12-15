import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Papa from 'papaparse';
import { AlertCircle, CheckCircle2, FileSpreadsheet, Play } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api.ts';

type KagglePreset = 'auto' | 'superstore' | 'online_retail' | 'retail_inventory';

type TargetField =
  | 'transactionId'
  | 'transactionDate'
  | 'customerExternalId'
  | 'customerName'
  | 'location'
  | 'sku'
  | 'productName'
  | 'categoryName'
  | 'quantity'
  | 'unitPrice'
  | 'lineSales'
  | 'costPrice'
  | 'profit'
  | 'discountPct'
  | 'availableStock'
  | 'channel';

interface FieldSpec {
  key: TargetField;
  label: string;
  requiredHint?: string;
}

const FIELD_SPECS: FieldSpec[] = [
  { key: 'transactionId', label: 'Order / Invoice ID', requiredHint: 'Recommended' },
  { key: 'transactionDate', label: 'Order / Invoice Date' },
  { key: 'customerExternalId', label: 'Customer ID', requiredHint: 'Recommended' },
  { key: 'customerName', label: 'Customer Name' },
  { key: 'location', label: 'Country / State / Region' },
  { key: 'sku', label: 'Product SKU / ID *', requiredHint: 'Required' },
  { key: 'productName', label: 'Product Name / Description' },
  { key: 'categoryName', label: 'Category / Sub-Category' },
  { key: 'quantity', label: 'Quantity / Units Sold *', requiredHint: 'Required' },
  { key: 'unitPrice', label: 'Unit Price', requiredHint: 'Price or Sales' },
  { key: 'lineSales', label: 'Line Sales / Revenue', requiredHint: 'Price or Sales' },
  { key: 'costPrice', label: 'Cost Price' },
  { key: 'profit', label: 'Line Profit' },
  { key: 'discountPct', label: 'Discount (% or 0.x)' },
  { key: 'availableStock', label: 'Available Inventory' },
  { key: 'channel', label: 'Sales Channel / Ship Mode' },
];

const FIELD_ALIASES: Record<TargetField, string[]> = {
  transactionId: ['order id', 'invoiceno', 'invoice no', 'invoice', 'transaction id', 'txn id', 'orderid', 'external_id'],
  transactionDate: ['order date', 'invoicedate', 'invoice date', 'transaction date', 'transaction_date', 'date', 'orderdate'],
  customerExternalId: ['customer id', 'customerid', 'cust id', 'customer_external_id', 'buyer id', 'user id', 'store id'],
  customerName: ['customer name', 'customername', 'buyer name', 'client name', 'customer'],
  location: ['country', 'state', 'city', 'region', 'location', 'market', 'store location'],
  sku: ['product id', 'stockcode', 'stock code', 'sku', 'product_sku', 'item id', 'item code', 'productid'],
  productName: ['product name', 'description', 'productname', 'item name', 'title', 'name'],
  categoryName: ['category', 'category_name', 'sub-category', 'subcategory', 'product category', 'department'],
  quantity: ['quantity', 'qty', 'units sold', 'units', 'order quantity', 'count'],
  unitPrice: ['unitprice', 'unit price', 'unit_price', 'price', 'selling price', 'selling_price', 'rate'],
  lineSales: ['sales', 'total', 'revenue', 'line total', 'line_total', 'amount', 'total amount', 'total_amount'],
  costPrice: ['cost price', 'cost_price', 'cost', 'unit cost'],
  profit: ['profit', 'net profit', 'gross profit'],
  discountPct: ['discount', 'discount pct', 'discount_pct', 'discount %', 'promo discount'],
  availableStock: ['inventory level', 'available stock', 'available_stock', 'stock', 'inventory', 'stock on hand'],
  channel: ['ship mode', 'channel', 'sales channel', 'order channel'],
};

const PRESET_OVERRIDES: Record<Exclude<KagglePreset, 'auto'>, Partial<Record<TargetField, string[]>>> = {
  superstore: {
    transactionId: ['order id'],
    transactionDate: ['order date'],
    customerExternalId: ['customer id'],
    customerName: ['customer name'],
    location: ['state', 'city', 'region', 'country'],
    sku: ['product id'],
    productName: ['product name'],
    categoryName: ['category', 'sub-category'],
    quantity: ['quantity'],
    lineSales: ['sales'],
    profit: ['profit'],
    discountPct: ['discount'],
    channel: ['ship mode'],
  },
  online_retail: {
    transactionId: ['invoiceno', 'invoice'],
    transactionDate: ['invoicedate'],
    customerExternalId: ['customerid', 'customer id'],
    location: ['country'],
    sku: ['stockcode'],
    productName: ['description'],
    quantity: ['quantity'],
    unitPrice: ['unitprice', 'price'],
  },
  retail_inventory: {
    transactionDate: ['date'],
    customerExternalId: ['store id'],
    location: ['region', 'store id'],
    sku: ['product id'],
    categoryName: ['category'],
    quantity: ['units sold'],
    unitPrice: ['price'],
    discountPct: ['discount'],
    availableStock: ['inventory level'],
  },
};

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

function detectMapping(headers: string[], preset: KagglePreset): Partial<Record<TargetField, string>> {
  const normToRaw = new Map<string, string>();
  for (const h of headers) {
    normToRaw.set(normalizeHeader(h), h);
  }

  const out: Partial<Record<TargetField, string>> = {};
  const overrides = preset === 'auto' ? {} : PRESET_OVERRIDES[preset];

  for (const spec of FIELD_SPECS) {
    const candidates = [...(overrides[spec.key] ?? []), ...FIELD_ALIASES[spec.key]];
    let matched: string | undefined;
    for (const cand of candidates) {
      const exact = normToRaw.get(cand);
      if (exact) {
        matched = exact;
        break;
      }
    }
    if (!matched) {
      for (const cand of candidates) {
        const partial = headers.find((h) => normalizeHeader(h).includes(cand));
        if (partial) {
          matched = partial;
          break;
        }
      }
    }
    if (matched) out[spec.key] = matched;
  }

  return out;
}

function parseCleanNumber(val: unknown): number | undefined {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
  const cleaned = String(val).replace(/[$€£,\s%]/g, '').trim();
  if (!cleaned) return undefined;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

interface KaggleFinalizeSummary {
  customersUpdated: number;
  productsUpdated: number;
  silhouetteScore: number;
  forecastsComputed: number;
  affinityRulesFound: number;
  recommendationsGenerated: number;
}

export default function KaggleDatasetImporter({ onImportComplete }: { onImportComplete: () => Promise<void> | void }) {
  const [preset, setPreset] = useState<KagglePreset>('auto');
  const [fileName, setFileName] = useState<string>('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Array<Record<string, unknown>>>([]);
  const [mapping, setMapping] = useState<Partial<Record<TargetField, string>>>({});

  const [importMode, setImportMode] = useState<'replace' | 'merge'>('replace');
  const [rowLimit, setRowLimit] = useState<number>(2000);
  const [defaultStock, setDefaultStock] = useState<number>(120);
  const [defaultMarginFallback, setDefaultMarginFallback] = useState<number>(35);

  const [running, setRunning] = useState(false);
  const [progressText, setProgressText] = useState<string>('');
  const [progressPct, setProgressPct] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{
    importedRows: number;
    skippedRows: number;
    ml: KaggleFinalizeSummary;
  } | null>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setSummary(null);
    setFileName(file.name);

    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const parsed = results.data ?? [];
        const cols = results.meta.fields ?? [];
        setHeaders(cols);
        setRawRows(parsed);
        setMapping(detectMapping(cols, preset));
      },
      error: (err) => {
        setError(`Could not parse CSV file: ${err.message}`);
      },
    });
  };

  const handlePresetChange = (next: KagglePreset) => {
    setPreset(next);
    if (headers.length > 0) {
      setMapping(detectMapping(headers, next));
    }
  };

  const mapSingleRow = (row: Record<string, unknown>, idx: number) => {
    const getStr = (f: TargetField) => {
      const col = mapping[f];
      return col ? String(row[col] ?? '').trim() : '';
    };
    const getNum = (f: TargetField) => {
      const col = mapping[f];
      return col ? parseCleanNumber(row[col]) : undefined;
    };

    const sku = getStr('sku');
    const location = getStr('location') || 'Unknown';
    const rawCust = getStr('customerExternalId');
    const rawTx = getStr('transactionId');
    const txDate = getStr('transactionDate') || new Date().toISOString().slice(0, 10);

    return {
      transactionId: rawTx || `KGL-${txDate}-${idx + 1}`,
      transactionDate: txDate,
      customerExternalId: rawCust || (location !== 'Unknown' ? `CUST-${location.slice(0, 18)}` : 'GUEST-001'),
      customerName: getStr('customerName') || (rawCust ? `Customer ${rawCust}` : `Shopper (${location})`),
      location,
      sku,
      productName: getStr('productName') || (sku ? `Item ${sku}` : ''),
      categoryName: getStr('categoryName') || 'General Retail',
      quantity: getNum('quantity') ?? 0,
      unitPrice: getNum('unitPrice'),
      lineSales: getNum('lineSales'),
      costPrice: getNum('costPrice'),
      profit: getNum('profit'),
      discountPct: getNum('discountPct'),
      availableStock: getNum('availableStock'),
      channel: getStr('channel') || 'Online',
    };
  };

  const queuedCount = Math.min(rawRows.length, rowLimit);
  const missingRequiredMapping = !mapping.sku || !mapping.quantity || (!mapping.unitPrice && !mapping.lineSales);

  const previewRows = useMemo(() => {
    return rawRows.slice(0, 5).map((r, i) => mapSingleRow(r, i));
  }, [rawRows, mapping]);

  const handleStartImport = async () => {
    if (rawRows.length === 0 || missingRequiredMapping) return;

    try {
      setRunning(true);
      setError(null);
      setSummary(null);
      setProgressPct(4);

      const slice = rawRows.slice(0, rowLimit);
      const mapped = slice.map((r, i) => mapSingleRow(r, i));
      const BATCH_SIZE = 300;
      const totalBatches = Math.ceil(mapped.length / BATCH_SIZE);

      let totalImported = 0;
      let totalSkipped = 0;

      for (let b = 0; b < totalBatches; b++) {
        const chunk = mapped.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);
        setProgressText(
          `${importMode === 'replace' && b === 0 ? 'Clearing existing workspace & importing' : 'Importing'} batch ${b + 1} of ${totalBatches} (${chunk.length} rows)...`,
        );

        const res = await api.post<{ importedRows: number; skippedRows: number }>(
          '/data/import-kaggle',
          {
            resetExisting: importMode === 'replace' && b === 0,
            rows: chunk,
            defaultStock,
            defaultMarginFallback,
          },
          { timeout: 60000 },
        );

        totalImported += res.data.importedRows ?? 0;
        totalSkipped += res.data.skippedRows ?? 0;
        setProgressPct(Math.round(((b + 1) / totalBatches) * 72));
      }

      setProgressText('Recomputing customer RFM metrics & training K-Means, Random Forest, Apriori & Promotion Optimizer...');
      setProgressPct(85);

      const mlRes = await api.post<KaggleFinalizeSummary>(
        '/data/finalize-kaggle',
        { datasetLabel: fileName ? `Custom CSV (${fileName})` : 'Custom Kaggle / UCI CSV' },
        { timeout: 120000 },
      );

      setProgressPct(100);
      setProgressText('Completed');
      setSummary({
        importedRows: totalImported,
        skippedRows: totalSkipped,
        ml: mlRes.data,
      });

      await onImportComplete();
    } catch (err) {
      setError(extractErrorMessage(err, 'CSV dataset import failed.'));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h2 className="text-base font-display font-semibold text-slate-900">
            Upload Custom Kaggle or UCI CSV File
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Have your own external Kaggle Superstore, UCI Online Retail, or store POS CSV file? Upload it here to map columns and retrain every ML model.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          {(
            [
              { id: 'auto', label: 'Auto-Detect' },
              { id: 'superstore', label: 'Superstore' },
              { id: 'online_retail', label: 'Online Retail' },
              { id: 'retail_inventory', label: 'Retail Inventory' },
            ] as Array<{ id: KagglePreset; label: string }>
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handlePresetChange(p.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                preset === p.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}

      {summary && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>
                Custom CSV Imported ({summary.importedRows.toLocaleString()} line items committed
                {summary.skippedRows > 0 ? `, ${summary.skippedRows.toLocaleString()} skipped` : ''})
              </span>
            </div>
            <Link to="/" className="text-xs font-semibold text-indigo-700 hover:underline">
              Open Dashboard Overview
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
            <div className="bg-white border border-emerald-100 rounded-lg p-2.5">
              <div className="text-slate-500">Customers</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">{summary.ml.customersUpdated}</div>
            </div>
            <div className="bg-white border border-emerald-100 rounded-lg p-2.5">
              <div className="text-slate-500">Products / SKUs</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">{summary.ml.productsUpdated}</div>
            </div>
            <div className="bg-white border border-emerald-100 rounded-lg p-2.5">
              <div className="text-slate-500">Silhouette Score</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">{summary.ml.silhouetteScore.toFixed(3)}</div>
            </div>
            <div className="bg-white border border-emerald-100 rounded-lg p-2.5">
              <div className="text-slate-500">Forecasts Trained</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">{summary.ml.forecastsComputed}</div>
            </div>
            <div className="bg-white border border-emerald-100 rounded-lg p-2.5">
              <div className="text-slate-500">Apriori Rules</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">{summary.ml.affinityRulesFound}</div>
            </div>
            <div className="bg-white border border-emerald-100 rounded-lg p-2.5">
              <div className="text-slate-500">AI Promotions</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">{summary.ml.recommendationsGenerated}</div>
            </div>
          </div>
        </div>
      )}

      <label className="flex flex-col sm:flex-row items-center justify-between gap-4 border-2 border-dashed border-slate-300 rounded-xl px-5 py-4 cursor-pointer hover:border-indigo-400 transition-colors">
        <div className="flex items-center gap-3">
          <FileSpreadsheet className="w-7 h-7 text-indigo-500 shrink-0" />
          <div>
            <div className="text-sm font-medium text-slate-800">
              {fileName ? `${fileName} (${rawRows.length.toLocaleString()} rows parsed)` : 'Choose an external Kaggle or UCI .csv file'}
            </div>
            <div className="text-xs text-slate-500">
              Handles decimal discounts (0.2 → 20%), currency strings, and derives Cost Price from Profit or default Margin %
            </div>
          </div>
        </div>
        <span className="px-3 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg whitespace-nowrap">
          {fileName ? 'Change CSV' : 'Select CSV File'}
        </span>
        <input type="file" accept=".csv,text/csv" onChange={handleFileSelect} className="hidden" />
      </label>

      {rawRows.length > 0 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-xl">
            <label className="block text-xs text-slate-600">
              Workspace Mode
              <select
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as 'replace' | 'merge')}
                className="mt-1 w-full px-3 py-2 text-xs text-slate-900 border border-slate-200 rounded-lg bg-white"
              >
                <option value="replace">Replace current data with CSV dataset</option>
                <option value="merge">Merge rows into existing workspace</option>
              </select>
            </label>

            <label className="block text-xs text-slate-600">
              Rows to Import ({rawRows.length.toLocaleString()} available)
              <select
                value={rowLimit}
                onChange={(e) => setRowLimit(Number(e.target.value))}
                className="mt-1 w-full px-3 py-2 text-xs text-slate-900 border border-slate-200 rounded-lg bg-white tabular-nums"
              >
                <option value={500}>First 500 rows (Fastest)</option>
                <option value={2000}>First 2,000 rows (Recommended)</option>
                <option value={5000}>First 5,000 rows</option>
                <option value={15000}>Up to 15,000 rows</option>
              </select>
            </label>

            <label className="block text-xs text-slate-600">
              Default Stock (if no stock column)
              <input
                type="number"
                min={0}
                max={100000}
                value={defaultStock}
                onChange={(e) => setDefaultStock(Number(e.target.value))}
                className="mt-1 w-full px-3 py-2 text-xs text-slate-900 border border-slate-200 rounded-lg bg-white tabular-nums"
              />
            </label>

            <label className="block text-xs text-slate-600">
              Default Margin % (if no Cost/Profit)
              <input
                type="number"
                min={5}
                max={90}
                value={defaultMarginFallback}
                onChange={(e) => setDefaultMarginFallback(Number(e.target.value))}
                className="mt-1 w-full px-3 py-2 text-xs text-slate-900 border border-slate-200 rounded-lg bg-white tabular-nums"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-700">
                Column Mapping ({Object.values(mapping).filter(Boolean).length} of {FIELD_SPECS.length} fields mapped)
              </h3>
              {missingRequiredMapping && (
                <span className="inline-flex items-center gap-1 text-xs text-red-600 font-medium">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Map Product SKU, Quantity, and either Unit Price or Line Sales to proceed.
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {FIELD_SPECS.map((spec) => {
                const selected = mapping[spec.key] ?? '';
                return (
                  <label key={spec.key} className="block text-xs text-slate-600">
                    <span className="flex items-center justify-between">
                      <span className={spec.requiredHint === 'Required' ? 'font-medium text-slate-900' : ''}>
                        {spec.label}
                      </span>
                      {spec.requiredHint && <span className="text-[11px] text-slate-400">{spec.requiredHint}</span>}
                    </span>
                    <select
                      value={selected}
                      onChange={(e) =>
                        setMapping((prev) => ({
                          ...prev,
                          [spec.key]: e.target.value || undefined,
                        }))
                      }
                      className={`mt-1 w-full px-2.5 py-1.5 text-xs rounded-lg border bg-white ${
                        selected ? 'border-indigo-300 text-slate-900' : 'border-slate-200 text-slate-500'
                      }`}
                    >
                      <option value="">-- Not mapped --</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">Mapped Preview (First 5 Rows)</h3>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <tr>
                    <th className="py-2 px-3 font-medium">Order ID</th>
                    <th className="py-2 px-3 font-medium">Date</th>
                    <th className="py-2 px-3 font-medium">Customer</th>
                    <th className="py-2 px-3 font-medium">SKU</th>
                    <th className="py-2 px-3 font-medium">Product</th>
                    <th className="py-2 px-3 font-medium">Category</th>
                    <th className="py-2 px-3 font-medium text-right">Qty</th>
                    <th className="py-2 px-3 font-medium text-right">Unit Price / Sales</th>
                    <th className="py-2 px-3 font-medium text-right">Disc</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewRows.map((row, idx) => (
                    <tr key={idx}>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap">{row.transactionId}</td>
                      <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{row.transactionDate}</td>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                        {row.customerName} <span className="text-slate-400">({row.location})</span>
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">{row.sku || '—'}</td>
                      <td className="py-2 px-3 text-slate-800 max-w-[200px] truncate">{row.productName || '—'}</td>
                      <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{row.categoryName}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{row.quantity}</td>
                      <td className="py-2 px-3 text-right tabular-nums">
                        {row.unitPrice !== undefined
                          ? `$${row.unitPrice.toFixed(2)}`
                          : row.lineSales !== undefined
                            ? `$${row.lineSales.toFixed(2)} total`
                            : '—'}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">
                        {row.discountPct !== undefined ? `${row.discountPct}` : '0'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
            <div className="flex-1">
              {running && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-700">
                    <span>{progressText}</span>
                    <span className="font-semibold tabular-nums">{progressPct}%</span>
                  </div>
                  <progress value={progressPct} max={100} className="w-full h-2 rounded-lg overflow-hidden accent-indigo-600" />
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={running || missingRequiredMapping || queuedCount === 0}
              onClick={handleStartImport}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Play className="w-4 h-4" />
              <span>
                {running
                  ? 'Importing & Training ML...'
                  : `Import ${queuedCount.toLocaleString()} Rows & Run ML Pipeline`}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
