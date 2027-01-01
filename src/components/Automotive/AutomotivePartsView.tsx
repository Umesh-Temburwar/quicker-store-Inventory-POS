import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  Car,
  CheckCircle2,
  Database,
  ExternalLink,
  Layers,
  PackagePlus,
  Plus,
  RefreshCw,
  ScanLine,
  Search,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  AUTOMOTIVE_CATEGORIES,
  AutomotiveCategory,
  AutomotiveDataSourceInfo,
  AutomotiveLookupResult,
  AutomotiveManufacturerInfo,
  AutomotiveProductResponse,
  NhtsaModelItem,
  NhtsaVinDecodeResult,
  decodeVinViaNhtsaBackend,
  fetchAutomotiveSources,
  fetchNhtsaModelsForMake,
  lookupAutomotivePart,
  registerAutomotivePart,
} from '../../lib/automotiveService';
import { BarcodeScannerModal } from '../Scanner/BarcodeScannerModal';
import { useHardwareBarcodeScanner } from '../../hooks/useHardwareBarcodeScanner';

type ActiveTab = 'lookup' | 'vin' | 'register' | 'sources';

interface FitmentDraft {
  make: string;
  model: string;
  variant: string;
  year_from: string;
  year_to: string;
  fitment_position: string;
}

interface CrossRefDraft {
  part_number: string;
  brand_name: string;
}

const emptyFitment = (): FitmentDraft => ({
  make: '',
  model: '',
  variant: '',
  year_from: '',
  year_to: '',
  fitment_position: '',
});

const statusBadge = (status: AutomotiveDataSourceInfo['status']) => {
  switch (status) {
    case 'active':
      return {
        label: 'FREE & Active',
        cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
      };
    case 'evaluation_only':
      return {
        label: 'Trial / Evaluation Only',
        cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800',
      };
    case 'commercial_license_required':
      return {
        label: 'Commercial License Required',
        cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800',
      };
    default:
      return {
        label: 'Reference Only (No Free API)',
        cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
      };
  }
};

