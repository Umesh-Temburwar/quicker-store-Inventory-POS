import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  Product, Sale, SaleItem, Purchase, DamageRecord, UdharCustomer, 
  UdharTransaction, Expense, TimeRangeFilter, PaymentMode,
  CustomerGender, CustomerAgeGroup, ProductBatch, ExpiryStatus,
  ProductReturn, RefundMode, ReturnReason, ReturnCondition,
  SupplierReturn, SupplierReturnReason, SupplierRefundStatus,
  UserRole, AdminActivity, AdminActionType
} from '../types';
import { 
  INITIAL_PRODUCTS, INITIAL_SALES, INITIAL_PURCHASES, 
  INITIAL_DAMAGES, INITIAL_CUSTOMERS, INITIAL_UDHAR_TRANSACTIONS, 
  INITIAL_EXPENSES, INITIAL_BATCHES 
} from '../lib/mockInitialData';
import { getShelfLifeDays, getSuggestedExpiryDate, generateBatchNumber, computeExpiryStatus } from '../lib/shelfLifeUtils';
import { supabase, getSupabaseConfig, generateUUID } from '../lib/supabase';
import {
  PRODUCT_SELECT_COLS,
  BATCH_SELECT_COLS,
  SALE_SELECT_COLS,
  PURCHASE_SELECT_COLS,
  DAMAGE_SELECT_COLS,
  EXPENSE_SELECT_COLS,
  UDHAR_CUSTOMER_SELECT_COLS,
  UDHAR_TRANSACTION_SELECT_COLS,
  PRODUCT_RETURN_SELECT_COLS,
  SUPPLIER_RETURN_SELECT_COLS,
  ADMIN_AUDIT_SELECT_COLS
} from '../lib/supabaseColumns';
import { realtimeManager } from '../services/realtime/realtimeManager';
import {
  isPublishableBarcode,
  recordCatalogueContribution as recordCatalogueContributionRpc,
  reportIncorrectCatalogueProduct
} from '../lib/barcodeService';
import { useAuth } from './AuthContext';
import { playNewOrderChime, startBlinkitOrderAlarm, stopBlinkitOrderAlarm } from '../utils/audioChime';
import { showOrderNotification } from '../services/notificationService';
import { startOfDay, startOfWeek, startOfMonth, startOfYear, isWithinInterval, parseISO } from 'date-fns';

export type AppView = 
  | 'dashboard' 
  | 'pos' 
  | 'sales'
  | 'inventory' 
  | 'purchases' 
  | 'damages' 
  | 'udhar' 
  | 'expenses' 
  | 'analytics' 
  | 'billing'
  | 'reorder'
  | 'expiry'
  | 'returns'
  | 'settings'
  | 'support'
  | 'image-health'
  | 'barcode-integrations'
  | 'automotive-parts'
  | 'supplier-pdf-import'
  | 'ecommerce-orders'
  | 'manage-business'
  | 'manage-branches'
  | 'manage-workspace';

export type GlobalScannerTarget = 'billing' | 'stock_in' | 'stock_edit' | null;

export type HistoryEntity =
  | 'sales'
  | 'purchases'
  | 'damages'
  | 'expenses'
  | 'returns'
  | 'supplierReturns'
  | 'udharTransactions';

const normalizeSaleItem = (item: SaleItem): SaleItem => {
  const qty = Number(item.quantity) || 0;
  const unitPrice = Number(item.unit_price) || 0;
  const totalPrice = Number(item.total_price) || 0;
  const gross = Number((qty * unitPrice).toFixed(2));
  const derivedDiscount = Math.max(0, Number((gross - totalPrice).toFixed(2)));
  const explicitDiscount =
    typeof item.discount === 'number' && Number.isFinite(item.discount)
      ? Math.max(0, Number(item.discount.toFixed(2)))
      : derivedDiscount;
  return {
    ...item,
    discount: explicitDiscount
  };
};

const normalizeSale = (sale: Sale): Sale => ({
  ...sale,
  items: Array.isArray(sale.items) ? sale.items.map(normalizeSaleItem) : []
});

const insertSaleItemsWithDiscountFallback = async (
  rows: Array<{
    id: string;
    sale_id: string;
    product_id: string | null;
    product_name: string;
    quantity: number;
    unit: string;
    unit_price: number;
    purchase_cost: number;
    discount: number;
    total_price: number;
  }>
): Promise<void> => {
  if (!supabase || rows.length === 0) return;
  const { error } = await supabase.from('sale_items').insert(rows);
  if (error) {
    const msg = (error.message || '').toLowerCase();
    if (error.code === '42703' || msg.includes('discount') || msg.includes('column')) {
      const fallbackRows = rows.map(({ discount: _ignored, ...rest }) => rest);
      await supabase.from('sale_items').insert(fallbackRows);
    }
  }
};

export interface HistoryPaginationMeta {
  hasMore: boolean;
  isLoading: boolean;
  offset: number;
}

const HISTORY_PAGE_SIZE = 150;
const FOCUS_REFRESH_COOLDOWN_MS = 3 * 60 * 1000; // 3-minute cooldown for non-critical visibility refreshes

const createInitialPaginationState = (): Record<HistoryEntity, HistoryPaginationMeta> => ({
  sales: { hasMore: false, isLoading: false, offset: 0 },
  purchases: { hasMore: false, isLoading: false, offset: 0 },
  damages: { hasMore: false, isLoading: false, offset: 0 },
  expenses: { hasMore: false, isLoading: false, offset: 0 },
  returns: { hasMore: false, isLoading: false, offset: 0 },
  supplierReturns: { hasMore: false, isLoading: false, offset: 0 },
  udharTransactions: { hasMore: false, isLoading: false, offset: 0 }
});

interface ServerPeriodMetrics {
  sales_count: number;
  total_sales_revenue: number;
  cash_collected: number;
  online_collected: number;
  udhar_given: number;
  cogs: number;
  gross_profit: number;
  operating_expenses: number;
  capital_investments: number;
  total_damages_loss: number;
  net_profit: number;
  total_purchases_amount: number;
  total_returns_count: number;
  total_refund_amount: number;
  total_outstanding_udhar: number;
}

const formatLocalYmd = (d: Date): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getPeriodDateBounds = (filter: TimeRangeFilter): { startDate: string | null; endDate: string | null } => {
  if (filter === 'all') {
    return { startDate: null, endDate: null };
  }
  const now = new Date();
  const endDate = formatLocalYmd(now);
  if (filter === 'today') {
    return { startDate: endDate, endDate };
  }
  if (filter === 'week') {
    return { startDate: formatLocalYmd(startOfWeek(now, { weekStartsOn: 1 })), endDate };
  }
  if (filter === 'month') {
    return { startDate: formatLocalYmd(startOfMonth(now)), endDate };
  }
  return { startDate: formatLocalYmd(startOfYear(now)), endDate };
};

const mergeUniqueById = <T extends { id: string }>(existing: T[], incoming: T[]): T[] => {
  const seen = new Set(existing.map((item) => item.id));
  const additions = incoming.filter((item) => item && item.id && !seen.has(item.id));
  return additions.length > 0 ? [...existing, ...additions] : existing;
};

interface StoreContextType {
  // Navigation & Settings
  activeView: AppView;
  setActiveView: (view: AppView) => void;
  // 3 Global Shake Gestures for 3 Barcode Scanners
  globalScannerRequest: GlobalScannerTarget;
  triggerGlobalScanner: (target: 'billing' | 'stock_in' | 'stock_edit') => void;
  consumeGlobalScannerRequest: (target: 'billing' | 'stock_in' | 'stock_edit') => boolean;
  isBillingScannerRequested: boolean;
  triggerGlobalBillingScanner: () => void;
  consumeBillingScannerRequest: () => boolean;
  isBarcodeScannerOpen: boolean;
  setIsBarcodeScannerOpen: (open: boolean) => void;
  timeFilter: TimeRangeFilter;
  setTimeFilter: (filter: TimeRangeFilter) => void;
  isSupabaseConnected: boolean;
  isSyncing: boolean;
  syncWithSupabase: () => Promise<void>;
  refreshData: () => Promise<void>;
  resetToSampleData: () => void;
  
  // Data State
  products: Product[];
  totalCatalogCount: number;
  totalBarcodesCount: number;
  inStockCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  refreshInventoryCounts: () => Promise<void>;
  batches: ProductBatch[];
  sales: Sale[];
  purchases: Purchase[];
  damages: DamageRecord[];
  customers: UdharCustomer[];
  udharTransactions: UdharTransaction[];
  expenses: Expense[];
  returns: ProductReturn[];
  supplierReturns: SupplierReturn[];
  adminActivities: AdminActivity[];
  historyPagination: Record<HistoryEntity, HistoryPaginationMeta>;
  loadOlderHistory: (entity: HistoryEntity) => Promise<void>;
  logAdminActivity: (activity: Omit<AdminActivity, 'id' | 'created_at'>) => Promise<AdminActivity>;
  clearAdminActivities: () => Promise<{ success: boolean; deletedCount: number; error?: string }>;
  
  // Receipt
  currentReceipt: Sale | null;
  setCurrentReceipt: (sale: Sale | null) => void;

  // Actions
  addProduct: (product: Omit<Product, 'id' | 'created_at'>) => Promise<Product>;
  /**
   * PHASE 105 / 110 — Adopt a STATE catalogue (own-state) product into THIS store's
   * inventory so it becomes a real stockable tenant product. Idempotent: returns
   * the existing product when this store already owns the barcode.
   */
  adoptCatalogueProduct: (input: {
    catalogueProductId?: string;
    barcode?: string;
    product?: Product;
    sellingPrice?: number;
    purchasePrice?: number;
    unit?: string;
  }) => Promise<Product | null>;
  /**
   * PHASE 110 — Publish a newly registered (previously unknown) product to the
   * SHARED STATE catalogue so authorized businesses in the SAME state can
   * scan/search it. The state is derived server-side from the active business
   * workspace; nothing is published for other states. Idempotent.
   */
  publishProductToCatalogue: (input: {
    barcode: string;
    productName: string;
    brand?: string;
    category?: string;
    manufacturerGtin?: string;
    imageUrl?: string;
  }) => Promise<{ catalogueProductId: string | null; published: boolean }>;
  /**
   * PHASE 107 — record THIS store's registered business location against a
   * catalogue product (server-side location). Idempotent; reuses catalogue id.
   */
  recordCatalogueContribution: (input: {
    catalogueProductId?: string;
    barcode?: string;
    unit?: string;
    packSize?: string;
    subcategory?: string;
    barcodeType?: string;
  }) => Promise<{ recorded: boolean; regionScope?: string; contributionCount?: number } | null>;
  /** PHASE 107 — report an incorrect catalogue product for moderation. */
  reportCatalogueProduct: (input: {
    catalogueProductId?: string;
    barcode?: string;
    reason: string;
    details?: string;
  }) => Promise<boolean>;
  /** PHASE 107 — retry any catalogue publishes that previously failed. */
  retryPendingCataloguePublishes: () => Promise<void>;
  updateProduct: (id: string, updates: Partial<Product>) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  adjustStock: (
    id: string, 
    qtyDelta: number, 
    reason?: string,
    batchInfo?: { 
      batch_id?: string; 
      batch_no?: string; 
      expiry_date?: string; 
      mfg_date?: string;
      supplier_name?: string;
    },
    productFallback?: Product
  ) => Promise<void>;

  addStockEntries: (
    productId: string,
    entries: Array<{
      batch_id?: string;
      batch_no?: string;
      mfg_date?: string;
      expiry_date: string;
      quantity: number;
      purchase_price?: number;
      selling_price?: number;
      supplier_name?: string;
      lot_type?: 'fresh_today' | 'previous_lot' | 'existing_batch';
      notes?: string;
    }>,
    productFallback?: Product
  ) => Promise<void>;

  addBatch: (batchData: Omit<ProductBatch, 'id' | 'created_at'>, productFallback?: Product) => Promise<ProductBatch>;
  updateBatch: (id: string, updates: Partial<ProductBatch>) => Promise<void>;
  deleteBatch: (id: string) => Promise<void>;
  
  createSale: (saleData: {
    customer_name: string;
    customer_phone?: string;
    customer_gender?: CustomerGender;
    customer_age_group?: CustomerAgeGroup;
    customer_age?: number;
    total_amount: number;
    discount: number;
    net_amount: number;
    payment_mode: PaymentMode;
    cash_amount: number;
    online_amount: number;
    udhar_amount: number;
    created_by_name?: string;
    created_by_email?: string;
    created_by_role?: UserRole;
    admin_slot?: 1 | 2 | null;
    counter_name?: string;
    items: Array<{
      product_id: string;
      product_name: string;
      quantity: number;
      unit: string;
      unit_price: number;
      purchase_cost: number;
      total_price: number;
    }>;
    idempotency_key?: string;
  }) => Promise<Sale>;

  createPurchase: (purchaseData: Omit<Purchase, 'id' | 'created_at'>) => Promise<void>;
  addPurchase: (purchaseData: Omit<Purchase, 'id' | 'created_at'>) => Promise<void>;
  recordDamage: (damageData: Omit<DamageRecord, 'id' | 'created_at'>) => Promise<void>;
  
  addUdharCustomer: (customerData: {
    name: string;
    phone: string;
    address?: string;
    notes?: string;
  }) => Promise<UdharCustomer>;
  
  recordUdharPayment: (
    customerId: string, 
    amount: number, 
    paymentMode: 'Cash' | 'Online_UPI', 
    notes?: string
  ) => Promise<void>;

  addExpense: (expenseData: Omit<Expense, 'id' | 'created_at'>) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;

  // Product Returns (Customer)
  createReturn: (returnData: Omit<ProductReturn, 'id' | 'return_no' | 'created_at'>) => Promise<ProductReturn>;
  processSaleReturn: (payload: {
    sale_id?: string;
    invoice_no?: string;
    customer_name?: string;
    customer_phone?: string;
    refund_mode: RefundMode;
    reason: ReturnReason;
    condition: ReturnCondition;
    notes?: string;
    return_date?: string;
    items: Array<{
      product_id: string;
      product_name: string;
      quantity: number;
      unit: string;
      unit_price: number;
      refund_amount: number;
    }>;
  }) => Promise<ProductReturn[]>;
  deleteReturn: (id: string) => Promise<void>;
  deleteSale: (saleId: string) => Promise<void>;
  updateSale: (saleId: string, updates: {
    customer_name?: string;
    customer_phone?: string;
    customer_gender?: CustomerGender;
    customer_age_group?: CustomerAgeGroup;
    payment_mode?: PaymentMode;
    discount?: number;
    items?: SaleItem[];
  }) => Promise<void>;

  // Supplier Returns (damaged/expired stock returned to supplier)
  createSupplierReturn: (returnData: Omit<SupplierReturn, 'id' | 'return_no' | 'created_at'>) => Promise<SupplierReturn>;
  updateSupplierRefundStatus: (
    id: string, 
    newStatus: SupplierRefundStatus, 
    refundMode?: 'Cash' | 'Online_UPI' | 'Credit_Deduction' | 'Replacement', 
    notes?: string
  ) => Promise<void>;
  deleteSupplierReturn: (id: string) => Promise<void>;

  // Filtered views and analytics
  filteredSales: Sale[];
  filteredPurchases: Purchase[];
  filteredExpenses: Expense[];
  filteredDamages: DamageRecord[];
  filteredReturns: ProductReturn[];
  filteredSupplierReturns: SupplierReturn[];
  
  // Metrics
  metrics: {
    totalSalesRevenue: number;
    cashCollected: number;
    onlineCollected: number;
    udharGiven: number;
    totalPurchasesAmount: number;
    cogs: number;
    grossProfit: number;
    operatingExpenses: number;
    capitalInvestments: number;
    netProfit: number;
    totalDamagesLoss: number;
    totalOutstandingUdhar: number;
    lowStockCount: number;
    outOfStockCount: number;
    // Batch Expiry Metrics
    expiredBatchesCount: number;
    expiringTodayBatchesCount: number;
    expiringTomorrowBatchesCount: number;
    expiring3DaysBatchesCount: number;
    freshBatchesCount: number;
    totalActiveBatches: number;
    // Returns Metrics
    totalReturnsCount: number;
    totalRefundAmount: number;
    todayRefundAmount: number;
    // Supplier Returns Metrics
    totalSupplierReturnsCount: number;
    totalSupplierRefundAmount: number;
    totalSupplierRefundReceived: number;
    pendingSupplierRefundAmount: number;
    supplierReplacementCount: number;
    // Compatibility Aliases
    totalCOGS: number;
    creditGiven: number;
    // E-Commerce Metrics
    pendingOnlineOrdersCount: number;
  };
}

// LocalStorage Version Migration: Clean all dummy/sample/leaked cross-store data
const STORAGE_CLEAN_VERSION_KEY = 'yd_clean_data_version';
const CURRENT_CLEAN_VERSION = 'v5_strict_store_isolation_phase90';

if (typeof window !== 'undefined') {
  try {
    const currentVersion = localStorage.getItem(STORAGE_CLEAN_VERSION_KEY);
    if (currentVersion !== CURRENT_CLEAN_VERSION) {
      // Clear out legacy mock data and any pre-Phase-90 cached store slices
      Object.keys(localStorage).forEach((key) => {
        if (
          key === 'yd_products' ||
          key === 'yd_batches' ||
          key === 'yd_sales' ||
          key === 'yd_purchases' ||
          key === 'yd_damages' ||
          key === 'yd_customers' ||
          key === 'yd_udhar_transactions' ||
          key === 'yd_expenses' ||
          key.startsWith('yd_u_')
        ) {
          localStorage.removeItem(key);
        }
      });
      localStorage.setItem(STORAGE_CLEAN_VERSION_KEY, CURRENT_CLEAN_VERSION);
    }
  } catch {
    // Ignore storage errors
  }
}

export const VALID_APP_VIEWS: AppView[] = [
  'dashboard', 'pos', 'sales', 'inventory', 'purchases', 
  'damages', 'udhar', 'expenses', 'analytics', 'billing', 'reorder', 
  'expiry', 'returns', 'settings', 'support', 'image-health', 'barcode-integrations',
  'automotive-parts', 'supplier-pdf-import', 'ecommerce-orders',
  'manage-business', 'manage-branches', 'manage-workspace'
];

