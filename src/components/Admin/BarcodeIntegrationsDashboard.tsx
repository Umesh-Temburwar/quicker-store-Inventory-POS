import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Barcode,
  CheckCircle2,
  Database,
  Globe,
  History,
  Layers,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  fetchBarcodeIntegrationsDashboard,
  fetchBarcodeLookupHistory,
  fetchUnknownBarcodesQueue,
  lookupBarcodeViaUniversalEngine,
  toggleBarcodeProviderEnabled,
} from '../../lib/barcodeService';
import { QuickProductRegisterModal } from '../Scanner/QuickProductRegisterModal';

interface ProviderStatusRow {
  id: string;
  displayName: string;
  licenseClass: string;
  sourceLicense: string;
  commercialAllowed: boolean;
  attributionRequired: boolean;
  attributionText: string | null;
  termsUrl: string | null;
  categoryScopes: string[];
  enabled: boolean;
  configured: boolean;
  commercialApproved: boolean;
  requiresApiKey: boolean;
  priority: number;
  circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  rateLimit: {
    perMinuteLimit: number | null;
    perMinuteUsed: number;
    dailyLimit: number | null;
    dailyUsed: number;
    monthlyLimit: number | null;
    monthlyUsed: number;
    remainingQuota: number | null;
    isRateLimited: boolean;
    resetAt: string | null;
  };
  metrics: {
    totalCalls: number;
    successCount: number;
    hitCount: number;
    errorCount: number;
    avgLatencyMs: number;
    lastSuccessAt: string | null;
    lastErrorAt: string | null;
    lastErrorMessage: string | null;
  };
}

interface IntegrationsDashboardData {
  summary: {
    totalSearches: number;
    successfulLookups: number;
    failedLookups: number;
    internalHits: number;
    externalHits: number;
    cacheHits: number;
    cachedProductCount: number;
    unknownBarcodeCount: number;
  };
  providers: ProviderStatusRow[];
  providerMatrix: Array<{
    id: string;
    displayName: string;
    baseUrl: string;
    licenseClass: string;
    sourceLicense: string;
    commercialAllowed: boolean;
    redistributionAllowed: boolean;
    attributionRequired: boolean;
    status: string;
    perMinuteLimit: number | null;
    dailyLimit: number | null;
    monthlyLimit: number | null;
    notes: string;
  }>;
}

interface HistoryRow {
  id: string;
  raw_barcode: string;
  normalized_barcode: string;
  symbology: string;
  matched_scope: string;
  provider_id: string | null;
  cache_hit: boolean;
  found: boolean;
  confidence_score: number;
  response_time_ms: number;
  created_at: string;
}

interface UnknownRow {
  raw_barcode: string;
  normalized_barcode: string;
  symbology: string;
  industry_hint: string | null;
  scan_count: number;
  status: string;
  last_seen_at: string;
}

type DashboardTab = 'providers' | 'history' | 'unknown' | 'matrix';

