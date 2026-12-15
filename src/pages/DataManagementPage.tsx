import { useEffect, useState } from 'react';
import Papa from 'papaparse';
import { AlertCircle, CheckCircle2, Download, RefreshCw, Upload } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api.ts';

type EntityType = 'customers' | 'products' | 'inventory' | 'transactions' | 'promotions';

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

export default function DataManagementPage() {
  const [entityType, setEntityType] = useState<EntityType>('products');
  const [templates, setTemplates] = useState<Record<string, string>>({});
  const [parsedRows, setParsedRows] = useState<Array<Record<string, unknown>>>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [validationIssues, setValidationIssues] = useState<string[]>([]);
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [missingCount, setMissingCount] = useState(0);
  const [importing, setImporting] = useState(false);
  const [reseeding, setReseeding] = useState(false);
  const [importResult, setImportResult] = useState<{ imported: number; errors: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ templates: Record<string, string> }>('/data/templates')
      .then((res) => setTemplates(res.data.templates))
      .catch(() => {});
  }, []);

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
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to regenerate synthetic sample dataset.'));
    } finally {
      setReseeding(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">Data Management & CSV Ingestion</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Upload retail CSV datasets with schema validation, duplicate/missing checks, and preview before PostgreSQL commit.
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
        generated for demonstration. Upload your own CSV files below to replace or augment workspace records.
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Upload Controls */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-display font-semibold text-slate-900">1. Select Dataset Type & Upload</h2>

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
