import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useStore } from '../../context/StoreContext';
import { useLanguage } from '../../context/LanguageContext';
import { Product, ExpiryStatus } from '../../types';
import { ProductBatchesModal } from './ProductBatchesModal';
import { StockInwardModal } from './StockInwardModal';
import {
  InventoryProductCard,
  InventoryListRow,
  InventorySkeletonCard
} from './InventoryProductCard';
import { ProductDetailBottomSheet } from './ProductDetailBottomSheet';
import { InventoryMoreSheet, InventoryViewMode } from './InventoryMoreSheet';
import { computeExpiryStatus } from '../../lib/shelfLifeUtils';
import {
  Search,
  Plus,
  Edit3,
  Trash2,
  PlusCircle,
  MinusCircle,
  AlertTriangle,
  Package,
  X,
  Layers,
  Barcode,
  MoreVertical,
  RotateCcw,
  CheckCircle2,
  Tag,
  SlidersHorizontal,
  LayoutGrid,
  List,
  Table2,
  RefreshCw
} from 'lucide-react';
import { QLoader } from '../brand/QLoader';
import { FilterChip, ChipRow, SearchBar, BrandFilterSheet } from '../Common/UI';
import {
  printReport,
  downloadReportPDF,
  viewReportPDF,
  abbreviateUnitForPDF,
  stripEmojisForPDF,
  PDFReportOptions,
  PDFSortOption
} from '../../lib/exportUtils';
import { exportInventoryToExcel } from '../../lib/excelExport';
import { BarcodeScannerModal } from '../Scanner/BarcodeScannerModal';
import { BarcodeStockInModal } from '../Scanner/BarcodeStockInModal';
import { ProductImage } from '../Common/ProductImage';
import { ProductImagePreviewModal } from '../Common/ProductImagePreviewModal';
import { ProductImageManagerModal } from '../Admin/ProductImageManagerModal';
import { PromotionalBannersModal } from '../Admin/PromotionalBannersModal';
import { BrandLogoManagerModal } from '../Admin/BrandLogoManagerModal';
import {
  GlobalCatalogueProduct,
  formatBarcodeSourceLabel,
  getBarcodeCandidates,
  normalizeBarcodeInput,
  productBelongsToBarcode,
  searchProductByBarcodeOnline
} from '../../lib/barcodeService';
import { useHardwareBarcodeScanner } from '../../hooks/useHardwareBarcodeScanner';
import { isDirectBarcodeEntry } from '../../utils/hardwareBarcodeUtils';
import { useAuth } from '../../context/AuthContext';
import { getEffectiveUserAccess } from '../../lib/permissions';
import { useUserCategories } from '../../utils/userCategories';
import { useActiveStoreProfile } from '../../services/storeProfileService';
import { supabase } from '../../lib/supabase';
import { playBeepSound, unlockAudioFeedback } from '../../utils/audioUtils';

interface ProductListProps {
  onOpenAddProduct: () => void;
  onEditProduct: (product: Product) => void;
}

type InventoryFilterTab = 'IN_STOCK' | 'LOW_STOCK' | 'EXPIRING' | 'OUT_OF_STOCK' | 'ALL';

interface StockToastState {
  productId: string;
  productName: string;
  delta: number;
  unit: string;
  message: string;
}

interface StockBatchInput {
  batch_no: string;
  mfg_date: string;
  expiry_date: string;
}

const PAGE_SIZE = 50;
const LOW_STOCK_DISMISS_KEY = 'ydo_low_stock_banner_dismissed';
const PRODUCT_SELECT_COLS =
  'id, name, category, unit, purchase_price, selling_price, stock_quantity, min_stock_alert, barcode, image_url, brand, pack_size, is_active, created_at';