export const BarcodeIntegrationsDashboard: React.FC = () => {
  const { activeWorkspace } = useWorkspace();
  const storeId = activeWorkspace?.store_id;

  const [tab, setTab] = useState<DashboardTab>('providers');
  const [data, setData] = useState<IntegrationsDashboardData | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [unknownList, setUnknownList] = useState<UnknownRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [testBarcode, setTestBarcode] = useState('');
  const [testIndustry, setTestIndustry] = useState('general_retail');
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    found: boolean;
    name?: string;
    brand?: string;
    source?: string;
    license?: string;
    confidence?: number;
    error?: string;
  } | null>(null);
  const [registerBarcode, setRegisterBarcode] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dash, hist, unk] = await Promise.all([
        fetchBarcodeIntegrationsDashboard(storeId),
        fetchBarcodeLookupHistory(storeId, 40),
        fetchUnknownBarcodesQueue(storeId, 40),
      ]);
      setData(dash);
      setHistory(hist);
      setUnknownList(unk);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach backend Barcode Engine');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleToggleProvider = async (provider: ProviderStatusRow) => {
    setTogglingId(provider.id);
    try {
      await toggleBarcodeProviderEnabled(provider.id, !provider.enabled);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update provider');
    } finally {
      setTogglingId(null);
    }
  };

  const handleLiveLookupTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = testBarcode.trim();
    if (!clean) return;
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await lookupBarcodeViaUniversalEngine(clean, {
        industry: testIndustry,
        storeId,
        preferExternal: true,
      });
      setTestResult(
        res.found && res.product
          ? {
              found: true,
              name: res.product.name,
              brand: res.product.brand,
              source: res.externalSource || res.source,
              license: res.externalLicense,
              confidence: res.confidenceScore,
            }
          : {
              found: false,
              error: res.backendError
                ? `${res.backendError}${res.backendHttpStatus ? ` (HTTP ${res.backendHttpStatus})` : ''}`
                : 'No external database matched this barcode.',
            }
      );
      await loadAll();
    } finally {
      setIsTesting(false);
    }
  };

  const summary = data?.summary;

  return (
    <div className="space-y-4 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white dark:bg-[#131F1B] p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-[#24352F] shadow-xs">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Globe className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
              Universal Barcode Database Engine
            </h1>
            <p className="text-xs text-slate-500 dark:text-[#8FA69C]">
              Multi-industry product lookup across internal catalogue, open databases, pharma, books &amp; licensed APIs
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="h-10 px-4 rounded-xl bg-slate-100 dark:bg-[#1A2A25] hover:bg-slate-200 dark:hover:bg-[#223630] border border-slate-200 dark:border-[#24352F] text-xs font-bold text-slate-800 dark:text-white inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Telemetry</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Telemetry KPI Grid */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F]">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-[#8FA69C]">Total Searches</span>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
              {summary.totalSearches}
            </div>
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
              {summary.successfulLookups} hits · {summary.failedLookups} missed
            </span>
          </div>
          <div className="p-3.5 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F]">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-[#8FA69C]">Internal vs External</span>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
              {summary.internalHits} / {summary.externalHits}
            </div>
            <span className="text-[10px] text-slate-500 dark:text-[#8FA69C] font-semibold">
              Org + Global vs External APIs
            </span>
          </div>
          <div className="p-3.5 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F]">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-[#8FA69C]">Response Cache</span>
            <div className="text-xl font-black text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
              {summary.cachedProductCount}
            </div>
            <span className="text-[10px] text-slate-500 dark:text-[#8FA69C] font-semibold">
              {summary.cacheHits} runtime cache hits
            </span>
          </div>
          <div className="p-3.5 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F]">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-[#8FA69C]">Unknown Barcodes</span>
            <div className="text-xl font-black text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">
              {summary.unknownBarcodeCount}
            </div>
            <span className="text-[10px] text-slate-500 dark:text-[#8FA69C] font-semibold">
              Pending manual registration
            </span>
          </div>
        </div>
      )}

      {/* Live Lookup Tester */}
      <form
        onSubmit={handleLiveLookupTest}
        className="p-4 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] space-y-3"
      >
        <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
          <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>Test Barcode Lookup Across Eligible External Providers</span>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={testBarcode}
            onChange={(e) => setTestBarcode(e.target.value)}
            placeholder="Enter EAN-13, UPC-A, ISBN, GS1-128 or Digital Link URL..."
            className="flex-1 h-10 px-3 rounded-xl border border-slate-300 dark:border-[#24352F] bg-slate-50 dark:bg-[#1A2A25] text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <select
            value={testIndustry}
            onChange={(e) => setTestIndustry(e.target.value)}
            className="h-10 px-3 rounded-xl border border-slate-300 dark:border-[#24352F] bg-slate-50 dark:bg-[#1A2A25] text-xs font-bold text-slate-800 dark:text-white"
          >
            <option value="general_retail">General Retail</option>
            <option value="grocery">Grocery / FMCG</option>
            <option value="cosmetics">Cosmetics / Beauty</option>
            <option value="pharma">Medical / Pharmacy</option>
            <option value="books">Books / ISBN</option>
            <option value="electronics">Electronics / Electrical</option>
            <option value="auto_parts">Auto Spare Parts</option>
            <option value="hardware">Hardware / Construction</option>
            <option value="pet_food">Pet Food</option>
          </select>
          <button
            type="submit"
            disabled={isTesting || !testBarcode.trim()}
            className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            <Search className="w-4 h-4" />
            <span>{isTesting ? 'Looking up...' : 'Lookup'}</span>
          </button>
        </div>

        {testResult && (
          <div
            className={`p-3 rounded-xl border text-xs ${
              testResult.found
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
            }`}
          >
            {testResult.found ? (
              <div className="space-y-0.5">
                <div className="font-bold">
                  {testResult.name} {testResult.brand ? `(${testResult.brand})` : ''}
                </div>
                <div className="text-[11px] opacity-85">
                  Source: {testResult.source} · Confidence: {testResult.confidence}% · License: {testResult.license}
                </div>
              </div>
            ) : (
              <span>{testResult.error}</span>
            )}
          </div>
        )}
      </form>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'providers' as const, label: 'API Providers', icon: Activity },
          { id: 'history' as const, label: `Lookup History (${history.length})`, icon: History },
          { id: 'unknown' as const, label: `Unknown Barcodes (${unknownList.length})`, icon: Barcode },
          { id: 'matrix' as const, label: 'License Matrix', icon: ShieldCheck },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`h-10 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition ${
                active
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-white dark:bg-[#131F1B] text-slate-600 dark:text-[#8FA69C] border border-slate-200 dark:border-[#24352F] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Active Providers */}
      {tab === 'providers' && data && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.providers.map((p) => (
            <div
              key={p.id}
              className="p-4 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-sm text-slate-900 dark:text-white">{p.displayName}</h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-[#1A2A25] text-slate-700 dark:text-slate-300">
                      Class {p.licenseClass}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        p.circuitState === 'CLOSED'
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {p.circuitState}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] mt-0.5">{p.sourceLicense}</p>
                </div>

                <button
                  type="button"
                  disabled={togglingId === p.id}
                  onClick={() => void handleToggleProvider(p)}
                  className={`h-9 px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 transition ${
                    p.enabled
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-slate-100 dark:bg-[#1A2A25] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#24352F]'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{p.enabled ? 'Enabled' : 'Disabled'}</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1">
                {p.categoryScopes.slice(0, 6).map((scope) => (
                  <span
                    key={scope}
                    className="px-1.5 py-0.5 rounded bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-[10px] font-semibold text-slate-600 dark:text-[#8FA69C]"
                  >
                    {scope}
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-[#24352F] text-[11px]">
                <div>
                  <span className="text-slate-400 block">Calls / Hits</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                    {p.metrics.totalCalls} / {p.metrics.hitCount}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Avg Latency</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                    {p.metrics.avgLatencyMs} ms
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Quota Left</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                    {p.rateLimit.remainingQuota !== null ? p.rateLimit.remainingQuota : 'Not capped / headerless'}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-[#8FA69C]">
                <span>
                  Auth: {p.requiresApiKey ? (p.configured ? 'Configured (Backend Env)' : 'Key missing in backend .env') : 'Keyless'}
                </span>
                <span>{p.commercialApproved ? 'Commercial OK' : 'Restricted / Eval Only'}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tab 2: Lookup History */}
      {tab === 'history' && (
        <div className="bg-white dark:bg-[#131F1B] rounded-2xl border border-slate-200 dark:border-[#24352F] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-[#1A2A25] text-slate-600 dark:text-[#8FA69C] font-bold border-b border-slate-200 dark:border-[#24352F]">
              <tr>
                <th className="p-3">Barcode</th>
                <th className="p-3">Symbology</th>
                <th className="p-3">Scope</th>
                <th className="p-3">Provider</th>
                <th className="p-3">Confidence</th>
                <th className="p-3">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#24352F]">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-400">
                    No barcode lookups recorded in this session yet.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id}>
                    <td className="p-3 font-mono font-bold text-slate-900 dark:text-white">{h.normalized_barcode}</td>
                    <td className="p-3">{h.symbology}</td>
                    <td className="p-3">{h.matched_scope}</td>
                    <td className="p-3">{h.provider_id || '—'}</td>
                    <td className="p-3 tabular-nums">{h.confidence_score}%</td>
                    <td className="p-3 tabular-nums">{h.response_time_ms} ms</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 3: Unknown Barcodes Queue */}
      {tab === 'unknown' && (
        <div className="space-y-2">
          {unknownList.length === 0 ? (
            <div className="p-6 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] text-center text-xs text-slate-400">
              No unmatched barcodes in queue.
            </div>
          ) : (
            unknownList.map((u) => (
              <div
                key={u.normalized_barcode}
                className="p-3.5 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] flex items-center justify-between gap-3"
              >
                <div>
                  <div className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                    {u.normalized_barcode}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-[#8FA69C]">
                    {u.symbology} · Scanned {u.scan_count} time(s)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRegisterBarcode(u.normalized_barcode)}
                  className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>Register Product</span>
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 4: Verified Licensing Matrix */}
      {tab === 'matrix' && data && (
        <div className="bg-white dark:bg-[#131F1B] rounded-2xl border border-slate-200 dark:border-[#24352F] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-[#1A2A25] text-slate-600 dark:text-[#8FA69C] font-bold border-b border-slate-200 dark:border-[#24352F]">
              <tr>
                <th className="p-3">Provider</th>
                <th className="p-3">Class</th>
                <th className="p-3">Commercial</th>
                <th className="p-3">License &amp; Terms</th>
                <th className="p-3">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#24352F]">
              {data.providerMatrix.map((m) => (
                <tr key={m.id}>
                  <td className="p-3 font-bold text-slate-900 dark:text-white">{m.displayName}</td>
                  <td className="p-3 font-mono font-bold">{m.licenseClass}</td>
                  <td className="p-3">
                    {m.commercialAllowed ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Yes
                      </span>
                    ) : (
                      <span className="text-amber-700 dark:text-amber-400 font-bold">{m.status}</span>
                    )}
                  </td>
                  <td className="p-3">{m.sourceLicense}</td>
                  <td className="p-3 text-slate-500 dark:text-[#8FA69C]">{m.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {registerBarcode && (
        <QuickProductRegisterModal
          isOpen={Boolean(registerBarcode)}
          barcode={registerBarcode}
          mode="catalogue"
          onClose={() => setRegisterBarcode(null)}
          onProductCreated={() => {
            setRegisterBarcode(null);
            void loadAll();
          }}
        />
      )}
    </div>
  );
};