const getInitialAppView = (): AppView => {
  if (typeof window !== 'undefined') {
    const rawHash = window.location.hash.replace(/^#\/?/, '').split('?')[0];
    if (VALID_APP_VIEWS.includes(rawHash as AppView)) {
      return rawHash as AppView;
    }
    try {
      const saved = localStorage.getItem('yd_active_view');
      if (saved && VALID_APP_VIEWS.includes(saved as AppView)) {
        return saved as AppView;
      }
    } catch {
      // Ignore
    }
  }
  return 'dashboard';
};

/**
 * PHASE 107 — pending catalogue publish queue.
 * Failed auto-publishes are persisted locally and retried later so a slow /
 * offline network never silently loses a contribution.
 */
interface PendingCataloguePublish {
  barcode: string;
  productName: string;
  brand?: string;
  category?: string;
  manufacturerGtin?: string;
  imageUrl?: string;
  attempts?: number;
  ts?: number;
}

/**
 * PHASE 110 — the pending-publish queue is NAMESPACED PER BUSINESS (store id)
 * so a barcode queued while Business A (e.g. Maharashtra) is active can never be
 * published under Business B's state (e.g. Gujarat) after a workspace switch.
 * The Phase 107 un-namespaced key is removed by clearStateCatalogueCache().
 */
const PENDING_CATALOGUE_KEY_PREFIX = 'ydo_pending_catalogue_publishes';

function pendingCatalogueKey(storeId?: string | null): string {
  return `${PENDING_CATALOGUE_KEY_PREFIX}_${storeId || 'anon'}`;
}

function readPendingPublishes(storeId?: string | null): PendingCataloguePublish[] {
  try {
    const raw = localStorage.getItem(pendingCatalogueKey(storeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingPublishes(list: PendingCataloguePublish[], storeId?: string | null): void {
  try {
    localStorage.setItem(pendingCatalogueKey(storeId), JSON.stringify(list));
  } catch {
    /* storage unavailable — ignore */
  }
}

function enqueuePendingPublish(item: PendingCataloguePublish, storeId?: string | null): void {
  const queue = readPendingPublishes(storeId);
  if (queue.some((q) => q.barcode === item.barcode)) return;
  queue.push({ ...item, attempts: 0, ts: Date.now() });
  writePendingPublishes(queue.slice(-100), storeId);
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user: authUser, isLoading: isAuthLoading, workerProfile } = useAuth();
  const activeStoreId = workerProfile?.storeId || null;
  const activeStoreIdRef = useRef<string | null>(activeStoreId);
  activeStoreIdRef.current = activeStoreId;
  const [activeView, setActiveViewState] = useState<AppView>(getInitialAppView);

  const setActiveView = useCallback((newView: AppView, pushHistory = true) => {
    setActiveViewState(newView);
    try {
      localStorage.setItem('yd_active_view', newView);
      if (pushHistory && typeof window !== 'undefined') {
        const targetHash = `#/${newView}`;
        const pathChanged = window.location.pathname !== '/' && window.location.pathname !== '/index.html';
        if (pathChanged || window.location.hash !== targetHash) {
          window.history.pushState({ view: newView }, '', `/${targetHash}`);
          if (pathChanged) {
            window.dispatchEvent(new Event('hashchange'));
          }
        }
      }
    } catch {
      // Ignore history errors
    }
  }, []);

  // 3 Global Shake Gestures for 3 Barcode Scanners (Billing, Stock-In, Stock-Edit)
  const [globalScannerRequest, setGlobalScannerRequest] = useState<GlobalScannerTarget>(null);
  const [isBillingScannerRequested, setIsBillingScannerRequested] = useState<boolean>(false);
  const [isBarcodeScannerOpen, setIsBarcodeScannerOpen] = useState<boolean>(false);

  const triggerGlobalScanner = useCallback((target: 'billing' | 'stock_in' | 'stock_edit') => {
    // If scanner modal is already open anywhere, do not reopen/duplicate
    if (isBarcodeScannerOpen) return;

    setGlobalScannerRequest(target);
    if (target === 'billing') {
      setIsBillingScannerRequested(true);
    }

    const destinationView: AppView = target === 'billing' ? 'pos' : 'inventory';
    setActiveViewState((currentView) => {
      if (currentView !== destinationView) {
        try {
          localStorage.setItem('yd_active_view', destinationView);
          if (typeof window !== 'undefined') {
            const targetHash = `#/${destinationView}`;
            if (window.location.hash !== targetHash) {
              window.history.pushState({ view: destinationView }, '', targetHash);
            }
          }
        } catch {}
        return destinationView;
      }
      return currentView;
    });
  }, [isBarcodeScannerOpen]);

  const consumeGlobalScannerRequest = useCallback((target: 'billing' | 'stock_in' | 'stock_edit'): boolean => {
    let matched = false;
    setGlobalScannerRequest((prev) => {
      if (prev === target) {
        matched = true;
        return null;
      }
      return prev;
    });
    if (target === 'billing') {
      setIsBillingScannerRequested(false);
    }
    return matched;
  }, []);

  const triggerGlobalBillingScanner = useCallback(() => {
    triggerGlobalScanner('billing');
  }, [triggerGlobalScanner]);

  const consumeBillingScannerRequest = useCallback((): boolean => {
    return consumeGlobalScannerRequest('billing');
  }, [consumeGlobalScannerRequest]);

  // Listen for browser Back/Forward (popstate) so website NEVER exits on back gesture
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const rawHash = window.location.hash.replace(/^#/, '');
    const isLandingAnchor =
      rawHash === 'top' ||
      rawHash === 'modules' ||
      rawHash === 'counter' ||
      rawHash === 'how-it-works' ||
      rawHash === 'security' ||
      rawHash === 'landing-support-section';

    const isKnownRootPath =
      window.location.pathname === '/' || window.location.pathname === '/index.html';

    if (
      !authUser ||
      !isKnownRootPath ||
      isLandingAnchor ||
      window.location.pathname === '/brand/preview' ||
      window.location.pathname === '/brand/loader' ||
      window.location.hash === '#/brand/preview' ||
      window.location.hash === '#/brand/loader' ||
      window.location.hash.startsWith('#/brand/preview?') ||
      window.location.hash.startsWith('#/brand/loader?')
    ) {
      return;
    }

    // Normalize empty initial hash once authenticated, but preserve explicit unknown hashes for 404 handling
    const initialRaw = window.location.hash.replace(/^#\/?/, '').split('?')[0];
    if (!initialRaw) {
      window.history.replaceState({ view: activeView }, '', `#/${activeView}`);
    } else if (VALID_APP_VIEWS.includes(initialRaw as AppView)) {
      window.history.replaceState({ view: initialRaw }, '', `#/${initialRaw}`);
    }

    const handlePopState = (e: PopStateEvent) => {
      // If in-app report preview modal is open, dismiss it on back navigation
      const reportModal = document.getElementById('yd-report-modal');
      if (reportModal) {
        reportModal.remove();
      }

      const currentRawHash = window.location.hash.replace(/^#\/?/, '').split('?')[0] as AppView;
      const target: AppView = (e.state && e.state.view && VALID_APP_VIEWS.includes(e.state.view))
        ? e.state.view
        : VALID_APP_VIEWS.includes(currentRawHash)
          ? currentRawHash
          : 'dashboard';

      setActiveViewState(target);
      try {
        localStorage.setItem('yd_active_view', target);
      } catch {
        // Ignore
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [authUser]);

  const [timeFilter, setTimeFilter] = useState<TimeRangeFilter>('today');
  const [isSupabaseConnected, setIsSupabaseConnected] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [currentReceipt, setCurrentReceipt] = useState<Sale | null>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [totalCatalogCount, setTotalCatalogCount] = useState<number>(0);
  const [totalBarcodesCount, setTotalBarcodesCount] = useState<number>(0);
  const [inStockCount, setInStockCount] = useState<number>(0);
  const [lowStockCount, setLowStockCount] = useState<number>(0);
  const [outOfStockCount, setOutOfStockCount] = useState<number>(0);

  // Real-time tracking of pending online customer orders
  const [pendingOnlineOrdersCount, setPendingOnlineOrdersCount] = useState<number>(0);
  const prevPendingCountRef = useRef<number | null>(null);
  const knownOrderIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!supabase || isAuthLoading || !authUser || workerProfile === null) {
      setPendingOnlineOrdersCount(0);
      prevPendingCountRef.current = null;
      knownOrderIdsRef.current.clear();
      stopBlinkitOrderAlarm();
      return;
    }
    let isMounted = true;
    const fetchPendingOrdersAndCount = async () => {
      try {
        let ordersQuery = supabase
          .from('ecommerce_orders')
          .select('id, order_no, order_status, total_amount, customer_name, created_at', { count: 'exact' })
          .in('order_status', ['PLACED', 'CONFIRMED', 'PREPARING'])
          .order('created_at', { ascending: false });
        if (activeStoreId) {
          ordersQuery = ordersQuery.eq('store_id', activeStoreId);
        }
        const { data, count, error } = await ordersQuery;

        if (!error && count !== null && isMounted) {
          setPendingOnlineOrdersCount(count);

          const unacceptedOrders = data ? data.filter((o) => o.order_status === 'PLACED') : [];
          if (unacceptedOrders.length > 0) {
            startBlinkitOrderAlarm(`Order #${unacceptedOrders[0].order_no}`);
          } else {
            stopBlinkitOrderAlarm();
          }

          if (data && count > 0) {
            if (prevPendingCountRef.current !== null && count > prevPendingCountRef.current) {
              const incoming = data.filter(
                (o) => !knownOrderIdsRef.current.has(o.id) && o.order_status === 'PLACED'
              );
              if (incoming.length > 0) {
                showOrderNotification({
                  orderNo: incoming[0].order_no,
                  customerName: incoming[0].customer_name,
                  amount: incoming[0].total_amount,
                  orderId: incoming[0].id,
                }).catch(console.error);
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(
                    new CustomEvent('yd_new_online_order_alert', {
                      detail: { order: incoming[0], count },
                    })
                  );
                }
              }
            } else if (prevPendingCountRef.current === null && count > 0) {
              if (typeof window !== 'undefined') {
                window.dispatchEvent(
                  new CustomEvent('yd_new_online_order_alert', {
                    detail: { order: data[0], count },
                  })
                );
              }
            }
          }

          if (data) {
            data.forEach((o) => knownOrderIdsRef.current.add(o.id));
          }
          prevPendingCountRef.current = count;
        }
      } catch {
        // Offline or table not accessible
      }
    };

    fetchPendingOrdersAndCount();

    const pollTimer = setInterval(fetchPendingOrdersAndCount, 8000);

    const channel = supabase
      .channel(`store-ecommerce-orders-count-${authUser.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ecommerce_orders' },
        () => {
          fetchPendingOrdersAndCount();
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      clearInterval(pollTimer);
      supabase.removeChannel(channel);
    };
  }, [authUser?.id, isAuthLoading, workerProfile, activeStoreId]);

  const [batches, setBatches] = useState<ProductBatch[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [damages, setDamages] = useState<DamageRecord[]>([]);
  const [customers, setCustomers] = useState<UdharCustomer[]>([]);
  const [udharTransactions, setUdharTransactions] = useState<UdharTransaction[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [returns, setReturns] = useState<ProductReturn[]>([]);
  const [supplierReturns, setSupplierReturns] = useState<SupplierReturn[]>([]);
  const [adminActivities, setAdminActivities] = useState<AdminActivity[]>([]);

  // Reset all in-memory store data cleanly whenever authenticated user changes (prevents cross-account cache bleed)
  const activeStoragePrefix = authUser?.id ? `yd_u_${authUser.id}_` : null;
  const lastLoadedUserIdRef = useRef<string | null>(null);

  // Safe helper to persist strictly under the active user's storage namespace
  const safeSetItem = useCallback((baseKey: string, data: any) => {
    if (!activeStoragePrefix) return;
    try {
      localStorage.setItem(`${activeStoragePrefix}${baseKey}`, JSON.stringify(data));
    } catch (e) {
      console.warn(`[LocalStorage] Quota exceeded or error saving ${baseKey}:`, e);
    }
  }, [activeStoragePrefix]);

  // Listen for delivered online orders to automatically register them in Profit & Sales tracking
  useEffect(() => {
    const handleDeliveredSale = (e: any) => {
      if (e.detail?.sale) {
        const deliveredSale = normalizeSale(e.detail.sale);
        setSales((prev) => {
          if (prev.some((s) => s.id === deliveredSale.id || s.invoice_no === deliveredSale.invoice_no)) {
            return prev;
          }
          return [deliveredSale, ...prev];
        });
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('yd_online_order_delivered', handleDeliveredSale);
      return () => window.removeEventListener('yd_online_order_delivered', handleDeliveredSale);
    }
  }, []);

  useEffect(() => {
    const currentUid = authUser?.id || null;
    if (lastLoadedUserIdRef.current === currentUid) return;
    lastLoadedUserIdRef.current = currentUid;

    if (!currentUid) {
      setProducts([]);
      setBatches([]);
      setSales([]);
      setPurchases([]);
      setDamages([]);
      setCustomers([]);
      setUdharTransactions([]);
      setExpenses([]);
      setReturns([]);
      setSupplierReturns([]);
      setAdminActivities([]);
      setTotalCatalogCount(0);
      setTotalBarcodesCount(0);
      setInStockCount(0);
      setLowStockCount(0);
      setOutOfStockCount(0);
      setCurrentReceipt(null);
      setIsSupabaseConnected(false);
      return;
    }

    const prefix = `yd_u_${currentUid}_`;
    const loadArr = <T,>(suffix: string): T[] => {
      try {
        const raw = localStorage.getItem(`${prefix}${suffix}`);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };

    const cachedProds = loadArr<Product>('products').filter((p) => p && p.stock_quantity > 0);
    setProducts(cachedProds);
    setBatches(loadArr<ProductBatch>('batches'));
    setSales(loadArr<Sale>('sales'));
    setPurchases(loadArr<Purchase>('purchases'));
    setDamages(loadArr<DamageRecord>('damages'));
    setCustomers(loadArr<UdharCustomer>('customers'));
    setUdharTransactions(loadArr<UdharTransaction>('udhar_transactions'));
    setExpenses(loadArr<Expense>('expenses'));
    setReturns(loadArr<ProductReturn>('returns'));
    setSupplierReturns(loadArr<SupplierReturn>('supplier_returns'));
    const oneDayAgoMs = Date.now() - 24 * 60 * 60 * 1000;
    setAdminActivities(
      loadArr<AdminActivity>('admin_activities').filter((a) => new Date(a.created_at).getTime() >= oneDayAgoMs)
    );
    setTotalCatalogCount(cachedProds.length);
    setTotalBarcodesCount(cachedProds.filter((p) => p.barcode).length);
    setInStockCount(cachedProds.length);
    setLowStockCount(cachedProds.filter((p) => p.stock_quantity > 0 && p.stock_quantity <= (p.min_stock_alert || 5)).length);
    setOutOfStockCount(0);
  }, [authUser?.id]);

  // Save to user-scoped localStorage on state changes safely
  useEffect(() => {
    safeSetItem('returns', returns);
  }, [returns, safeSetItem]);
  useEffect(() => {
    safeSetItem('supplier_returns', supplierReturns);
  }, [supplierReturns, safeSetItem]);
  useEffect(() => {
    safeSetItem('admin_activities', adminActivities);
  }, [adminActivities, safeSetItem]);
  useEffect(() => {
    const inStockOnly = products.filter(p => p.stock_quantity > 0);
    safeSetItem('products', inStockOnly);
  }, [products, safeSetItem]);

  useEffect(() => {
    safeSetItem('batches', batches);
  }, [batches, safeSetItem]);

  useEffect(() => {
    safeSetItem('sales', sales);
  }, [sales, safeSetItem]);

  useEffect(() => {
    safeSetItem('purchases', purchases);
  }, [purchases, safeSetItem]);

  useEffect(() => {
    safeSetItem('damages', damages);
  }, [damages, safeSetItem]);

  useEffect(() => {
    safeSetItem('customers', customers);
  }, [customers, safeSetItem]);

  useEffect(() => {
    safeSetItem('udhar_transactions', udharTransactions);
  }, [udharTransactions, safeSetItem]);

  useEffect(() => {
    safeSetItem('expenses', expenses);
  }, [expenses, safeSetItem]);

  const [historyPagination, setHistoryPagination] = useState<Record<HistoryEntity, HistoryPaginationMeta>>(
    createInitialPaginationState
  );
  const historyPaginationRef = useRef(historyPagination);
  historyPaginationRef.current = historyPagination;

  const countsInFlightRef = useRef<Promise<void> | null>(null);
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const lastCountsRefreshAtRef = useRef<number>(0);

  // Central Realtime Multi-Device Broadcast helper
  // Reuses the shared subscribed `dairy-channel-signals` channel (eliminates orphan `dairy-shop-live-sync` channels)
  const broadcastMutation = useCallback((entity: string, action: string, id?: string) => {
    void realtimeManager.emitSignal({
      type: 'STORE_MUTATION',
      entity,
      action,
      id,
      updated_at: new Date().toISOString()
    });
  }, []);

  // Fast Server Aggregate Inventory Counts (Single-flight deduplicated RPC with HEAD fallback)
  const refreshInventoryCounts = useCallback(async () => {
    if (!supabase) return;
    if (countsInFlightRef.current) {
      return countsInFlightRef.current;
    }

    const client = supabase;
    const req = (async () => {
      const storeId = activeStoreIdRef.current;
      if (!storeId) {
        setInStockCount(0);
        setLowStockCount(0);
        setOutOfStockCount(0);
        setTotalCatalogCount(0);
        setTotalBarcodesCount(0);
        lastCountsRefreshAtRef.current = Date.now();
        return;
      }

      try {
        const { data, error } = await client.rpc('fn_get_inventory_counts', { p_store_id: storeId });
        if (!error && data && data.store_id === storeId) {
          if (typeof data.in_stock_count === 'number') setInStockCount(data.in_stock_count);
          if (typeof data.low_stock_count === 'number') setLowStockCount(data.low_stock_count);
          if (typeof data.out_of_stock_count === 'number') setOutOfStockCount(data.out_of_stock_count);
          if (typeof data.total_catalogue_count === 'number') setTotalCatalogCount(data.total_catalogue_count);
          if (typeof data.total_barcodes_count === 'number') setTotalBarcodesCount(data.total_barcodes_count);
          lastCountsRefreshAtRef.current = Date.now();
          return;
        }
      } catch {
        // Fallback if RPC is not installed in database yet
      }

      // Fallback: lightweight HEAD count queries ONLY when RPC is unavailable
      try {
        let qIn = client.from('products').select('id', { count: 'exact', head: true }).gt('stock_quantity', 0);
        let qOut = client.from('products').select('id', { count: 'exact', head: true }).lte('stock_quantity', 0);
        let qTot = client.from('products').select('id', { count: 'exact', head: true });
        let qBar = client
          .from('products')
          .select('id', { count: 'exact', head: true })
          .not('barcode', 'is', null)
          .neq('barcode', '');

        qIn = qIn.eq('store_id', storeId);
        qOut = qOut.eq('store_id', storeId);
        qTot = qTot.eq('store_id', storeId);
        qBar = qBar.eq('store_id', storeId);

        const [inStockRes, outOfStockRes, totalCatRes, barcodeRes] = await Promise.all([
          qIn,
          qOut,
          qTot,
          qBar
        ]);
        if (inStockRes.count !== null && inStockRes.count !== undefined) setInStockCount(inStockRes.count);
        if (outOfStockRes.count !== null && outOfStockRes.count !== undefined) setOutOfStockCount(outOfStockRes.count);
        if (totalCatRes.count !== null && totalCatRes.count !== undefined) setTotalCatalogCount(totalCatRes.count);
        if (barcodeRes.count !== null && barcodeRes.count !== undefined) setTotalBarcodesCount(barcodeRes.count);
        lastCountsRefreshAtRef.current = Date.now();
      } catch (e) {
        console.warn('Fallback inventory counts notice:', e);
      }
    })();

    countsInFlightRef.current = req;
    try {
      await req;
    } finally {
      if (countsInFlightRef.current === req) {
        countsInFlightRef.current = null;
      }
    }
  }, []);

  const countThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleCountsRefresh = useCallback(() => {
    if (countThrottleRef.current) clearTimeout(countThrottleRef.current);
    countThrottleRef.current = setTimeout(() => {
      void refreshInventoryCounts();
    }, 800);
  }, [refreshInventoryCounts]);

  // Targeted single-product refresh (avoids full catalogue reloads on single-item signals)
  const refreshProductById = useCallback(async (productId: string) => {
    if (!supabase || !productId) return;
    try {
      const { data, error } = await supabase
        .from('products')
        .select(PRODUCT_SELECT_COLS)
        .eq('id', productId)
        .maybeSingle();

      if (error || !data) return;
      const row = data as unknown as Product;
      setProducts((prev) => {
        const index = prev.findIndex((p) => p.id === row.id);
        if (index !== -1) {
          const updated = [...prev];
          updated[index] = { ...prev[index], ...row };
          return updated;
        }
        return row.stock_quantity > 0 ? [row, ...prev] : prev;
      });
    } catch {
      // Non-blocking targeted refresh
    }
  }, []);

  // Targeted single-sale refresh (replaces full 12-table syncWithSupabase after bill edit / partial return)
  const refreshSaleById = useCallback(async (saleId: string) => {
    if (!supabase || !saleId) return;
    try {
      const { data, error } = await supabase
        .from('sales')
        .select(SALE_SELECT_COLS)
        .eq('id', saleId)
        .maybeSingle();

      if (!error && data) {
        const refreshed = normalizeSale(data as unknown as Sale);
        setSales((prev) => prev.map((s) => (s.id === saleId ? refreshed : s)));
      }
    } catch {
      // Non-blocking targeted refresh
    }
  }, []);

  // Load older historical records on demand via deterministic server-side range() pagination
  const loadOlderHistory = useCallback(async (entity: HistoryEntity) => {
    if (!supabase) return;
    const currentMeta = historyPaginationRef.current[entity];
    if (!currentMeta.hasMore || currentMeta.isLoading) return;

    const from = currentMeta.offset;
    const to = from + HISTORY_PAGE_SIZE - 1;

    setHistoryPagination((prev) => ({
      ...prev,
      [entity]: { ...prev[entity], isLoading: true }
    }));

    try {
      let fetchedLength = 0;
      const storeId = activeStoreIdRef.current;

      if (entity === 'sales') {
        let q = supabase
          .from('sales')
          .select(SALE_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to);
        if (storeId) q = q.eq('store_id', storeId);
        const { data, error } = await q;
        if (!error && data) {
          const rows = (data as unknown as Sale[]).map(normalizeSale);
          fetchedLength = rows.length;
          setSales((prev) => mergeUniqueById(prev, rows));
        }
      } else if (entity === 'purchases') {
        let q = supabase
          .from('purchases')
          .select(PURCHASE_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to);
        if (storeId) q = q.eq('store_id', storeId);
        const { data, error } = await q;
        if (!error && data) {
          const rows = data as unknown as Purchase[];
          fetchedLength = rows.length;
          setPurchases((prev) => mergeUniqueById(prev, rows));
        }
      } else if (entity === 'damages') {
        let q = supabase
          .from('damage_records')
          .select(DAMAGE_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to);
        if (storeId) q = q.eq('store_id', storeId);
        const { data, error } = await q;
        if (!error && data) {
          const rows = data as unknown as DamageRecord[];
          fetchedLength = rows.length;
          setDamages((prev) => mergeUniqueById(prev, rows));
        }
      } else if (entity === 'expenses') {
        let q = supabase
          .from('expenses')
          .select(EXPENSE_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to);
        if (storeId) q = q.eq('store_id', storeId);
        const { data, error } = await q;
        if (!error && data) {
          const rows = data as unknown as Expense[];
          fetchedLength = rows.length;
          setExpenses((prev) => mergeUniqueById(prev, rows));
        }
      } else if (entity === 'returns') {
        let q = supabase
          .from('product_returns')
          .select(PRODUCT_RETURN_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to);
        if (storeId) q = q.eq('store_id', storeId);
        const { data, error } = await q;
        if (!error && data) {
          const rows = data as unknown as ProductReturn[];
          fetchedLength = rows.length;
          setReturns((prev) => mergeUniqueById(prev, rows));
        }
      } else if (entity === 'supplierReturns') {
        let q = supabase
          .from('supplier_returns')
          .select(SUPPLIER_RETURN_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to);
        if (storeId) q = q.eq('store_id', storeId);
        const { data, error } = await q;
        if (!error && data) {
          const rows = data as unknown as SupplierReturn[];
          fetchedLength = rows.length;
          setSupplierReturns((prev) => mergeUniqueById(prev, rows));
        }
      } else if (entity === 'udharTransactions') {
        let q = supabase
          .from('udhar_transactions')
          .select(UDHAR_TRANSACTION_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to);
        if (storeId) q = q.eq('store_id', storeId);
        const { data, error } = await q;
        if (!error && data) {
          const rows = data as unknown as UdharTransaction[];
          fetchedLength = rows.length;
          setUdharTransactions((prev) => mergeUniqueById(prev, rows));
        }
      }

      setHistoryPagination((prev) => ({
        ...prev,
        [entity]: {
          offset: from + fetchedLength,
          hasMore: fetchedLength === HISTORY_PAGE_SIZE,
          isLoading: false
        }
      }));
    } catch (err) {
      console.warn(`Failed to load older ${entity} history:`, err);
      setHistoryPagination((prev) => ({
        ...prev,
        [entity]: { ...prev[entity], isLoading: false }
      }));
    }
  }, []);

  // Centralized Supabase Sync: Single-flight deduplicated hydration with explicit columns & deterministic range pagination
  const syncWithSupabase = useCallback(async () => {
    if (!supabase) return;
    if (syncInFlightRef.current) {
      return syncInFlightRef.current;
    }

    const client = supabase;
    const storeId = activeStoreIdRef.current;
    const runSync = (async () => {
      setIsSyncing(true);
      try {
        // 1. Single aggregate RPC for all 5 inventory counts (eliminates 2 redundant HEAD queries)
        const countsPromise = refreshInventoryCounts();

        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const pageEnd = HISTORY_PAGE_SIZE - 1;

        let qProducts = client
          .from('products')
          .select(PRODUCT_SELECT_COLS)
          .gt('stock_quantity', 0)
          .order('stock_quantity', { ascending: false })
          .order('id', { ascending: true });
        let qBatches = client
          .from('batches')
          .select(BATCH_SELECT_COLS)
          .gt('qty_remaining', 0)
          .order('expiry_date', { ascending: true })
          .order('id', { ascending: true });
        let qSales = client
          .from('sales')
          .select(SALE_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(0, pageEnd);
        let qPurchases = client
          .from('purchases')
          .select(PURCHASE_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(0, pageEnd);
        let qDamages = client
          .from('damage_records')
          .select(DAMAGE_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(0, pageEnd);
        let qExpenses = client
          .from('expenses')
          .select(EXPENSE_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(0, pageEnd);
        let qCustomers = client
          .from('udhar_customers')
          .select(UDHAR_CUSTOMER_SELECT_COLS)
          .order('name', { ascending: true })
          .order('id', { ascending: true });
        let qReturns = client
          .from('product_returns')
          .select(PRODUCT_RETURN_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(0, pageEnd);
        let qSupplierReturns = client
          .from('supplier_returns')
          .select(SUPPLIER_RETURN_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(0, pageEnd);
        let qUdharTx = client
          .from('udhar_transactions')
          .select(UDHAR_TRANSACTION_SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(0, pageEnd);

        if (storeId) {
          qProducts = qProducts.eq('store_id', storeId);
          qBatches = qBatches.eq('store_id', storeId);
          qSales = qSales.eq('store_id', storeId);
          qPurchases = qPurchases.eq('store_id', storeId);
          qDamages = qDamages.eq('store_id', storeId);
          qExpenses = qExpenses.eq('store_id', storeId);
          qCustomers = qCustomers.eq('store_id', storeId);
          qReturns = qReturns.eq('store_id', storeId);
          qSupplierReturns = qSupplierReturns.eq('store_id', storeId);
          qUdharTx = qUdharTx.eq('store_id', storeId);
        }

        // 2. Fetch active store inventory, active FEFO batches, customers, and first deterministic page of historical tables in parallel
        const [
          productsRes,
          batchesRes,
          salesRes,
          purchasesRes,
          damagesRes,
          expensesRes,
          customersRes,
          returnsRes,
          supplierReturnsRes,
          udharTxRes
        ] = await Promise.all([
          qProducts,
          qBatches,
          qSales,
          qPurchases,
          qDamages,
          qExpenses,
          qCustomers,
          qReturns,
          qSupplierReturns,
          qUdharTx
        ]);

        // Products (strictly mirror active store DB — never bleed/upload another account's local cache!)
        if (!productsRes.error && productsRes.data) {
          const pData = productsRes.data as unknown as Product[];
          setProducts(pData);
        }

        if (!batchesRes.error && batchesRes.data) {
          const enrichedBatches = (batchesRes.data as unknown as Array<ProductBatch & { products?: { name?: string } }>).map(
            (b) => ({
              ...b,
              product_name: b.product_name || b.products?.name || ''
            })
          );
          setBatches(enrichedBatches);
        }

        const nextPagination = createInitialPaginationState();

        if (!salesRes.error && salesRes.data) {
          const rows = (salesRes.data as unknown as Sale[]).map(normalizeSale);
          setSales(rows);
          nextPagination.sales = { offset: rows.length, hasMore: rows.length === HISTORY_PAGE_SIZE, isLoading: false };
        }
        if (!purchasesRes.error && purchasesRes.data) {
          const rows = purchasesRes.data as unknown as Purchase[];
          setPurchases(rows);
          nextPagination.purchases = { offset: rows.length, hasMore: rows.length === HISTORY_PAGE_SIZE, isLoading: false };
        }
        if (!damagesRes.error && damagesRes.data) {
          const rows = damagesRes.data as unknown as DamageRecord[];
          setDamages(rows);
          nextPagination.damages = { offset: rows.length, hasMore: rows.length === HISTORY_PAGE_SIZE, isLoading: false };
        }
        if (!expensesRes.error && expensesRes.data) {
          const rows = expensesRes.data as unknown as Expense[];
          setExpenses(rows);
          nextPagination.expenses = { offset: rows.length, hasMore: rows.length === HISTORY_PAGE_SIZE, isLoading: false };
        }
        if (!customersRes.error && customersRes.data) {
          setCustomers(customersRes.data as unknown as UdharCustomer[]);
        }
        if (!returnsRes.error && returnsRes.data) {
          const rows = returnsRes.data as unknown as ProductReturn[];
          setReturns(rows);
          nextPagination.returns = { offset: rows.length, hasMore: rows.length === HISTORY_PAGE_SIZE, isLoading: false };
        }
        if (!supplierReturnsRes.error && supplierReturnsRes.data) {
          const rows = supplierReturnsRes.data as unknown as SupplierReturn[];
          setSupplierReturns(rows);
          nextPagination.supplierReturns = { offset: rows.length, hasMore: rows.length === HISTORY_PAGE_SIZE, isLoading: false };
        }
        if (!udharTxRes.error && udharTxRes.data) {
          const rows = udharTxRes.data as unknown as UdharTransaction[];
          setUdharTransactions(rows);
          nextPagination.udharTransactions = { offset: rows.length, hasMore: rows.length === HISTORY_PAGE_SIZE, isLoading: false };
        }
        setHistoryPagination(nextPagination);

        // 3. Purge & Fetch admin audit logs (Strict 1-Day Retention: auto-deleted on Day 2)
        try {
          let purgeQ = client.from('admin_audit_logs').delete().lt('created_at', oneDayAgo);
          if (storeId) purgeQ = purgeQ.eq('store_id', storeId);
          await purgeQ;
        } catch (purgeErr) {
          console.warn('Auto-purge expired audit logs notice:', purgeErr);
        }

        let auditQ = client
          .from('admin_audit_logs')
          .select(ADMIN_AUDIT_SELECT_COLS)
          .gte('created_at', oneDayAgo)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(200);
        if (storeId) auditQ = auditQ.eq('store_id', storeId);
        const { data: auditData, error: auditErr } = await auditQ;

        if (!auditErr && auditData) {
          setAdminActivities(auditData as unknown as AdminActivity[]);
        }

        await countsPromise;
        setIsSupabaseConnected(true);
      } catch (err) {
        console.error('Supabase central sync error:', err);
      } finally {
        setIsSyncing(false);
      }
    })();

    syncInFlightRef.current = runSync;
    try {
      await runSync;
    } finally {
      if (syncInFlightRef.current === runSync) {
        syncInFlightRef.current = null;
      }
    }
  }, [refreshInventoryCounts]);

  // Central Realtime Synchronization Layer (Ref-Counted & Leak-Proof)
  // Waits for AuthContext initial session restoration & resolved workerProfile/storeId so REST & Realtime never race or leak
  useEffect(() => {
    if (!supabase || isAuthLoading || !authUser || workerProfile === null) return;

    const belongsToActiveStore = (record: unknown): boolean => {
      const targetStoreId = activeStoreIdRef.current;
      if (!targetStoreId || !record || typeof record !== 'object') return true;
      const rowStoreId = (record as { store_id?: string | null }).store_id;
      return !rowStoreId || rowStoreId === targetStoreId;
    };

    // 1. Initial database hydration on mount (includes single inventory counts RPC — no duplicate call)
    void syncWithSupabase();

    // 2. Track connection status
    const statusUnsub = realtimeManager.onStatusChange((status) => {
      setIsSupabaseConnected(status === 'CONNECTED');
    });

    // 3. Subscribe to Inventory Channel (Batches, Barcodes, Products)
    const inventoryUnsub = realtimeManager.subscribeToInventory('store-context', (payload) => {
      if (payload.clientMutationId && realtimeManager.isOwnMutation(payload.clientMutationId)) {
        return;
      }
      if (!belongsToActiveStore(payload.new)) {
        return;
      }

      if (payload.table === 'batches') {
        const row = payload.new as ProductBatch | undefined;
        const oldRow = payload.old as Partial<ProductBatch> | undefined;
        if (payload.eventType === 'INSERT' && row?.id) {
          setBatches((prev) => {
            if (prev.some((b) => b.id === row.id)) return prev;
            return [row, ...prev];
          });
        } else if (payload.eventType === 'UPDATE' && row?.id) {
          setBatches((prev) => {
            if (row.qty_remaining <= 0) {
              return prev.filter((b) => b.id !== row.id);
            }
            const exists = prev.some((b) => b.id === row.id);
            return exists
              ? prev.map((b) => (b.id === row.id ? { ...b, ...row } : b))
              : [row, ...prev];
          });
        } else if (payload.eventType === 'DELETE' && oldRow?.id) {
          setBatches((prev) => prev.filter((b) => b.id !== oldRow.id));
        }
        scheduleCountsRefresh();
      } else if (payload.table === 'products') {
        if (payload.eventType === 'DELETE') {
          const oldRow = payload.old as Partial<Product> | undefined;
          if (oldRow?.id) {
            setProducts((prev) => prev.filter((p) => p.id !== oldRow.id));
            scheduleCountsRefresh();
          }
          return;
        }

        const row = payload.new as Product | undefined;
        if (!row || !row.id) return;

        setProducts((prev) => {
          const index = prev.findIndex((p) => p.id === row.id);
          if (index !== -1) {
            const existing = prev[index];
            // Out-of-order protection
            if (
              row.updated_at &&
              existing.updated_at &&
              new Date(row.updated_at).getTime() < new Date(existing.updated_at).getTime()
            ) {
              return prev;
            }
            const updated = [...prev];
            updated[index] = { ...existing, ...row };
            return updated;
          } else {
            // New or restocked product transitioned from 0 to >0
            if (row.stock_quantity > 0) {
              return [row, ...prev];
            }
            return prev;
          }
        });
        scheduleCountsRefresh();
      } else if (payload.table === 'product_barcodes') {
        scheduleCountsRefresh();
      }
    });

    // 4. Subscribe to Sales & Accounts Channel (event-scoped to actual consumers)
    const salesUnsub = realtimeManager.subscribeToSales('store-context', (payload) => {
      if (payload.clientMutationId && realtimeManager.isOwnMutation(payload.clientMutationId)) {
        return;
      }
      if (!belongsToActiveStore(payload.new)) {
        return;
      }

      if (payload.table === 'sales') {
        const row = payload.new as Sale | undefined;
        const oldRow = payload.old as Partial<Sale> | undefined;
        if (payload.eventType === 'INSERT' && row?.id) {
          setSales((prev) => {
            if (
              prev.some(
                (s) =>
                  s.id === row.id ||
                  ((row as Sale & { idempotency_key?: string }).idempotency_key &&
                    (s as Sale & { idempotency_key?: string }).idempotency_key ===
                      (row as Sale & { idempotency_key?: string }).idempotency_key)
              )
            ) {
              return prev;
            }
            return [row, ...prev];
          });
        } else if (payload.eventType === 'UPDATE' && row?.id) {
          setSales((prev) => prev.map((s) => (s.id === row.id ? { ...s, ...row } : s)));
        } else if (payload.eventType === 'DELETE' && oldRow?.id) {
          setSales((prev) => prev.filter((s) => s.id !== oldRow.id));
        }
      } else if (payload.table === 'sale_items') {
        if (payload.eventType === 'DELETE') {
          const oldItem = payload.old as Partial<SaleItem> | undefined;
          if (oldItem?.id) {
            setSales((prev) =>
              prev.map((s) =>
                s.items?.some((i) => i.id === oldItem.id)
                  ? { ...s, items: s.items.filter((i) => i.id !== oldItem.id) }
                  : s
              )
            );
          }
          return;
        }
        const rawItem = payload.new as SaleItem | undefined;
        if (rawItem?.sale_id) {
          const item = normalizeSaleItem(rawItem);
          setSales((prev) =>
            prev.map((s) => {
              if (s.id === item.sale_id) {
                const items = s.items || [];
                if (items.some((i) => i.id === item.id)) {
                  return { ...s, items: items.map((i) => (i.id === item.id ? { ...i, ...item } : i)) };
                }
                return { ...s, items: [...items, item] };
              }
              return s;
            })
          );
        }
      } else if (payload.table === 'udhar_customers') {
        const cust = payload.new as UdharCustomer | undefined;
        if (cust?.id) {
          setCustomers((prev) => {
            const exists = prev.some((c) => c.id === cust.id);
            if (exists) {
              return prev.map((c) => (c.id === cust.id ? { ...c, ...cust } : c));
            }
            return [cust, ...prev];
          });
        }
      } else if (payload.table === 'udhar_transactions') {
        const tx = payload.new as UdharTransaction | undefined;
        if (payload.eventType === 'INSERT' && tx?.id) {
          setUdharTransactions((prev) => (prev.some((t) => t.id === tx.id) ? prev : [tx, ...prev]));
        }
      } else if (payload.table === 'damage_records') {
        const dmg = payload.new as DamageRecord | undefined;
        if (payload.eventType === 'INSERT' && dmg?.id) {
          setDamages((prev) => (prev.some((d) => d.id === dmg.id) ? prev : [dmg, ...prev]));
        }
      } else if (payload.table === 'product_returns') {
        const ret = payload.new as ProductReturn | undefined;
        const oldRet = payload.old as Partial<ProductReturn> | undefined;
        if (payload.eventType === 'INSERT' && ret?.id) {
          setReturns((prev) => (prev.some((r) => r.id === ret.id) ? prev : [ret, ...prev]));
        } else if (payload.eventType === 'DELETE' && oldRet?.id) {
          setReturns((prev) => prev.filter((r) => r.id !== oldRet.id));
        }
      } else if (payload.table === 'supplier_returns') {
        const sRet = payload.new as SupplierReturn | undefined;
        const oldSRet = payload.old as Partial<SupplierReturn> | undefined;
        if (payload.eventType === 'INSERT' && sRet?.id) {
          setSupplierReturns((prev) => (prev.some((r) => r.id === sRet.id) ? prev : [sRet, ...prev]));
        } else if (payload.eventType === 'UPDATE' && sRet?.id) {
          setSupplierReturns((prev) => prev.map((r) => (r.id === sRet.id ? { ...r, ...sRet } : r)));
        } else if (payload.eventType === 'DELETE' && oldSRet?.id) {
          setSupplierReturns((prev) => prev.filter((r) => r.id !== oldSRet.id));
        }
      } else if (payload.table === 'expenses') {
        const exp = payload.new as Expense | undefined;
        const oldExp = payload.old as Partial<Expense> | undefined;
        if (payload.eventType === 'INSERT' && exp?.id) {
          setExpenses((prev) => (prev.some((e) => e.id === exp.id) ? prev : [exp, ...prev]));
        } else if (payload.eventType === 'DELETE' && oldExp?.id) {
          setExpenses((prev) => prev.filter((e) => e.id !== oldExp.id));
        }
      } else if (payload.table === 'purchases') {
        const pur = payload.new as Purchase | undefined;
        if (payload.eventType === 'INSERT' && pur?.id) {
          setPurchases((prev) => (prev.some((p) => p.id === pur.id) ? prev : [pur, ...prev]));
        }
      }
    });

    // 5. Subscribe to Shared Catalogue/Store Signals (lightweight broadcasts)
    const signalUnsub = realtimeManager.subscribeToSignals('store-context', (signal) => {
      if (signal.type === 'CATALOGUE_ITEM_CHANGED' && signal.id) {
        void refreshProductById(signal.id);
        scheduleCountsRefresh();
      } else if (signal.type === 'CATALOGUE_BULK_CHANGED' || signal.type === 'IMAGE_UPDATED') {
        scheduleCountsRefresh();
      }
    });

    // 6. Cooldown-gated visibility refresh (3-min cooldown; no redundant window focus listener)
    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      const elapsed = Date.now() - lastCountsRefreshAtRef.current;
      if (elapsed >= FOCUS_REFRESH_COOLDOWN_MS) {
        scheduleCountsRefresh();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      statusUnsub();
      inventoryUnsub();
      salesUnsub();
      signalUnsub();
      if (countThrottleRef.current) clearTimeout(countThrottleRef.current);
    };
  }, [isAuthLoading, authUser?.id, workerProfile, activeStoreId, syncWithSupabase, scheduleCountsRefresh, refreshProductById]);

  const refreshData = async () => {
    await syncWithSupabase();
  };

  useEffect(() => {
    const handleWorkspaceSwitched = () => {
      void syncWithSupabase();
    };
    window.addEventListener('quiker_workspace_switched', handleWorkspaceSwitched);
    return () => window.removeEventListener('quiker_workspace_switched', handleWorkspaceSwitched);
  }, [syncWithSupabase]);

  const resetToSampleData = () => {
    setProducts(INITIAL_PRODUCTS);
    setBatches(INITIAL_BATCHES);
    setSales(INITIAL_SALES);
    setPurchases(INITIAL_PURCHASES);
    setDamages(INITIAL_DAMAGES);
    setCustomers(INITIAL_CUSTOMERS);
    setUdharTransactions(INITIAL_UDHAR_TRANSACTIONS);
    setExpenses(INITIAL_EXPENSES);
    setReturns([]);
    setSupplierReturns([]);
    try {
      localStorage.removeItem('yd_products');
      localStorage.removeItem('yd_batches');
      localStorage.removeItem('yd_sales');
      localStorage.removeItem('yd_purchases');
      localStorage.removeItem('yd_damages');
      localStorage.removeItem('yd_customers');
      localStorage.removeItem('yd_udhar_transactions');
      localStorage.removeItem('yd_expenses');
      localStorage.removeItem('yd_returns');
      localStorage.removeItem('yd_supplier_returns');
    } catch {
      // Ignore
    }
  };

  // Helper date filter
  const filterByDate = (dateStr: string) => {
    if (timeFilter === 'all') return true;
    const now = new Date();
    const itemDate = parseISO(dateStr);
    
    let intervalStart: Date;
    if (timeFilter === 'today') {
      intervalStart = startOfDay(now);
    } else if (timeFilter === 'week') {
      intervalStart = startOfWeek(now, { weekStartsOn: 1 });
    } else if (timeFilter === 'month') {
      intervalStart = startOfMonth(now);
    } else if (timeFilter === 'year') {
      intervalStart = startOfYear(now);
    } else {
      return true;
    }

    return isWithinInterval(itemDate, { start: intervalStart, end: now }) || 
           dateStr === new Date().toISOString().split('T')[0];
  };

  const filteredSales = useMemo(() => {
    return sales.filter(s => filterByDate(s.sale_date));
  }, [sales, timeFilter]);

  const filteredPurchases = useMemo(() => {
    return purchases.filter(p => filterByDate(p.purchase_date));
  }, [purchases, timeFilter]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter(e => filterByDate(e.expense_date));
  }, [expenses, timeFilter]);

  const filteredDamages = useMemo(() => {
    return damages.filter(d => filterByDate(d.damage_date));
  }, [damages, timeFilter]);

  const filteredReturns = useMemo(() => {
    return returns.filter(r => filterByDate(r.return_date));
  }, [returns, timeFilter]);

  const filteredSupplierReturns = useMemo(() => {
    return supplierReturns.filter(r => filterByDate(r.return_date));
  }, [supplierReturns, timeFilter]);

  // Server-side aggregated period metrics via Phase 72 RPC (`fn_get_period_metrics`).
  // Activated automatically when any financial table is paginated (`hasMore === true`),
  // guaranteeing exact multi-month/year/all-time KPIs in <1 KB without fetching thousands of rows.
  const hasPaginatedFinancialHistory =
    historyPagination.sales.hasMore ||
    historyPagination.purchases.hasMore ||
    historyPagination.expenses.hasMore ||
    historyPagination.damages.hasMore ||
    historyPagination.returns.hasMore;

  const [serverPeriodMetrics, setServerPeriodMetrics] = useState<{
    filter: TimeRangeFilter;
    data: ServerPeriodMetrics;
  } | null>(null);

  useEffect(() => {
    if (!supabase || isAuthLoading || !authUser || !hasPaginatedFinancialHistory) {
      setServerPeriodMetrics(null);
      return;
    }

    let cancelled = false;
    const client = supabase;
    const activeFilter = timeFilter;

    const timer = setTimeout(async () => {
      try {
        const { startDate, endDate } = getPeriodDateBounds(activeFilter);
        const { data, error } = await client.rpc('fn_get_period_metrics', {
          p_start_date: startDate,
          p_end_date: endDate
        });

        if (!cancelled && !error && data && typeof data === 'object') {
          const row = data as Record<string, unknown>;
          setServerPeriodMetrics({
            filter: activeFilter,
            data: {
              sales_count: Number(row.sales_count || 0),
              total_sales_revenue: Number(row.total_sales_revenue || 0),
              cash_collected: Number(row.cash_collected || 0),
              online_collected: Number(row.online_collected || 0),
              udhar_given: Number(row.udhar_given || 0),
              cogs: Number(row.cogs || 0),
              gross_profit: Number(row.gross_profit || 0),
              operating_expenses: Number(row.operating_expenses || 0),
              capital_investments: Number(row.capital_investments || 0),
              total_damages_loss: Number(row.total_damages_loss || 0),
              net_profit: Number(row.net_profit || 0),
              total_purchases_amount: Number(row.total_purchases_amount || 0),
              total_returns_count: Number(row.total_returns_count || 0),
              total_refund_amount: Number(row.total_refund_amount || 0),
              total_outstanding_udhar: Number(row.total_outstanding_udhar || 0)
            }
          });
        }
      } catch {
        // Silent graceful fallback to client-computed metrics when offline or RPC absent
      }
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    isAuthLoading,
    authUser?.id,
    hasPaginatedFinancialHistory,
    timeFilter,
    sales,
    purchases,
    expenses,
    damages,
    returns,
    customers
  ]);

  // Aggregated Financial Metrics
  const metrics = useMemo(() => {
    let totalSalesRevenue = 0;
    let cashCollected = 0;
    let onlineCollected = 0;
    let udharGiven = 0;
    let cogs = 0;

    filteredSales.forEach(s => {
      totalSalesRevenue += s.net_amount;
      cashCollected += s.cash_amount || 0;
      onlineCollected += s.online_amount || 0;
      udharGiven += s.udhar_amount || 0;
      
      // Calculate COGS from item historical purchase costs
      if (s.items && s.items.length > 0) {
        s.items.forEach(item => {
          cogs += (item.purchase_cost || 0) * (item.quantity || 0);
        });
      } else {
        // Fallback: If s.items relation is delayed or missing, compute reasonable estimated purchase cost
        // based on existing products or a default 75% COGS (25% margin)
        cogs += Math.round(s.net_amount * 0.75 * 100) / 100;
      }
    });

    const totalPurchasesAmount = filteredPurchases.reduce((acc, p) => acc + p.total_amount, 0);

    let operatingExpenses = 0;
    let capitalInvestments = 0;

    filteredExpenses.forEach(e => {
      if (e.is_capital_investment) {
        capitalInvestments += e.amount;
      } else {
        operatingExpenses += e.amount;
      }
    });

    const totalDamagesLoss = filteredDamages.reduce((acc, d) => acc + d.estimated_loss_amount, 0);
    const grossProfit = totalSalesRevenue - cogs;
    const clientRefundAmount = filteredReturns.reduce((acc, r) => acc + (r.refund_amount || 0), 0);
    const totalSupplierRefundReceived = filteredSupplierReturns
      .filter(r => r.refund_status === 'Refund_Received' || r.refund_status === 'Adjusted_In_Next_Bill')
      .reduce((acc, r) => acc + (r.total_refund_amount || 0), 0);
    const netProfit = grossProfit - operatingExpenses - totalDamagesLoss - clientRefundAmount + totalSupplierRefundReceived;

    const totalOutstandingUdhar = customers.reduce((acc, c) => acc + (c.current_balance > 0 ? c.current_balance : 0), 0);
    const lowStockCount = products.filter(p => p.stock_quantity <= p.min_stock_alert && p.stock_quantity > 0).length;
    const outOfStockCount = products.filter(p => p.stock_quantity <= 0).length;

    // Batch Expiry Alert Counts
    let expiredBatchesCount = 0;
    let expiringTodayBatchesCount = 0;
    let expiringTomorrowBatchesCount = 0;
    let expiring3DaysBatchesCount = 0;
    let freshBatchesCount = 0;

    batches.forEach(b => {
      if (b.qty_remaining <= 0) return;
      const { status } = computeExpiryStatus(b.expiry_date);
      if (status === 'EXPIRED') expiredBatchesCount += 1;
      else if (status === 'EXPIRING_TODAY') expiringTodayBatchesCount += 1;
      else if (status === 'EXPIRING_TOMORROW') expiringTomorrowBatchesCount += 1;
      else if (status === 'EXPIRING_IN_3_DAYS') expiring3DaysBatchesCount += 1;
      else freshBatchesCount += 1;
    });

    const useServerSummary =
      hasPaginatedFinancialHistory &&
      serverPeriodMetrics !== null &&
      serverPeriodMetrics.filter === timeFilter;
    const srv = useServerSummary ? serverPeriodMetrics.data : null;

    const finalSalesRevenue = srv ? srv.total_sales_revenue : totalSalesRevenue;
    const finalCashCollected = srv ? srv.cash_collected : cashCollected;
    const finalOnlineCollected = srv ? srv.online_collected : onlineCollected;
    const finalUdharGiven = srv ? srv.udhar_given : udharGiven;
    const finalPurchasesAmount = srv ? srv.total_purchases_amount : totalPurchasesAmount;
    const finalCogs = srv ? srv.cogs : cogs;
    const finalGrossProfit = srv ? srv.gross_profit : grossProfit;
    const finalOperatingExpenses = srv ? srv.operating_expenses : operatingExpenses;
    const finalCapitalInvestments = srv ? srv.capital_investments : capitalInvestments;
    const finalDamagesLoss = srv ? srv.total_damages_loss : totalDamagesLoss;
    const finalOutstandingUdhar = srv ? srv.total_outstanding_udhar : totalOutstandingUdhar;
    const finalReturnsCount = srv ? srv.total_returns_count : filteredReturns.length;
    const finalRefundAmount = srv
      ? srv.total_refund_amount
      : clientRefundAmount;
    const finalNetProfit = srv
      ? (srv.net_profit - finalRefundAmount + totalSupplierRefundReceived)
      : netProfit;

    return {
      totalSalesRevenue: finalSalesRevenue,
      cashCollected: finalCashCollected,
      onlineCollected: finalOnlineCollected,
      udharGiven: finalUdharGiven,
      totalPurchasesAmount: finalPurchasesAmount,
      cogs: finalCogs,
      grossProfit: finalGrossProfit,
      operatingExpenses: finalOperatingExpenses,
      capitalInvestments: finalCapitalInvestments,
      netProfit: finalNetProfit,
      totalDamagesLoss: finalDamagesLoss,
      totalOutstandingUdhar: finalOutstandingUdhar,
      lowStockCount,
      outOfStockCount,
      expiredBatchesCount,
      expiringTodayBatchesCount,
      expiringTomorrowBatchesCount,
      expiring3DaysBatchesCount,
      freshBatchesCount,
      totalActiveBatches: batches.filter(b => b.qty_remaining > 0).length,
      // Returns Metrics
      totalReturnsCount: finalReturnsCount,
      totalRefundAmount: finalRefundAmount,
      todayRefundAmount: returns.filter(r => r.return_date === new Date().toISOString().split('T')[0]).reduce((acc, r) => acc + (r.refund_amount || 0), 0),
      // Supplier Returns Metrics
      totalSupplierReturnsCount: filteredSupplierReturns.length,
      totalSupplierRefundAmount: filteredSupplierReturns.reduce((acc, r) => acc + (r.total_refund_amount || 0), 0),
      totalSupplierRefundReceived,
      pendingSupplierRefundAmount: filteredSupplierReturns.filter(r => r.refund_status === 'Pending').reduce((acc, r) => acc + (r.total_refund_amount || 0), 0),
      supplierReplacementCount: filteredSupplierReturns.filter(r => r.refund_status === 'Replacement_Received').length,
      // Compatibility Aliases
      totalCOGS: finalCogs,
      creditGiven: finalUdharGiven,
      // Online Orders
      pendingOnlineOrdersCount
    };
  }, [
    filteredSales,
    filteredPurchases,
    filteredExpenses,
    filteredDamages,
    filteredReturns,
    filteredSupplierReturns,
    returns,
    customers,
    products,
    batches,
    hasPaginatedFinancialHistory,
    serverPeriodMetrics,
    timeFilter,
    pendingOnlineOrdersCount
  ]);

  // Helper to resolve currently active admin/owner profile details
  const getActiveAdminInfo = useCallback(() => {
    try {
      let userEmail = '';
      try {
        const storedUser = localStorage.getItem('ydo_auth_local_user');
        if (storedUser) {
          const parsed = JSON.parse(storedUser);
          userEmail = (parsed.email || '').toLowerCase().trim();
        }
      } catch {}

      const savedRole = (localStorage.getItem('ydo_active_role') || 'Admin') as UserRole;
      const role: UserRole = (savedRole === 'Owner' || savedRole === 'Admin') ? savedRole : 'Owner';
      const slotStr = localStorage.getItem('ydo_admin_slot');
      const slot: 1 | 2 | null = role === 'Owner' ? null : (slotStr === '2' ? (2 as const) : (1 as const));

      if (role === 'Admin' || slot === 1) {
        return {
          role: 'Admin' as UserRole,
          slot: 1 as 1 | 2,
          email: userEmail || 'staff@quickerstore.app',
          name: 'Counter Admin',
          counter: 'Counter 1 - Main Billing'
        };
      } else {
        return {
          role: 'Owner' as UserRole,
          slot: null,
          email: userEmail || 'owner@quickerstore.app',
          name: 'Shop Owner',
          counter: 'Owner Master Counter'
        };
      }
    } catch {
      return { 
        role: 'Admin' as UserRole, 
        slot: 1 as 1 | 2, 
        email: 'staff@quickerstore.app',
        name: 'Counter Admin', 
        counter: 'Counter 1 - Main Billing' 
      };
    }
  }, []);

  const logAdminActivity = useCallback(async (activityData: Omit<AdminActivity, 'id' | 'created_at'>): Promise<AdminActivity> => {
    const newActivity: AdminActivity = {
      ...activityData,
      id: generateUUID(),
      created_at: new Date().toISOString()
    };

    const oneDayAgoMs = Date.now() - 24 * 60 * 60 * 1000;
    setAdminActivities(prev => [newActivity, ...prev].filter(a => new Date(a.created_at).getTime() >= oneDayAgoMs));

    if (supabase) {
      try {
        await supabase.from('admin_audit_logs').insert([{
          id: newActivity.id,
          admin_name: newActivity.admin_name,
          admin_email: newActivity.admin_email || null,
          admin_role: newActivity.admin_role,
          admin_slot: newActivity.admin_slot || null,
          counter_name: newActivity.counter_name,
          action_type: newActivity.action_type,
          title: newActivity.title,
          details: newActivity.details,
          amount: newActivity.amount || 0,
          reference_id: newActivity.reference_id || null,
          reference_table: newActivity.reference_table || null,
          created_at: newActivity.created_at
        }]);
        broadcastMutation('audit', 'log');

        // Opportunistic background auto-purge of expired logs (> 1 day / Day 2)
        void (async () => {
          try {
            await supabase
              .from('admin_audit_logs')
              .delete()
              .lt('created_at', new Date(oneDayAgoMs).toISOString());
          } catch {
            // non-blocking background cleanup
          }
        })();
      } catch (err) {
        console.warn('Failed to sync admin audit log to Supabase', err);
      }
    }

    return newActivity;
  }, [broadcastMutation]);

  const clearAdminActivities = useCallback(async (): Promise<{
    success: boolean;
    deletedCount: number;
    error?: string;
  }> => {
    const prevCount = adminActivities.length;
    setAdminActivities([]);
    try {
      localStorage.removeItem('yd_admin_activities');
    } catch {
      // ignore storage errors
    }

    if (supabase) {
      try {
        const { error } = await supabase
          .from('admin_audit_logs')
          .delete()
          .not('id', 'is', null);

        if (error) {
          console.warn('Failed to delete admin_audit_logs in Supabase:', error.message);
          return {
            success: true,
            deletedCount: prevCount,
            error: `Cleared locally (cloud warning: ${error.message})`
          };
        }
        broadcastMutation('audit', 'clear');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Cloud delete failed';
        console.warn('Failed to clear admin_audit_logs in Supabase:', msg);
        return { success: true, deletedCount: prevCount, error: msg };
      }
    }

    return { success: true, deletedCount: prevCount };
  }, [adminActivities.length, broadcastMutation]);

  // Actions
  const addProduct = async (productData: Omit<Product, 'id' | 'created_at'>): Promise<Product> => {
    const productId = generateUUID();
    const newProduct: Product = {
      ...productData,
      id: productId,
      created_at: new Date().toISOString()
    };

    setProducts(prev => [newProduct, ...prev]);

    // If initial stock is provided, auto-create its initial batch with variety shelf life
    let initialBatch: ProductBatch | null = null;
    if (newProduct.stock_quantity > 0) {
      const todayFormatted = new Date().toISOString().split('T')[0];
      const shelfDays = getShelfLifeDays(newProduct.category, newProduct.name);
      initialBatch = {
        id: generateUUID(),
        product_id: newProduct.id,
        product_name: newProduct.name,
        batch_no: generateBatchNumber(newProduct.name, todayFormatted),
        mfg_date: todayFormatted,
        expiry_date: getSuggestedExpiryDate(todayFormatted, shelfDays),
        qty_received: newProduct.stock_quantity,
        qty_remaining: newProduct.stock_quantity,
        purchase_price: newProduct.purchase_price,
        notes: 'Initial stock on product creation',
        created_at: new Date().toISOString()
      };
      setBatches(prev => [initialBatch!, ...prev]);
    }

    if (supabase) {
      try {
        const { error: pErr } = await supabase.from('products').insert([{
          id: newProduct.id,
          name: newProduct.name,
          category: newProduct.category,
          unit: newProduct.unit,
          purchase_price: newProduct.purchase_price,
          selling_price: newProduct.selling_price,
          stock_quantity: newProduct.stock_quantity,
          min_stock_alert: newProduct.min_stock_alert || 10,
          shelf_life_days: 2,
          has_expiry: true,
          barcode: newProduct.barcode || null,
          is_active: newProduct.is_active ?? true
        }]);

        if (pErr) {
          console.error('Failed to sync new product to Supabase:', pErr);
        } else {
          // Direct client guarantee for product_barcodes (works alongside DB trigger)
          if (newProduct.barcode && newProduct.barcode.trim()) {
            const cleanBc = newProduct.barcode.trim();
            const bcType = cleanBc.length === 8 ? 'EAN-8' : cleanBc.length === 12 ? 'UPC-A' : cleanBc.length === 14 ? 'GTIN-14' : 'EAN-13';
            try {
              await supabase.from('product_barcodes').upsert([{
                product_id: newProduct.id,
                barcode: cleanBc,
                barcode_type: bcType,
                is_primary: true,
                source: 'STORE_CONTEXT_ADD',
                is_active: true
              }], { onConflict: 'barcode' });
            } catch (bcSyncErr) {
              console.warn('Sync to product_barcodes:', bcSyncErr);
            }
          }

          if (initialBatch) {
            const { error: bErr } = await supabase.from('batches').insert([{
              id: initialBatch.id,
              product_id: initialBatch.product_id,
              product_name: initialBatch.product_name,
              batch_no: initialBatch.batch_no,
              mfg_date: initialBatch.mfg_date,
              expiry_date: initialBatch.expiry_date,
              qty_received: initialBatch.qty_received,
              qty_remaining: initialBatch.qty_remaining,
              purchase_price: initialBatch.purchase_price,
              selling_price: newProduct.selling_price,
              notes: initialBatch.notes,
              status: 'ACTIVE'
            }]);
            if (bErr) console.warn('Failed to sync initial batch to Supabase:', bErr);
          }
        }
        broadcastMutation('products', 'insert');
      } catch (e) {
        console.error('Failed to sync new product to Supabase', e);
      }
    }

    const admin = getActiveAdminInfo();
    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'PRODUCT_ADDED',
      title: `New Product Added: ${newProduct.name}`,
      details: `Category: ${newProduct.category} | Selling: ₹${newProduct.selling_price} | Purchase: ₹${newProduct.purchase_price} | Opening Stock: ${newProduct.stock_quantity} ${newProduct.unit}`,
      amount: newProduct.selling_price,
      reference_id: newProduct.id,
      reference_table: 'products'
    });

    return newProduct;
  };

  /**
   * PHASE 105 — Adopt a catalogue / cross-store product into THIS store.
   * Calls public.fn_adopt_catalogue_product_into_store() which validates the
   * caller's store, creates a real tenant `products` row (if not already owned)
   * and returns the REAL products.id so the normal stock-in flow can run.
   * Falls back to addProduct() when the RPC is unavailable (Phase 105 not run).
   */
  const adoptCatalogueProduct = async (input: {
    catalogueProductId?: string;
    barcode?: string;
    product?: Product;
    sellingPrice?: number;
    purchasePrice?: number;
    unit?: string;
  }): Promise<Product | null> => {
    const cleanBarcode = input.barcode?.trim() || input.product?.barcode?.trim() || undefined;

    if (supabase) {
      try {
        const { data, error } = await supabase.rpc('fn_adopt_catalogue_product_into_store', {
          p_catalogue_product_id: input.catalogueProductId || null,
          p_barcode: cleanBarcode || null,
          p_selling_price: input.sellingPrice ?? input.product?.selling_price ?? null,
          p_purchase_price: input.purchasePrice ?? input.product?.purchase_price ?? null,
          p_initial_qty: 0,
          p_unit: input.unit || input.product?.unit || null,
          p_name: input.product?.name || null,
          p_category: input.product?.category || null
        });

        if (!error && data) {
          const row = (Array.isArray(data) ? data[0] : data) as { product_id?: string } | null;
          const newId = row?.product_id;
          if (newId) {
            const { data: pRow } = await supabase
              .from('products')
              .select(PRODUCT_SELECT_COLS)
              .eq('id', newId)
              .maybeSingle();
            if (pRow) {
              const adopted = pRow as unknown as Product;
              setProducts((prev) => (prev.some((p) => p.id === adopted.id) ? prev : [adopted, ...prev]));
              broadcastMutation('products', 'insert');
              // PHASE 107 — record this store's regional availability contribution.
              try {
                await recordCatalogueContributionRpc({
                  catalogueProductId: input.catalogueProductId,
                  barcode: cleanBarcode,
                  unit: input.unit || input.product?.unit
                });
              } catch (conErr) {
                console.warn('[AdoptCatalogue] contribution record failed:', conErr);
              }
              return adopted;
            }
          }
        } else if (error) {
          console.warn('[AdoptCatalogue] RPC failed, falling back to addProduct:', error.message);
        }
      } catch (err) {
        console.warn('[AdoptCatalogue] unexpected error:', err);
      }
    }

    // Fallback: create a plain tenant product from the catalogue metadata
    if (input.product) {
      return await addProduct({
        name: input.product.name,
        category: input.product.category,
        unit: input.product.unit,
        brand: input.product.brand,
        purchase_price: input.purchasePrice ?? input.product.purchase_price ?? 0,
        selling_price: input.sellingPrice ?? input.product.selling_price ?? 0,
        stock_quantity: 0,
        min_stock_alert: input.product.min_stock_alert || 5,
        shelf_life_days: input.product.shelf_life_days || 7,
        barcode: cleanBarcode,
        image_url: input.product.image_url,
        is_active: true
      });
    }

    return null;
  };

  /**
   * PHASE 110 — Publish a newly registered (previously unknown) product to the
   * SHARED STATE catalogue so authorized businesses in the SAME state can
   * scan/search it. The state is resolved server-side from the active business
   * workspace; the barcode is never exposed to other states. Best-effort: never
   * throws, so registration itself is never blocked.
   */
  const publishProductToCatalogue = async (input: {
    barcode: string;
    productName: string;
    brand?: string;
    category?: string;
    manufacturerGtin?: string;
    imageUrl?: string;
  }): Promise<{ catalogueProductId: string | null; published: boolean }> => {
    const cleanBarcode = input.barcode?.trim();
    const cleanName = input.productName?.trim();
    if (!supabase || !cleanBarcode || !cleanName) {
      return { catalogueProductId: null, published: false };
    }

    // PHASE 107 — never publish store-generated internal / variable-weight barcodes.
    if (!isPublishableBarcode(cleanBarcode)) {
      return { catalogueProductId: null, published: false };
    }

    // PHASE 107 — retry handling: up to 3 attempts with backoff.
    let result: { catalogueProductId: string | null; published: boolean } = {
      catalogueProductId: null,
      published: false
    };
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const { data, error } = await supabase.rpc('fn_publish_product_to_catalogue', {
          p_barcode: cleanBarcode,
          p_product_name: cleanName,
          p_brand: input.brand?.trim() || null,
          p_category: input.category || null,
          p_manufacturer_gtin: input.manufacturerGtin?.trim() || cleanBarcode,
          p_image_url: input.imageUrl || null,
          p_source: 'user_contribution'
        });

        if (!error) {
          const row = (Array.isArray(data) ? data[0] : data) as
            | { catalogue_product_id?: string; visible_to_all_users?: boolean }
            | null;
          result = {
            catalogueProductId: row?.catalogue_product_id || null,
            published: !!row?.visible_to_all_users
          };
          break;
        }
        console.warn(`[PublishCatalogue] attempt ${attempt} failed:`, error.message);
      } catch (err) {
        console.warn(`[PublishCatalogue] attempt ${attempt} error:`, err);
      }
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 500));
    }

    // PHASE 107 — auto-record this store's (server-side) contribution location.
    if (result.catalogueProductId) {
      try {
        await recordCatalogueContributionRpc({
          catalogueProductId: result.catalogueProductId,
          barcode: cleanBarcode,
          barcodeType: cleanBarcode.length === 8 ? 'EAN-8' : cleanBarcode.length === 12 ? 'UPC-12' : cleanBarcode.length === 13 ? 'EAN-13' : 'CODE-128'
        });
      } catch (conErr) {
        console.warn('[PublishCatalogue] contribution record failed:', conErr);
      }
    } else {
      // PHASE 110 — remember the failure in THIS business's namespaced queue so
      // it can only ever be retried under the same business state.
      enqueuePendingPublish({
        barcode: cleanBarcode,
        productName: cleanName,
        brand: input.brand,
        category: input.category,
        manufacturerGtin: input.manufacturerGtin,
        imageUrl: input.imageUrl
      }, activeStoreIdRef.current);
    }

    return result;
  };

  /**
   * PHASE 107 — record THIS store's registered business location for a catalogue
   * product (server resolves location; no client location/identity is trusted).
   */
  const recordCatalogueContribution = async (input: {
    catalogueProductId?: string;
    barcode?: string;
    unit?: string;
    packSize?: string;
    subcategory?: string;
    barcodeType?: string;
  }): Promise<{ recorded: boolean; regionScope?: string; contributionCount?: number } | null> => {
    return recordCatalogueContributionRpc(input);
  };

  /** PHASE 107 — report an incorrect catalogue product for moderation. */
  const reportCatalogueProduct = async (input: {
    catalogueProductId?: string;
    barcode?: string;
    reason: string;
    details?: string;
  }): Promise<boolean> => {
    return reportIncorrectCatalogueProduct(input);
  };

  const retryPendingCataloguePublishes = useCallback(async (): Promise<void> => {
    if (!supabase) return;
    // PHASE 110 — only retry the ACTIVE business's namespaced queue.
    const storeId = activeStoreIdRef.current;
    const queue = readPendingPublishes(storeId);
    if (queue.length === 0) return;

    const remaining: PendingCataloguePublish[] = [];
    for (const item of queue) {
      if (!isPublishableBarcode(item.barcode)) continue; // drop invalid/internal
      try {
        const { data, error } = await supabase.rpc('fn_publish_product_to_catalogue', {
          p_barcode: item.barcode,
          p_product_name: item.productName,
          p_brand: item.brand?.trim() || null,
          p_category: item.category || null,
          p_manufacturer_gtin: item.manufacturerGtin?.trim() || item.barcode,
          p_image_url: item.imageUrl || null,
          p_source: 'user_contribution'
        });
        if (error) {
          remaining.push({ ...item, attempts: (item.attempts || 0) + 1, ts: Date.now() });
          continue;
        }
        const row = (Array.isArray(data) ? data[0] : data) as { catalogue_product_id?: string } | null;
        if (row?.catalogue_product_id) {
          try {
            await recordCatalogueContributionRpc({
              catalogueProductId: row.catalogue_product_id,
              barcode: item.barcode
            });
          } catch {
            /* best-effort */
          }
        }
      } catch {
        remaining.push({ ...item, attempts: (item.attempts || 0) + 1, ts: Date.now() });
      }
    }
    writePendingPublishes(remaining.slice(0, 100), storeId);
  }, []);

  // PHASE 107 — retry any catalogue publishes that failed earlier (once per store).
  useEffect(() => {
    if (workerProfile?.storeId) {
      void retryPendingCataloguePublishes();
    }
  }, [workerProfile?.storeId, retryPendingCataloguePublishes]);

  const updateProduct = async (id: string, updates: Partial<Product>) => {
    let existingProd = products.find(p => p.id === id);
    if (!existingProd && supabase) {
      try {
        const { data: pDb } = await supabase.from('products').select(PRODUCT_SELECT_COLS).eq('id', id).maybeSingle();
        if (pDb) existingProd = pDb as Product;
      } catch (err) {
        console.warn('Failed to load existing product for updateProduct:', err);
      }
    }

    setProducts(prev => {
      const exists = prev.some(p => p.id === id);
      if (exists) {
        return prev.map(p => p.id === id ? { ...p, ...updates, updated_at: new Date().toISOString() } : p);
      } else if (existingProd) {
        const merged = { ...existingProd, ...updates, id, updated_at: new Date().toISOString() };
        if ((merged.stock_quantity ?? 0) > 0) {
          return [merged, ...prev];
        }
      }
      return prev;
    });

    if (supabase) {
      try {
        await supabase.from('products').update({
          ...updates,
          updated_at: new Date().toISOString()
        }).eq('id', id);

        if (updates.barcode && updates.barcode.trim()) {
          const cleanBc = updates.barcode.trim();
          const bcType = cleanBc.length === 8 ? 'EAN-8' : cleanBc.length === 12 ? 'UPC-A' : cleanBc.length === 14 ? 'GTIN-14' : 'EAN-13';
          try {
            await supabase.from('product_barcodes').upsert([{
              product_id: id,
              barcode: cleanBc,
              barcode_type: bcType,
              is_primary: true,
              source: 'STORE_CONTEXT_UPDATE',
              is_active: true
            }], { onConflict: 'barcode' });
          } catch (bcSyncErr) {
            console.warn('Sync updated barcode to product_barcodes:', bcSyncErr);
          }
        }

        broadcastMutation('products', 'update');
      } catch (e) {
        console.error('Failed to update product in Supabase', e);
      }
    }

    const admin = getActiveAdminInfo();
    const changes: string[] = [];
    if (existingProd) {
      if (updates.selling_price !== undefined && updates.selling_price !== existingProd.selling_price) {
        changes.push(`Selling Rate: ₹${existingProd.selling_price} ➔ ₹${updates.selling_price}`);
      }
      if (updates.purchase_price !== undefined && updates.purchase_price !== existingProd.purchase_price) {
        changes.push(`Purchase Rate: ₹${existingProd.purchase_price} ➔ ₹${updates.purchase_price}`);
      }
      if (updates.stock_quantity !== undefined && updates.stock_quantity !== existingProd.stock_quantity) {
        changes.push(`Stock: ${existingProd.stock_quantity} ➔ ${updates.stock_quantity} ${existingProd.unit}`);
      }
      if (updates.min_stock_alert !== undefined && updates.min_stock_alert !== existingProd.min_stock_alert) {
        changes.push(`Min Stock Alert: ${existingProd.min_stock_alert} -> ${updates.min_stock_alert} ${existingProd.unit}`);
      }
      if (updates.name && updates.name !== existingProd.name) {
        changes.push(`Name: ${existingProd.name} -> ${updates.name}`);
      }
      if (updates.category && updates.category !== existingProd.category) {
        changes.push(`Category: ${existingProd.category} -> ${updates.category}`);
      }
      if (updates.brand && updates.brand !== existingProd.brand) {
        changes.push(`Brand: ${existingProd.brand || 'None'} -> ${updates.brand}`);
      }
      if (updates.barcode !== undefined && updates.barcode !== existingProd.barcode) {
        changes.push(`Barcode: ${existingProd.barcode || 'None'} -> ${updates.barcode || 'None'}`);
      }
    }

    const detailsText = changes.length > 0 
      ? changes.join(' | ') 
      : Object.entries(updates).map(([k, v]) => `${k}: ${v}`).join(' | ');

    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'PRODUCT_UPDATED',
      title: `Product Updated: ${existingProd?.name || updates.name || id}`,
      details: detailsText,
      amount: updates.selling_price,
      reference_id: id,
      reference_table: 'products'
    });
  };

  const deleteProduct = async (id: string) => {
    const prod = products.find(p => p.id === id);
    setProducts(prev => prev.filter(p => p.id !== id));
    setBatches(prev => prev.filter(b => b.product_id !== id));
    if (supabase) {
      try {
        await supabase.from('products').delete().eq('id', id);
        broadcastMutation('products', 'delete');
      } catch (e) {
        console.error('Failed to delete product in Supabase', e);
      }
    }

    const admin = getActiveAdminInfo();
    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'PRODUCT_UPDATED',
      title: `Product Permanently Deleted: ${prod?.name || id}`,
      details: `Deleted Product: ${prod?.name || id} | Category: ${prod?.category || 'Other'} | Last Stock: ${prod?.stock_quantity ?? 0} ${prod?.unit || 'Piece'} | Selling Rate: ₹${prod?.selling_price ?? 0}`,
      reference_id: id,
      reference_table: 'products'
    });
  };

  const adjustStock = async (
    id: string, 
    qtyDelta: number, 
    reason?: string,
    batchInfo?: { 
      batch_id?: string; 
      batch_no?: string; 
      expiry_date?: string; 
      mfg_date?: string;
      supplier_name?: string;
    },
    productFallback?: Product
  ) => {
    let prod = products.find(p => p.id === id) || productFallback;
    if (!prod && supabase) {
      try {
        const { data: pDb } = await supabase.from('products').select(PRODUCT_SELECT_COLS).eq('id', id).maybeSingle();
        if (pDb) prod = pDb as Product;
      } catch (err) {
        console.warn('Failed to load product for adjustStock:', err);
      }
    }
    if (!prod) return;

    const newStockQty = Math.max(0, Number(((prod.stock_quantity || 0) + qtyDelta).toFixed(2)));

    let createdBatch: ProductBatch | null = null;
    let updatedBatchId: string | null = null;
    let updatedBatchQtyRemaining: number | null = null;

    if (qtyDelta > 0) {
      if (batchInfo?.batch_id) {
        // Add quantity to an existing previous batch
        updatedBatchId = batchInfo.batch_id;
        setBatches(prev => prev.map(b => {
          if (b.id === batchInfo.batch_id) {
            updatedBatchQtyRemaining = Number((b.qty_remaining + qtyDelta).toFixed(2));
            return {
              ...b,
              qty_received: Number((b.qty_received + qtyDelta).toFixed(2)),
              qty_remaining: updatedBatchQtyRemaining,
              notes: reason || b.notes
            };
          }
          return b;
        }));
      } else {
        // Stock In: create a new batch with variety-specific shelf life
        const todayFormatted = new Date().toISOString().split('T')[0];
        const shelfDays = getShelfLifeDays(prod.category, prod.name);
        const batchNo = batchInfo?.batch_no || generateBatchNumber(prod.name, todayFormatted);
        const expiryDate = batchInfo?.expiry_date || getSuggestedExpiryDate(batchInfo?.mfg_date || todayFormatted, shelfDays);

        createdBatch = {
          id: generateUUID(),
          product_id: id,
          product_name: prod.name,
          batch_no: batchNo,
          mfg_date: batchInfo?.mfg_date || todayFormatted,
          expiry_date: expiryDate,
          qty_received: qtyDelta,
          qty_remaining: qtyDelta,
          purchase_price: prod.purchase_price,
          supplier_name: batchInfo?.supplier_name,
          notes: reason || 'Stock In adjustment',
          created_at: new Date().toISOString()
        };
        setBatches(prev => [createdBatch!, ...prev]);
      }
    } else if (qtyDelta < 0) {
      // Stock Out: FEFO deduction from earliest expiring batch
      let remainingDeduct = Math.abs(qtyDelta);
      const batchesToUpdateInDb: Array<{ id: string; qty_remaining: number }> = [];

      setBatches(prev => {
        const prodBatches = prev
          .filter(b => b.product_id === id && b.qty_remaining > 0)
          .sort((a, b) => new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime());

        return prev.map(b => {
          if (b.product_id !== id || b.qty_remaining <= 0 || remainingDeduct <= 0) return b;
          if (prodBatches.some(pb => pb.id === b.id)) {
            const deduct = Math.min(b.qty_remaining, remainingDeduct);
            remainingDeduct -= deduct;
            const newRemaining = Number((b.qty_remaining - deduct).toFixed(2));
            batchesToUpdateInDb.push({ id: b.id, qty_remaining: newRemaining });
            return {
              ...b,
              qty_remaining: newRemaining
            };
          }
          return b;
        });
      });

      if (supabase && batchesToUpdateInDb.length > 0) {
        for (const bu of batchesToUpdateInDb) {
          await supabase.from('batches').update({
            qty_remaining: bu.qty_remaining,
            updated_at: new Date().toISOString()
          }).eq('id', bu.id);
        }
      }
    }

    setProducts(prev => {
      const exists = prev.some(p => p.id === id);
      if (exists) {
        return prev.map(p => {
          if (p.id === id) {
            return { ...p, stock_quantity: newStockQty };
          }
          return p;
        });
      } else if (newStockQty > 0) {
        return [{ ...prod!, stock_quantity: newStockQty }, ...prev];
      }
      return prev;
    });

    if (supabase) {
      try {
        await supabase.from('products').update({ 
          stock_quantity: newStockQty,
          updated_at: new Date().toISOString()
        }).eq('id', id);

        if (createdBatch) {
          await supabase.from('batches').insert([{
            id: createdBatch.id,
            product_id: createdBatch.product_id,
            product_name: createdBatch.product_name || prod.name,
            batch_no: createdBatch.batch_no,
            mfg_date: createdBatch.mfg_date,
            expiry_date: createdBatch.expiry_date,
            qty_received: createdBatch.qty_received,
            qty_remaining: createdBatch.qty_remaining,
            purchase_price: createdBatch.purchase_price,
            selling_price: prod.selling_price || 0,
            supplier_name: createdBatch.supplier_name || null,
            notes: createdBatch.notes,
            status: 'ACTIVE'
          }]);
        } else if (updatedBatchId && updatedBatchQtyRemaining !== null) {
          await supabase.from('batches').update({
            qty_remaining: updatedBatchQtyRemaining,
            updated_at: new Date().toISOString()
          }).eq('id', updatedBatchId);
        }

        broadcastMutation('stock', 'adjust');
        broadcastMutation('products', 'update');
      } catch (err) {
        console.error('Failed to sync adjustStock to Supabase:', err);
      }
    }

    const admin = getActiveAdminInfo();
    const oldQty = prod.stock_quantity;
    const finalQty = newStockQty;
    const isIncrease = qtyDelta > 0;
    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: isIncrease ? 'STOCK_INWARD' : 'PRODUCT_UPDATED',
      title: `${isIncrease ? 'Stock Inward / Added (+)' : 'Stock Deducted (-)'}: ${prod.name}`,
      details: `Change: ${isIncrease ? '+' : ''}${qtyDelta} ${prod.unit} | Previous Stock: ${oldQty} ${prod.unit} ➔ New Stock: ${finalQty} ${prod.unit} | Reason: ${reason || (isIncrease ? 'Stock inward / adjustment' : 'Stock deduction / correction')}`,
      amount: Math.abs(qtyDelta * (prod.selling_price || 0)),
      reference_id: prod.id,
      reference_table: 'products'
    });
  };

  const addStockEntries = async (
    productId: string,
    entries: Array<{
      batch_id?: string;
      batch_no?: string;
      mfg_date?: string;
      expiry_date: string;
      quantity: number;
      purchase_price?: number;
      selling_price?: number;
      supplier_name?: string;
      lot_type?: 'fresh_today' | 'previous_lot' | 'existing_batch';
      notes?: string;
    }>,
    productFallback?: Product
  ) => {
    let prod = products.find(p => p.id === productId) || productFallback;
    if (!prod && supabase) {
      try {
        const { data: pDb } = await supabase.from('products').select(PRODUCT_SELECT_COLS).eq('id', productId).maybeSingle();
        if (pDb) prod = pDb as Product;
      } catch (err) {
        console.warn('Failed to load product for addStockEntries:', err);
      }
    }
    if (!prod || entries.length === 0) return;

    let totalQtyAdded = 0;
    const newBatchesToAppend: ProductBatch[] = [];
    const existingBatchesToUpdate: Array<{ id: string; qty_received: number; qty_remaining: number }> = [];

    entries.forEach((entry) => {
      const qty = entry.quantity;
      if (qty <= 0) return;
      totalQtyAdded += qty;

      if (entry.batch_id) {
        // Increment existing batch
        setBatches(prev => prev.map(b => {
          if (b.id === entry.batch_id) {
            const newRec = Number((b.qty_received + qty).toFixed(2));
            const newRem = Number((b.qty_remaining + qty).toFixed(2));
            existingBatchesToUpdate.push({ id: b.id, qty_received: newRec, qty_remaining: newRem });
            return {
              ...b,
              qty_received: newRec,
              qty_remaining: newRem
            };
          }
          return b;
        }));
      } else {
        // New batch entry
        const todayStr = new Date().toISOString().split('T')[0];
        const mfg = entry.mfg_date || todayStr;
        const shelfDays = getShelfLifeDays(prod.category, prod.name);
        const exp = entry.expiry_date || getSuggestedExpiryDate(mfg, shelfDays);
        const batchNo = entry.batch_no || generateBatchNumber(prod.name, mfg);
        const batchSellingPrice = (entry.selling_price !== undefined && entry.selling_price > 0)
          ? entry.selling_price
          : (prod.selling_price || 0);
        const batchPurchasePrice = (entry.purchase_price !== undefined && entry.purchase_price > 0)
          ? entry.purchase_price
          : (prod.purchase_price || 0);

        newBatchesToAppend.push({
          id: generateUUID(),
          product_id: prod.id,
          product_name: prod.name,
          batch_no: batchNo,
          mfg_date: mfg,
          expiry_date: exp,
          qty_received: qty,
          qty_remaining: qty,
          purchase_price: batchPurchasePrice,
          selling_price: batchSellingPrice,
          supplier_name: entry.supplier_name,
          notes: entry.notes || (entry.lot_type === 'previous_lot' ? 'Previous stock lot entry' : "Today's fresh lot arrival"),
          created_at: new Date().toISOString()
        });
      }
    });

    if (newBatchesToAppend.length > 0) {
      setBatches(prev => [...newBatchesToAppend, ...prev]);
    }

    const finalProductStock = Number(((prod.stock_quantity || 0) + totalQtyAdded).toFixed(2));
    const firstEntrySellingPrice = entries[0]?.selling_price;
    const firstEntryPurchasePrice = entries[0]?.purchase_price;
    const shouldUpdateProductSelling = (!prod.selling_price || prod.selling_price === 0) && (firstEntrySellingPrice !== undefined && firstEntrySellingPrice > 0);
    const shouldUpdateProductPurchase = (!prod.purchase_price || prod.purchase_price === 0) && (firstEntryPurchasePrice !== undefined && firstEntryPurchasePrice > 0);

    setProducts(prev => {
      const exists = prev.some(p => p.id === productId);
      if (exists) {
        return prev.map(p => {
          if (p.id === productId) {
            return {
              ...p,
              stock_quantity: finalProductStock,
              selling_price: shouldUpdateProductSelling ? firstEntrySellingPrice! : p.selling_price,
              purchase_price: shouldUpdateProductPurchase ? firstEntryPurchasePrice! : p.purchase_price,
            };
          }
          return p;
        });
      } else {
        return [{
          ...prod!,
          stock_quantity: finalProductStock,
          selling_price: shouldUpdateProductSelling ? firstEntrySellingPrice! : prod!.selling_price,
          purchase_price: shouldUpdateProductPurchase ? firstEntryPurchasePrice! : prod!.purchase_price,
        }, ...prev];
      }
    });

    if (supabase) {
      try {
        let rpcHandled = false;
        // If single new batch entry without existing batch topups, try atomic RPC
        if (newBatchesToAppend.length === 1 && existingBatchesToUpdate.length === 0) {
          const singleB = newBatchesToAppend[0];
          try {
            const { data: rpcRes, error: rpcErr } = await supabase.rpc('fn_record_stock_inward', {
              p_product_id: productId,
              p_quantity: singleB.qty_received,
              p_batch_no: singleB.batch_no,
              p_mfg_date: singleB.mfg_date,
              p_expiry_date: singleB.expiry_date,
              p_purchase_price: singleB.purchase_price || 0,
              p_selling_price: singleB.selling_price || prod!.selling_price || 0,
              p_supplier_name: singleB.supplier_name || null,
              p_notes: singleB.notes || 'Stock Inward'
            });
            if (!rpcErr && rpcRes && rpcRes.success) {
              rpcHandled = true;
            }
          } catch (eRpc) {
            // Fallback to direct table queries
          }
        }

        if (!rpcHandled) {
          if (newBatchesToAppend.length > 0) {
            const { error: batchErr } = await supabase.from('batches').insert(newBatchesToAppend.map(b => ({
              id: b.id,
              product_id: b.product_id,
              product_name: b.product_name || prod!.name,
              batch_no: b.batch_no,
              mfg_date: b.mfg_date,
              expiry_date: b.expiry_date,
              qty_received: b.qty_received,
              qty_remaining: b.qty_remaining,
              purchase_price: b.purchase_price,
              selling_price: b.selling_price || prod!.selling_price || 0,
              supplier_name: b.supplier_name || null,
              notes: b.notes,
              status: 'ACTIVE'
            })));
            if (batchErr) {
              console.error('Supabase batch insert error in addStockEntries:', batchErr);
            }
          }
          for (const eb of existingBatchesToUpdate) {
            await supabase.from('batches').update({
              qty_received: eb.qty_received,
              qty_remaining: eb.qty_remaining,
              updated_at: new Date().toISOString()
            }).eq('id', eb.id);
          }
          const productDbUpdates: Record<string, any> = {
            stock_quantity: finalProductStock,
            updated_at: new Date().toISOString()
          };
          if (shouldUpdateProductSelling) {
            productDbUpdates.selling_price = firstEntrySellingPrice!;
          }
          if (shouldUpdateProductPurchase) {
            productDbUpdates.purchase_price = firstEntryPurchasePrice!;
          }
          const { error: prodErr } = await supabase.from('products').update(productDbUpdates).eq('id', productId);
          if (prodErr) {
            console.error('Supabase product stock update error in addStockEntries:', prodErr);
          }
        }

        broadcastMutation('stock', 'inward');
        broadcastMutation('products', 'update');
        broadcastMutation('batches', 'insert');
      } catch (err) {
        console.warn('Supabase batch inward sync error:', err);
      }
    }

    const admin = getActiveAdminInfo();
    const batchSummary = entries.map((e, idx) => 
      `Batch ${e.batch_no || idx + 1}: +${e.quantity} ${prod.unit} (Expiry: ${e.expiry_date}${e.supplier_name ? `, Supplier: ${e.supplier_name}` : ''}${e.purchase_price ? `, Rate: ₹${e.purchase_price}` : ''})`
    ).join(' | ');

    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'STOCK_INWARD',
      title: `Inventory Stock Inward (+): ${prod.name}`,
      details: `Total Added: +${totalQtyAdded} ${prod.unit} | New Balance: ${finalProductStock} ${prod.unit} | ${batchSummary}`,
      amount: entries.reduce((acc, e) => acc + (e.quantity * (e.purchase_price || prod.purchase_price || 0)), 0),
      reference_id: prod.id,
      reference_table: 'products'
    });
  };

  const addBatch = async (batchData: Omit<ProductBatch, 'id' | 'created_at'>, productFallback?: Product): Promise<ProductBatch> => {
    let targetProd = products.find(p => p.id === batchData.product_id) || productFallback;
    if (!targetProd && supabase) {
      try {
        const { data: pDb } = await supabase.from('products').select(PRODUCT_SELECT_COLS).eq('id', batchData.product_id).maybeSingle();
        if (pDb) targetProd = pDb as Product;
      } catch (err) {
        console.warn('Failed to load target product for addBatch:', err);
      }
    }

    const newBatch: ProductBatch = {
      ...batchData,
      id: generateUUID(),
      product_name: batchData.product_name || targetProd?.name || 'Product',
      created_at: new Date().toISOString()
    };
    setBatches(prev => [newBatch, ...prev]);

    let finalProdStock = Number(((targetProd?.stock_quantity || 0) + batchData.qty_remaining).toFixed(2));
    setProducts(prev => {
      const exists = prev.some(p => p.id === batchData.product_id);
      if (exists) {
        return prev.map(p => {
          if (p.id === batchData.product_id) {
            finalProdStock = Number((p.stock_quantity + batchData.qty_remaining).toFixed(2));
            return {
              ...p,
              stock_quantity: finalProdStock
            };
          }
          return p;
        });
      } else if (targetProd) {
        return [{ ...targetProd, stock_quantity: finalProdStock }, ...prev];
      }
      return prev;
    });

    if (supabase) {
      try {
        await supabase.from('batches').insert([{
          id: newBatch.id,
          product_id: newBatch.product_id,
          product_name: newBatch.product_name || targetProd?.name || 'Product',
          batch_no: newBatch.batch_no,
          mfg_date: newBatch.mfg_date,
          expiry_date: newBatch.expiry_date,
          qty_received: newBatch.qty_received,
          qty_remaining: newBatch.qty_remaining,
          purchase_price: newBatch.purchase_price,
          selling_price: targetProd?.selling_price || 0,
          supplier_name: newBatch.supplier_name || null,
          notes: newBatch.notes,
          status: 'ACTIVE'
        }]);
        if (finalProdStock > 0) {
          await supabase.from('products').update({
            stock_quantity: finalProdStock,
            updated_at: new Date().toISOString()
          }).eq('id', batchData.product_id);
        }
        broadcastMutation('batches', 'add');
        broadcastMutation('products', 'update');
      } catch (e) {
        console.error('Supabase addBatch error:', e);
      }
    }

    const admin = getActiveAdminInfo();
    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'STOCK_INWARD',
      title: `New Batch Added (+): ${targetProd?.name || 'Product'}`,
      details: `Batch No: #${newBatch.batch_no} | Stock: +${newBatch.qty_remaining} ${targetProd?.unit || 'Piece'} | Purchase Rate: ₹${newBatch.purchase_price} | Expiry: ${newBatch.expiry_date}${newBatch.supplier_name ? ` | Supplier: ${newBatch.supplier_name}` : ''}`,
      amount: (newBatch.purchase_price || 0) * newBatch.qty_remaining,
      reference_id: newBatch.id,
      reference_table: 'batches'
    });

    return newBatch;
  };

  const updateBatch = async (id: string, updates: Partial<ProductBatch>) => {
    const existingBatch = batches.find(b => b.id === id);
    let targetProd = products.find(p => p.id === existingBatch?.product_id);
    if (!targetProd && existingBatch && supabase) {
      try {
        const { data: pDb } = await supabase.from('products').select(PRODUCT_SELECT_COLS).eq('id', existingBatch.product_id).maybeSingle();
        if (pDb) targetProd = pDb as Product;
      } catch (err) {
        console.warn('Failed to load target product for updateBatch:', err);
      }
    }

    // 1. Calculate stock difference if qty_remaining is changing
    let stockDelta = 0;
    let newProductStock: number | null = null;
    if (updates.qty_remaining !== undefined && existingBatch) {
      const oldQty = Number(existingBatch.qty_remaining || 0);
      const newQty = Number(updates.qty_remaining);
      stockDelta = Number((newQty - oldQty).toFixed(2));
      if (stockDelta !== 0 && targetProd) {
        newProductStock = Math.max(0, Number(((targetProd.stock_quantity || 0) + stockDelta).toFixed(2)));
      }
    }

    // 2. Update Batches state
    setBatches(prev => prev.map(b => b.id === id ? { ...b, ...updates } : b));

    // 3. Update Product stock in state if quantity changed
    if (newProductStock !== null && targetProd) {
      const pId = targetProd.id;
      setProducts(prev => {
        const exists = prev.some(p => p.id === pId);
        if (exists) {
          return prev.map(p => p.id === pId ? { ...p, stock_quantity: newProductStock! } : p);
        } else if (newProductStock! > 0) {
          return [{ ...targetProd!, stock_quantity: newProductStock! }, ...prev];
        }
        return prev;
      });
    }

    // 4. Synchronize with Supabase
    if (supabase) {
      try {
        let rpcSuccess = false;
        // Try atomic RPC if available
        try {
          const { data: rpcRes, error: rpcErr } = await supabase.rpc('fn_update_batch_stock_and_details', {
            p_batch_id: id,
            p_qty_remaining: updates.qty_remaining !== undefined ? Number(updates.qty_remaining) : null,
            p_qty_received: updates.qty_received !== undefined ? Number(updates.qty_received) : null,
            p_batch_no: updates.batch_no !== undefined ? updates.batch_no.trim() : null,
            p_mfg_date: updates.mfg_date || null,
            p_expiry_date: updates.expiry_date || null,
            p_purchase_price: updates.purchase_price !== undefined ? Number(updates.purchase_price) : null,
            p_selling_price: updates.selling_price !== undefined ? Number(updates.selling_price) : null,
            p_supplier_name: updates.supplier_name !== undefined ? updates.supplier_name.trim() : null,
            p_notes: updates.notes !== undefined ? updates.notes.trim() : null
          });
          if (!rpcErr && rpcRes && rpcRes.success) {
            rpcSuccess = true;
          }
        } catch (rpcEx) {
          // Fallback to direct tables update
        }

        if (!rpcSuccess) {
          const dbUpdates: Record<string, any> = {
            updated_at: new Date().toISOString()
          };
          if (updates.batch_no !== undefined) dbUpdates.batch_no = updates.batch_no.trim();
          if (updates.mfg_date !== undefined) dbUpdates.mfg_date = updates.mfg_date;
          if (updates.expiry_date !== undefined) dbUpdates.expiry_date = updates.expiry_date;
          if (updates.qty_remaining !== undefined) dbUpdates.qty_remaining = Number(updates.qty_remaining);
          if (updates.qty_received !== undefined) dbUpdates.qty_received = Number(updates.qty_received);
          if (updates.purchase_price !== undefined) dbUpdates.purchase_price = Number(updates.purchase_price);
          if (updates.selling_price !== undefined) dbUpdates.selling_price = Number(updates.selling_price);
          if (updates.supplier_name !== undefined) dbUpdates.supplier_name = updates.supplier_name ? updates.supplier_name.trim() : null;
          if (updates.notes !== undefined) dbUpdates.notes = updates.notes ? updates.notes.trim() : null;

          await supabase.from('batches').update(dbUpdates).eq('id', id);

          if (newProductStock !== null && targetProd) {
            await supabase.from('products').update({
              stock_quantity: newProductStock,
              updated_at: new Date().toISOString()
            }).eq('id', targetProd.id);
          }
        }

        broadcastMutation('batches', 'update');
        broadcastMutation('products', 'update');
        broadcastMutation('stock', 'adjust');
      } catch (e) {
        console.error('Supabase updateBatch error:', e);
      }
    }

    const admin = getActiveAdminInfo();
    const changes: string[] = [];
    if (existingBatch) {
      if (updates.qty_remaining !== undefined && updates.qty_remaining !== existingBatch.qty_remaining) {
        changes.push(`Remaining Stock: ${existingBatch.qty_remaining} ➔ ${updates.qty_remaining} ${targetProd?.unit || 'Piece'}`);
      }
      if (updates.mfg_date !== undefined && updates.mfg_date !== existingBatch.mfg_date) {
        changes.push(`Mfg Date: ${existingBatch.mfg_date} ➔ ${updates.mfg_date}`);
      }
      if (updates.expiry_date !== undefined && updates.expiry_date !== existingBatch.expiry_date) {
        changes.push(`Expiry Date: ${existingBatch.expiry_date} ➔ ${updates.expiry_date}`);
      }
      if (updates.purchase_price !== undefined && updates.purchase_price !== existingBatch.purchase_price) {
        changes.push(`Purchase Rate: ₹${existingBatch.purchase_price} ➔ ₹${updates.purchase_price}`);
      }
      if (updates.selling_price !== undefined && updates.selling_price !== existingBatch.selling_price) {
        changes.push(`Batch Selling Rate: ₹${existingBatch.selling_price || 0} ➔ ₹${updates.selling_price}`);
      }
      if (updates.batch_no !== undefined && updates.batch_no !== existingBatch.batch_no) {
        changes.push(`Batch No: #${existingBatch.batch_no} ➔ #${updates.batch_no}`);
      }
      if (updates.notes !== undefined && updates.notes !== existingBatch.notes) {
        changes.push(`Note: ${updates.notes}`);
      }
    }

    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'PRODUCT_UPDATED',
      title: `Batch Updated: ${targetProd?.name || 'Batch'} (#${updates.batch_no || existingBatch?.batch_no || id})`,
      details: changes.length > 0 ? changes.join(' | ') : 'Batch details updated',
      reference_id: id,
      reference_table: 'batches'
    });
  };

  const deleteBatch = async (id: string) => {
    const targetBatch = batches.find(b => b.id === id);
    let targetProd = products.find(p => p.id === targetBatch?.product_id);
    if (!targetProd && targetBatch && supabase) {
      try {
        const { data: pDb } = await supabase.from('products').select(PRODUCT_SELECT_COLS).eq('id', targetBatch.product_id).maybeSingle();
        if (pDb) targetProd = pDb as Product;
      } catch (err) {
        console.warn('Failed to load target product for deleteBatch:', err);
      }
    }

    const qtyToDeduct = targetBatch ? Number(targetBatch.qty_remaining || 0) : 0;
    let newProductStock: number | null = null;
    if (qtyToDeduct > 0 && targetProd) {
      newProductStock = Math.max(0, Number(((targetProd.stock_quantity || 0) - qtyToDeduct).toFixed(2)));
    }

    setBatches(prev => prev.filter(b => b.id !== id));
    if (newProductStock !== null && targetProd) {
      const pId = targetProd.id;
      setProducts(prev => prev.map(p => p.id === pId ? { ...p, stock_quantity: newProductStock! } : p));
    }

    if (supabase) {
      try {
        let rpcSuccess = false;
        try {
          const { data: rpcRes, error: rpcErr } = await supabase.rpc('fn_delete_batch_with_stock_sync', {
            p_batch_id: id
          });
          if (!rpcErr && rpcRes && rpcRes.success) {
            rpcSuccess = true;
          }
        } catch (rpcEx) {
          // Fallback to direct queries
        }

        if (!rpcSuccess) {
          await supabase.from('batches').delete().eq('id', id);
          if (newProductStock !== null && targetProd) {
            await supabase.from('products').update({
              stock_quantity: newProductStock,
              updated_at: new Date().toISOString()
            }).eq('id', targetProd.id);
          }
        }

        broadcastMutation('batches', 'delete');
        broadcastMutation('products', 'update');
        broadcastMutation('stock', 'adjust');
      } catch (e) {
        console.error('Supabase deleteBatch error:', e);
      }
    }

    const admin = getActiveAdminInfo();
    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'PRODUCT_UPDATED',
      title: `Batch Deleted: ${targetProd?.name || 'Product'} (#${targetBatch?.batch_no || id})`,
      details: `Deleted Batch: #${targetBatch?.batch_no} | Remaining Stock: ${targetBatch?.qty_remaining ?? 0} | Expiry: ${targetBatch?.expiry_date || 'N/A'}${newProductStock !== null ? ` | New Total Stock: ${newProductStock}` : ''}`,
      reference_id: id,
      reference_table: 'batches'
    });
  };

  const createSale = async (saleData: {
    customer_name: string;
    customer_phone?: string;
    customer_gender?: CustomerGender;
    customer_age_group?: CustomerAgeGroup;
    customer_age?: number;
    total_amount: number;
    discount: number;
    net_amount: number;
    payment_mode: PaymentMode;
    cash_amount: number;
    online_amount: number;
    udhar_amount: number;
    created_by_name?: string;
    created_by_email?: string;
    created_by_role?: UserRole;
    admin_slot?: 1 | 2 | null;
    counter_name?: string;
    items: Array<{
      product_id: string;
      product_name: string;
      quantity: number;
      unit: string;
      unit_price: number;
      purchase_cost: number;
      total_price: number;
    }>;
    idempotency_key?: string;
  }): Promise<Sale> => {
    const saleId = generateUUID();
    const todayFormatted = new Date().toISOString().split('T')[0];
    const idempotencyKey = saleData.idempotency_key || generateUUID();

    // Register own mutation for deduplication across websocket echoes
    realtimeManager.registerOwnMutation(idempotencyKey);

    const adminInfo = getActiveAdminInfo();
    const createdByName = saleData.created_by_name || adminInfo.name;
    const createdByEmail = saleData.created_by_email || adminInfo.email;
    const createdByRole = saleData.created_by_role || adminInfo.role;
    const adminSlot = saleData.admin_slot !== undefined ? saleData.admin_slot : adminInfo.slot;
    const counterName = saleData.counter_name || adminInfo.counter;

    // Guaranteed Unique Multi-Device Invoice Number (e.g. YD-20261112-C1-0001-492)
    const now = new Date();
    const dateCompact = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const counterTag = adminSlot ? `C${adminSlot}` : 'M';
    const todaySalesCount = sales.filter(s => s.sale_date === todayFormatted).length + 1;
    const seqStr = String(todaySalesCount).padStart(4, '0');
    const entropy = Math.floor(100 + Math.random() * 900);
    const invoiceNo = `YD-${dateCompact}-${counterTag}-${seqStr}-${entropy}`;

    const saleItems: SaleItem[] = saleData.items.map((item) =>
      normalizeSaleItem({
        ...item,
        id: generateUUID(),
        sale_id: saleId,
        product_id: item.product_id || generateUUID()
      })
    );

    const newSale: Sale = {
      id: saleId,
      invoice_no: invoiceNo,
      customer_name: saleData.customer_name || 'Counter Customer',
      customer_phone: saleData.customer_phone || '',
      customer_gender: saleData.customer_gender,
      customer_age_group: saleData.customer_age_group,
      customer_age: saleData.customer_age,
      total_amount: saleData.total_amount,
      discount: saleData.discount,
      net_amount: saleData.net_amount,
      payment_mode: saleData.payment_mode,
      cash_amount: saleData.cash_amount,
      online_amount: saleData.online_amount,
      udhar_amount: saleData.udhar_amount,
      sale_date: todayFormatted,
      created_at: new Date().toISOString(),
      items: saleItems,
      created_by_name: createdByName,
      created_by_email: createdByEmail,
      created_by_role: createdByRole,
      admin_slot: adminSlot,
      counter_name: counterName,
      idempotency_key: idempotencyKey
    };

    // 1. Deduct stock for sold items using FEFO across active batches
    const batchDeductionsToSync: Array<{ id: string; qty_remaining: number }> = [];

    setBatches(prev => {
      let updatedBatches = [...prev];
      saleData.items.forEach(soldItem => {
        let remainingNeeded = soldItem.quantity;
        const candidateBatches = updatedBatches
          .filter(b => b.product_id === soldItem.product_id && b.qty_remaining > 0 && computeExpiryStatus(b.expiry_date).status !== 'EXPIRED')
          .sort((a, b) => new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime());

        for (const candidate of candidateBatches) {
          if (remainingNeeded <= 0) break;
          const takeQty = Math.min(candidate.qty_remaining, remainingNeeded);
          remainingNeeded -= takeQty;
          const newQtyRemaining = Number((candidate.qty_remaining - takeQty).toFixed(2));

          batchDeductionsToSync.push({ id: candidate.id, qty_remaining: newQtyRemaining });

          updatedBatches = updatedBatches.map(b => {
            if (b.id === candidate.id) {
              return {
                ...b,
                qty_remaining: newQtyRemaining
              };
            }
            return b;
          });
        }
      });
      return updatedBatches;
    });

    // 2. Deduct stock for sold items on aggregate product
    const productDeductionsToSync: Array<{ id: string; newStock: number }> = [];

    setProducts(prev => {
      return prev.map(prod => {
        const soldItem = saleData.items.find(i => i.product_id === prod.id);
        if (soldItem) {
          const updatedStock = Math.max(0, Number((prod.stock_quantity - soldItem.quantity).toFixed(2)));
          productDeductionsToSync.push({ id: prod.id, newStock: updatedStock });
          return { ...prod, stock_quantity: updatedStock };
        }
        return prod;
      });
    });

    // 3. If Udhar is involved and customer phone/name matches or new customer
    let updatedCustRecord: UdharCustomer | undefined;
    let isNewCustomer = false;
    let targetCustId = generateUUID();
    let newTx: UdharTransaction | undefined;

    if (saleData.udhar_amount > 0) {
      const cleanCustomerName = (saleData.customer_name || 'Counter Customer').trim();
      const cleanCustomerPhone = saleData.customer_phone?.trim() || '';

      const existingCust = customers.find(c => 
        (cleanCustomerPhone && c.phone && c.phone !== 'N/A' && c.phone === cleanCustomerPhone) || 
        c.name.trim().toLowerCase() === cleanCustomerName.toLowerCase()
      );

      targetCustId = existingCust ? existingCust.id : generateUUID();
      isNewCustomer = !existingCust;

      if (existingCust) {
        const newCredit = Number((existingCust.total_credit + saleData.udhar_amount).toFixed(2));
        const newBalance = Number((existingCust.current_balance + saleData.udhar_amount).toFixed(2));
        updatedCustRecord = {
          ...existingCust,
          phone: (existingCust.phone && existingCust.phone !== 'N/A') ? existingCust.phone : (cleanCustomerPhone || 'N/A'),
          total_credit: newCredit,
          current_balance: newBalance,
          last_transaction_date: todayFormatted,
          status: 'Active'
        };
        setCustomers(prev => prev.map(c => c.id === existingCust.id ? updatedCustRecord! : c));
      } else {
        updatedCustRecord = {
          id: targetCustId,
          name: cleanCustomerName,
          phone: cleanCustomerPhone || 'N/A',
          total_credit: saleData.udhar_amount,
          total_paid: 0,
          current_balance: saleData.udhar_amount,
          status: 'Active',
          last_transaction_date: todayFormatted,
          created_at: new Date().toISOString()
        };
        setCustomers(prev => [updatedCustRecord!, ...prev]);
      }

      newTx = {
        id: generateUUID(),
        customer_id: targetCustId,
        type: 'Credit_Given',
        amount: saleData.udhar_amount,
        payment_mode: 'Cash',
        notes: `Invoice #${invoiceNo} (Credit Sale)`,
        transaction_date: todayFormatted,
        created_at: new Date().toISOString()
      };
      setUdharTransactions(prev => [newTx!, ...prev]);
    }

    setSales(prev => [newSale, ...prev]);
    setCurrentReceipt(newSale);

    // 4. Centralized Supabase Persistence (Single Source of Truth)
    if (supabase) {
      try {
        let atomicRpcHandled = false;
        try {
          const { data: rpcRes, error: rpcErr } = await supabase.rpc('fn_complete_sale_atomic', {
            p_sale_id: saleId,
            p_invoice_no: invoiceNo,
            p_idempotency_key: idempotencyKey,
            p_customer_name: saleData.customer_name || 'Counter Customer',
            p_customer_phone: saleData.customer_phone || null,
            p_customer_gender: saleData.customer_gender || null,
            p_customer_age_group: saleData.customer_age_group || null,
            p_customer_age: saleData.customer_age || null,
            p_total_amount: saleData.total_amount,
            p_discount: saleData.discount,
            p_net_amount: saleData.net_amount,
            p_payment_mode: saleData.payment_mode,
            p_cash_amount: saleData.cash_amount,
            p_online_amount: saleData.online_amount,
            p_udhar_amount: saleData.udhar_amount,
            p_sale_date: todayFormatted,
            p_created_by_name: createdByName,
            p_created_by_email: createdByEmail,
            p_created_by_role: createdByRole,
            p_admin_slot: adminSlot,
            p_counter_name: counterName,
            p_items: saleItems.map(it => ({
              id: it.id,
              product_id: it.product_id,
              product_name: it.product_name,
              quantity: it.quantity,
              unit: it.unit || 'Piece',
              unit_price: it.unit_price,
              purchase_cost: it.purchase_cost || 0,
              discount: it.discount || 0,
              total_price: it.total_price
            }))
          });

          if (!rpcErr && rpcRes && rpcRes.success) {
            atomicRpcHandled = true;
          }
        } catch (eRpc) {
          // Fallback to direct tables below
        }

        if (!atomicRpcHandled) {
          // Direct tables fallback
          if (saleData.udhar_amount > 0 && updatedCustRecord && newTx) {
            try {
              if (isNewCustomer) {
                await supabase.from('udhar_customers').insert([{
                  id: updatedCustRecord.id,
                  name: updatedCustRecord.name,
                  phone: updatedCustRecord.phone,
                  total_credit: updatedCustRecord.total_credit,
                  total_paid: updatedCustRecord.total_paid,
                  current_balance: updatedCustRecord.current_balance,
                  status: updatedCustRecord.status,
                  last_transaction_date: updatedCustRecord.last_transaction_date,
                  created_at: updatedCustRecord.created_at
                }]);
              } else {
                await supabase.from('udhar_customers').update({
                  total_credit: updatedCustRecord.total_credit,
                  current_balance: updatedCustRecord.current_balance,
                  phone: updatedCustRecord.phone,
                  status: 'Active',
                  last_transaction_date: todayFormatted
                }).eq('id', targetCustId);
              }
              await supabase.from('udhar_transactions').insert([newTx]);
            } catch (e) {
              console.error('Udhar fallback sync notice:', e);
            }
          }

          const saleInsertPayload: Record<string, any> = {
            id: newSale.id,
            invoice_no: newSale.invoice_no,
            idempotency_key: idempotencyKey,
            customer_name: newSale.customer_name,
            customer_phone: newSale.customer_phone || null,
            customer_gender: newSale.customer_gender || null,
            customer_age_group: newSale.customer_age_group || null,
            total_amount: newSale.total_amount,
            discount: newSale.discount,
            net_amount: newSale.net_amount,
            payment_mode: newSale.payment_mode,
            cash_amount: newSale.cash_amount,
            online_amount: newSale.online_amount,
            udhar_amount: newSale.udhar_amount,
            sale_date: newSale.sale_date,
            created_at: newSale.created_at,
            created_by_name: newSale.created_by_name,
            created_by_email: newSale.created_by_email,
            created_by_role: newSale.created_by_role,
            admin_slot: newSale.admin_slot,
            counter_name: newSale.counter_name
          };
          if (newSale.customer_age !== undefined && newSale.customer_age !== null) {
            saleInsertPayload.customer_age = newSale.customer_age;
          }

          const { error: saleErr } = await supabase.from('sales').insert([saleInsertPayload]);

          if (!saleErr) {
            // Insert line items
            await insertSaleItemsWithDiscountFallback(saleItems.map(si => ({
              id: si.id,
              sale_id: newSale.id,
              product_id: (si.product_id && si.product_id.length === 36 && !si.product_id.startsWith('item-') && !si.product_id.startsWith('prod-')) ? si.product_id : null,
              product_name: si.product_name,
              quantity: si.quantity,
              unit: si.unit,
              unit_price: si.unit_price,
              purchase_cost: si.purchase_cost || 0,
              discount: si.discount || 0,
              total_price: si.total_price
            })));

            // Synchronize stock deduction directly in Central Database
            for (const item of saleData.items) {
              const currentProd = products.find(p => p.id === item.product_id);
              if (currentProd) {
                const updatedStock = Math.max(0, Number((currentProd.stock_quantity - item.quantity).toFixed(2)));
                await supabase.from('products').update({
                  stock_quantity: updatedStock,
                  updated_at: new Date().toISOString()
                }).eq('id', item.product_id);
              }
            }

            // Synchronize batch deductions directly in Central Database
            for (const bd of batchDeductionsToSync) {
              await supabase.from('batches').update({
                qty_remaining: bd.qty_remaining,
                updated_at: new Date().toISOString()
              }).eq('id', bd.id);
            }
          }
        }

        // Schedule throttled aggregate recount
        scheduleCountsRefresh();
      } catch (err) {
        console.error('Error saving sale to Supabase:', err);
      }
    }

    const itemsSummary = saleData.items.map(it => `${it.product_name} (${it.quantity} ${it.unit})`).join(', ');
    logAdminActivity({
      admin_name: createdByName,
      admin_email: createdByEmail,
      admin_role: createdByRole,
      admin_slot: adminSlot,
      counter_name: counterName,
      action_type: 'SALE_CREATED',
      title: `Receipt Sale: #${invoiceNo}`,
      details: `Items: ${itemsSummary} | Payment: ${saleData.payment_mode} | Net Amount: ₹${saleData.net_amount}`,
      amount: saleData.net_amount,
      reference_id: invoiceNo,
      reference_table: 'sales'
    });

    return newSale;
  };

  const createPurchase = async (purchaseData: Omit<Purchase, 'id' | 'created_at'>) => {
    const todayFormatted = new Date().toISOString().split('T')[0];
    const targetProd = products.find(p => p.id === purchaseData.product_id);
    const shelfDays = targetProd ? getShelfLifeDays(targetProd.category, targetProd.name) : 2;
    const batchNo = purchaseData.batch_no || generateBatchNumber(purchaseData.product_name, purchaseData.purchase_date || todayFormatted);
    const expiryDate = purchaseData.expiry_date || getSuggestedExpiryDate(purchaseData.purchase_date || todayFormatted, shelfDays);

    const purchaseId = generateUUID();
    const batchId = generateUUID();

    const newPur: Purchase = {
      ...purchaseData,
      id: purchaseId,
      batch_no: batchNo,
      expiry_date: expiryDate,
      created_at: new Date().toISOString()
    };

    // Auto-create batch with variety-specific shelf life
    const newBatch: ProductBatch = {
      id: batchId,
      product_id: purchaseData.product_id,
      product_name: purchaseData.product_name,
      batch_no: batchNo,
      mfg_date: purchaseData.purchase_date || todayFormatted,
      expiry_date: expiryDate,
      qty_received: purchaseData.quantity,
      qty_remaining: purchaseData.quantity,
      purchase_price: purchaseData.purchase_price,
      supplier_name: purchaseData.supplier_name || 'Standard Dairy Supplier',
      notes: purchaseData.notes,
      created_at: new Date().toISOString()
    };
    setBatches(prev => [newBatch, ...prev]);

    // Auto-increase product stock
    let finalProdStock = 0;
    setProducts(prev => {
      return prev.map(p => {
        if (p.id === purchaseData.product_id) {
          finalProdStock = Number((p.stock_quantity + purchaseData.quantity).toFixed(2));
          return {
            ...p,
            stock_quantity: finalProdStock,
            purchase_price: purchaseData.purchase_price || p.purchase_price
          };
        }
        return p;
      });
    });

    setPurchases(prev => [newPur, ...prev]);

    if (supabase) {
      try {
        await supabase.from('purchases').insert([{
          id: newPur.id,
          product_id: newPur.product_id,
          product_name: newPur.product_name,
          supplier_name: newPur.supplier_name || 'Standard Dairy Supplier',
          quantity: newPur.quantity,
          unit: newPur.unit,
          purchase_price: newPur.purchase_price,
          total_amount: newPur.total_amount,
          payment_mode: newPur.payment_mode || 'Cash',
          purchase_date: newPur.purchase_date,
          invoice_number: newPur.invoice_number || null,
          batch_no: newPur.batch_no || null,
          expiry_date: newPur.expiry_date || null,
          notes: newPur.notes || null
        }]);

        await supabase.from('batches').insert([{
          id: newBatch.id,
          product_id: newBatch.product_id,
          batch_no: newBatch.batch_no,
          mfg_date: newBatch.mfg_date,
          expiry_date: newBatch.expiry_date,
          qty_received: newBatch.qty_received,
          qty_remaining: newBatch.qty_remaining,
          purchase_price: newBatch.purchase_price,
          selling_price: targetProd?.selling_price || 0,
          supplier_name: newBatch.supplier_name,
          notes: newBatch.notes,
          status: 'ACTIVE'
        }]);

        if (finalProdStock > 0) {
          await supabase.from('products').update({
            stock_quantity: finalProdStock,
            purchase_price: purchaseData.purchase_price,
            updated_at: new Date().toISOString()
          }).eq('id', purchaseData.product_id);
        }

        broadcastMutation('purchases', 'create');
      } catch (err) {
        console.error('Failed to sync purchase to Supabase', err);
      }
    }

    const admin = getActiveAdminInfo();
    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'STOCK_INWARD',
      title: `Purchase Inward: ${newPur.product_name}`,
      details: `Supplier: ${newPur.supplier_name || 'Standard Dairy Supplier'} | Purchase Qty: +${newPur.quantity} ${newPur.unit} | Purchase Rate: ₹${newPur.purchase_price} | Total Cost: ₹${newPur.total_amount} | Payment: ${newPur.payment_mode || 'Cash'} | Batch: #${newPur.batch_no || 'Standard'} | Expiry: ${newPur.expiry_date || 'N/A'}${newPur.notes ? ` | Note: ${newPur.notes}` : ''}`,
      amount: newPur.total_amount,
      reference_id: newPur.id,
      reference_table: 'purchases'
    });
  };

  const recordDamage = async (damageData: Omit<DamageRecord, 'id' | 'created_at'>) => {
    const damageId = generateUUID();
    const newDmg: DamageRecord = {
      ...damageData,
      id: damageId,
      created_at: new Date().toISOString()
    };

    const batchesToUpdateInDb: Array<{ id: string; qty_remaining: number }> = [];

    // Deduct from batches: if an expired batch exists for this product, deduct from it first!
    setBatches(prev => {
      let remainingDeduct = damageData.quantity;
      const prodBatches = prev
        .filter(b => b.product_id === damageData.product_id && b.qty_remaining > 0)
        // Sort expired first, then earliest expiry
        .sort((a, b) => {
          const aExp = computeExpiryStatus(a.expiry_date).status === 'EXPIRED';
          const bExp = computeExpiryStatus(b.expiry_date).status === 'EXPIRED';
          if (aExp && !bExp) return -1;
          if (!aExp && bExp) return 1;
          return new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime();
        });

      return prev.map(b => {
        if (b.product_id !== damageData.product_id || b.qty_remaining <= 0 || remainingDeduct <= 0) return b;
        if (prodBatches.some(pb => pb.id === b.id)) {
          const deduct = Math.min(b.qty_remaining, remainingDeduct);
          remainingDeduct -= deduct;
          const newQty = Number((b.qty_remaining - deduct).toFixed(2));
          batchesToUpdateInDb.push({ id: b.id, qty_remaining: newQty });
          return {
            ...b,
            qty_remaining: newQty
          };
        }
        return b;
      });
    });

    // Deduct stock
    let finalProdStock = 0;
    setProducts(prev => {
      return prev.map(p => {
        if (p.id === damageData.product_id) {
          finalProdStock = Math.max(0, Number((p.stock_quantity - damageData.quantity).toFixed(2)));
          return {
            ...p,
            stock_quantity: finalProdStock
          };
        }
        return p;
      });
    });

    setDamages(prev => [newDmg, ...prev]);

    if (supabase) {
      try {
        await supabase.from('damage_records').insert([{
          id: newDmg.id,
          product_id: newDmg.product_id,
          product_name: newDmg.product_name,
          quantity: newDmg.quantity,
          unit: newDmg.unit,
          estimated_loss_amount: newDmg.estimated_loss_amount || 0,
          reason: newDmg.reason,
          damage_date: newDmg.damage_date,
          notes: newDmg.notes || null
        }]);

        await supabase.from('products').update({
          stock_quantity: finalProdStock,
          updated_at: new Date().toISOString()
        }).eq('id', damageData.product_id);

        for (const bd of batchesToUpdateInDb) {
          await supabase.from('batches').update({
            qty_remaining: bd.qty_remaining,
            updated_at: new Date().toISOString()
          }).eq('id', bd.id);
        }

        broadcastMutation('damages', 'record');
      } catch (err) {
        console.error('Failed to sync damage to Supabase', err);
      }
    }

    const admin = getActiveAdminInfo();
    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'DAMAGE_RECORDED',
      title: `Damage Recorded: ${damageData.product_name}`,
      details: `Reason: ${damageData.reason} | Qty: ${damageData.quantity} ${damageData.unit} | Est. Loss: ₹${damageData.estimated_loss_amount}`,
      amount: damageData.estimated_loss_amount,
      reference_id: damageData.product_id,
      reference_table: 'damage_records'
    });
  };

  const addUdharCustomer = async (custData: {
    name: string;
    phone: string;
    address?: string;
    notes?: string;
  }): Promise<UdharCustomer> => {
    const newCust: UdharCustomer = {
      ...custData,
      id: generateUUID(),
      total_credit: 0,
      total_paid: 0,
      current_balance: 0,
      status: 'Active',
      last_transaction_date: new Date().toISOString().split('T')[0],
      created_at: new Date().toISOString()
    };

    setCustomers(prev => [newCust, ...prev]);

    if (supabase) {
      try {
        await supabase.from('udhar_customers').insert([newCust]);
        broadcastMutation('customers', 'add');
      } catch (err) {
        console.error('Failed to sync udhar customer to Supabase', err);
      }
    }

    return newCust;
  };

  const recordUdharPayment = async (
    customerId: string, 
    amount: number, 
    paymentMode: 'Cash' | 'Online_UPI', 
    notes?: string
  ) => {
    const todayFormatted = new Date().toISOString().split('T')[0];
    let updatedCustomer: UdharCustomer | undefined;

    setCustomers(prev => prev.map(c => {
      if (c.id === customerId) {
        const newPaid = c.total_paid + amount;
        const newBalance = Math.max(0, c.current_balance - amount);
        updatedCustomer = {
          ...c,
          total_paid: newPaid,
          current_balance: newBalance,
          status: newBalance <= 0 ? 'Cleared' : 'Active',
          last_transaction_date: todayFormatted
        };
        return updatedCustomer;
      }
      return c;
    }));

    const newTx: UdharTransaction = {
      id: generateUUID(),
      customer_id: customerId,
      type: 'Payment_Received',
      amount,
      payment_mode: paymentMode,
      notes: notes || 'Jama payment received',
      transaction_date: todayFormatted,
      created_at: new Date().toISOString()
    };

    setUdharTransactions(prev => [newTx, ...prev]);

    if (supabase) {
      try {
        if (updatedCustomer) {
          await supabase.from('udhar_customers').update({
            total_paid: updatedCustomer.total_paid,
            current_balance: updatedCustomer.current_balance,
            status: updatedCustomer.status,
            last_transaction_date: todayFormatted
          }).eq('id', customerId);
        }
        await supabase.from('udhar_transactions').insert([newTx]);
        broadcastMutation('udhar', 'payment');
      } catch (err) {
        console.error('Failed to sync udhar payment to Supabase', err);
      }
    }

    const admin = getActiveAdminInfo();
    const cust = customers.find(c => c.id === customerId);
    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'UDHAR_PAYMENT',
      title: `Credit Payment Received: ₹${amount}`,
      details: `Customer: ${cust?.name || customerId} | Mode: ${paymentMode} | Remaining Balance: ₹${Math.max(0, (cust?.current_balance || 0) - amount)}`,
      amount,
      reference_id: customerId,
      reference_table: 'udhar_customers'
    });
  };

  const addExpense = async (expenseData: Omit<Expense, 'id' | 'created_at'>) => {
    const newExp: Expense = {
      ...expenseData,
      id: generateUUID(),
      created_at: new Date().toISOString()
    };

    setExpenses(prev => [newExp, ...prev]);

    if (supabase) {
      try {
        await supabase.from('expenses').insert([{
          id: newExp.id,
          title: newExp.title,
          category: newExp.category,
          amount: newExp.amount,
          payment_mode: newExp.payment_mode || 'Cash',
          expense_date: newExp.expense_date,
          is_capital_investment: newExp.is_capital_investment || false,
          notes: newExp.notes || null
        }]);
        broadcastMutation('expenses', 'add');
      } catch (err) {
        console.error('Failed to sync expense to Supabase', err);
      }
    }

    const admin = getActiveAdminInfo();
    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'EXPENSE_ADDED',
      title: `Expense Recorded: ${expenseData.title}`,
      details: `Category: ${expenseData.category} | Mode: ${expenseData.payment_mode} | Amount: ₹${expenseData.amount}`,
      amount: expenseData.amount,
      reference_table: 'expenses'
    });
  };

  const deleteExpense = async (id: string) => {
    setExpenses(prev => prev.filter(e => e.id !== id));
    if (supabase) {
      try {
        await supabase.from('expenses').delete().eq('id', id);
        broadcastMutation('expenses', 'delete');
      } catch (err) {
        console.error('Failed to delete expense in Supabase', err);
      }
    }
  };

  // Delete Sale Completely (e.g. Full Return or Admin Cancellation)
  const deleteSale = async (saleId: string): Promise<void> => {
    const target = sales.find(s => s.id === saleId);
    if (!target) return;

    // 1. If sale was Udhar, reverse from udhar_customers balance if applicable
    if (target.payment_mode === 'Udhar' && target.udhar_amount > 0) {
      setCustomers(prev => prev.map(c => {
        if (c.name.trim().toLowerCase() === target.customer_name.trim().toLowerCase() || (target.customer_phone && c.phone === target.customer_phone)) {
          const newCredit = Math.max(0, Number((c.total_credit - target.udhar_amount).toFixed(2)));
          const newBalance = Math.max(0, Number((c.current_balance - target.udhar_amount).toFixed(2)));
          return {
            ...c,
            total_credit: newCredit,
            current_balance: newBalance
          };
        }
        return c;
      }));
    }

    // 2. Remove locally
    setSales(prev => prev.filter(s => s.id !== saleId));

    if (supabase) {
      try {
        await supabase.from('sale_items').delete().eq('sale_id', saleId);
        await supabase.from('sales').delete().eq('id', saleId);
        broadcastMutation('sales', 'delete');
      } catch (err) {
        console.error('Failed to delete sale from Supabase:', err);
      }
    }

    const admin = getActiveAdminInfo();
    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'SALE_DELETED',
      title: `Invoice Deleted: #${target.invoice_no}`,
      details: `Customer: ${target.customer_name} | Amount: ₹${target.net_amount}`,
      amount: target.net_amount,
      reference_id: target.invoice_no,
      reference_table: 'sales'
    });
  };

  // Edit / Update Sale (Customer Name, Phone, Gender, Age Group, Payment Mode, Discount, Items)
  const updateSale = async (
    saleId: string, 
    updates: {
      customer_name?: string;
      customer_phone?: string;
      customer_gender?: CustomerGender;
      customer_age_group?: CustomerAgeGroup;
      payment_mode?: PaymentMode;
      discount?: number;
      items?: SaleItem[];
    }
  ): Promise<void> => {
    const target = sales.find(s => s.id === saleId);
    if (!target) return;

    const newCustomerName = updates.customer_name !== undefined ? updates.customer_name.trim() : target.customer_name;
    const newCustomerPhone = updates.customer_phone !== undefined ? updates.customer_phone.trim() : target.customer_phone;
    const newCustomerGender = updates.customer_gender !== undefined ? updates.customer_gender : target.customer_gender;
    const newCustomerAgeGroup = updates.customer_age_group !== undefined ? updates.customer_age_group : target.customer_age_group;
    const newPaymentMode = updates.payment_mode !== undefined ? updates.payment_mode : target.payment_mode;
    const newDiscount = updates.discount !== undefined ? updates.discount : target.discount;
    const newItems = updates.items !== undefined ? updates.items : (target.items || []);

    const newTotalAmount = Number(newItems.reduce((sum, item) => sum + (item.total_price || (item.quantity * item.unit_price)), 0).toFixed(2));
    const newNetAmount = Math.max(0, Number((newTotalAmount - newDiscount).toFixed(2)));

    let newCashAmount = 0;
    let newOnlineAmount = 0;
    let newUdharAmount = 0;
    if (newPaymentMode === 'Cash') newCashAmount = newNetAmount;
    else if (newPaymentMode === 'Online_UPI') newOnlineAmount = newNetAmount;
    else if (newPaymentMode === 'Udhar') newUdharAmount = newNetAmount;
    else if (newPaymentMode === 'Split') {
      newCashAmount = target.cash_amount || Number((newNetAmount / 2).toFixed(2));
      newOnlineAmount = Math.max(0, Number((newNetAmount - newCashAmount).toFixed(2)));
    }

    const updatedSale: Sale = {
      ...target,
      customer_name: newCustomerName,
      customer_phone: newCustomerPhone,
      customer_gender: newCustomerGender,
      customer_age_group: newCustomerAgeGroup,
      payment_mode: newPaymentMode,
      total_amount: newTotalAmount,
      discount: newDiscount,
      net_amount: newNetAmount,
      cash_amount: newCashAmount,
      online_amount: newOnlineAmount,
      udhar_amount: newUdharAmount,
      items: newItems
    };

    setSales(prev => prev.map(s => s.id === saleId ? updatedSale : s));

    if (supabase) {
      try {
        await supabase.from('sales').update({
          customer_name: newCustomerName,
          customer_phone: newCustomerPhone || null,
          customer_gender: newCustomerGender || null,
          customer_age_group: newCustomerAgeGroup || null,
          payment_mode: newPaymentMode,
          total_amount: newTotalAmount,
          discount: newDiscount,
          net_amount: newNetAmount,
          cash_amount: newCashAmount,
          online_amount: newOnlineAmount,
          udhar_amount: newUdharAmount
        }).eq('id', saleId);
        if (updates.items) {
          await supabase.from('sale_items').delete().eq('sale_id', saleId);
          if (newItems.length > 0) {
            await insertSaleItemsWithDiscountFallback(newItems.map(si => ({
              id: si.id && si.id.length === 36 ? si.id : generateUUID(),
              sale_id: saleId,
              product_id: (si.product_id && si.product_id.length === 36 && !si.product_id.startsWith('item-') && !si.product_id.startsWith('prod-')) ? si.product_id : null,
              product_name: si.product_name,
              quantity: si.quantity,
              unit: si.unit,
              unit_price: si.unit_price,
              purchase_cost: si.purchase_cost || 0,
              discount: si.discount || 0,
              total_price: si.total_price
            })));
          }
        }

        // Targeted single-sale refresh AFTER sale_items settle (avoids reloading all 12 tables)
        await refreshSaleById(saleId);
        broadcastMutation('sales', 'update', saleId);
      } catch (err) {
        console.error('Failed to update sale in Supabase:', err);
      }
    }

    const admin = getActiveAdminInfo();
    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'SALE_UPDATED',
      title: `Invoice Updated: #${target.invoice_no}`,
      details: `Customer: ${newCustomerName} | Amount: ₹${newNetAmount} | Payment: ${newPaymentMode}`,
      amount: newNetAmount,
      reference_id: target.invoice_no,
      reference_table: 'sales'
    });
  };

  // Comprehensive Customer Return (Full Return with Sale Deletion OR Partial Return with Sale Cut & Item Updates)
  const processSaleReturn = async (payload: {
    sale_id?: string;
    invoice_no?: string;
    customer_name?: string;
    customer_phone?: string;
    refund_mode: RefundMode;
    reason: ReturnReason;
    condition: ReturnCondition;
    notes?: string;
    return_date?: string;
    items: Array<{
      product_id: string;
      product_name: string;
      quantity: number;
      unit: string;
      unit_price: number;
      refund_amount: number;
    }>;
  }): Promise<ProductReturn[]> => {
    const validItems = payload.items.filter(i => i.quantity > 0);
    if (validItems.length === 0) {
      throw new Error('Please specify return quantity for at least one item');
    }

    const todayFormatted = payload.return_date || new Date().toISOString().split('T')[0];
    const todayCompact = todayFormatted.replace(/-/g, '');
    const adminInfo = getActiveAdminInfo();

    // 1. Locate Target Sale (by sale_id or invoice_no)
    const targetSale = sales.find(s => 
      (payload.sale_id && s.id === payload.sale_id) || 
      (payload.invoice_no && s.invoice_no.trim().toLowerCase() === payload.invoice_no.trim().toLowerCase())
    );

    const invoiceNo = targetSale?.invoice_no || payload.invoice_no;
    const customerName = payload.customer_name || targetSale?.customer_name || 'Walk-in Customer';
    const customerPhone = payload.customer_phone || targetSale?.customer_phone || '';
    const totalRefundAmount = Number(validItems.reduce((acc, i) => acc + i.refund_amount, 0).toFixed(2));

    // 2. Assess if this is Full Return (all items returned) vs Partial Return (some items kept)
    let isFullReturn = false;
    let remainingItems: SaleItem[] = [];
    let updatedTotalAmount = 0;
    let updatedDiscount = 0;
    let updatedNetAmount = 0;
    let updatedCash = 0;
    let updatedOnline = 0;
    let updatedUdhar = 0;

    const returnQtyMap = new Map<string, number>();
    validItems.forEach(i => {
      returnQtyMap.set(i.product_id, (returnQtyMap.get(i.product_id) || 0) + i.quantity);
    });

    if (targetSale) {
      let allItemsReturned = true;

      targetSale.items.forEach(saleItem => {
        const retQty = returnQtyMap.get(saleItem.product_id) || 0;
        const remQty = Math.max(0, Number((saleItem.quantity - retQty).toFixed(2)));
        if (remQty > 0) {
          allItemsReturned = false;
          remainingItems.push({
            ...saleItem,
            quantity: remQty,
            total_price: Number((remQty * saleItem.unit_price).toFixed(2))
          });
        }
      });

      isFullReturn = allItemsReturned || remainingItems.length === 0;

      if (!isFullReturn) {
        updatedTotalAmount = Number(remainingItems.reduce((acc, i) => acc + i.total_price, 0).toFixed(2));
        const discountRatio = targetSale.total_amount > 0 ? (updatedTotalAmount / targetSale.total_amount) : 1;
        updatedDiscount = Number((targetSale.discount * discountRatio).toFixed(2));
        updatedNetAmount = Math.max(0, Number((updatedTotalAmount - updatedDiscount).toFixed(2)));

        // Proportionately adjust payment breakdown
        if (targetSale.payment_mode === 'Cash') {
          updatedCash = updatedNetAmount;
        } else if (targetSale.payment_mode === 'Online_UPI') {
          updatedOnline = updatedNetAmount;
        } else if (targetSale.payment_mode === 'Udhar') {
          updatedUdhar = updatedNetAmount;
        } else {
          // Split
          const refundDiff = Math.max(0, targetSale.net_amount - updatedNetAmount);
          if (targetSale.cash_amount >= refundDiff) {
            updatedCash = targetSale.cash_amount - refundDiff;
            updatedOnline = targetSale.online_amount;
          } else {
            updatedCash = 0;
            updatedOnline = Math.max(0, targetSale.online_amount - (refundDiff - targetSale.cash_amount));
          }
        }
      }
    }

    const returnTypeStr = targetSale ? (isFullReturn ? 'Full' : 'Partial') : 'Direct';

    // 3. Generate ProductReturn records for each returned item
    const createdReturns: ProductReturn[] = [];
    let todayReturnCount = returns.filter(r => r.return_date === todayFormatted).length;

    for (const item of validItems) {
      todayReturnCount += 1;
      const returnNo = `RET-${todayCompact}-${String(todayReturnCount).padStart(3, '0')}`;
      const newReturn: ProductReturn = {
        id: generateUUID(),
        return_no: returnNo,
        sale_id: isFullReturn ? undefined : targetSale?.id,
        invoice_no: invoiceNo,
        product_id: item.product_id,
        product_name: item.product_name,
        quantity: item.quantity,
        unit: item.unit,
        unit_price: item.unit_price,
        refund_amount: item.refund_amount,
        refund_mode: payload.refund_mode,
        reason: payload.reason,
        condition: payload.condition,
        return_type: returnTypeStr,
        customer_name: customerName,
        customer_phone: customerPhone,
        admin_name: adminInfo.name,
        admin_email: adminInfo.email,
        counter_name: adminInfo.counter,
        notes: payload.notes ? `[${returnTypeStr} Return] ${payload.notes}` : `[${returnTypeStr} Return]`,
        return_date: todayFormatted,
        created_at: new Date().toISOString()
      };
      createdReturns.push(newReturn);
    }

    setReturns(prev => [...createdReturns, ...prev]);

    // 4. Stock Handling: Restock (Resellable) or Record in Damages (Damaged_Waste)
    for (const retItem of validItems) {
      if (payload.condition === 'Resellable') {
        const targetProd = products.find(p => p.id === retItem.product_id || p.name.toLowerCase() === retItem.product_name.toLowerCase());
        const validProdId = targetProd ? targetProd.id : retItem.product_id;
        const finalStock = targetProd ? Number((targetProd.stock_quantity + retItem.quantity).toFixed(2)) : 0;

        setProducts(prev => prev.map(p => {
          if (p.id === validProdId) {
            return { ...p, stock_quantity: Number((p.stock_quantity + retItem.quantity).toFixed(2)) };
          }
          return p;
        }));

        let batchIdToUpdate: string | null = null;
        let batchNewQty = 0;
        setBatches(prev => {
          let updated = false;
          return prev.map(b => {
            if (!updated && (b.product_id === validProdId || b.product_name === retItem.product_name)) {
              updated = true;
              batchIdToUpdate = b.id;
              batchNewQty = Number((b.qty_remaining + retItem.quantity).toFixed(2));
              return { ...b, qty_remaining: batchNewQty };
            }
            return b;
          });
        });

        if (supabase) {
          (async () => {
            try {
              if (finalStock > 0 && validProdId && validProdId.length === 36) {
                await supabase.from('products').update({ stock_quantity: finalStock }).eq('id', validProdId);
                broadcastMutation('products', 'update');
              }
              if (batchIdToUpdate) {
                await supabase.from('batches').update({ qty_remaining: batchNewQty }).eq('id', batchIdToUpdate);
              }
            } catch (e) {
              console.warn('Restock sync notice:', e);
            }
          })();
        }
      } else {
        // Damaged Waste: record loss in damages table
        const autoDamage: DamageRecord = {
          id: generateUUID(),
          product_id: retItem.product_id,
          product_name: retItem.product_name,
          quantity: retItem.quantity,
          unit: retItem.unit,
          estimated_loss_amount: retItem.refund_amount,
          reason: 'Customer Return Defective',
          damage_date: todayFormatted,
          notes: `Customer Return #${createdReturns[0]?.return_no} (${invoiceNo || 'No Invoice'}): ${payload.reason}`,
          created_at: new Date().toISOString()
        };
        setDamages(prev => [autoDamage, ...prev]);

        if (supabase) {
          (async () => {
            try {
              await supabase.from('damage_records').insert([autoDamage]);
            } catch (e) {
              console.warn('Damage sync notice:', e);
            }
          })();
        }
      }
    }

    // 5. Udhar Customer Balance Adjustment (if Udhar sale or Udhar refund mode)
    const isUdharAdjustment = payload.refund_mode === 'Udhar_Credit' || (targetSale && targetSale.payment_mode === 'Udhar');
    if (isUdharAdjustment && (customerName || customerPhone)) {
      setCustomers(prev => prev.map(c => {
        const matches = (customerPhone && c.phone === customerPhone) || (customerName && c.name.toLowerCase() === customerName.toLowerCase());
        if (matches) {
          const updatedBal = Math.max(0, Number((c.current_balance - totalRefundAmount).toFixed(2)));
          return {
            ...c,
            current_balance: updatedBal,
            last_transaction_date: todayFormatted
          };
        }
        return c;
      }));

      const matchedCust = customers.find(c => 
        (customerPhone && c.phone === customerPhone) || 
        (customerName && c.name.toLowerCase() === customerName.toLowerCase())
      );

      if (matchedCust) {
        const udharTx: UdharTransaction = {
          id: generateUUID(),
          customer_id: matchedCust.id,
          type: 'Payment_Received',
          amount: totalRefundAmount,
          payment_mode: 'Cash',
          notes: `Return credit deduction (${createdReturns[0]?.return_no}): ${invoiceNo ? 'Invoice #' + invoiceNo : ''}`,
          transaction_date: todayFormatted,
          created_at: new Date().toISOString()
        };
        setUdharTransactions(prev => [udharTx, ...prev]);

        if (supabase) {
          (async () => {
            try {
              await supabase.from('udhar_transactions').insert([udharTx]);
              await supabase.from('udhar_customers').update({
                current_balance: Math.max(0, matchedCust.current_balance - totalRefundAmount),
                last_transaction_date: todayFormatted
              }).eq('id', matchedCust.id);
            } catch (e) {
              console.warn('Udhar return sync notice:', e);
            }
          })();
        }
      }
    }

    // 6. Handle Original Sale: Full Return (Delete Sale) vs Partial Return (Cut/Update Sale)
    if (targetSale) {
      if (isFullReturn) {
        // FULL RETURN: Delete sale completely from sales state and database!
        setSales(prev => prev.filter(s => s.id !== targetSale.id));

        if (supabase) {
          (async () => {
            try {
              await supabase.from('sale_items').delete().eq('sale_id', targetSale.id);
              await supabase.from('sales').delete().eq('id', targetSale.id);
              broadcastMutation('sales', 'delete');
            } catch (e) {
              console.error('Failed to delete full returned sale in Supabase:', e);
            }
          })();
        }

        logAdminActivity({
          admin_name: adminInfo.name,
          admin_email: adminInfo.email,
          admin_role: adminInfo.role,
          admin_slot: adminInfo.slot,
          counter_name: adminInfo.counter,
          action_type: 'CUSTOMER_FULL_RETURN',
          title: `Full Invoice Return: #${targetSale.invoice_no}`,
          details: `Customer: ${customerName} | All items returned | Original invoice deleted | Total Refund: ₹${totalRefundAmount} (${payload.refund_mode})`,
          amount: totalRefundAmount,
          reference_id: targetSale.invoice_no,
          reference_table: 'product_returns'
        });
      } else {
        // PARTIAL RETURN: Update sale with remaining items and reduced totals!
        const updatedSale: Sale = {
          ...targetSale,
          items: remainingItems,
          total_amount: updatedTotalAmount,
          discount: updatedDiscount,
          net_amount: updatedNetAmount,
          cash_amount: updatedCash,
          online_amount: updatedOnline,
          udhar_amount: updatedUdhar,
        };

        setSales(prev => prev.map(s => s.id === targetSale.id ? updatedSale : s));

        if (supabase) {
          try {
            await supabase.from('sales').update({
              total_amount: updatedTotalAmount,
              discount: updatedDiscount,
              net_amount: updatedNetAmount,
              cash_amount: updatedCash,
              online_amount: updatedOnline,
              udhar_amount: updatedUdhar,
            }).eq('id', targetSale.id);

            // Delete items that were completely returned
            const remainingProductIds = remainingItems.map(i => i.product_id);
            const itemsToDelete = targetSale.items.filter(i => !remainingProductIds.includes(i.product_id));
            for (const delItem of itemsToDelete) {
              await supabase.from('sale_items')
                .delete()
                .eq('sale_id', targetSale.id)
                .eq('product_id', delItem.product_id);
            }

            // Update quantity and total of remaining items
            for (const remItem of remainingItems) {
              const { error: updErr } = await supabase.from('sale_items')
                .update({
                  quantity: remItem.quantity,
                  total_price: remItem.total_price,
                })
                .eq('sale_id', targetSale.id)
                .eq('product_id', remItem.product_id);

              if (updErr && remItem.id) {
                await supabase.from('sale_items')
                  .update({
                    quantity: remItem.quantity,
                    total_price: remItem.total_price,
                  })
                  .eq('id', remItem.id);
              }
            }

            // Targeted single-sale refresh instead of full 12-table reload
            await refreshSaleById(targetSale.id);
            broadcastMutation('sales', 'update', targetSale.id);
          } catch (e) {
            console.error('Failed to update partially returned sale in Supabase:', e);
          }
        }

        logAdminActivity({
          admin_name: adminInfo.name,
          admin_email: adminInfo.email,
          admin_role: adminInfo.role,
          admin_slot: adminInfo.slot,
          counter_name: adminInfo.counter,
          action_type: 'CUSTOMER_PARTIAL_RETURN',
          title: `Partial Invoice Return: #${targetSale.invoice_no}`,
          details: `Customer: ${customerName} | Refund: ₹${totalRefundAmount} | Revised Invoice Amount: ₹${updatedNetAmount} (${remainingItems.length} items remaining)`,
          amount: totalRefundAmount,
          reference_id: targetSale.invoice_no,
          reference_table: 'sales'
        });
      }
    } else {
      // Standalone return without invoice
      logAdminActivity({
        admin_name: adminInfo.name,
        admin_email: adminInfo.email,
        admin_role: adminInfo.role,
        admin_slot: adminInfo.slot,
        counter_name: adminInfo.counter,
        action_type: 'CUSTOMER_RETURN',
        title: `Direct Customer Return (${createdReturns.length} items)`,
        details: `Total Refund: ₹${totalRefundAmount} (${payload.refund_mode}) | Reason: ${payload.reason}`,
        amount: totalRefundAmount,
        reference_id: createdReturns[0]?.return_no,
        reference_table: 'product_returns'
      });
    }

    // 7. Sync product_returns to Supabase
    if (supabase) {
      try {
        const insertRows = createdReturns.map(r => ({
          id: r.id,
          return_no: r.return_no,
          sale_id: (isFullReturn || !r.sale_id || r.sale_id.length !== 36) ? null : r.sale_id,
          invoice_no: r.invoice_no || null,
          product_id: (r.product_id && r.product_id.length === 36 && !r.product_id.startsWith('item-') && !r.product_id.startsWith('prod-')) ? r.product_id : null,
          product_name: r.product_name,
          quantity: r.quantity,
          unit: r.unit,
          unit_price: r.unit_price,
          refund_amount: r.refund_amount,
          refund_mode: r.refund_mode,
          reason: r.reason,
          condition: r.condition,
          return_type: returnTypeStr,
          customer_name: r.customer_name || null,
          customer_phone: r.customer_phone || null,
          notes: r.notes || null,
          return_date: r.return_date,
          admin_name: adminInfo.name,
          admin_email: adminInfo.email,
          counter_name: adminInfo.counter
        }));
        await supabase.from('product_returns').insert(insertRows);
        broadcastMutation('returns', 'create');
      } catch (err) {
        console.error('Failed to sync returns to Supabase:', err);
      }
    }

    return createdReturns;
  };

  // Legacy wrapper for single-item return
  const createReturn = async (returnData: Omit<ProductReturn, 'id' | 'return_no' | 'created_at'>): Promise<ProductReturn> => {
    const res = await processSaleReturn({
      sale_id: returnData.sale_id,
      invoice_no: returnData.invoice_no,
      customer_name: returnData.customer_name,
      customer_phone: returnData.customer_phone,
      refund_mode: returnData.refund_mode,
      reason: returnData.reason,
      condition: returnData.condition,
      notes: returnData.notes,
      return_date: returnData.return_date,
      items: [{
        product_id: returnData.product_id,
        product_name: returnData.product_name,
        quantity: returnData.quantity,
        unit: returnData.unit,
        unit_price: returnData.unit_price,
        refund_amount: returnData.refund_amount
      }]
    });
    return res[0];
  };

  const deleteReturn = async (id: string) => {
    setReturns(prev => prev.filter(r => r.id !== id));
    if (supabase) {
      try {
        await supabase.from('product_returns').delete().eq('id', id);
        broadcastMutation('returns', 'delete');
      } catch (err) {
        console.error('Failed to delete return from Supabase', err);
      }
    }
  };

  // Supplier Returns (damaged/expired stock returned to supplier)
  const createSupplierReturn = async (returnData: Omit<SupplierReturn, 'id' | 'return_no' | 'created_at'>): Promise<SupplierReturn> => {
    const returnNo = `VRET-${new Date().getFullYear()}-${String(supplierReturns.length + 1).padStart(4, '0')}`;
    const returnId = generateUUID();
    const newReturn: SupplierReturn = {
      ...returnData,
      id: returnId,
      return_no: returnNo,
      created_at: new Date().toISOString()
    };

    setSupplierReturns(prev => [newReturn, ...prev]);

    // 1. Defective / expired goods returned to supplier: deduct from product stock
    let updatedProductStock = 0;
    setProducts(prev => prev.map(p => {
      if (p.id === returnData.product_id) {
        if (returnData.refund_status === 'Replacement_Received') {
          return p;
        }
        updatedProductStock = Math.max(0, Number((p.stock_quantity - returnData.quantity).toFixed(2)));
        return {
          ...p,
          stock_quantity: updatedProductStock
        };
      }
      return p;
    }));

    // 2. Batch stock deduction
    let replBatch: ProductBatch | null = null;
    if (returnData.refund_status === 'Replacement_Received') {
      const todayFormatted = new Date().toISOString().split('T')[0];
      const targetProd = products.find(p => p.id === returnData.product_id);
      const shelfDays = targetProd ? getShelfLifeDays(targetProd.category, targetProd.name) : 3;
      replBatch = {
        id: generateUUID(),
        product_id: returnData.product_id,
        product_name: returnData.product_name,
        batch_no: `REPL-${Date.now().toString().slice(-4)}`,
        mfg_date: todayFormatted,
        expiry_date: getSuggestedExpiryDate(todayFormatted, shelfDays),
        qty_received: returnData.quantity,
        qty_remaining: returnData.quantity,
        purchase_price: returnData.purchase_price,
        supplier_name: returnData.supplier_name,
        notes: `Replacement received for supplier return ${returnNo}`,
        created_at: new Date().toISOString()
      };
    }

    const batchUpdatesToSync: Array<{ id: string; qty_remaining: number }> = [];

    setBatches(prev => {
      if (replBatch) {
        return [replBatch, ...prev];
      }

      let remainingToDeduct = returnData.quantity;
      return prev.map(b => {
        if (remainingToDeduct <= 0) return b;
        const isTarget = returnData.batch_no 
          ? (b.batch_no === returnData.batch_no || b.id === returnData.batch_no) 
          : (b.product_id === returnData.product_id && b.qty_remaining > 0);
        
        if (isTarget) {
          const deductAmt = Math.min(b.qty_remaining, remainingToDeduct);
          remainingToDeduct -= deductAmt;
          const newQty = Number((b.qty_remaining - deductAmt).toFixed(2));
          batchUpdatesToSync.push({ id: b.id, qty_remaining: newQty });
          return {
            ...b,
            qty_remaining: newQty
          };
        }
        return b;
      });
    });

    // 3. Centralized Supabase sync
    if (supabase) {
      try {
        await supabase.from('supplier_returns').insert([{
          id: newReturn.id,
          return_no: newReturn.return_no,
          supplier_name: newReturn.supplier_name,
          product_id: newReturn.product_id,
          product_name: newReturn.product_name,
          batch_no: newReturn.batch_no || null,
          purchase_id: newReturn.purchase_id || null,
          quantity: newReturn.quantity,
          unit: newReturn.unit,
          purchase_price: newReturn.purchase_price,
          total_refund_amount: newReturn.total_refund_amount,
          reason: newReturn.reason,
          refund_status: newReturn.refund_status,
          refund_mode: newReturn.refund_mode || null,
          return_date: newReturn.return_date,
          notes: newReturn.notes || null
        }]);

        if (returnData.refund_status !== 'Replacement_Received' && updatedProductStock > 0) {
          await supabase.from('products').update({
            stock_quantity: updatedProductStock,
            updated_at: new Date().toISOString()
          }).eq('id', returnData.product_id);
        }

        if (replBatch) {
          const batchToInsert: ProductBatch = replBatch;
          await supabase.from('batches').insert([{
            id: batchToInsert.id,
            product_id: batchToInsert.product_id,
            batch_no: batchToInsert.batch_no,
            mfg_date: batchToInsert.mfg_date,
            expiry_date: batchToInsert.expiry_date,
            qty_received: batchToInsert.qty_received,
            qty_remaining: batchToInsert.qty_remaining,
            purchase_price: batchToInsert.purchase_price,
            selling_price: 0,
            supplier_name: batchToInsert.supplier_name,
            notes: batchToInsert.notes,
            status: 'ACTIVE'
          }]);
        }

        for (const bu of batchUpdatesToSync) {
          await supabase.from('batches').update({
            qty_remaining: bu.qty_remaining,
            updated_at: new Date().toISOString()
          }).eq('id', bu.id);
        }

        broadcastMutation('supplier_returns', 'create');
      } catch (err) {
        console.error('Failed to sync supplier return to Supabase', err);
      }
    }

    const admin = getActiveAdminInfo();
    logAdminActivity({
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      admin_slot: admin.slot,
      counter_name: admin.counter,
      action_type: 'SUPPLIER_RETURN',
      title: `Supplier Purchase Return: ${newReturn.product_name}`,
      details: `Supplier: ${newReturn.supplier_name} | Qty: ${newReturn.quantity} ${newReturn.unit} | Refund: ₹${newReturn.total_refund_amount} | Reason: ${newReturn.reason}`,
      amount: newReturn.total_refund_amount,
      reference_id: returnNo,
      reference_table: 'supplier_returns'
    });

    return newReturn;
  };

  const updateSupplierRefundStatus = async (
    id: string, 
    newStatus: SupplierRefundStatus, 
    refundMode?: 'Cash' | 'Online_UPI' | 'Credit_Deduction' | 'Replacement', 
    notes?: string
  ) => {
    const target = supplierReturns.find(r => r.id === id);
    if (!target) return;

    const todayFormatted = new Date().toISOString().split('T')[0];

    // If changing to replacement received and wasn't before, restore product stock
    if (newStatus === 'Replacement_Received' && target.refund_status !== 'Replacement_Received') {
      setProducts(curr => curr.map(p => {
        if (p.id === target.product_id) {
          return {
            ...p,
            stock_quantity: Number((p.stock_quantity + target.quantity).toFixed(2))
          };
        }
        return p;
      }));
    }

    setSupplierReturns(prev => prev.map(r => {
      if (r.id === id) {
        return {
          ...r,
          refund_status: newStatus,
          refund_mode: refundMode || r.refund_mode,
          refund_date: todayFormatted,
          notes: notes ? (r.notes ? `${r.notes} | ${notes}` : notes) : r.notes
        };
      }
      return r;
    }));

    if (supabase && isSupabaseConnected) {
      try {
        await supabase.from('supplier_returns').update({
          refund_status: newStatus,
          refund_mode: refundMode,
          refund_date: todayFormatted,
          notes
        }).eq('id', id);
      } catch (err) {
        console.error('Failed to update supplier return in Supabase', err);
      }
    }
  };

  const deleteSupplierReturn = async (id: string) => {
    const target = supplierReturns.find(r => r.id === id);
    if (target && target.refund_status !== 'Replacement_Received') {
      // Restore product stock
      setProducts(prev => prev.map(p => {
        if (p.id === target.product_id) {
          return {
            ...p,
            stock_quantity: Number((p.stock_quantity + target.quantity).toFixed(2))
          };
        }
        return p;
      }));
    }
    setSupplierReturns(prev => prev.filter(r => r.id !== id));
    if (supabase && isSupabaseConnected) {
      try {
        await supabase.from('supplier_returns').delete().eq('id', id);
      } catch (err) {
        console.error('Failed to delete supplier return from Supabase', err);
      }
    }
  };

  return (
    <StoreContext.Provider value={{
      activeView,
      setActiveView,
      globalScannerRequest,
      triggerGlobalScanner,
      consumeGlobalScannerRequest,
      isBillingScannerRequested,
      triggerGlobalBillingScanner,
      consumeBillingScannerRequest,
      isBarcodeScannerOpen,
      setIsBarcodeScannerOpen,
      timeFilter,
      setTimeFilter,
      isSupabaseConnected,
      isSyncing,
      syncWithSupabase,
      refreshData,
      resetToSampleData,
      products,
      totalCatalogCount,
      totalBarcodesCount,
      inStockCount,
      lowStockCount,
      outOfStockCount,
      refreshInventoryCounts,
      batches,
      sales,
      purchases,
      damages,
      customers,
      udharTransactions,
      expenses,
      returns,
      supplierReturns,
      adminActivities,
      historyPagination,
      loadOlderHistory,
      logAdminActivity,
      clearAdminActivities,
      currentReceipt,
      setCurrentReceipt,
      addProduct,
      adoptCatalogueProduct,
      publishProductToCatalogue,
      recordCatalogueContribution,
      reportCatalogueProduct,
      retryPendingCataloguePublishes,
      updateProduct,
      deleteProduct,
      adjustStock,
      addStockEntries,
      addBatch,
      updateBatch,
      deleteBatch,
      createSale,
      createPurchase,
      addPurchase: createPurchase,
      recordDamage,
      addUdharCustomer,
      recordUdharPayment,
      addExpense,
      deleteExpense,
      createReturn,
      processSaleReturn,
      deleteReturn,
      deleteSale,
      updateSale,
      createSupplierReturn,
      updateSupplierRefundStatus,
      deleteSupplierReturn,
      filteredSales,
      filteredPurchases,
      filteredExpenses,
      filteredDamages,
      filteredReturns,
      filteredSupplierReturns,
      metrics
    }}>
      {children}
    </StoreContext.Provider>
  );
};

export const useStore = () => {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error('useStore must be used within a StoreProvider');
  }
  return context;
};