export const ProductList: React.FC<ProductListProps> = ({
  onOpenAddProduct,
  onEditProduct
}) => {
  const { user, role, workerProfile } = useAuth();
  const userAccess = getEffectiveUserAccess(role, workerProfile);
  const isOwnerUi = userAccess.hasOwnerUiAccess;
  const canEditStock = userAccess.hasOwnerUiAccess || userAccess.permissions.inventory_edit;
  const {
    products,
    batches,
    metrics,
    deleteProduct,
    adjustStock,
    adoptCatalogueProduct,
    reportCatalogueProduct,
    totalCatalogCount = 0,
    inStockCount: storeInStockCount,
    lowStockCount: storeLowStockCount,
    outOfStockCount: storeOutOfStockCount,
    setIsBarcodeScannerOpen
  } = useStore();
  const { t, language, tr } = useLanguage();
  const { categories: userCategories } = useUserCategories();
  // Active business state drives the state catalogue label.
  const activeStore = useActiveStoreProfile();
  const activeStateName = (activeStore?.state || '').trim();

  // Primary Filter State (Default = In Stock so 19k master catalog does not bury real inventory)
  const [activeTab, setActiveTab] = useState<InventoryFilterTab>('IN_STOCK');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedBrand, setSelectedBrand] = useState<string>('All');
  const [showBrandSheet, setShowBrandSheet] = useState<boolean>(false);
  const [showBrandLogosModal, setShowBrandLogosModal] = useState<boolean>(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedExpiryFilter, setSelectedExpiryFilter] = useState<ExpiryStatus | 'ALL'>('ALL');
  const [viewMode, setViewMode] = useState<InventoryViewMode>('cards');

  // Dismissible Low Stock Banner (session-scoped)
  const [lowStockDismissed, setLowStockDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return sessionStorage.getItem(LOW_STOCK_DISMISS_KEY) === 'true';
  });

  // Modals & Sheets
  const [detailSheetState, setDetailSheetState] = useState<{
    product: Product;
    initialMode: 'in' | 'out';
  } | null>(null);
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [selectedProductForBatches, setSelectedProductForBatches] = useState<Product | null>(null);
  const [selectedProductForStockIn, setSelectedProductForStockIn] = useState<Product | null>(null);
  const [showBarcodeScanner, setShowBarcodeScanner] = useState(false);
  const [showBarcodeStockIn, setShowBarcodeStockIn] = useState(false);
  const [pendingNewBarcode, setPendingNewBarcode] = useState<string | undefined>(undefined);
  const [forceRegisterNewBarcode, setForceRegisterNewBarcode] = useState(false);
  const [showImageManager, setShowImageManager] = useState(false);
  const [showBannersManager, setShowBannersManager] = useState(false);
  const [previewImageProduct, setPreviewImageProduct] = useState<Product | null>(null);

  // Stock update flash & 5-second Undo Toast
  const [flashingProductId, setFlashingProductId] = useState<string | null>(null);
  const [stockToast, setStockToast] = useState<StockToastState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Online Barcode Search State (exact barcode scan/search ONLY — never lists the full DB)
  const [onlineSearchedProduct, setOnlineSearchedProduct] = useState<Product | null>(null);
  const [onlineSearchResults, setOnlineSearchResults] = useState<Product[]>([]);
  const [isLookingUpBarcode, setIsLookingUpBarcode] = useState(false);
  const barcodeSearchSeqRef = useRef<number>(0);

  // Server-side Paginated State (50/page for THIS SHOP's own OUT_OF_STOCK products only)
  // Shared state catalogue products are NEVER listed here — they appear ONLY on barcode scan.
  const [pagedItems, setPagedItems] = useState<Product[]>([]);
  const [pagedOffset, setPagedOffset] = useState(0);
  const [isLoadingPaged, setIsLoadingPaged] = useState(false);
  const [hasMorePaged, setHasMorePaged] = useState(false);
  const [shopPagedError, setShopPagedError] = useState<string | null>(null);
  const [shopReloadTick, setShopReloadTick] = useState(0);
  // Scope key prevents Store A's paged rows from leaking into Store B / other users
  const countScopeKey = `${user?.id || ''}:${workerProfile?.storeId || ''}:${activeStateName.toLowerCase()}`;
  const lastScopeKeyRef = useRef<string>(countScopeKey);
  const listReqSeqRef = useRef<number>(0);

  // Client windowing for in-memory tabs (renders 50 at a time, expands on scroll)
  const [localDisplayLimit, setLocalDisplayLimit] = useState(PAGE_SIZE);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  // Keep StoreContext updated with camera modal status for global shake guard
  useEffect(() => {
    setIsBarcodeScannerOpen(showBarcodeScanner || showBarcodeStockIn);
  }, [showBarcodeScanner, showBarcodeStockIn, setIsBarcodeScannerOpen]);

  // USB / Bluetooth HID barcode scanner handler on Inventory page (for Instock, Lookup, Edit)
  const handleHardwareInventoryScan = useCallback(
    (rawCode: string) => {
      const clean = normalizeBarcodeInput(rawCode);
      if (!clean) return;
      unlockAudioFeedback();
      playBeepSound();

      const candidates = getBarcodeCandidates(clean);
      const localMatch = products.find(
        (p) => productBelongsToBarcode(p.barcode, candidates) || p.id === clean
      );
      if (localMatch) {
        setSearchQuery(clean);
        setDetailSheetState({ product: localMatch, initialMode: 'in' });
        return;
      }

      setPendingNewBarcode(clean);
      setForceRegisterNewBarcode(false);
      setShowBarcodeStockIn(true);
    },
    [products]
  );

  useHardwareBarcodeScanner({
    enabled:
      !showBarcodeScanner &&
      !showBarcodeStockIn &&
      !detailSheetState &&
      !selectedProductForBatches &&
      !selectedProductForStockIn &&
      !showMoreSheet &&
      !showBrandSheet &&
      !showImageManager &&
      !showBannersManager &&
      !previewImageProduct,
    onScan: handleHardwareInventoryScan,
  });

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  // Debounce search query by 300ms
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Shared-catalogue lookup runs ONLY for exact barcode scans/searches (never text browsing!).
  useEffect(() => {
    const seq = ++barcodeSearchSeqRef.current;
    const normalized = normalizeBarcodeInput(debouncedQuery);
    const isBarcodeQuery = /^\d{5,}$/.test(normalized);

    if (!isBarcodeQuery) {
      setOnlineSearchedProduct(null);
      setOnlineSearchResults([]);
      setIsLookingUpBarcode(false);
      return;
    }

    const candidates = getBarcodeCandidates(normalized);
    const localMatch = products.find((p) => productBelongsToBarcode(p.barcode, candidates));
    if (localMatch) {
      setOnlineSearchedProduct(null);
      setOnlineSearchResults([]);
      setIsLookingUpBarcode(false);
      return;
    }

    let cancelled = false;
    setIsLookingUpBarcode(true);
    void searchProductByBarcodeOnline(normalized)
      .then((res) => {
        if (cancelled || barcodeSearchSeqRef.current !== seq || lastScopeKeyRef.current !== countScopeKey) return;
        if (res.found && res.product) {
          setOnlineSearchedProduct(res.product);
          setOnlineSearchResults([res.product]);
        } else {
          setOnlineSearchedProduct(null);
          setOnlineSearchResults([]);
        }
      })
      .catch(() => {
        if (!cancelled && barcodeSearchSeqRef.current === seq) {
          setOnlineSearchedProduct(null);
          setOnlineSearchResults([]);
        }
      })
      .finally(() => {
        if (!cancelled && barcodeSearchSeqRef.current === seq) {
          setIsLookingUpBarcode(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, products, countScopeKey]);

  const isServerPagedTab = activeTab === 'OUT_OF_STOCK' && debouncedQuery.length === 0;

  // Immediately clear previous workspace's paged items when user/store/state changes
  useEffect(() => {
    if (lastScopeKeyRef.current !== countScopeKey) {
      lastScopeKeyRef.current = countScopeKey;
      listReqSeqRef.current += 1;
      setShopPagedError(null);
      setPagedItems([]);
      setPagedOffset(0);
      setHasMorePaged(false);
    }
  }, [countScopeKey]);

  useEffect(() => {
    const client = supabase;
    if (!isServerPagedTab || !client) return;
    const seq = ++listReqSeqRef.current;
    if (!workerProfile?.storeId) {
      setPagedItems([]);
      setPagedOffset(0);
      setHasMorePaged(false);
      setIsLoadingPaged(false);
      setShopPagedError(null);
      return;
    }

    const fetchFirstPage = async () => {
      setIsLoadingPaged(true);
      setPagedItems([]);
      setPagedOffset(0);
      setHasMorePaged(false);
      setShopPagedError(null);

      try {
        let query = client
          .from('products')
          .select(PRODUCT_SELECT_COLS)
          .eq('store_id', workerProfile.storeId)
          .lte('stock_quantity', 0)
          .order('name', { ascending: true })
          .order('id', { ascending: true })
          .range(0, PAGE_SIZE - 1);

        if (selectedBrand !== 'All') {
          query = query.ilike('brand', selectedBrand);
        }
        if (selectedCategory !== 'All') {
          query = query.eq('category', selectedCategory);
        }

        const inventoryResult = await query;
        if (listReqSeqRef.current === seq && lastScopeKeyRef.current === countScopeKey) {
          if (inventoryResult.error) {
            setShopPagedError(inventoryResult.error.message || 'Unable to load out-of-stock products');
            setPagedItems([]);
            setHasMorePaged(false);
          } else {
            const inventoryRows = (inventoryResult.data || []) as Product[];
            setPagedItems(inventoryRows);
            setHasMorePaged(inventoryRows.length === PAGE_SIZE);
          }
          setPagedOffset(PAGE_SIZE);
        }
      } catch (err: unknown) {
        console.warn('Paged shop out-of-stock query error:', err);
        if (listReqSeqRef.current === seq && lastScopeKeyRef.current === countScopeKey) {
          setShopPagedError(err instanceof Error ? err.message : 'Unable to load out-of-stock products');
        }
      } finally {
        if (listReqSeqRef.current === seq && lastScopeKeyRef.current === countScopeKey) {
          setIsLoadingPaged(false);
        }
      }
    };

    void fetchFirstPage();
  }, [isServerPagedTab, selectedCategory, selectedBrand, workerProfile?.storeId, countScopeKey, shopReloadTick]);

  const handleLoadMorePaged = useCallback(async () => {
    if (!supabase || !workerProfile?.storeId || isLoadingPaged || !hasMorePaged || !isServerPagedTab) return;
    const seq = ++listReqSeqRef.current;
    const scopeAtStart = countScopeKey;
    setIsLoadingPaged(true);
    try {
      let query = supabase
        .from('products')
        .select(PRODUCT_SELECT_COLS)
        .eq('store_id', workerProfile.storeId)
        .lte('stock_quantity', 0)
        .order('name', { ascending: true })
        .order('id', { ascending: true })
        .range(pagedOffset, pagedOffset + PAGE_SIZE - 1);

      if (selectedBrand !== 'All') {
        query = query.ilike('brand', selectedBrand);
      }
      if (selectedCategory !== 'All') {
        query = query.eq('category', selectedCategory);
      }

      const inventoryResult = await query;
      if (listReqSeqRef.current !== seq || lastScopeKeyRef.current !== scopeAtStart) return;
      if (inventoryResult.error) {
        setShopPagedError(inventoryResult.error.message || 'Unable to load more out-of-stock products');
        return;
      }
      const inventoryRows = (inventoryResult.data || []) as Product[];
      setShopPagedError(null);
      if (inventoryRows.length > 0) {
        setPagedItems((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          const unique = inventoryRows.filter((r) => !seen.has(r.id));
          return [...prev, ...unique];
        });
        setPagedOffset((prev) => prev + PAGE_SIZE);
        setHasMorePaged(inventoryRows.length === PAGE_SIZE);
      } else {
        setHasMorePaged(false);
      }
    } catch (err: unknown) {
      console.warn('Load more shop out-of-stock error:', err);
      if (listReqSeqRef.current === seq && lastScopeKeyRef.current === scopeAtStart) {
        setShopPagedError(err instanceof Error ? err.message : 'Unable to load more out-of-stock products');
      }
    } finally {
      if (listReqSeqRef.current === seq && lastScopeKeyRef.current === scopeAtStart) {
        setIsLoadingPaged(false);
      }
    }
  }, [isLoadingPaged, hasMorePaged, isServerPagedTab, pagedOffset, selectedCategory, selectedBrand, workerProfile?.storeId, countScopeKey]);

  // Reset local window when filters change
  useEffect(() => {
    setLocalDisplayLimit(PAGE_SIZE);
  }, [debouncedQuery, selectedBrand, selectedCategory, selectedExpiryFilter, activeTab]);

  // Fast lookup map of active batches per product (avoids O(N*M) scans on every render)
  const activeBatchesByProduct = useMemo(() => {
    const map = new Map<string, typeof batches>();
    for (const b of batches) {
      if (b.qty_remaining <= 0) continue;
      const list = map.get(b.product_id);
      if (list) list.push(b);
      else map.set(b.product_id, [b]);
    }
    return map;
  }, [batches]);

  const expiringProductIds = useMemo(() => {
    const set = new Set<string>();
    for (const [productId, list] of activeBatchesByProduct.entries()) {
      for (const b of list) {
        const st = computeExpiryStatus(b.expiry_date).status;
        if (
          st === 'EXPIRED' ||
          st === 'EXPIRING_TODAY' ||
          st === 'EXPIRING_TOMORROW' ||
          st === 'EXPIRING_IN_3_DAYS'
        ) {
          set.add(productId);
          break;
        }
      }
    }
    return set;
  }, [activeBatchesByProduct]);

  const getProductDisplayName = useCallback(
    (prod: Product): string => {
      if (language === 'mr' && prod.marathi_name) return prod.marathi_name;
      if (language === 'hi' && prod.hindi_name) return prod.hindi_name;
      return prod.name;
    },
    [language]
  );

  const getEffectiveSellingPrice = useCallback(
    (prod: Product): number => {
      const prodBatches = activeBatchesByProduct.get(prod.id);
      if (!prodBatches || prodBatches.length === 0) return prod.selling_price;
      let earliestTime = Number.POSITIVE_INFINITY;
      let earliestPrice = prod.selling_price;
      for (const b of prodBatches) {
        if (computeExpiryStatus(b.expiry_date).status === 'EXPIRED') continue;
        const ts = new Date(b.expiry_date).getTime();
        if (ts < earliestTime) {
          earliestTime = ts;
          earliestPrice = b.selling_price && b.selling_price > 0 ? b.selling_price : prod.selling_price;
        }
      }
      return earliestPrice;
    },
    [activeBatchesByProduct]
  );

  // Filtered list combining search, active tab, category & batch expiry filter
  const filteredProducts = useMemo(() => {
    const q = debouncedQuery.toLowerCase();

    // 1. Active Search Mode (local store + Supabase results)
    if (q.length > 0) {
      const baseFiltered = products.filter((p) => {
        const barcodeMatches = Boolean(
          p.barcode &&
            (p.barcode.toLowerCase() === q ||
              p.barcode.toLowerCase() === '0' + q ||
              p.barcode.toLowerCase().replace(/^0+/, '') === q.replace(/^0+/, '') ||
              p.barcode.toLowerCase().includes(q))
        );
        const matchesSearch =
          p.name.toLowerCase().includes(q) ||
          Boolean(p.hindi_name && p.hindi_name.toLowerCase().includes(q)) ||
          Boolean(p.marathi_name && p.marathi_name.toLowerCase().includes(q)) ||
          Boolean(p.brand && p.brand.toLowerCase().includes(q)) ||
          barcodeMatches;

        const matchesBrand =
          selectedBrand === 'All' ||
          (p.brand || '').trim().toLowerCase() === selectedBrand.toLowerCase();
        const matchesCategory = selectedCategory === 'All' || p.category === selectedCategory;
        return matchesSearch && matchesCategory && matchesBrand;
      });

      const merged = [...baseFiltered];
      const existingIds = new Set(merged.map((p) => p.id));

      for (const os of onlineSearchResults) {
        const fresh = products.find((p) => p.id === os.id) || os;
        const matchesBrand =
          selectedBrand === 'All' ||
          (fresh.brand || '').trim().toLowerCase() === selectedBrand.toLowerCase();
        const matchesCategory =
          selectedCategory === 'All' || fresh.category === selectedCategory;
        if (!existingIds.has(fresh.id) && matchesCategory && matchesBrand) {
          existingIds.add(fresh.id);
          merged.push(fresh);
        }
      }

      if (onlineSearchedProduct) {
        const fresh = products.find((p) => p.id === onlineSearchedProduct.id) || onlineSearchedProduct;
        if (!existingIds.has(fresh.id)) {
          existingIds.add(fresh.id);
          merged.unshift(fresh);
        }
      }

      return merged;
    }

    // 2. Server-paginated shop OUT_OF_STOCK tab synced with live in-memory updates
    //    Only keeps items whose live stock_quantity is still <= 0 so restocked items disappear immediately.
    if (isServerPagedTab) {
      let list = pagedItems
        .map((item) => products.find((p) => p.id === item.id) || item)
        .filter((item) => item.stock_quantity <= 0);
      if (selectedBrand !== 'All') {
        list = list.filter((p) => (p.brand || '').trim().toLowerCase() === selectedBrand.toLowerCase());
      }
      return list;
    }

    // 3. In-memory shop tabs (IN_STOCK, LOW_STOCK, EXPIRING)
    return products.filter((p) => {
      if (selectedBrand !== 'All' && (p.brand || '').trim().toLowerCase() !== selectedBrand.toLowerCase()) {
        return false;
      }
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;

      if (activeTab === 'IN_STOCK' && p.stock_quantity <= 0) return false;
      if (activeTab === 'LOW_STOCK' && !(p.stock_quantity > 0 && p.stock_quantity <= p.min_stock_alert)) {
        return false;
      }
      if (activeTab === 'EXPIRING' && !expiringProductIds.has(p.id)) return false;

      if (selectedExpiryFilter !== 'ALL') {
        const prodBatches = activeBatchesByProduct.get(p.id) || [];
        const hasMatch = prodBatches.some(
          (b) => computeExpiryStatus(b.expiry_date).status === selectedExpiryFilter
        );
        if (!hasMatch) return false;
      }

      return true;
    });
  }, [
    products,
    debouncedQuery,
    selectedBrand,
    selectedCategory,
    selectedExpiryFilter,
    activeTab,
    isServerPagedTab,
    pagedItems,
    onlineSearchResults,
    onlineSearchedProduct,
    expiringProductIds,
    activeBatchesByProduct
  ]);

  const visibleProducts = useMemo(() => {
    if (isServerPagedTab) return filteredProducts;
    return filteredProducts.slice(0, localDisplayLimit);
  }, [filteredProducts, isServerPagedTab, localDisplayLimit]);

  const hasMore = isServerPagedTab
    ? hasMorePaged
    : localDisplayLimit < filteredProducts.length;

  const handleLoadMore = useCallback(() => {
    if (isServerPagedTab) {
      handleLoadMorePaged();
    } else {
      setLocalDisplayLimit((prev) => Math.min(prev + PAGE_SIZE, filteredProducts.length));
    }
  }, [isServerPagedTab, handleLoadMorePaged, filteredProducts.length]);

  // Infinite scroll IntersectionObserver (50 per page, never mounts 19k DOM nodes)
  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          handleLoadMore();
        }
      },
      { rootMargin: '240px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, handleLoadMore]);

  // Accurate Counts
  const localInStockCount = useMemo(
    () => products.filter((p) => p.stock_quantity > 0).length,
    [products]
  );
  const localLowStockCount = useMemo(
    () => products.filter((p) => p.stock_quantity > 0 && p.stock_quantity <= p.min_stock_alert).length,
    [products]
  );
  const localOutOfStockCount = useMemo(
    () => products.filter((p) => p.stock_quantity <= 0).length,
    [products]
  );

  const inStockCount = storeInStockCount ?? localInStockCount;
  const lowStockCount = storeLowStockCount ?? localLowStockCount;
  const totalCatalogueCount = Math.max(totalCatalogCount || 0, products.length);
  // Out of Stock strictly counts THIS shop's own products with stock <= 0 (never shared state catalogue).
  const outOfStockCount = storeOutOfStockCount ?? localOutOfStockCount;
  const expiringSoonCount = expiringProductIds.size;

  const {
    expiredBatchesCount,
    expiringTodayBatchesCount,
    expiringTomorrowBatchesCount,
    expiring3DaysBatchesCount,
    freshBatchesCount,
    totalActiveBatches
  } = metrics;

  const totalStockCostValuation = useMemo(
    () => products.reduce((sum, p) => sum + p.stock_quantity * p.purchase_price, 0),
    [products]
  );
  const totalStockRetailValuation = useMemo(
    () => products.reduce((sum, p) => sum + p.stock_quantity * p.selling_price, 0),
    [products]
  );

  // Sync currently open bottom sheet product when stock updates live
  const activeDetailProduct = useMemo(() => {
    if (!detailSheetState) return null;
    return products.find((p) => p.id === detailSheetState.product.id) || detailSheetState.product;
  }, [detailSheetState, products]);

  // Stock Adjust Handler with Count Flash + 5-Second Undo Toast
  const triggerStockFlashAndToast = useCallback(
    (prod: Product, delta: number, isUndo = false) => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      setFlashingProductId(prod.id);
      flashTimerRef.current = setTimeout(() => setFlashingProductId(null), 900);

      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      const dispName = getProductDisplayName(prod);
      const absQty = Math.abs(delta);
      const message = isUndo
        ? `Undid stock change for ${dispName}`
        : delta > 0
        ? `+${absQty} added to ${dispName}`
        : `−${absQty} removed from ${dispName}`;

      setStockToast(
        isUndo
          ? { productId: prod.id, productName: dispName, delta: 0, unit: prod.unit, message }
          : { productId: prod.id, productName: dispName, delta, unit: prod.unit, message }
      );
      toastTimerRef.current = setTimeout(() => setStockToast(null), 5000);
    },
    [getProductDisplayName]
  );

  const handleConfirmStockAdjust = useCallback(
    async (prod: Product, delta: number, batchInfo?: StockBatchInput) => {
      let target = prod;
      // PHASE 105 — catalogue/DB item not yet in this store: adopt it first
      if (!products.some((p) => p.id === prod.id)) {
        try {
          const adopted = await adoptCatalogueProduct({
            catalogueProductId: prod.id,
            barcode: prod.barcode,
            product: prod
          });
          if (adopted) target = adopted;
        } catch (err) {
          console.warn('[ProductList] adopt before stock adjust failed:', err);
        }
      }
      adjustStock(target.id, delta, undefined, batchInfo, target);
      setPagedItems((prev) =>
        prev.map((item) =>
          item.id === target.id
            ? { ...item, stock_quantity: Math.max(0, Number((item.stock_quantity + delta).toFixed(2))) }
            : item
        )
      );
      triggerStockFlashAndToast(target, delta, false);
    },
    [adjustStock, triggerStockFlashAndToast, products, adoptCatalogueProduct]
  );

  const handleUndoToast = () => {
    if (!stockToast || stockToast.delta === 0) return;
    const prod =
      products.find((p) => p.id === stockToast.productId) ||
      pagedItems.find((p) => p.id === stockToast.productId);
    const reverseDelta = -stockToast.delta;
    adjustStock(stockToast.productId, reverseDelta, 'Undo quick stock adjust', undefined, prod);
    setPagedItems((prev) =>
      prev.map((item) =>
        item.id === stockToast.productId
          ? { ...item, stock_quantity: Math.max(0, Number((item.stock_quantity + reverseDelta).toFixed(2))) }
          : item
      )
    );
    if (prod) {
      triggerStockFlashAndToast(prod, reverseDelta, true);
    } else {
      setStockToast(null);
    }
  };

  const handleOpenDetail = useCallback((prod: Product, initialMode: 'in' | 'out' = 'in') => {
    setDetailSheetState({ product: prod, initialMode });
  }, []);

  /**
   * PHASE 105 — Open the Stock-In modal for any product, whether it is an
   * existing shop product or a database/catalogue item discovered via barcode
   * scan or state catalogue search. Catalogue items are first ADOPTED into this store's
   * inventory (real products.id) so the normal stock-in flow works.
   */
  const openStockInForProduct = useCallback(
    async (prod: Product) => {
      // Already a real product of this store -> open directly
      if (products.some((p) => p.id === prod.id)) {
        setSelectedProductForStockIn(prod);
        return;
      }
      // Catalogue / cross-store product -> adopt into this store first
      try {
        const adopted = await adoptCatalogueProduct({
          catalogueProductId: prod.id,
          barcode: prod.barcode,
          product: prod
        });
        setSelectedProductForStockIn(adopted || prod);
      } catch (err) {
        console.warn('[ProductList] adopt for stock-in failed:', err);
        setSelectedProductForStockIn(prod);
      }
    },
    [products, adoptCatalogueProduct]
  );

  const handleDeleteProduct = useCallback(
    (prod: Product) => {
      deleteProduct(prod.id);
      setPagedItems((prev) => prev.filter((item) => item.id !== prod.id));
    },
    [deleteProduct]
  );

  // PHASE 107 — non-identifying region scope of catalogue search results
  const catalogueRegionScopeById = useMemo(() => {
    const map = new Map<string, GlobalCatalogueProduct['regionScope']>();
    for (const item of onlineSearchResults) {
      const scope = (item as GlobalCatalogueProduct).regionScope;
      if (scope) map.set(item.id, scope);
    }
    return map;
  }, [onlineSearchResults]);

  /**
   * PHASE 110 — build the STATE catalogue availability label for catalogue items
   * discovered via search or barcode scan. Own-store products have none. The
   * server only returns products from the business's own state, so district /
   * city never broaden or narrow access — they are non-identifying ordering hints.
   */
  const getRegionBadge = useCallback(
    (prod: Product): string | undefined => {
      if (products.some((p) => p.id === prod.id)) return undefined;
      const scope = catalogueRegionScopeById.get(prod.id);
      if (!scope || scope === 'own_store') return undefined;
      const stateLabel = activeStateName || tr('your State', 'आपका राज्य', 'तुमचे राज्य');
      if (scope === 'same_city' || scope === 'same_district' || scope === 'same_state') {
        return tr(
          `Available in ${stateLabel} State Catalogue`,
          `${stateLabel} राज्य कैटलॉग में उपलब्ध`,
          `${stateLabel} राज्य कॅटलॉगमध्ये उपलब्ध`
        );
      }
      if (prod.id.startsWith('ext-') || prod.source) {
        return formatBarcodeSourceLabel(
          prod.source,
          prod.id.startsWith('ext-') ? 'external_api' : 'global_catalog'
        );
      }
      // Legacy 'same_country' / 'global' are never produced by the Phase 110 RPCs.
      return undefined;
    },
    [products, catalogueRegionScopeById, activeStateName, tr]
  );

  /** PHASE 107 — report an incorrect catalogue product for moderation. */
  const handleReportProduct = useCallback(
    async (prod: Product) => {
      const reason = window.prompt(
        `Report "${getProductDisplayName(prod)}" as incorrect?\n\nEnter a reason (e.g. wrong name, wrong image, duplicate barcode):`,
        'Incorrect product details'
      );
      if (reason === null) return;
      const trimmed = reason.trim();
      if (!trimmed) return;
      try {
        const ok = await reportCatalogueProduct({
          catalogueProductId: prod.id,
          barcode: prod.barcode,
          reason: trimmed
        });
        window.alert(
          ok
            ? 'Thank you. Your report has been sent for moderation.'
            : 'Could not submit the report right now. Please try again later.'
        );
      } catch {
        window.alert('Could not submit the report right now. Please try again later.');
      }
    },
    [getProductDisplayName, reportCatalogueProduct]
  );

  // Dynamic Official A4 PDF / Print / CSV Report Payload (adapts to active tab, category & search filters without changing valuation math)
  const getStockReportPayload = (): PDFReportOptions => {
    const isMr = language === 'mr';
    const isHi = language === 'hi';

    const formatIN = (value: number): string => {
      const rounded = Math.round(value * 100) / 100;
      return rounded.toLocaleString('en-IN', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2
      });
    };

    const reportItems = filteredProducts;
    const isFilteredView =
      activeTab !== 'IN_STOCK' || selectedCategory !== 'All' || debouncedQuery.length > 0;

    // Exact same stock valuation formulas (cost = stock * purchase_price, retail = stock * selling_price)
    const reportCostValuation = isFilteredView
      ? reportItems.reduce((sum, p) => sum + p.stock_quantity * p.purchase_price, 0)
      : totalStockCostValuation;
    const reportRetailValuation = isFilteredView
      ? reportItems.reduce((sum, p) => sum + p.stock_quantity * p.selling_price, 0)
      : totalStockRetailValuation;
    const reportPotentialProfit = reportRetailValuation - reportCostValuation;
    const reportLowStockCount = isFilteredView
      ? reportItems.filter((p) => p.stock_quantity <= p.min_stock_alert).length
      : lowStockCount;
    const reportSkuCount = isFilteredView ? reportItems.length : products.length;

    // Dynamic report title & period reflecting active inventory filter/need
    const tabTitle =
      activeTab === 'LOW_STOCK'
        ? 'Low Stock & Reorder Valuation Report'
        : activeTab === 'OUT_OF_STOCK'
        ? 'Out of Stock Catalog Report'
        : activeTab === 'EXPIRING'
        ? 'Expiring Soon Inventory Report'
        : 'Stock Valuation & Catalog Report';

    const periodParts: string[] = [];
    if (activeTab === 'LOW_STOCK') {
      periodParts.push('Low Stock Items');
    } else if (activeTab === 'OUT_OF_STOCK') {
      periodParts.push('Out of Stock');
    } else if (activeTab === 'EXPIRING') {
      periodParts.push('Expiring Soon');
    } else if (activeTab === 'ALL') {
      periodParts.push('All Loaded Catalog');
    } else {
      periodParts.push(
        'Current Stock & Inventory Valuation'
      );
    }
    if (selectedCategory !== 'All') {
      periodParts.push(`${'Category'}: ${selectedCategory}`);
    }
    if (debouncedQuery.length > 0) {
      periodParts.push(`${'Search'}: "${debouncedQuery}"`);
    }

    const buildRowsFromList = (list: Product[]): { rows: (string | number)[][]; rowClasses: string[] } => {
      const rows: (string | number)[][] = [];
      const rowClasses: string[] = [];

      list.forEach((p, idx) => {
        const stockVal = p.stock_quantity * p.purchase_price;
        const isLow = p.stock_quantity <= p.min_stock_alert;
        const shortUnit = abbreviateUnitForPDF(p.unit);
        const cleanName = stripEmojisForPDF(getProductDisplayName(p)) || stripEmojisForPDF(p.name);

        rows.push([
          idx + 1,
          cleanName,
          p.category,
          `${formatIN(p.stock_quantity)} ${shortUnit}`,
          formatIN(p.purchase_price),
          formatIN(p.selling_price),
          `${formatIN(p.min_stock_alert)} ${shortUnit}`,
          formatIN(stockVal),
          isLow ? 'LOW' : 'OK'
        ]);
        rowClasses.push(isLow ? 'row-low' : '');
      });

      return { rows, rowClasses };
    };

    const initialTable = buildRowsFromList(reportItems);

    const sortOptions: PDFSortOption[] = [
      {
        id: 'default',
        label: 'Sort: Default',
        sortRows: () => buildRowsFromList(reportItems)
      },
      {
        id: 'stock_desc',
        label: 'Stock: High → Low',
        sortRows: () =>
          buildRowsFromList([...reportItems].sort((a, b) => b.stock_quantity - a.stock_quantity))
      },
      {
        id: 'name_asc',
        label: 'Name: A → Z',
        sortRows: () =>
          buildRowsFromList(
            [...reportItems].sort((a, b) =>
              stripEmojisForPDF(getProductDisplayName(a)).localeCompare(
                stripEmojisForPDF(getProductDisplayName(b))
              )
            )
          )
      },
      {
        id: 'category_asc',
        label: 'Category: A → Z',
        sortRows: () =>
          buildRowsFromList(
            [...reportItems].sort(
              (a, b) =>
                a.category.localeCompare(b.category) ||
                stripEmojisForPDF(a.name).localeCompare(stripEmojisForPDF(b.name))
            )
          )
      },
      {
        id: 'low_first',
        label: 'Low Stock First',
        sortRows: () =>
          buildRowsFromList(
            [...reportItems].sort((a, b) => {
              const aLow = a.stock_quantity <= a.min_stock_alert ? 0 : 1;
              const bLow = b.stock_quantity <= b.min_stock_alert ? 0 : 1;
              if (aLow !== bLow) return aLow - bLow;
              return a.stock_quantity - b.stock_quantity;
            })
          )
      }
    ];

    const grandTotalCostVal = reportItems.reduce(
      (sum, p) => sum + p.stock_quantity * p.purchase_price,
      0
    );
    const grandTotalRetailVal = reportItems.reduce(
      (sum, p) => sum + p.stock_quantity * p.selling_price,
      0
    );

    return {
      title: tabTitle,
      toolbarTitle: 'Stock Valuation Report',
      subtitle: 'Quiker ERP — Inventory, POS & Billing',
      periodText: periodParts.join(' • '),
      language,
      kpis: [
        {
          label: 'Total SKUs',
          value: `${reportSkuCount}`,
          color: 'emerald'
        },
        {
          label: 'Cost Valuation',
          value: `₹${formatIN(reportCostValuation)}`,
          color: 'blue'
        },
        {
          label: 'Retail Valuation',
          value: `₹${formatIN(reportRetailValuation)}`,
          color: 'purple'
        },
        {
          label: 'Low Stock Items',
          value: `${reportLowStockCount}`,
          color: 'rose'
        }
      ],
      summaryNote: `Potential Profit = Retail - Cost: ₹${formatIN(reportPotentialProfit)}`,
      table: {
        headers: ['Sr. No.', 'Product Name', 'Category', 'Stock', 'Purchase Rate ₹', 'Selling Rate ₹', 'Min Alert', 'Stock Value ₹', 'Status'],
        columnWidths: ['6%', '24%', '13%', '10%', '10%', '10%', '9%', '11%', '7%'],
        alignments: ['center', 'left', 'left', 'right', 'right', 'right', 'right', 'right', 'center'],
        nowrapColumns: [0, 3, 6, 8],
        boldColumns: [7],
        statusColumnIndex: 8,
        rows: initialTable.rows,
        rowClasses: initialTable.rowClasses,
        sortOptions,
        summaryRow: [
          '',
          'Grand Total',
          `${reportItems.length} SKUs`,
          '',
          `₹${formatIN(grandTotalCostVal)}`,
          `₹${formatIN(grandTotalRetailVal)}`,
          '',
          `₹${formatIN(grandTotalCostVal)}`,
          ''
        ]
      },
      notes: 'Official inventory valuation statement. Items marked LOW are at or below minimum alert threshold.'
    };
  };

  const categories = useMemo(
    () => [
      { id: 'All', label: 'All Categories' },
      ...userCategories.map((c) => ({ id: c.id, label: c.label }))
    ],
    [userCategories]
  );

  // Reset selected category if user switches workspace or archives a category
  useEffect(() => {
    if (selectedCategory !== 'All' && !categories.some((c) => c.id === selectedCategory)) {
      setSelectedCategory('All');
    }
  }, [categories, selectedCategory]);

  const expiryOptions = useMemo(
    () => [
      { id: 'ALL' as const, label: 'All', count: totalActiveBatches },
      { id: 'EXPIRED' as const, label: 'Expired', count: expiredBatchesCount },
      { id: 'EXPIRING_TODAY' as const, label: 'Today', count: expiringTodayBatchesCount },
      { id: 'EXPIRING_TOMORROW' as const, label: 'Tomorrow', count: expiringTomorrowBatchesCount },
      { id: 'EXPIRING_IN_3_DAYS' as const, label: '3 Days', count: expiring3DaysBatchesCount },
      { id: 'FRESH' as const, label: 'Fresh', count: freshBatchesCount }
    ],
    [
      language,
      totalActiveBatches,
      expiredBatchesCount,
      expiringTodayBatchesCount,
      expiringTomorrowBatchesCount,
      expiring3DaysBatchesCount,
      freshBatchesCount
    ]
  );

  const filterChips: Array<{ id: InventoryFilterTab; label: string; count: number }> = [
    {
      id: 'IN_STOCK',
      label: 'In Stock',
      count: inStockCount
    },
    {
      id: 'LOW_STOCK',
      label: 'Low Stock',
      count: lowStockCount
    },
    {
      id: 'EXPIRING',
      label: 'Expiring',
      count: expiringSoonCount
    },
    {
      id: 'OUT_OF_STOCK',
      label: 'Out of Stock',
      count: outOfStockCount
    }
  ];

  // Unique Brands from products
  const availableBrands = useMemo(() => {
    const brandMap = new Map<string, number>();
    for (const p of products) {
      const b = (p.brand || '').trim();
      if (!b) continue;
      brandMap.set(b, (brandMap.get(b) || 0) + 1);
    }
    const list = Array.from(brandMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));
    return [{ name: 'All', count: products.length }, ...list];
  }, [products]);

  // Dynamically cascade categories based on selected brand
  const displayedCategories = useMemo(() => {
    if (selectedBrand === 'All') return categories;
    const catSet = new Set<string>();
    for (const p of products) {
      if ((p.brand || '').trim().toLowerCase() === selectedBrand.toLowerCase() && p.category) {
        catSet.add(p.category);
      }
    }
    return categories.filter((c) => c.id === 'All' || catSet.has(c.id));
  }, [categories, selectedBrand, products]);

  const handleSelectBrand = useCallback((brand: string) => {
    setSelectedBrand(brand);
    setSelectedCategory('All');
  }, []);

  const hasSecondaryFilters =
    selectedBrand !== 'All' ||
    selectedCategory !== 'All' ||
    selectedExpiryFilter !== 'ALL';

  const clearAllFilters = () => {
    setSearchQuery('');
    setDebouncedQuery('');
    setSelectedBrand('All');
    setSelectedCategory('All');
    setSelectedExpiryFilter('ALL');
    setActiveTab('IN_STOCK');
  };

  return (
    <div className="max-w-7xl mx-auto pb-32 lg:pb-20 space-y-2">
      {/* 1. COMPACT SCROLL-AWAY HEADER (Row 1 + Slim 3-Stat Strip + Dismissible Low Stock Alert) */}
      <div className="space-y-1.5">
        {/* Row 1: Icon + Title + More (⋮) + Round "+ Add" Button */}
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-100/90 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/40 flex items-center justify-center shrink-0">
              <Package className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            </div>
            <h1 className="text-[16px] sm:text-lg font-bold text-slate-900 dark:text-[#E7F0EC] tracking-tight truncate">
              {'Stock & Inventory'}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowMoreSheet(true)}
              aria-label="More inventory options"
              title="View, Filters & Exports"
              className="relative w-9 h-9 rounded-full bg-white dark:bg-[#131F1B] hover:bg-slate-100 dark:hover:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-slate-700 dark:text-[#E7F0EC] flex items-center justify-center active:scale-[0.97] transition-transform cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
              {hasSecondaryFilters && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-500" />
              )}
            </button>

            {canEditStock && (
              <button
                type="button"
                onClick={onOpenAddProduct}
                aria-label="Add new product"
                className="h-9 px-3.5 rounded-full bg-emerald-600 hover:bg-emerald-700 active:scale-[0.97] text-white text-xs font-bold inline-flex items-center gap-1 shadow-xs transition-transform cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>{'Add'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. STICKY SEARCH + SCANNER + VIEW SWITCHER (DESKTOP) + STATUS & CATEGORY CHIPS */}
      <div className="sticky top-0 z-20 -mx-2.5 sm:-mx-6 px-2.5 sm:px-6 pt-2 pb-2.5 bg-[#f8fafc]/95 dark:bg-[#0B1210]/95 backdrop-blur-sm border-b border-slate-200/80 dark:border-[#1E2E28] space-y-2 shadow-xs">
        {/* Search Bar + Brand Filter + Desktop View Switcher */}
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              onClear={() => setSearchQuery('')}
              placeholder="Search products or barcode..."
              onScanBarcode={() => {
                unlockAudioFeedback();
                setShowBarcodeScanner(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const q = (e.currentTarget.value || searchQuery).trim();
                  if (isDirectBarcodeEntry(q)) {
                    e.preventDefault();
                    handleHardwareInventoryScan(q);
                    return;
                  }
                  if (filteredProducts.length === 1) {
                    playBeepSound();
                    setDetailSheetState({ product: filteredProducts[0], initialMode: 'in' });
                  }
                }
              }}
            />
          </div>

          {/* Brand Filter Button */}
          <button
            type="button"
            onClick={() => setShowBrandSheet(true)}
            aria-label="Filter by Brands"
            title="Filter by Brands"
            className={`relative h-11 px-3 rounded-xl border flex items-center justify-center gap-1.5 shrink-0 cursor-pointer active:scale-95 transition-all text-xs font-bold ${
              selectedBrand !== 'All'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700 shadow-xs'
                : 'bg-white dark:bg-[#131F1B] text-slate-600 dark:text-[#C4D4CE] border-slate-200 dark:border-[#24352F] hover:border-emerald-500/50'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span className="hidden md:inline">
              {selectedBrand !== 'All' ? selectedBrand : 'Brands'}
            </span>
            {selectedBrand !== 'All' && (
              <span className="md:hidden absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-600 ring-2 ring-white dark:ring-[#131F1B]" />
            )}
          </button>

          {/* Desktop Inline View Switcher (Cards / List / Table) */}
          <div
            role="group"
            aria-label="Inventory view layout"
            className="hidden lg:inline-flex items-center p-1 rounded-xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] shrink-0"
          >
            {([
              { id: 'cards', label: 'Grid', icon: LayoutGrid },
              { id: 'list', label: 'List', icon: List },
              { id: 'table', label: 'Table', icon: Table2 }
            ] as const).map(({ id, label, icon: Icon }) => {
              const active = viewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setViewMode(id)}
                  title={`${label} view`}
                  aria-label={`${label} view`}
                  aria-pressed={active}
                  className={`h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-[#8FA69C] hover:bg-slate-100 dark:hover:bg-[#1A2A25]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Status & Category Filter Rows (Desktop: clean aligned flex, Mobile: smooth swipe chips) */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-1.5 lg:gap-3">
          <div className="min-w-0">
            <ChipRow aria-label="Status filters">
              {filterChips.map((chip) => {
                const isActive = activeTab === chip.id && !debouncedQuery;
                return (
                  <FilterChip
                    key={chip.id}
                    label={chip.label}
                    count={chip.count}
                    active={isActive}
                    countVariant={
                      chip.id === 'LOW_STOCK' && chip.count > 0
                        ? 'amber'
                        : chip.id === 'EXPIRING' && chip.count > 0
                        ? 'rose'
                        : 'default'
                    }
                    onClick={() => {
                      if (debouncedQuery) {
                        setSearchQuery('');
                        setDebouncedQuery('');
                      }
                      setActiveTab(chip.id);
                    }}
                  />
                );
              })}
            </ChipRow>
          </div>
        </div>

        {/* Categories ChipRow (Cascading from Selected Brand) */}
        <ChipRow aria-label="Category filters">
          {displayedCategories.map((c) => (
            <FilterChip
              key={c.id}
              label={c.label}
              active={selectedCategory === c.id}
              onClick={() => setSelectedCategory(c.id)}
            />
          ))}
        </ChipRow>

        {/* Active Secondary Filter Indicator (Brand / Category / Expiry) */}
        {hasSecondaryFilters && (
          <div className="flex items-center justify-between gap-2 text-[11px] pt-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              {selectedBrand !== 'All' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50 font-semibold">
                  <Tag className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  <span>{selectedBrand}</span>
                  <button
                    type="button"
                    onClick={() => handleSelectBrand('All')}
                    aria-label="Clear brand filter"
                    className="cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {selectedCategory !== 'All' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50 font-semibold">
                  <span>{selectedCategory}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('All')}
                    aria-label="Clear category filter"
                    className="cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {selectedExpiryFilter !== 'ALL' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/50 font-semibold">
                  <span>{selectedExpiryFilter.replace(/_/g, ' ')}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedExpiryFilter('ALL')}
                    aria-label="Clear expiry filter"
                    className="cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={clearAllFilters}
              className="text-emerald-700 dark:text-emerald-400 font-bold hover:underline shrink-0 cursor-pointer"
            >
              Reset
            </button>
          </div>
        )}
      </div>

      {/* 3. PRODUCTS DISPLAY: RESPONSIVE CARDS (2 MOBILE / 3 TABLET / 4-5 DESKTOP), LIST, OR TABLE */}
      {isLoadingPaged && visibleProducts.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3 pt-0.5">
          {Array.from({ length: 10 }).map((_, idx) => (
            <InventorySkeletonCard key={idx} />
          ))}
        </div>
      ) : visibleProducts.length === 0 && shopPagedError && isServerPagedTab ? (
        <div className="bg-amber-50/70 dark:bg-amber-950/25 rounded-2xl p-6 sm:p-10 border border-amber-200 dark:border-amber-800/60 text-center flex flex-col items-center justify-center">
          <AlertTriangle className="w-10 h-10 text-amber-600 dark:text-amber-400 mb-2.5" />
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-[#E7F0EC]">
            Could not load out-of-stock products
          </h3>
          <p className="text-xs text-slate-600 dark:text-[#8FA69C] mt-1 mb-4 max-w-md">
            {shopPagedError}
          </p>
          <button
            type="button"
            onClick={() => setShopReloadTick((t) => t + 1)}
            className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer active:scale-[0.97] transition-transform"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry Loading</span>
          </button>
        </div>
      ) : isLookingUpBarcode && visibleProducts.length === 0 ? (
        <div className="bg-white dark:bg-[#131F1B] rounded-2xl p-8 border border-slate-200 dark:border-[#24352F] text-center flex flex-col items-center justify-center gap-2">
          <QLoader variant="inline" size="sm" label="Searching barcode in database" />
          <p className="text-xs font-semibold text-slate-600 dark:text-[#8FA69C]">
            Searching barcode in shop &amp; database...
          </p>
        </div>
      ) : visibleProducts.length === 0 ? (
        <div className="bg-white dark:bg-[#131F1B] rounded-2xl p-8 sm:p-12 border border-dashed border-slate-200 dark:border-[#24352F] text-center flex flex-col items-center justify-center">
          <Package className="w-11 h-11 text-slate-300 dark:text-[#354E45] mb-2.5" />
          <h3 className="text-sm font-bold text-slate-800 dark:text-[#E7F0EC]">
            {activeTab === 'OUT_OF_STOCK' && !debouncedQuery
              ? 'All shop products are in stock'
              : 'No products match'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-[#8FA69C] mt-1 mb-4 max-w-sm">
            {activeTab === 'OUT_OF_STOCK' && !debouncedQuery
              ? 'Only your shop\'s own out-of-stock products appear here. Scan a barcode to find & stock in items from the database.'
              : 'Try clearing your search or filters, scan a barcode to look up in the database, or add a new product.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {canEditStock && /^\d{5,}$/.test(searchQuery.trim()) && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPendingNewBarcode(searchQuery.trim());
                    setForceRegisterNewBarcode(false);
                    setShowBarcodeStockIn(true);
                  }}
                  className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition active:scale-[0.97] cursor-pointer shadow-xs"
                >
                  <Barcode className="w-4 h-4" />
                  <span>Lookup &amp; Stock In</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingNewBarcode(searchQuery.trim());
                    setForceRegisterNewBarcode(true);
                    setShowBarcodeStockIn(true);
                  }}
                  className="h-10 px-4 rounded-xl bg-slate-100 dark:bg-[#1A2A25] hover:bg-slate-200 dark:hover:bg-[#223630] text-slate-800 dark:text-[#E7F0EC] text-xs font-bold inline-flex items-center gap-1.5 transition active:scale-[0.97] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Register New Barcode</span>
                </button>
              </>
            )}
            {(searchQuery || hasSecondaryFilters || activeTab !== 'IN_STOCK') && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-[#1A2A25] hover:bg-slate-200 dark:hover:bg-[#223630] text-slate-800 dark:text-[#E7F0EC] text-xs font-bold cursor-pointer"
              >
                {'Clear filters'}
              </button>
            )}
            {canEditStock && (
              <button
                type="button"
                onClick={onOpenAddProduct}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{'Add Product'}</span>
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-2.5 lg:gap-3 xl:gap-3.5 pt-0.5">
          {visibleProducts.map((prod) => {
            const isOwnProduct = products.some((p) => p.id === prod.id);
            return (
              <InventoryProductCard
                key={prod.id}
                product={prod}
                displayName={getProductDisplayName(prod)}
                sellingPrice={getEffectiveSellingPrice(prod)}
                hasExpiringSoon={expiringProductIds.has(prod.id)}
                isFlashing={flashingProductId === prod.id}
                isCatalogueMatch={!isOwnProduct}
                onOpenDetail={isOwnProduct ? handleOpenDetail : (p) => { void openStockInForProduct(p); }}
                onPreviewImage={setPreviewImageProduct}
                onEditProduct={canEditStock && isOwnProduct ? onEditProduct : undefined}
                onDeleteProduct={canEditStock && isOwnProduct ? handleDeleteProduct : undefined}
                canEditStock={canEditStock}
                regionBadge={getRegionBadge(prod)}
                onReportProduct={isOwnProduct ? undefined : handleReportProduct}
              />
            );
          })}
        </div>
      ) : viewMode === 'list' ? (
        <div className="space-y-2 pt-0.5">
          {visibleProducts.map((prod) => {
            const isOwnProduct = products.some((p) => p.id === prod.id);
            return (
              <InventoryListRow
                key={prod.id}
                product={prod}
                displayName={getProductDisplayName(prod)}
                sellingPrice={getEffectiveSellingPrice(prod)}
                hasExpiringSoon={expiringProductIds.has(prod.id)}
                isFlashing={flashingProductId === prod.id}
                isCatalogueMatch={!isOwnProduct}
                onOpenDetail={isOwnProduct ? handleOpenDetail : (p) => { void openStockInForProduct(p); }}
                onPreviewImage={setPreviewImageProduct}
                onEditProduct={canEditStock && isOwnProduct ? onEditProduct : undefined}
                onDeleteProduct={canEditStock && isOwnProduct ? handleDeleteProduct : undefined}
                canEditStock={canEditStock}
                regionBadge={getRegionBadge(prod)}
                onReportProduct={isOwnProduct ? undefined : handleReportProduct}
              />
            );
          })}
        </div>
      ) : (
        <div className="bg-white dark:bg-[#131F1B] rounded-2xl border border-slate-200/90 dark:border-[#24352F] shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#1A2A25] border-b border-slate-200 dark:border-[#24352F] text-slate-600 dark:text-[#8FA69C] font-bold uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">{t('productNameCol')}</th>
                  <th className="px-3 py-3">{t('categoryCol')}</th>
                  {isOwnerUi && <th className="px-3 py-3 text-right">{t('costPriceCol')}</th>}
                  <th className="px-3 py-3 text-right">{t('sellingPriceCol')}</th>
                  <th className="px-4 py-3 text-center">{t('currentStockCol')}</th>
                  {canEditStock && <th className="px-3 py-3 text-center">Adjust</th>}
                  {canEditStock && <th className="px-4 py-3 text-right">{t('actionsCol')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#24352F]">
                {visibleProducts.map((prod) => {
                  const isOwnProduct = products.some((p) => p.id === prod.id);
                  const isOutOfStock = prod.stock_quantity <= 0;
                  const isLowStock = prod.stock_quantity <= prod.min_stock_alert && !isOutOfStock;
                  const displayName = getProductDisplayName(prod);
                  const prodBatchesCount = activeBatchesByProduct.get(prod.id)?.length || 0;

                  return (
                    <tr
                      key={prod.id}
                      onClick={() => (isOwnProduct ? handleOpenDetail(prod) : void openStockInForProduct(prod))}
                      className="hover:bg-slate-50/80 dark:hover:bg-[#1A2A25]/60 transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewImageProduct(prod);
                            }}
                            aria-label={`Preview photo for ${displayName}`}
                            className="shrink-0 rounded-xl overflow-hidden cursor-pointer"
                          >
                            <ProductImage
                              src={prod.image_url}
                              alt={prod.name}
                              category={prod.category}
                              size="xs"
                            />
                          </button>
                          <span className="truncate">{displayName}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#8FA69C]">{prod.category}</td>
                      {isOwnerUi && (
                        <td className="px-3 py-2.5 text-right text-slate-600 dark:text-[#8FA69C] tabular-nums">
                          ₹{prod.purchase_price}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-right font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        ₹{getEffectiveSellingPrice(prod)}
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <div className="flex flex-col items-center gap-1">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums ${
                              !isOwnProduct
                                ? 'bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300'
                                : isOutOfStock
                                ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
                                : isLowStock
                                ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                            }`}
                          >
                            {!isOwnProduct
                              ? `${formatBarcodeSourceLabel(
                                  prod.source,
                                  prod.id.startsWith('ext-') ? 'external_api' : 'global_catalog'
                                )} · Stock In`
                              : `${prod.stock_quantity} ${prod.unit}`}
                          </span>
                          {isOwnProduct && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedProductForBatches(prod);
                              }}
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                            >
                              <Layers className="w-3 h-3" />
                              <span>{prodBatchesCount}</span>
                            </button>
                          )}
                        </div>
                      </td>
                      {canEditStock && (
                      <td className="px-3 py-2.5 text-center">
                        <div
                          className="inline-flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {isOwnProduct ? (
                            <>
                              <button
                                type="button"
                                disabled={isOutOfStock}
                                onClick={() => handleConfirmStockAdjust(prod, -1)}
                                aria-label={`Remove 1 ${displayName}`}
                                className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-600 dark:text-[#8FA69C] disabled:opacity-30 cursor-pointer"
                              >
                                <MinusCircle className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenDetail(prod, 'in')}
                                aria-label={`Stock in ${displayName}`}
                                className="p-1.5 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 cursor-pointer"
                              >
                                <PlusCircle className="w-4 h-4" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => { void openStockInForProduct(prod); }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              + Stock In
                            </button>
                          )}
                        </div>
                      </td>
                      )}
                      {canEditStock && (
                        <td
                          className="px-4 py-2.5 text-right space-x-1 whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {isOwnProduct && (
                            <>
                              <button
                                type="button"
                                onClick={() => onEditProduct(prod)}
                                aria-label={`Edit ${displayName}`}
                                className="p-1.5 rounded-lg text-slate-600 dark:text-[#8FA69C] hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (window.confirm(`Delete "${displayName}"?`)) {
                                    handleDeleteProduct(prod);
                                  }
                                }}
                                aria-label={`Delete ${displayName}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Infinite Scroll Sentinel + Responsive Progress & Manual Load Button */}
      {hasMore && (
        <div ref={loadMoreSentinelRef} className="pt-4 pb-2 flex flex-col items-center gap-2">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-[#8FA69C] tabular-nums">
            {isServerPagedTab
              ? `Showing ${visibleProducts.length.toLocaleString('en-IN')} of ${outOfStockCount.toLocaleString('en-IN')} out-of-stock products`
              : `Showing ${visibleProducts.length.toLocaleString('en-IN')} of ${filteredProducts.length.toLocaleString('en-IN')} products`}
          </p>
          {isLoadingPaged ? (
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <QLoader variant="inline" size="xs" label="Loading more products" />
              <span>
                {'Loading more products...'}
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleLoadMore}
              className="h-10 px-6 rounded-xl bg-white dark:bg-[#131F1B] hover:bg-emerald-50 dark:hover:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-emerald-700 dark:text-emerald-400 text-xs font-bold active:scale-[0.97] transition-transform cursor-pointer shadow-2xs"
            >
              {`Load ${PAGE_SIZE} More`}
            </button>
          )}
        </div>
      )}

      {/* 5-SECOND UNDO TOAST AFTER STOCK IN / OUT */}
      {stockToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom,0px)+8rem)] lg:bottom-20 z-40 max-w-[92vw] sm:max-w-md px-3.5 py-2.5 rounded-2xl bg-[#131F1B] dark:bg-[#1E312B] text-white border border-emerald-500/40 shadow-xl flex items-center gap-3 text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 duration-200 motion-reduce:animate-none"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="truncate">{stockToast.message}</span>
          {stockToast.delta !== 0 && (
            <button
              type="button"
              onClick={handleUndoToast}
              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] inline-flex items-center gap-1 shrink-0 active:scale-[0.97] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{'Undo'}</span>
            </button>
          )}
        </div>
      )}

      {/* FLOATING ACTION BUTTON (FAB): Barcode Scan (Mobile Only, Bottom Right above Mobile Bottom Nav) */}
      <button
        type="button"
        onClick={() => {
          unlockAudioFeedback();
          setShowBarcodeScanner(true);
        }}
        aria-label="Scan barcode for stock lookup or stock in"
        title="Scan Barcode"
        className="lg:hidden fixed right-4 bottom-[calc(env(safe-area-inset-bottom,0px)+5.25rem)] z-30 h-14 w-14 sm:w-auto sm:px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.97] text-white shadow-lg shadow-emerald-900/30 border border-emerald-400/30 inline-flex items-center justify-center gap-2 font-bold text-xs transition-all duration-150 ease-out motion-reduce:transition-none cursor-pointer"
      >
        <Barcode className="w-6 h-6 shrink-0" />
        <span className="hidden sm:inline">Scan</span>
      </button>

      {/* PRODUCT DETAIL & STOCK STEPPER BOTTOM SHEET */}
      <ProductDetailBottomSheet
        product={activeDetailProduct}
        displayName={activeDetailProduct ? getProductDisplayName(activeDetailProduct) : ''}
        initialMode={detailSheetState?.initialMode || 'in'}
        batches={batches}
        language={language}
        onClose={() => setDetailSheetState(null)}
        onConfirmAdjust={handleConfirmStockAdjust}
        onOpenFullStockIn={(prod) => { void openStockInForProduct(prod); }}
        onOpenBatches={(prod) => setSelectedProductForBatches(prod)}
        onEdit={canEditStock ? onEditProduct : undefined}
        onDelete={canEditStock ? handleDeleteProduct : undefined}
        onPreviewImage={(prod) => setPreviewImageProduct(prod)}
        canEditStock={canEditStock}
      />

      {/* MORE OPTIONS SHEET (View Mode, Category, Expiry, PDF, Print, CSV, Photo DB) */}
      <InventoryMoreSheet
        isOpen={showMoreSheet}
        viewMode={viewMode}
        selectedCategory={selectedCategory}
        selectedExpiryFilter={selectedExpiryFilter}
        categories={displayedCategories}
        expiryOptions={expiryOptions}
        onClose={() => setShowMoreSheet(false)}
        onChangeViewMode={setViewMode}
        onChangeCategory={setSelectedCategory}
        onChangeExpiryFilter={setSelectedExpiryFilter}
        onDownloadPDF={isOwnerUi ? () => downloadReportPDF(getStockReportPayload()) : undefined}
        onViewPDF={isOwnerUi ? () => viewReportPDF(getStockReportPayload()) : undefined}
        onPrintPDF={isOwnerUi ? () => printReport(getStockReportPayload()) : undefined}
        onExportCSV={
          isOwnerUi
            ? () => {
                const scopeParts: string[] = [];
                if (activeTab === 'LOW_STOCK') scopeParts.push('Low Stock Items');
                else if (activeTab === 'OUT_OF_STOCK') scopeParts.push('Out of Stock');
                else if (activeTab === 'EXPIRING') scopeParts.push('Expiring Soon');
                else if (activeTab === 'ALL') scopeParts.push('All Loaded Catalog');
                else scopeParts.push('Current Stock');

                if (selectedCategory !== 'All') scopeParts.push(`Category: ${selectedCategory}`);
                if (debouncedQuery.length > 0) scopeParts.push(`Search: ${debouncedQuery}`);

                exportInventoryToExcel({
                  products: filteredProducts,
                  scopeLabel: scopeParts.join(' | '),
                  filenamePrefix: 'Quicker_Store_Inventory'
                });
              }
            : undefined
        }
        onOpenPhotoDatabase={isOwnerUi ? () => setShowImageManager(true) : undefined}
        onOpenBannersModal={isOwnerUi ? () => setShowBannersManager(true) : undefined}
        onOpenBrandLogosModal={isOwnerUi ? () => setShowBrandLogosModal(true) : undefined}
      />

      {/* EXISTING MODALS (PRESERVED 100% UNCHANGED) */}
      {selectedProductForStockIn && (
        <StockInwardModal
          product={selectedProductForStockIn}
          onClose={() => {
            const closedProd = selectedProductForStockIn;
            setSelectedProductForStockIn(null);
            if (closedProd) {
              const fresh = products.find((p) => p.id === closedProd.id);
              if (fresh) {
                setOnlineSearchedProduct(fresh);
                setOnlineSearchResults((prev) =>
                  prev.some((p) => p.id === fresh.id)
                    ? prev.map((p) => (p.id === fresh.id ? fresh : p))
                    : [fresh, ...prev]
                );
              }
            }
          }}
        />
      )}

      {selectedProductForBatches && (
        <ProductBatchesModal
          product={selectedProductForBatches}
          onClose={() => setSelectedProductForBatches(null)}
        />
      )}

      <BarcodeScannerModal
        isOpen={showBarcodeScanner}
        onClose={() => setShowBarcodeScanner(false)}
        mode="lookup"
        onProductSelected={(prod) => { void openStockInForProduct(prod); }}
        onBarcodeScanned={(code) => setSearchQuery(code)}
        onBarcodeNotFound={(code) => {
          setSearchQuery(code);
          setPendingNewBarcode(code);
          setForceRegisterNewBarcode(true);
          setShowBarcodeScanner(false);
          setShowBarcodeStockIn(true);
        }}
      />

      <BarcodeStockInModal
        isOpen={showBarcodeStockIn}
        onClose={() => {
          setShowBarcodeStockIn(false);
          setPendingNewBarcode(undefined);
          setForceRegisterNewBarcode(false);
        }}
        initialBarcode={
          pendingNewBarcode || (/^\d{5,}$/.test(searchQuery.trim()) ? searchQuery.trim() : undefined)
        }
        forceRegisterNew={forceRegisterNewBarcode}
      />

      <ProductImageManagerModal
        isOpen={showImageManager}
        onClose={() => setShowImageManager(false)}
      />

      <PromotionalBannersModal
        isOpen={showBannersManager}
        onClose={() => setShowBannersManager(false)}
      />

      <ProductImagePreviewModal
        product={previewImageProduct}
        onClose={() => setPreviewImageProduct(null)}
        onImageUpdated={(productId, newUrl) => {
          const nextImg = newUrl || undefined;
          setPagedItems((prev) =>
            prev.map((p) => (p.id === productId ? { ...p, image_url: nextImg } : p))
          );
          setOnlineSearchResults((prev) =>
            prev.map((p) => (p.id === productId ? { ...p, image_url: nextImg } : p))
          );
          setOnlineSearchedProduct((prev) =>
            prev && prev.id === productId ? { ...prev, image_url: nextImg } : prev
          );
          setPreviewImageProduct((prev) =>
            prev && prev.id === productId ? { ...prev, image_url: nextImg } : prev
          );
        }}
      />

      {/* Brand Filter Bottom Sheet */}
      <BrandFilterSheet
        isOpen={showBrandSheet}
        onClose={() => setShowBrandSheet(false)}
        brands={availableBrands}
        selectedBrand={selectedBrand}
        onSelectBrand={(brand) => {
          handleSelectBrand(brand);
        }}
        onReset={() => {
          handleSelectBrand('All');
          setSelectedCategory('All');
        }}
        extraOptions={
          isOwnerUi ? (
            <button
              type="button"
              onClick={() => {
                setShowBrandSheet(false);
                setShowBrandLogosModal(true);
              }}
              className="w-full py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-bold text-xs inline-flex items-center justify-center gap-2 transition cursor-pointer active:scale-95"
            >
              <Tag className="w-4 h-4 text-emerald-600" />
              <span>⚙️ Manage Brand Master &amp; Logos</span>
            </button>
          ) : undefined
        }
      />

      {/* Brand Master Manager Modal */}
      <BrandLogoManagerModal
        isOpen={showBrandLogosModal}
        onClose={() => setShowBrandLogosModal(false)}
      />
    </div>
  );
};