export const AutomotivePartsView: React.FC = () => {
  const { refreshData } = useStore();
  const { activeWorkspace } = useWorkspace();
  const storeId = activeWorkspace?.store_id || undefined;

  const [activeTab, setActiveTab] = useState<ActiveTab>('lookup');

  // Lookup form state
  const [barcodeInput, setBarcodeInput] = useState('');
  const [oemInput, setOemInput] = useState('');
  const [mpnInput, setMpnInput] = useState('');
  const [manufacturerInput, setManufacturerInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<AutomotiveCategory | ''>('');
  const [queryInput, setQueryInput] = useState('');

  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<AutomotiveLookupResult | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  // Sources & reference manufacturers
  const [sources, setSources] = useState<AutomotiveDataSourceInfo[]>([]);
  const [manufacturers, setManufacturers] = useState<AutomotiveManufacturerInfo[]>([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesError, setSourcesError] = useState<string | null>(null);

  // VIN Decoder & NHTSA Make/Model state
  const [vinInput, setVinInput] = useState('');
  const [vinLoading, setVinLoading] = useState(false);
  const [vinError, setVinError] = useState<string | null>(null);
  const [vinResult, setVinResult] = useState<NhtsaVinDecodeResult | null>(null);

  const [makeSearch, setMakeSearch] = useState('Honda');
  const [makeYearSearch, setMakeYearSearch] = useState('');
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsList, setModelsList] = useState<NhtsaModelItem[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);

  // Register form state
  const [regBarcode, setRegBarcode] = useState('');
  const [regName, setRegName] = useState('');
  const [regBrand, setRegBrand] = useState('');
  const [regManufacturer, setRegManufacturer] = useState('');
  const [regPartNumber, setRegPartNumber] = useState('');
  const [regOemNumber, setRegOemNumber] = useState('');
  const [regCategory, setRegCategory] = useState<AutomotiveCategory>('Motorcycle Spare Parts');
  const [regIsOem, setRegIsOem] = useState(false);
  const [regImageUrl, setRegImageUrl] = useState('');
  const [regDescription, setRegDescription] = useState('');
  const [regPurchasePrice, setRegPurchasePrice] = useState('');
  const [regSellingPrice, setRegSellingPrice] = useState('');
  const [regQuantity, setRegQuantity] = useState('1');
  const [regUnit, setRegUnit] = useState('Piece');
  const [regSupplierName, setRegSupplierName] = useState('');
  const [regFitments, setRegFitments] = useState<FitmentDraft[]>([emptyFitment()]);
  const [regCrossRefs, setRegCrossRefs] = useState<CrossRefDraft[]>([]);

  const [isRegistering, setIsRegistering] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regSuccess, setRegSuccess] = useState<string | null>(null);

  const loadSources = useCallback(async () => {
    setSourcesLoading(true);
    setSourcesError(null);
    try {
      const data = await fetchAutomotiveSources(storeId);
      setSources(data.sources || []);
      setManufacturers(data.manufacturers || []);
    } catch (err) {
      setSourcesError(
        err instanceof Error ? err.message : 'Unable to load automotive data sources matrix.'
      );
    } finally {
      setSourcesLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    void loadSources();
  }, [loadSources]);

  const executeLookup = useCallback(
    async (overrides?: { barcode?: string }) => {
      const effectiveBarcode = (overrides?.barcode ?? barcodeInput).trim();
      if (
        !effectiveBarcode &&
        !oemInput.trim() &&
        !mpnInput.trim() &&
        !manufacturerInput.trim() &&
        !queryInput.trim()
      ) {
        setLookupError('Enter a Barcode, OEM number, Part/MPN number, Manufacturer, or keyword.');
        return;
      }

      setIsLookingUp(true);
      setLookupError(null);
      try {
        const res = await lookupAutomotivePart({
          barcode: effectiveBarcode || undefined,
          oem_number: oemInput.trim() || undefined,
          part_number: mpnInput.trim() || undefined,
          manufacturer: manufacturerInput.trim() || undefined,
          category: categoryInput || undefined,
          query: queryInput.trim() || undefined,
          store_id: storeId,
        });
        setLookupResult(res);
      } catch (err) {
        setLookupError(err instanceof Error ? err.message : 'Automotive part lookup failed');
      } finally {
        setIsLookingUp(false);
      }
    },
    [barcodeInput, oemInput, mpnInput, manufacturerInput, categoryInput, queryInput, storeId]
  );

  // Support USB / Bluetooth barcode guns inside Automotive Spare Parts view
  useHardwareBarcodeScanner({
    enabled: activeTab === 'lookup' && !isScannerOpen,
    onScan: (scanned) => {
      setBarcodeInput(scanned);
      void executeLookup({ barcode: scanned });
    },
  });

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeLookup();
  };

  const prefillRegistrationFromPart = (part?: AutomotiveProductResponse | null) => {
    setRegError(null);
    setRegSuccess(null);
    setRegBarcode(part?.barcode || barcodeInput.trim());
    setRegName(part?.product_name || '');
    setRegBrand(part?.brand || '');
    setRegManufacturer(part?.manufacturer || manufacturerInput.trim());
    setRegPartNumber(part?.part_number || mpnInput.trim());
    setRegOemNumber(part?.oem_number || oemInput.trim());
    if (
      part?.category &&
      (AUTOMOTIVE_CATEGORIES as readonly string[]).includes(part.category)
    ) {
      setRegCategory(part.category as AutomotiveCategory);
    } else if (categoryInput) {
      setRegCategory(categoryInput);
    }
    setRegImageUrl(part?.image_url || '');
    setRegDescription(part?.description || '');
    if (part?.compatible_vehicles && part.compatible_vehicles.length > 0) {
      setRegFitments(
        part.compatible_vehicles.map((v) => ({
          make: v.make || '',
          model: v.model || '',
          variant: v.variant || '',
          year_from: v.year_from != null ? String(v.year_from) : '',
          year_to: v.year_to != null ? String(v.year_to) : '',
          fitment_position: v.fitment_position || '',
        }))
      );
    } else {
      setRegFitments([emptyFitment()]);
    }
    setActiveTab('register');
  };

  const handleVinDecode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanVin = vinInput.trim().toUpperCase();
    if (!cleanVin) return;
    setVinLoading(true);
    setVinError(null);
    setVinResult(null);
    try {
      const decoded = await decodeVinViaNhtsaBackend(cleanVin);
      setVinResult(decoded);
      if (decoded.make) setMakeSearch(decoded.make);
    } catch (err) {
      setVinError(err instanceof Error ? err.message : 'VIN decode failed');
    } finally {
      setVinLoading(false);
    }
  };

  const handleFetchModels = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!makeSearch.trim()) return;
    setModelsLoading(true);
    setModelsError(null);
    try {
      const res = await fetchNhtsaModelsForMake(makeSearch.trim(), makeYearSearch.trim());
      setModelsList(res.models || []);
    } catch (err) {
      setModelsError(err instanceof Error ? err.message : 'Failed to load NHTSA models');
    } finally {
      setModelsLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim() || regName.trim().length < 2) {
      setRegError('Product name must be at least 2 characters.');
      return;
    }

    setIsRegistering(true);
    setRegError(null);
    setRegSuccess(null);

    try {
      const compatible_vehicles = regFitments
        .filter((f) => f.make.trim() && f.model.trim())
        .map((f) => ({
          make: f.make.trim(),
          model: f.model.trim(),
          variant: f.variant.trim() || undefined,
          year_from: f.year_from.trim() ? Number(f.year_from.trim()) : null,
          year_to: f.year_to.trim() ? Number(f.year_to.trim()) : null,
          fitment_position: f.fitment_position.trim() || null,
        }));

      const cross_references = regCrossRefs
        .filter((c) => c.part_number.trim())
        .map((c) => ({
          part_number: c.part_number.trim(),
          brand_name: c.brand_name.trim() || undefined,
        }));

      const purchaseNum = regPurchasePrice.trim() ? Number(regPurchasePrice) : undefined;
      const sellingNum = regSellingPrice.trim() ? Number(regSellingPrice) : undefined;
      const qtyNum = regQuantity.trim() ? Number(regQuantity) : undefined;

      const created = await registerAutomotivePart({
        barcode: regBarcode.trim() || undefined,
        product_name: regName.trim(),
        brand: regBrand.trim() || undefined,
        manufacturer: regManufacturer.trim() || undefined,
        part_number: regPartNumber.trim() || undefined,
        oem_number: regOemNumber.trim() || undefined,
        cross_references: cross_references.length > 0 ? cross_references : undefined,
        category: regCategory,
        is_oem: regIsOem,
        description: regDescription.trim() || undefined,
        image_url: regImageUrl.trim() || undefined,
        compatible_vehicles: compatible_vehicles.length > 0 ? compatible_vehicles : undefined,
        purchase_price: purchaseNum !== undefined && !Number.isNaN(purchaseNum) ? purchaseNum : undefined,
        selling_price:
          sellingNum !== undefined && !Number.isNaN(sellingNum) && sellingNum > 0
            ? sellingNum
            : undefined,
        quantity: qtyNum !== undefined && !Number.isNaN(qtyNum) ? qtyNum : undefined,
        unit: regUnit.trim() || undefined,
        supplier_name: regSupplierName.trim() || undefined,
        store_id: storeId,
      });

      setRegSuccess(
        `Saved "${created.automotivePart.product_name}"${
          created.productId ? ' and synced to shop inventory' : ''
        }.`
      );
      await refreshData();
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Failed to save automotive spare part');
    } finally {
      setIsRegistering(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-3 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold">
            <Wrench className="w-3.5 h-3.5" />
            <span>Quiker Automotive Spare Parts Engine</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-1">
            Automotive Spare Parts &amp; VIN Database
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-[#8FA69C]">
            Search by EAN/UPC barcode, OEM number, MPN, or manufacturer across 16 spare-part categories, decode VINs via NHTSA vPIC, and manage verified vehicle fitment.
          </p>
        </div>

        <button
          type="button"
          onClick={() => prefillRegistrationFromPart(null)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors"
        >
          <PackagePlus className="w-4 h-4" />
          <span>Register Auto Part</span>
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-[#24352F] pb-2">
        {(
          [
            { id: 'lookup', label: 'Part & Barcode Lookup', icon: Search },
            { id: 'vin', label: 'NHTSA VIN & Vehicle Finder', icon: Car },
            { id: 'register', label: 'Manual Registration & Fitment', icon: Plus },
            { id: 'sources', label: 'Free vs Paid APIs', icon: Database },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors ${
                active
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-white dark:bg-[#131F1B] text-slate-600 dark:text-[#B4C6BE] border border-slate-200 dark:border-[#24352F] hover:bg-slate-50 dark:hover:bg-[#1A2924]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PART & BARCODE LOOKUP */}
      {activeTab === 'lookup' && (
        <div className="space-y-4">
          <form
            onSubmit={handleLookupSubmit}
            className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                  Barcode (EAN / UPC / GTIN)
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    placeholder="e.g. 8901234567890"
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setIsScannerOpen(true)}
                    title="Scan Barcode with Camera"
                    className="px-3 py-2 rounded-xl bg-slate-900 dark:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <ScanLine className="w-4 h-4" />
                    <span className="sm:hidden">Scan</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                  OEM Number
                </label>
                <input
                  type="text"
                  value={oemInput}
                  onChange={(e) => setOemInput(e.target.value)}
                  placeholder="e.g. 17220-5R0-008"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                  Part / MPN Number
                </label>
                <input
                  type="text"
                  value={mpnInput}
                  onChange={(e) => setMpnInput(e.target.value)}
                  placeholder="e.g. F002H20361"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                  Manufacturer / OEM
                </label>
                <input
                  type="text"
                  list="auto-manufacturers-list"
                  value={manufacturerInput}
                  onChange={(e) => setManufacturerInput(e.target.value)}
                  placeholder="e.g. Hero MotoCorp, Bosch, Maruti Suzuki"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
                />
                <datalist id="auto-manufacturers-list">
                  {manufacturers.map((m) => (
                    <option key={m.name} value={m.name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                  Automotive Category (16)
                </label>
                <select
                  value={categoryInput}
                  onChange={(e) => setCategoryInput(e.target.value as AutomotiveCategory | '')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
                >
                  <option value="">All Automotive Categories</option>
                  {AUTOMOTIVE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                  Part Name / Keyword
                </label>
                <input
                  type="text"
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="e.g. Brake Pad, Spark Plug, Engine Oil"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-slate-500 dark:text-[#8FA69C]">
                USB &amp; Bluetooth barcode guns work automatically on this screen.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBarcodeInput('');
                    setOemInput('');
                    setMpnInput('');
                    setManufacturerInput('');
                    setCategoryInput('');
                    setQueryInput('');
                    setLookupResult(null);
                    setLookupError(null);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] text-xs font-bold text-slate-600 dark:text-[#B4C6BE]"
                >
                  Clear
                </button>
                <button
                  type="submit"
                  disabled={isLookingUp}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold disabled:opacity-60"
                >
                  {isLookingUp ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Search className="w-4 h-4" />
                  )}
                  <span>Lookup Spare Part</span>
                </button>
              </div>
            </div>
          </form>

          {lookupError && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{lookupError}</span>
            </div>
          )}

          {lookupResult && (
            <div className="space-y-4">
              {/* Transparency Strip */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D1613] border border-slate-200 dark:border-[#24352F] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-slate-800 dark:text-white">
                    Scope: {lookupResult.matchedScope}
                  </span>
                  {lookupResult.providersQueried.length > 0 && (
                    <span className="ml-2 text-slate-500 dark:text-[#8FA69C]">
                      · Queried: {lookupResult.providersQueried.join(', ')}
                    </span>
                  )}
                </div>
                {lookupResult.providersSkipped.length > 0 && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-300">
                    Skipped:{' '}
                    {lookupResult.providersSkipped
                      .map((p) => `${p.providerId} (${p.reason})`)
                      .join(', ')}
                  </div>
                )}
              </div>

              {lookupResult.note && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs">
                  {lookupResult.note}
                </div>
              )}

              {!lookupResult.found && (
                <div className="p-6 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] text-center space-y-3">
                  <Barcode className="w-10 h-10 mx-auto text-slate-400" />
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    Spare Part Not Found in Verified Free Sources
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-[#8FA69C] max-w-lg mx-auto">
                    Quiker never fabricates OEM numbers or vehicle compatibility. Register this spare part once into your shop catalog and shared automotive directory.
                  </p>
                  <button
                    type="button"
                    onClick={() => prefillRegistrationFromPart(null)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                  >
                    <PackagePlus className="w-4 h-4" />
                    <span>Register Unknown Spare Part Manually</span>
                  </button>
                </div>
              )}

              {lookupResult.found && lookupResult.matches.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {lookupResult.matches.map((part, idx) => (
                    <div
                      key={`${part.barcode || part.part_number || idx}`}
                      className="p-4 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] space-y-3 flex flex-col justify-between"
                    >
                      <div className="flex gap-3">
                        <div className="w-20 h-20 rounded-xl bg-slate-100 dark:bg-[#0D1613] border border-slate-200 dark:border-[#24352F] overflow-hidden flex items-center justify-center shrink-0">
                          {part.image_url ? (
                            <img
                              src={part.image_url}
                              alt={part.product_name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Wrench className="w-7 h-7 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                              {part.product_name}
                            </h3>
                            <span
                              className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                part.verified
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {part.verified ? 'Verified' : 'Unverified'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-600 dark:text-[#B4C6BE] flex flex-wrap gap-x-3 gap-y-0.5">
                            {part.brand && <span>Brand: <strong>{part.brand}</strong></span>}
                            {part.manufacturer && (
                              <span>Mfr: <strong>{part.manufacturer}</strong></span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-[#8FA69C] flex flex-wrap gap-x-3 gap-y-0.5">
                            {part.barcode && <span>Barcode: {part.barcode}</span>}
                            {part.oem_number && <span>OEM: {part.oem_number}</span>}
                            {part.part_number && <span>MPN: {part.part_number}</span>}
                          </div>
                          <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            {part.category}
                          </div>
                        </div>
                      </div>

                      {part.description && (
                        <p className="text-xs text-slate-600 dark:text-[#B4C6BE] line-clamp-2">
                          {part.description}
                        </p>
                      )}

                      {/* Vehicle Fitment (Strictly Real Data Only) */}
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D1613] border border-slate-200 dark:border-[#24352F]">
                        <div className="text-[11px] font-bold text-slate-700 dark:text-[#C5D5CD] mb-1 flex items-center gap-1.5">
                          <Car className="w-3.5 h-3.5" />
                          <span>Compatible Vehicles</span>
                        </div>
                        {part.compatible_vehicles.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {part.compatible_vehicles.map((v, vIdx) => (
                              <span
                                key={vIdx}
                                className="px-2 py-0.5 rounded-lg bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] text-[11px] text-slate-700 dark:text-[#D5E3DC]"
                              >
                                {v.make} {v.model}
                                {v.variant ? ` (${v.variant})` : ''}
                                {v.year_from ? ` ${v.year_from}-${v.year_to || 'Present'}` : ''}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500 dark:text-[#8FA69C]">
                            No verified vehicle fitment returned by this source.
                          </span>
                        )}
                      </div>

                      {/* Source Attribution & Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-[#1E2E28] text-[11px]">
                        <div className="text-slate-500 dark:text-[#8FA69C]">
                          Source: <strong className="text-slate-700 dark:text-white">{part.source}</strong>
                          {part.source_license ? ` · ${part.source_license}` : ''}
                        </div>
                        <button
                          type="button"
                          onClick={() => prefillRegistrationFromPart(part)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                        >
                          <PackagePlus className="w-3.5 h-3.5" />
                          <span>Save to Shop / Edit Pricing</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {lookupResult.crossReferences.length > 0 && (
                <div className="p-4 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] space-y-2">
                  <div className="text-xs font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-emerald-600" />
                    <span>Aftermarket Cross-References</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {lookupResult.crossReferences.map((cr, idx) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-[#0D1613] border border-slate-200 dark:border-[#24352F] text-xs font-mono text-slate-800 dark:text-white"
                      >
                        {cr.partNumber}
                        {cr.brand ? ` · ${cr.brand}` : ''} ({cr.referenceType})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: NHTSA vPIC VIN DECODER & MAKE/MODEL FINDER */}
      {activeTab === 'vin' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form
            onSubmit={handleVinDecode}
            className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] space-y-4"
          >
            <div>
              <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Car className="w-4 h-4 text-emerald-600" />
                <span>NHTSA vPIC Free VIN Decoder</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8FA69C] mt-0.5">
                Official U.S. DOT NHTSA public API (`DecodeVinValues`). Identifies vehicle Make, Model, Year &amp; Engine specs — not a spare-parts barcode lookup.
              </p>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                maxLength={17}
                value={vinInput}
                onChange={(e) => setVinInput(e.target.value.toUpperCase())}
                placeholder="Enter 17-char VIN (e.g. 1HGCM82633A004352)"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm font-mono text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                disabled={vinLoading}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-60"
              >
                {vinLoading ? 'Decoding...' : 'Decode VIN'}
              </button>
            </div>

            {vinError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200 text-xs font-semibold">
                {vinError}
              </div>
            )}

            {vinResult && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D1613] border border-slate-200 dark:border-[#24352F] space-y-2 text-xs">
                <div className="font-black text-sm text-slate-900 dark:text-white">
                  {vinResult.modelYear} {vinResult.make} {vinResult.model}
                </div>
                <div className="grid grid-cols-2 gap-2 text-slate-600 dark:text-[#B4C6BE]">
                  <div>Manufacturer: <strong>{vinResult.manufacturer || '—'}</strong></div>
                  <div>Type: <strong>{vinResult.vehicleType || '—'}</strong></div>
                  <div>Body Class: <strong>{vinResult.bodyClass || '—'}</strong></div>
                  <div>Engine (L): <strong>{vinResult.displacementL || '—'}</strong></div>
                  <div>Fuel: <strong>{vinResult.fuelTypePrimary || '—'}</strong></div>
                  <div>Plant: <strong>{vinResult.plantCountry || '—'}</strong></div>
                </div>
                <div className="text-[11px] text-amber-700 dark:text-amber-300 pt-1">
                  Source: {vinResult.source} ({vinResult.sourceLicense}) · Parts barcode DB:{' '}
                  {String(vinResult.isPartsBarcodeDatabase)}
                </div>
              </div>
            )}
          </form>

          <form
            onSubmit={handleFetchModels}
            className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] space-y-4"
          >
            <div>
              <h2 className="text-base font-black text-slate-900 dark:text-white">
                Vehicle Make &amp; Model Explorer (NHTSA)
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8FA69C] mt-0.5">
                Browse official vehicle models for fitment tagging (e.g. Honda, Suzuki, Yamaha, Ford, Hyundai).
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={makeSearch}
                onChange={(e) => setMakeSearch(e.target.value)}
                placeholder="Make (e.g. Honda)"
                className="flex-1 min-w-[140px] px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
              />
              <input
                type="text"
                value={makeYearSearch}
                onChange={(e) => setMakeYearSearch(e.target.value)}
                placeholder="Year (opt)"
                className="w-24 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                disabled={modelsLoading}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-emerald-700 text-white text-xs font-bold disabled:opacity-60"
              >
                {modelsLoading ? 'Loading...' : 'Load Models'}
              </button>
            </div>

            {modelsError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200 text-xs font-semibold">
                {modelsError}
              </div>
            )}

            {modelsList.length > 0 && (
              <div className="max-h-64 overflow-y-auto grid grid-cols-2 gap-1.5 pr-1">
                {modelsList.map((m) => (
                  <div
                    key={`${m.modelId}-${m.modelName}`}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0D1613] border border-slate-200 dark:border-[#24352F] text-xs text-slate-800 dark:text-white truncate"
                  >
                    {m.makeName} {m.modelName}
                  </div>
                ))}
              </div>
            )}
          </form>
        </div>
      )}

      {/* TAB 3: MANUAL REGISTRATION & VEHICLE FITMENT */}
      {activeTab === 'register' && (
        <form
          onSubmit={handleRegisterSubmit}
          className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-base font-black text-slate-900 dark:text-white">
                Register Automotive Spare Part &amp; Shop Inventory
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8FA69C]">
                Saves part metadata, OEM/MPN codes, verified vehicle fitments, supplier name, and opening shop pricing &amp; stock.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-[#C5D5CD] cursor-pointer">
              <input
                type="checkbox"
                checked={regIsOem}
                onChange={(e) => setRegIsOem(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
              <span>Genuine OEM Part</span>
            </label>
          </div>

          {regError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold">
              {regError}
            </div>
          )}
          {regSuccess && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{regSuccess}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                Product Name *
              </label>
              <input
                type="text"
                required
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="e.g. Front Brake Pad Set"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                Automotive Category *
              </label>
              <select
                value={regCategory}
                onChange={(e) => setRegCategory(e.target.value as AutomotiveCategory)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
              >
                {AUTOMOTIVE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                Barcode (EAN / UPC / Shop Code)
              </label>
              <input
                type="text"
                value={regBarcode}
                onChange={(e) => setRegBarcode(e.target.value)}
                placeholder="e.g. 8901234567890"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                Brand (Aftermarket or OEM)
              </label>
              <input
                type="text"
                value={regBrand}
                onChange={(e) => setRegBrand(e.target.value)}
                placeholder="e.g. Bosch, Uno Minda, Castrol"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                Vehicle Manufacturer
              </label>
              <input
                type="text"
                list="auto-manufacturers-list-reg"
                value={regManufacturer}
                onChange={(e) => setRegManufacturer(e.target.value)}
                placeholder="e.g. Hero MotoCorp, Bajaj, Maruti Suzuki"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
              />
              <datalist id="auto-manufacturers-list-reg">
                {manufacturers.map((m) => (
                  <option key={m.name} value={m.name} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                OEM Number
              </label>
              <input
                type="text"
                value={regOemNumber}
                onChange={(e) => setRegOemNumber(e.target.value)}
                placeholder="e.g. 45105-KTE-911"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                Part / MPN Number
              </label>
              <input
                type="text"
                value={regPartNumber}
                onChange={(e) => setRegPartNumber(e.target.value)}
                placeholder="e.g. F002H20361"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                Image URL
              </label>
              <input
                type="url"
                value={regImageUrl}
                onChange={(e) => setRegImageUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
                Supplier Name
              </label>
              <input
                type="text"
                value={regSupplierName}
                onChange={(e) => setRegSupplierName(e.target.value)}
                placeholder="e.g. Mahalaxmi Auto Spares"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          {/* Pricing & Opening Stock */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D1613] border border-slate-200 dark:border-[#24352F]">
            <div className="text-xs font-bold text-slate-800 dark:text-white mb-2">
              Shop Pricing &amp; Opening Stock
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#8FA69C] mb-1">
                  Purchase Price (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={regPurchasePrice}
                  onChange={(e) => setRegPurchasePrice(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#8FA69C] mb-1">
                  Selling Price (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={regSellingPrice}
                  onChange={(e) => setRegSellingPrice(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#8FA69C] mb-1">
                  Opening Stock Qty
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={regQuantity}
                  onChange={(e) => setRegQuantity(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#8FA69C] mb-1">
                  Unit
                </label>
                <input
                  type="text"
                  value={regUnit}
                  onChange={(e) => setRegUnit(e.target.value)}
                  placeholder="Piece / Set / Litre"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Compatible Vehicles Builder */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 dark:text-white">
                Compatible Vehicles (Optional — Shop Verified Fitment)
              </span>
              <button
                type="button"
                onClick={() => setRegFitments((prev) => [...prev, emptyFitment()])}
                className="text-xs font-bold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Vehicle</span>
              </button>
            </div>
            <div className="space-y-2">
              {regFitments.map((fit, idx) => (
                <div key={idx} className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center">
                  <input
                    type="text"
                    placeholder="Make (e.g. Hero)"
                    value={fit.make}
                    onChange={(e) =>
                      setRegFitments((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, make: e.target.value } : row))
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    placeholder="Model (e.g. Splendor+)"
                    value={fit.model}
                    onChange={(e) =>
                      setRegFitments((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, model: e.target.value } : row))
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    placeholder="Variant (opt)"
                    value={fit.variant}
                    onChange={(e) =>
                      setRegFitments((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, variant: e.target.value } : row))
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="number"
                    placeholder="Year From"
                    value={fit.year_from}
                    onChange={(e) =>
                      setRegFitments((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, year_from: e.target.value } : row
                        )
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    placeholder="Position (Front/Rear)"
                    value={fit.fitment_position}
                    onChange={(e) =>
                      setRegFitments((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, fitment_position: e.target.value } : row
                        )
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setRegFitments((prev) => prev.filter((_, i) => i !== idx))
                    }
                    aria-label="Remove fitment"
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 justify-self-start"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Aftermarket Cross References */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 dark:text-white">
                Aftermarket Cross-Reference Numbers (Optional)
              </span>
              <button
                type="button"
                onClick={() =>
                  setRegCrossRefs((prev) => [...prev, { part_number: '', brand_name: '' }])
                }
                className="text-xs font-bold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Cross-Ref</span>
              </button>
            </div>
            {regCrossRefs.map((cr, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                <input
                  type="text"
                  placeholder="Equivalent Part No."
                  value={cr.part_number}
                  onChange={(e) =>
                    setRegCrossRefs((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, part_number: e.target.value } : row
                      )
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-xs text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  placeholder="Aftermarket Brand"
                  value={cr.brand_name}
                  onChange={(e) =>
                    setRegCrossRefs((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, brand_name: e.target.value } : row
                      )
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setRegCrossRefs((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-1.5 rounded-lg text-rose-600 justify-self-start"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9DB3A9] mb-1">
              Technical Description / Notes
            </label>
            <textarea
              rows={2}
              value={regDescription}
              onChange={(e) => setRegDescription(e.target.value)}
              placeholder="Dimensions, thread size, viscosity, vehicle generation notes..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#0D1613] text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={isRegistering}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold disabled:opacity-60"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{isRegistering ? 'Saving...' : 'Save Automotive Spare Part'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 4: FREE VS PAID DATA SOURCES MATRIX */}
      {activeTab === 'sources' && (
        <div className="space-y-4">
          {sourcesError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold">
              {sourcesError}
            </div>
          )}

          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-600 dark:text-[#B4C6BE]">
              Verified external and internal automotive data sources. Commercial providers remain inactive unless licensed credentials are configured in <code className="font-mono">server/.env</code>.
            </p>
            <button
              type="button"
              onClick={() => void loadSources()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#24352F] text-xs font-bold text-slate-700 dark:text-white"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${sourcesLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {sources.map((src) => {
              const badge = statusBadge(src.status);
              return (
                <div
                  key={src.sourceCode}
                  className="p-4 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-white">
                        {src.displayName}
                      </h3>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-[#8FA69C]">
                        {src.sourceCode} · {src.sourceLicense}
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-[#B4C6BE]">
                    {src.rateLimitNotes}
                  </p>

                  <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                    {src.supportsBarcodeLookup && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#0D1613] text-slate-700 dark:text-white">
                        Barcode Lookup
                      </span>
                    )}
                    {src.supportsOemLookup && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#0D1613] text-slate-700 dark:text-white">
                        OEM / MPN
                      </span>
                    )}
                    {src.supportsVinDecode && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#0D1613] text-slate-700 dark:text-white">
                        VIN Decode
                      </span>
                    )}
                    {src.supportsVehicleFitment && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#0D1613] text-slate-700 dark:text-white">
                        Vehicle Fitment
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded ${
                        src.commercialAllowed
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                      }`}
                    >
                      {src.commercialAllowed ? 'Commercial Allowed' : 'Commercial License Needed'}
                    </span>
                  </div>

                  {src.baseUrl && (
                    <a
                      href={src.baseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                    >
                      <span>{src.baseUrl}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Reusable Camera Barcode Scanner Modal */}
      <BarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        mode="lookup"
        onBarcodeScanned={(code) => {
          setIsScannerOpen(false);
          setBarcodeInput(code);
          void executeLookup({ barcode: code });
        }}
      />
    </div>
  );
};
