import React, { useState, useMemo, useCallback, useDeferredValue, useEffect, useRef } from 'react';
import { useStore } from '../../context/StoreContext';
import { useLanguage } from '../../context/LanguageContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useDebounce } from '../../hooks/useDebounce';
import { Product, ProductBatch, PaymentMode, SaleItem, CustomerGender, CustomerAgeGroup } from '../../types';
import { computeExpiryStatus } from '../../lib/shelfLifeUtils';
import { sanitizePostgrestSearch } from '../../lib/sanitize';
import { subscribeToCategoryChanges } from '../../services/categoryService';
import { useUserCategories } from '../../utils/userCategories';
import { useActiveStoreProfile, hasCustomStoreLogo } from '../../services/storeProfileService';
import { getEffectiveUserAccess } from '../../lib/permissions';
import {
  buildPosCartScopeKey,
  clearScopedPosDraftCart,
  computePosCartSummary,
  readScopedPosDraftCart,
  resolveProductPosStockAndPrice,
  writeScopedPosDraftCart
} from '../../utils/posScannerUtils';
import { 
  Search, 
  ShoppingCart, 
  Trash2, 
  Plus, 
  Minus, 
  Banknote, 
  Smartphone, 
  BookOpen, 
  Printer, 
  CheckCircle2, 
  X,
  CreditCard,
  Calculator,
  Clock,
  AlertTriangle,
  Barcode,
  FileText,
  Download,
  QrCode,
  Copy,
  Package,
  ArrowRight,
  ArrowLeft,
  RotateCcw,
  Eye,
  Sparkles,
  Tag,
  SlidersHorizontal
} from 'lucide-react';
import { QLoader } from '../brand/QLoader';
import { FilterChip, ChipRow, SearchBar, StatusBadge, BrandFilterSheet } from '../Common/UI';
import { supabase } from '../../lib/supabase';
import { exportReportToPDF, printReport, downloadReportPDF, viewReportPDF } from '../../lib/exportUtils';
import { ContinuousPosScannerModal } from './ContinuousPosScannerModal';
import { SlideToBillingControl } from './SlideToBillingControl';
import { QuickProductRegisterModal } from '../Scanner/QuickProductRegisterModal';
import { ProductImage } from '../Common/ProductImage';
import { HoldableImageBox } from '../Common/HoldableImageBox';
import { ProductImagePreviewModal } from '../Common/ProductImagePreviewModal';
import {
  getBarcodeCandidates,
  normalizeBarcodeInput,
  productBelongsToBarcode,
  searchProductByBarcodeOnline
} from '../../lib/barcodeService';
import { requestMotionPermission, isMobileDevice } from '../../hooks/useShakeDetector';
import { useHardwareBarcodeScanner } from '../../hooks/useHardwareBarcodeScanner';
import { isDirectBarcodeEntry } from '../../utils/hardwareBarcodeUtils';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import confetti from 'canvas-confetti';
import { playSuccessChime, playBeepSound, playWarningBeep, unlockAudioFeedback } from '../../utils/audioUtils';
import { useAuth } from '../../context/AuthContext';
import { formatSaleDateTime, formatSaleDate, formatSaleTime } from '../../lib/dateUtils';

interface ProductCardProps {
  prod: Product;
  batches: ProductBatch[];
  displayName: string;
  language: string;
  t: (key: string) => string;
  cartQty: number;
  onAddToCart: (prod: Product, qty?: number) => void;
  onUpdateCartQty: (qty: number) => void;
  onQuickCalc: (prod: Product) => void;
  onPreviewImage: (prod: Product) => void;
  isOwner?: boolean;
}

const ProductCard = React.memo<ProductCardProps>(({
  prod,
  batches,
  displayName,
  language,
  t,
  cartQty,
  onAddToCart,
  onUpdateCartQty,
  onQuickCalc,
  onPreviewImage,
  isOwner = false
}) => {
  const prodBatches = useMemo(() => batches.filter(b => b.product_id === prod.id && b.qty_remaining > 0), [batches, prod.id]);
  const validBatches = useMemo(() => prodBatches.filter(b => computeExpiryStatus(b.expiry_date).status !== 'EXPIRED'), [prodBatches]);
  const availableStock = prodBatches.length > 0 
    ? validBatches.reduce((sum, b) => sum + b.qty_remaining, 0)
    : prod.stock_quantity;

  const earliestBatch = useMemo(() => {
    if (validBatches.length === 0) return null;
    return [...validBatches].sort((a, b) => new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime())[0];
  }, [validBatches]);

  const effectiveSellingPrice = (earliestBatch && earliestBatch.selling_price && earliestBatch.selling_price > 0)
    ? earliestBatch.selling_price
    : (prod.selling_price || 0);

  const hasMissingPrice = effectiveSellingPrice <= 0;
  const isOutOfStock = availableStock <= 0;
  const isLowStock = availableStock <= prod.min_stock_alert && !isOutOfStock;
  const hasExpiredOnly = prodBatches.length > 0 && validBatches.length === 0;
  const hasExpiringToday = prodBatches.some(b => computeExpiryStatus(b.expiry_date).status === 'EXPIRING_TODAY');
  const hasExpiringTomorrow = prodBatches.some(b => computeExpiryStatus(b.expiry_date).status === 'EXPIRING_TOMORROW');

  // Check if item is weight/gram/loose where custom amount makes sense
  const isWeightOrLoose = useMemo(() => {
    const u = (prod.unit || '').trim().toLowerCase();
    return u.includes('gm') || u.includes('gram') || u.includes('kg') || u.includes('liter') || u.includes('litre') || u.includes('ltr') || u.includes('loose');
  }, [prod.unit]);

  const handleCardClick = () => {
    if (hasMissingPrice) {
      if (isOwner) onPreviewImage(prod);
      return;
    }
    if (!isOutOfStock && !hasExpiredOnly && cartQty === 0) {
      onAddToCart(prod, 1);
    }
  };

  return (
    <div
      role="article"
      onClick={handleCardClick}
      className={`relative bg-white dark:bg-[#131F1B] rounded-2xl p-2.5 sm:p-3 border transition-all duration-150 flex flex-col justify-between group select-none shadow-2xs ${
        isOutOfStock || hasExpiredOnly
          ? 'border-slate-200 dark:border-[#24352F] opacity-75 bg-slate-50/50 dark:bg-[#16221E]' 
          : 'border-slate-200/90 dark:border-[#24352F] hover:border-emerald-500/80 dark:hover:border-emerald-500/60 hover:shadow-md cursor-pointer'
      }`}
    >
      <div>
        {/* Top-left tiny unit chip & Stock count */}
        <div className="flex items-center justify-between gap-1 mb-1.5">
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-[#1A2A25] text-slate-600 dark:text-[#8FA69C] uppercase truncate max-w-[80px]">
            {prod.unit}
          </span>

          <span
            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md flex items-center gap-1 ${
              isOutOfStock || hasExpiredOnly
                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400 border border-rose-200 dark:border-rose-900/40'
                : isLowStock
                ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-900/40'
                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
            }`}
          >
            {(isLowStock || isOutOfStock) && <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />}
            <span>
              {hasExpiredOnly
                ? 'Expired'
                : isOutOfStock
                ? '0 left'
                : `${availableStock} left`}
            </span>
          </span>
        </div>

        {/* 1:1 Square Image Showcase (object-contain, p-2.5, NO internal "URL" badge) */}
        <HoldableImageBox
          onHold={() => onPreviewImage(prod)}
          title="Hold photo to view details"
          className="relative w-full aspect-square flex justify-center items-center mb-2 bg-slate-50 dark:bg-[#16231E] rounded-xl border border-slate-200/80 dark:border-[#24352F] overflow-hidden p-2.5 cursor-pointer shadow-2xs"
        >
          <ProductImage 
            src={prod.image_url} 
            alt={prod.name} 
            category={prod.category} 
            fill
            className={`object-contain transition-transform duration-200 ${
              isOutOfStock || hasExpiredOnly ? 'grayscale opacity-60' : 'group-hover:scale-[1.03]'
            }`}
          />
          {isOutOfStock && (
            <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-1">
              <span className="text-[10px] font-bold text-white bg-rose-600 px-2 py-0.5 rounded-full shadow-xs">
                Out of stock
              </span>
            </div>
          )}
        </HoldableImageBox>

        {/* Product Title (2-line clamp) */}
        <div className="mb-1">
          <h4 className="font-bold text-slate-900 dark:text-[#E7F0EC] text-[13px] sm:text-sm leading-snug group-hover:text-emerald-700 dark:group-hover:text-emerald-400 line-clamp-2 min-h-[2.25rem]">
            {displayName}
          </h4>
          {prod.name !== displayName && (
            <p className="text-xs text-slate-500 dark:text-[#8FA69C] font-medium truncate mt-0.5">
              {prod.name}
            </p>
          )}
        </div>

        {/* Near Expiry Warning Pill for Cashier */}
        {hasExpiringToday && !hasExpiredOnly && (
          <div className="mt-1 flex items-center gap-1 text-[10px] font-extrabold text-orange-700 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/40 px-2 py-0.5 rounded-md border border-orange-200 dark:border-orange-900/50">
            <span className="w-1.5 h-1.5 rounded-full bg-orange-500 shrink-0" />
            <Clock className="w-3 h-3 text-orange-600 dark:text-orange-400 shrink-0" />
            <span className="truncate">Exp. Today</span>
          </div>
        )}
        {hasExpiringTomorrow && !hasExpiringToday && !hasExpiredOnly && (
          <div className="mt-1 flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-900/50">
            <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="truncate">Exp. Tomorrow</span>
          </div>
        )}
      </div>

      {/* Bottom Row: Price left, Add button / Stepper right */}
      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-[#24352F] flex items-center justify-between gap-1">
        <div className="min-w-0">
          <span className="text-[10px] text-slate-400 dark:text-[#8FA69C] block leading-none font-semibold">
            Rate
          </span>
          <span className="text-base font-black text-slate-900 dark:text-white leading-tight">
            ₹{effectiveSellingPrice}
          </span>
          {Boolean(earliestBatch && earliestBatch.selling_price && earliestBatch.selling_price > 0 && earliestBatch.selling_price !== prod.selling_price) && (
            <span className="text-[9px] text-amber-600 dark:text-amber-400 font-bold block leading-none">
              (Batch Rate)
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          {/* Missing Price: Show amber "Set price" chip */}
          {hasMissingPrice ? (
            <button
              type="button"
              disabled={!isOwner}
              onClick={() => onPreviewImage(prod)}
              title={isOwner ? 'Set price for this product' : 'Price not set'}
              className="h-10 px-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-xs font-bold transition active:scale-95 cursor-pointer disabled:opacity-60"
            >
              Set price
            </button>
          ) : isOutOfStock || hasExpiredOnly ? (
            <button
              type="button"
              disabled
              className="h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#1E2E28] text-slate-400 text-xs font-bold cursor-not-allowed"
            >
              Out
            </button>
          ) : cartQty > 0 ? (
            /* Active Cart Stepper (- qty +) */
            <div className="flex items-center bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 rounded-xl p-0.5">
              <button
                type="button"
                onClick={() => onUpdateCartQty(Math.max(0, cartQty - 1))}
                aria-label="Decrease quantity"
                className="w-7 h-9 flex items-center justify-center text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg active:scale-95 transition cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="w-6 text-center text-xs font-black text-emerald-900 dark:text-emerald-200">
                {cartQty}
              </span>
              <button
                type="button"
                disabled={cartQty >= availableStock}
                onClick={() => onUpdateCartQty(cartQty + 1)}
                aria-label="Increase quantity"
                className="w-7 h-9 flex items-center justify-center text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg active:scale-95 transition cursor-pointer disabled:opacity-30"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            /* Initial Add / Calc Button */
            <>
              {isWeightOrLoose && (
                <button
                  type="button"
                  onClick={() => onQuickCalc(prod)}
                  title="Enter weight/amount"
                  aria-label="Enter weight/amount"
                  className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900/40 flex items-center justify-center transition active:scale-95 cursor-pointer"
                >
                  <Calculator className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => onAddToCart(prod, 1)}
                title="Add to Bill"
                aria-label={`Add ${displayName} to bill`}
                className="h-10 min-w-[40px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:scale-95 text-white font-black text-xs transition flex items-center justify-center gap-1 shadow-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
});

export const BillingCounter: React.FC = () => {
  const { 
    products, 
    batches, 
    customers,
    sales,
    createSale, 
    setActiveView,
    globalScannerRequest,
    isBillingScannerRequested,
    consumeBillingScannerRequest,
    setIsBarcodeScannerOpen,
    inStockCount
  } = useStore();
  const { t, language, tr } = useLanguage();
  const { role, adminSlot, user, workerProfile, ownerAvatarUrl } = useAuth();
  const { activeWorkspace, activeBranch } = useWorkspace();
  const activeStore = useActiveStoreProfile();
  const userAccess = getEffectiveUserAccess(role, workerProfile);
  const canQuickRegisterProduct = userAccess.hasOwnerUiAccess || userAccess.permissions.inventory_edit;
  const [previewImageProduct, setPreviewImageProduct] = useState<Product | null>(null);
  const [categoryPhotos, setCategoryPhotos] = useState<Record<string, string>>({});

  useEffect(() => {
    return subscribeToCategoryChanges((cats) => {
      const map: Record<string, string> = {};
      cats.forEach((c) => {
        if (c.image_url) map[c.name] = c.image_url;
      });
      setCategoryPhotos(map);
    });
  }, []);

  const activeOperator = useMemo(() => {
    const email = (user?.email || '').toLowerCase().trim();
    const isWorker = role === 'Admin' || adminSlot === 1 || (workerProfile !== null && !workerProfile.isStoreOwner);
    const displayName =
      typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
        ? user.user_metadata.full_name.trim()
        : isWorker
        ? 'Counter Staff'
        : 'Shop Owner';

    if (isWorker) {
      return {
        role: 'Admin' as const,
        slot: 1 as const,
        email: email || 'staff@quickerstore.app',
        name: displayName,
        counter: workerProfile?.counterName || 'Counter 1 - Main Billing'
      };
    }

    return {
      role: 'Owner' as const,
      slot: null,
      email: email || 'owner@quickerstore.app',
      name: displayName,
      counter: 'Owner Master Counter'
    };
  }, [role, adminSlot, user?.email, user?.user_metadata?.full_name, workerProfile]);

  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebounce(searchQuery, 120);
  const deferredSearchQuery = useDeferredValue(debouncedSearchQuery);
  const [selectedBrand, setSelectedBrand] = useState<string>('All');
  const [showBrandSheet, setShowBrandSheet] = useState<boolean>(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('IN_STOCK');
  
  // Mobile responsive tab (Products vs Cart/Checkout)
  const [mobileTab, setMobileTab] = useState<'products' | 'cart'>('products');
  const billReviewRef = useRef<HTMLDivElement | null>(null);
  const [isBillHighlighted, setIsBillHighlighted] = useState(false);

  const handleSlideToBillingSection = useCallback(() => {
    setMobileTab('cart');
    setIsBillHighlighted(true);
    window.requestAnimationFrame(() => {
      if (billReviewRef.current) {
        billReviewRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  }, []);

  useEffect(() => {
    if (!isBillHighlighted) return;
    const timer = window.setTimeout(() => setIsBillHighlighted(false), 1800);
    return () => window.clearTimeout(timer);
  }, [isBillHighlighted]);

  // Scoped draft cart state (strictly isolated per user + business/store + branch + counter)
  const cartScopeKey = useMemo(
    () =>
      buildPosCartScopeKey({
        userId: user?.id,
        storeId: activeWorkspace?.store_id || workerProfile?.storeId || activeStore?.id,
        branchId: activeBranch?.id || activeWorkspace?.default_branch_id,
        counterName: activeOperator.counter,
      }),
    [
      user?.id,
      activeWorkspace?.store_id,
      workerProfile?.storeId,
      activeStore?.id,
      activeBranch?.id,
      activeWorkspace?.default_branch_id,
      activeOperator.counter,
    ]
  );
  const activeCartScopeRef = useRef<string>('');
  const [cart, setCart] = useState<SaleItem[]>(() => readScopedPosDraftCart(cartScopeKey)?.items || []);
  const cartQtyMap = useMemo(() => new Map(cart.map(c => [c.product_id, c.quantity])), [cart]);
  const [lastAddedHistory, setLastAddedHistory] = useState<Array<{ productId: string; qty: number }>>(
    () => readScopedPosDraftCart(cartScopeKey)?.lastAddedHistory || []
  );
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);
  const [customerGender, setCustomerGender] = useState<CustomerGender>('Male');
  const [customerAgeGroup, setCustomerAgeGroup] = useState<CustomerAgeGroup>('Adults (26-45)');
  const [customerAge, setCustomerAge] = useState<string>('');
  const [discount, setDiscount] = useState<number>(() => readScopedPosDraftCart(cartScopeKey)?.discount || 0);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Cash');
  const [tenderedCash, setTenderedCash] = useState<number>(0);
  const [splitCashAmount, setSplitCashAmount] = useState<number>(0);
  const [splitOnlineAmount, setSplitOnlineAmount] = useState<number>(0);
  const [showCustomerDetails, setShowCustomerDetails] = useState<boolean>(false);
  const [isMobileKeyboardOpen, setIsMobileKeyboardOpen] = useState<boolean>(false);
  const [isCheckingOut, setIsCheckingOut] = useState<boolean>(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  // Detect mobile soft keyboard / focused input on < 1024px so sticky checkout bar unsticks safely
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let blurTimer: ReturnType<typeof setTimeout> | null = null;
    const isEditableInput = (el: EventTarget | null) => {
      if (!el || !(el instanceof HTMLElement)) return false;
      const tag = el.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
    };
    const updateKeyboardState = () => {
      const isMobileViewport = window.innerWidth < 1024;
      if (!isMobileViewport) {
        setIsMobileKeyboardOpen(false);
        return;
      }
      const vv = window.visualViewport;
      const viewportShrunk = Boolean(vv && window.innerHeight - vv.height > 140);
      const inputFocused = isEditableInput(document.activeElement);
      setIsMobileKeyboardOpen(viewportShrunk || inputFocused);
    };
    const handleFocusIn = (e: FocusEvent) => {
      if (blurTimer) clearTimeout(blurTimer);
      if (window.innerWidth < 1024 && isEditableInput(e.target)) {
        setIsMobileKeyboardOpen(true);
      }
    };
    const handleFocusOut = () => {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(updateKeyboardState, 120);
    };
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    window.visualViewport?.addEventListener('resize', updateKeyboardState);
    window.addEventListener('resize', updateKeyboardState);
    return () => {
      if (blurTimer) clearTimeout(blurTimer);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      window.visualViewport?.removeEventListener('resize', updateKeyboardState);
      window.removeEventListener('resize', updateKeyboardState);
    };
  }, []);

  // Restore scoped draft cart ONLY for the current user + store + branch (never leaks across users/businesses)
  useEffect(() => {
    if (activeCartScopeRef.current === cartScopeKey) return;
    activeCartScopeRef.current = cartScopeKey;
    const saved = readScopedPosDraftCart(cartScopeKey);
    setCart(saved?.items || []);
    setLastAddedHistory(saved?.lastAddedHistory || []);
    setDiscount(saved?.discount || 0);
    setCheckoutError(null);
  }, [cartScopeKey]);

  // Persist draft cart continuously across scanner open/close, bill review, & reloads
  useEffect(() => {
    if (!cartScopeKey) return;
    writeScopedPosDraftCart(
      cartScopeKey,
      { items: cart, discount, lastAddedHistory },
      activeWorkspace?.store_id || workerProfile?.storeId || activeStore?.id || null
    );
  }, [
    cartScopeKey,
    cart,
    discount,
    lastAddedHistory,
    activeWorkspace?.store_id,
    workerProfile?.storeId,
    activeStore?.id,
  ]);

  // Modals & Confirmation
  const [showQrModal, setShowQrModal] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [showBarcodeScanner, setShowBarcodeScanner] = useState(false);
  const [quickRegisterBarcode, setQuickRegisterBarcode] = useState<string | null>(null);
  const [showQuickRegisterModal, setShowQuickRegisterModal] = useState(false);
  const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);
  const [lastCompletedSale, setLastCompletedSale] = useState<any>(null);
  const [onlineSearchedProduct, setOnlineSearchedProduct] = useState<Product | null>(null);
  const [onlineSearchResults, setOnlineSearchResults] = useState<Product[]>([]);
  const [isSearchingOnline, setIsSearchingOnline] = useState(false);

  // Global Shake-to-Scan integration for Billing Page (Preference & Auto-Open Request Consumption)
  const [shakeToScanEnabled, setShakeToScanEnabled] = useLocalStorage<boolean>('ydo_shake_to_scan_enabled', true);

  // Auto-open scanner if triggered globally by shake gesture from any page
  useEffect(() => {
    if (isBillingScannerRequested || globalScannerRequest === 'billing') {
      consumeBillingScannerRequest();
      setShowBarcodeScanner(true);
    }
  }, [isBillingScannerRequested, globalScannerRequest, consumeBillingScannerRequest]);

  // Keep StoreContext updated with modal open status so global shake knows when camera is active
  useEffect(() => {
    setIsBarcodeScannerOpen(showBarcodeScanner);
  }, [showBarcodeScanner, setIsBarcodeScannerOpen]);

  // Live online product & barcode search from Supabase
  // Barcode lookups run immediately (zero artificial checkout delay); text searches stay debounced with request cancellation
  useEffect(() => {
    const q = deferredSearchQuery.trim();
    if (!q || q.length < 2) {
      setOnlineSearchedProduct(null);
      setOnlineSearchResults([]);
      setIsSearchingOnline(false);
      return;
    }

    const isBarcodeLike = /^\d{5,}$/.test(q);
    const controller = new AbortController();
    let cancelled = false;
    setIsSearchingOnline(true);

    const executeSearch = async () => {
      try {
        if (isBarcodeLike) {
          const res = await searchProductByBarcodeOnline(q);
          if (!cancelled) {
            if (res.found && res.product) {
              setOnlineSearchedProduct(res.product);
              setOnlineSearchResults([res.product]);
            } else {
              setOnlineSearchedProduct(null);
              setOnlineSearchResults([]);
            }
          }
        } else if (q.length >= 2 && supabase) {
          const safeQ = sanitizePostgrestSearch(q);
          if (!safeQ) {
            if (!cancelled) setOnlineSearchResults([]);
            return;
          }
          const activeStoreId = workerProfile?.storeId || activeStore?.id || null;
          let searchQ = supabase
            .from('products')
            .select('id, name, category, unit, purchase_price, selling_price, stock_quantity, min_stock_alert, barcode, image_url, brand, pack_size, is_active')
            .or(`name.ilike.%${safeQ}%,brand.ilike.%${safeQ}%`)
            .limit(20);
          if (activeStoreId) {
            searchQ = searchQ.eq('store_id', activeStoreId);
          }
          const { data, error } = await searchQ.abortSignal(controller.signal);

          if (!cancelled) {
            if (!error && data && data.length > 0) {
              setOnlineSearchResults(data as Product[]);
            } else {
              setOnlineSearchResults([]);
            }
          }
        }
      } catch {
        if (!cancelled) {
          setOnlineSearchedProduct(null);
          setOnlineSearchResults([]);
        }
      } finally {
        if (!cancelled) setIsSearchingOnline(false);
      }
    };

    if (isBarcodeLike) {
      void executeSearch();
      return () => {
        cancelled = true;
        controller.abort();
      };
    }

    const timer = setTimeout(() => {
      void executeSearch();
    }, 280);

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [deferredSearchQuery, workerProfile?.storeId, activeStore?.id]);

  // Quick Amount to Quantity converter state
  const [quickCalcProduct, setQuickCalcProduct] = useState<Product | null>(null);
  const [calcRupees, setCalcRupees] = useState<string>('');

  const realInStockCount = useMemo(() => {
    return inStockCount || products.filter(p => p.stock_quantity > 0).length;
  }, [inStockCount, products]);

  const { categories: userCategories } = useUserCategories();

  const categories = useMemo(() => [
    { id: 'IN_STOCK', label: `In Stock (${realInStockCount})` },
    { id: 'All', label: 'All Products' },
    ...userCategories.map((c) => ({ id: c.id, label: c.label }))
  ], [realInStockCount, userCategories]);

  useEffect(() => {
    if (
      selectedCategory !== 'IN_STOCK' &&
      selectedCategory !== 'All' &&
      !userCategories.some((c) => c.id === selectedCategory)
    ) {
      setSelectedCategory('IN_STOCK');
    }
  }, [selectedCategory, userCategories]);

  // Unique brands available in inventory with product count
  const availableBrands = useMemo(() => {
    const brandMap = new Map<string, number>();
    products.forEach((p) => {
      const b = (p.brand || '').trim();
      if (b) {
        brandMap.set(b, (brandMap.get(b) || 0) + 1);
      }
    });
    return Array.from(brandMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [products]);

  // Dynamic category cascading: When a Brand is clicked, show ONLY categories that belong to that brand!
  const displayedCategories = useMemo(() => {
    if (selectedBrand === 'All') {
      return categories;
    }
    const brandProducts = products.filter(
      (p) => (p.brand || '').trim().toLowerCase() === selectedBrand.toLowerCase()
    );
    const categoryIdsWithBrand = new Set<string>(brandProducts.map((p) => p.category));
    const inStockBrandCount = brandProducts.filter((p) => p.stock_quantity > 0).length;

    const brandSpecificCategories = categories.filter(
      (c) => c.id !== 'IN_STOCK' && c.id !== 'All' && categoryIdsWithBrand.has(c.id)
    );

    return [
      { id: 'IN_STOCK', label: `In Stock (${inStockBrandCount})` },
      { id: 'All', label: `All ${selectedBrand} (${brandProducts.length})` },
      ...brandSpecificCategories
    ];
  }, [selectedBrand, categories, products]);

  // Handle Brand selection with category cascade reset
  const handleSelectBrand = useCallback((brand: string) => {
    setSelectedBrand(brand);
    if (brand === 'All') {
      setSelectedCategory('IN_STOCK');
    } else {
      setSelectedCategory('All');
    }
  }, []);

  // Filtered products for selection (fast deferred evaluation with barcode normalization)
  const filteredProducts = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    const isBarcodeQuery = /^\d{5,}$/.test(q);

    // When querying by barcode, prioritize exact barcode resolution
    if (isBarcodeQuery) {
      if (onlineSearchedProduct) {
        return [onlineSearchedProduct];
      }
      const localBarcodeMatches = products.filter(p =>
        p.is_active && p.stock_quantity > 0 && p.barcode && (
          p.barcode.toLowerCase() === q ||
          p.barcode.toLowerCase() === ('0' + q) ||
          p.barcode.toLowerCase().replace(/^0+/, '') === q.replace(/^0+/, '') ||
          p.barcode.toLowerCase().includes(q)
        )
      );
      if (localBarcodeMatches.length > 0) {
        return localBarcodeMatches;
      }
    }

    const base = products.filter(p => {
      if (!p.is_active) return false;

      // Brand filter
      if (selectedBrand !== 'All') {
        const pBrand = (p.brand || '').trim().toLowerCase();
        if (pBrand !== selectedBrand.toLowerCase()) return false;
      }

      // When category is IN_STOCK (default), strictly show in-stock products
      if (selectedCategory === 'IN_STOCK' && p.stock_quantity <= 0) return false;

      // When no search query and category is not 'All', hide 0-stock products by default
      if (!q && selectedCategory !== 'All' && p.stock_quantity <= 0) return false;

      const barcodeMatches = Boolean(
        p.barcode && (
          p.barcode.toLowerCase() === q ||
          p.barcode.toLowerCase() === ('0' + q) ||
          p.barcode.toLowerCase().replace(/^0+/, '') === q.replace(/^0+/, '') ||
          p.barcode.toLowerCase().includes(q)
        )
      );

      const matchesSearch = !q ||
        p.name.toLowerCase().includes(q) ||
        Boolean(p.brand && p.brand.toLowerCase().includes(q)) ||
        barcodeMatches;
      const matchesCategory = selectedCategory === 'IN_STOCK' || selectedCategory === 'All' || p.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });

    let result = base;
    if (onlineSearchResults && onlineSearchResults.length > 0) {
      const existingIds = new Set(base.map(p => p.id));
      const additional = onlineSearchResults.filter(p => !existingIds.has(p.id));
      if (additional.length > 0) {
        result = [...additional, ...base];
      }
    } else if (onlineSearchedProduct && !base.some(p => p.id === onlineSearchedProduct.id)) {
      result = [onlineSearchedProduct, ...base];
    }

    return result.slice(0, 30);
  }, [products, deferredSearchQuery, selectedBrand, selectedCategory, onlineSearchedProduct, onlineSearchResults]);

  // Fast thumbnail, barcode & category lookup map for Cart items
  const productThumbMap = useMemo(() => {
    const map = new Map<string, { image_url?: string; category?: string; barcode?: string; brand?: string }>();
    products.forEach(p => map.set(p.id, { image_url: p.image_url, category: p.category, barcode: p.barcode, brand: p.brand }));
    onlineSearchResults.forEach(p => map.set(p.id, { image_url: p.image_url, category: p.category, barcode: p.barcode, brand: p.brand }));
    if (onlineSearchedProduct) {
      map.set(onlineSearchedProduct.id, {
        image_url: onlineSearchedProduct.image_url,
        category: onlineSearchedProduct.category,
        barcode: onlineSearchedProduct.barcode,
        brand: onlineSearchedProduct.brand
      });
    }
    return map;
  }, [products, onlineSearchResults, onlineSearchedProduct]);

  // Unit helper for fractional vs discrete item quantities
  const isFractionalUnit = useCallback((unit?: string) => {
    const u = (unit || '').toLowerCase().trim();
    return ['kg', 'gm', 'g', 'l', 'litre', 'ltr', 'ml'].includes(u);
  }, []);

  // Helper display name
  const getProductDisplayName = useCallback((prod: Product) => {
    return prod.name;
  }, []);

  // Add item to cart safely (with FEFO non-expired & stock cap checks)
  const addToCart = useCallback(
    (
      product: Product,
      quantityToAdd: number = 1,
      options?: { silent?: boolean }
    ): { ok: boolean; newQty?: number; reason?: 'out_of_stock' | 'max_stock' | 'missing_price' } => {
      const { availableStock, unitPrice, purchaseCost, hasExpiredOnly } =
        resolveProductPosStockAndPrice(product, batches);

      if (hasExpiredOnly || availableStock <= 0) {
        if (!options?.silent) {
          alert('This item is out of stock or expired and cannot be billed!');
        }
        return { ok: false, reason: 'out_of_stock' };
      }

      if (unitPrice <= 0) {
        if (!options?.silent) {
          alert(`Selling price is ₹0 for "${product.name}". Please set a price first.`);
        }
        return { ok: false, reason: 'missing_price' };
      }

      const currentExistingQty = cart.find((item) => item.product_id === product.id)?.quantity || 0;
      if (currentExistingQty + quantityToAdd > availableStock + 0.0001) {
        if (!options?.silent) {
          alert(`Only ${availableStock} ${product.unit} available in stock for "${product.name}".`);
        }
        return { ok: false, reason: 'max_stock' };
      }

      const displayName = getProductDisplayName(product);
      const nextQtyEstimate = Number((currentExistingQty + quantityToAdd).toFixed(2));
      setCheckoutError(null);

      setCart((prev) => {
        const existing = prev.find((item) => item.product_id === product.id);
        if (existing) {
          const newQty = Math.min(availableStock, Number((existing.quantity + quantityToAdd).toFixed(2)));
          const gross = Number((newQty * existing.unit_price).toFixed(2));
          const clampedDisc = Math.min(gross, Math.max(0, Number(existing.discount || 0)));
          return prev.map((item) =>
            item.product_id === product.id
              ? {
                  ...item,
                  quantity: newQty,
                  discount: clampedDisc,
                  total_price: Number((gross - clampedDisc).toFixed(2)),
                }
              : item
          );
        }
        return [
          ...prev,
          {
            id: 'item-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
            product_id: product.id,
            product_name: displayName,
            quantity: quantityToAdd,
            unit: product.unit,
            unit_price: unitPrice,
            purchase_cost: purchaseCost,
            discount: 0,
            total_price: Number((quantityToAdd * unitPrice).toFixed(2)),
          },
        ];
      });
      setLastAddedHistory((prev) => [...prev, { productId: product.id, qty: quantityToAdd }]);
      return { ok: true, newQty: nextQtyEstimate };
    },
    [batches, cart, getProductDisplayName]
  );

  const handleDirectBarcodeScan = useCallback(
    async (rawCode: string, options?: { clearSearch?: boolean }) => {
      const scanned = normalizeBarcodeInput(rawCode);
      if (!scanned) return;
      unlockAudioFeedback();
      const candidates = getBarcodeCandidates(scanned);
      const localMatch = products.find(
        (p) => p.is_active && productBelongsToBarcode(p.barcode, candidates)
      );
      if (localMatch) {
        const res = addToCart(localMatch, 1, { silent: true });
        if (res.ok) {
          playBeepSound();
          if (options?.clearSearch) setSearchQuery('');
        } else {
          playWarningBeep();
          setCheckoutError(`"${localMatch.name}" cannot be added (${res.reason?.replace(/_/g, ' ')}).`);
        }
        return;
      }

      try {
        const onlineRes = await searchProductByBarcodeOnline(scanned);
        if (
          onlineRes.found &&
          onlineRes.product &&
          onlineRes.source !== 'catalogue' &&
          onlineRes.product.stock_quantity > 0
        ) {
          const res = addToCart(onlineRes.product, 1, { silent: true });
          if (res.ok) {
            playBeepSound();
            if (options?.clearSearch) setSearchQuery('');
          } else {
            playWarningBeep();
            setCheckoutError(
              `"${onlineRes.product.name}" cannot be added (${res.reason?.replace(/_/g, ' ')}).`
            );
          }
        } else {
          playWarningBeep();
          if (canQuickRegisterProduct && !onlineRes.found) {
            setQuickRegisterBarcode(scanned);
            setShowQuickRegisterModal(true);
          } else {
            setCheckoutError(
              onlineRes.source === 'catalogue'
                ? `"${onlineRes.product?.name}" has 0 local shop stock. Receive stock in Inventory first.`
                : `Scanned barcode ${scanned} not found or out of stock.`
            );
          }
        }
      } catch {
        playWarningBeep();
      }
    },
    [products, addToCart, canQuickRegisterProduct]
  );

  // Unified USB/Bluetooth HID scanner across POS Products & Bill Review (Desktop + Mobile OTG/BT)
  useHardwareBarcodeScanner({
    enabled: !showBarcodeScanner && !showQuickRegisterModal && !isSuccessModalOpen,
    onScan: (code) => {
      void handleDirectBarcodeScan(code);
    },
  });

  const handleQuickCalc = useCallback((product: Product) => {
    setQuickCalcProduct(product);
    setCalcRupees('');
  }, []);

  const updateQuantity = (productId: string, newQty: number) => {
    if (newQty <= 0) {
      removeFromCart(productId);
      return;
    }
    setCart(prev => prev.map(item => {
      if (item.product_id === productId) {
        const cleanQty = Number(newQty.toFixed(2));
        const gross = Number((cleanQty * item.unit_price).toFixed(2));
        const clampedDisc = Math.min(gross, Math.max(0, Number(item.discount || 0)));
        return {
          ...item,
          quantity: cleanQty,
          discount: clampedDisc,
          total_price: Number((gross - clampedDisc).toFixed(2))
        };
      }
      return item;
    }));
  };

  const updateItemDiscount = (productId: string, rawDiscount: number) => {
    setCart(prev => prev.map(item => {
      if (item.product_id === productId) {
        const gross = Number((item.quantity * item.unit_price).toFixed(2));
        const safeDisc = Number.isFinite(rawDiscount) ? rawDiscount : 0;
        const clampedDisc = Math.max(0, Math.min(gross, Number(safeDisc.toFixed(2))));
        return {
          ...item,
          discount: clampedDisc,
          total_price: Number((gross - clampedDisc).toFixed(2))
        };
      }
      return item;
    }));
  };

  const removeFromCart = (productId: string) => {
    setCart(prev => prev.filter(item => item.product_id !== productId));
    setLastAddedHistory(prev => prev.filter(entry => entry.productId !== productId));
  };

  const decrementLastAddedProduct = () => {
    if (cart.length === 0) return;

    let targetProductId: string | null = null;
    let decrementStep: number | null = null;
    let nextHistory = [...lastAddedHistory];

    while (nextHistory.length > 0) {
      const last = nextHistory.pop()!;
      if (cart.some(item => item.product_id === last.productId)) {
        targetProductId = last.productId;
        decrementStep = last.qty;
        break;
      }
    }

    const fallbackItem = cart[cart.length - 1];
    const resolvedItem = targetProductId
      ? cart.find(item => item.product_id === targetProductId) || fallbackItem
      : fallbackItem;

    if (!resolvedItem) return;

    const step = decrementStep && decrementStep > 0
      ? decrementStep
      : (isFractionalUnit(resolvedItem.unit) ? 0.5 : 1);
    const nextQty = Number((resolvedItem.quantity - step).toFixed(2));

    setLastAddedHistory(nextHistory);
    updateQuantity(resolvedItem.product_id, nextQty);
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(10);
      } catch {
        // Ignore haptics unsupported
      }
    }
  };

  const clearCart = useCallback(() => {
    setCart([]);
    setLastAddedHistory([]);
    setDiscount(0);
    setTenderedCash(0);
    setCheckoutError(null);
    clearScopedPosDraftCart(cartScopeKey);
  }, [cartScopeKey]);

  // Saved credit & historical customers for quick Udhar/Billing autocomplete search
  const savedCustomerSuggestions = useMemo(() => {
    const map = new Map<string, { name: string; phone: string; currentBalance: number; isCreditCustomer: boolean }>();

    customers.forEach((cust) => {
      const cleanName = (cust.name || '').trim();
      if (!cleanName) return;
      const key = cleanName.toLowerCase();
      map.set(key, {
        name: cleanName,
        phone: (cust.phone || '').trim(),
        currentBalance: Number(cust.current_balance || 0),
        isCreditCustomer: true
      });
    });

    sales.forEach((s) => {
      const cleanName = (s.customer_name || '').trim();
      if (!cleanName) return;
      const lower = cleanName.toLowerCase();
      if (lower === 'counter customer' || lower === 'walk-in customer') return;
      const phone = (s.customer_phone || '').trim();
      const existing = map.get(lower);
      if (existing) {
        if (!existing.phone && phone) {
          existing.phone = phone;
        }
        if ((s.udhar_amount || 0) > 0) {
          existing.isCreditCustomer = true;
        }
      } else {
        map.set(lower, {
          name: cleanName,
          phone,
          currentBalance: 0,
          isCreditCustomer: (s.udhar_amount || 0) > 0
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => {
      if (a.currentBalance !== b.currentBalance) return b.currentBalance - a.currentBalance;
      if (a.isCreditCustomer !== b.isCreditCustomer) return a.isCreditCustomer ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [customers, sales]);

  const matchedCustomers = useMemo(() => {
    const nameQ = customerName.trim().toLowerCase();
    const phoneQ = customerPhone.trim().toLowerCase();

    if (!nameQ && !phoneQ) {
      return savedCustomerSuggestions.slice(0, 6);
    }

    return savedCustomerSuggestions
      .filter((c) => {
        const matchesName = nameQ
          ? c.name.toLowerCase().includes(nameQ) || c.phone.toLowerCase().includes(nameQ)
          : true;
        const matchesPhone = phoneQ
          ? c.phone.toLowerCase().includes(phoneQ) || c.name.toLowerCase().includes(phoneQ)
          : true;
        return matchesName && matchesPhone;
      })
      .slice(0, 6);
  }, [savedCustomerSuggestions, customerName, customerPhone]);

  // Authoritative Calculations (powered by taxInvoiceUtils calculateInvoiceTotals)
  const cartSummary = useMemo(
    () =>
      computePosCartSummary({
        cart,
        billDiscount: discount,
        businessSettings: activeWorkspace?.settings,
        businessStateName: activeStore.state || activeWorkspace?.state,
      }),
    [cart, discount, activeWorkspace?.settings, activeStore.state, activeWorkspace?.state]
  );

  const grossSubtotal = cartSummary.subtotal;
  const itemDiscountsTotal = cartSummary.itemDiscountsTotal;
  const subtotal = useMemo(() => {
    return Number(cart.reduce((acc, item) => acc + item.total_price, 0).toFixed(2));
  }, [cart]);
  const extraBillDiscount = cartSummary.billDiscount;
  const totalCombinedDiscount = cartSummary.totalDiscount;
  const netTotal = cartSummary.netPayable;
  const totalCartUnits = cartSummary.totalUnits;

  const lastAddedItemName = useMemo(() => {
    for (let i = lastAddedHistory.length - 1; i >= 0; i--) {
      const found = cart.find(item => item.product_id === lastAddedHistory[i].productId);
      if (found) return found.product_name;
    }
    return cart.length > 0 ? cart[cart.length - 1].product_name : '';
  }, [lastAddedHistory, cart]);

  const cashChange = Math.max(0, (tenderedCash || 0) - netTotal);

  // Quick Amount to Qty calculator handler
  const handleRupeeCalcApply = () => {
    if (!quickCalcProduct || !calcRupees) return;
    const rupees = parseFloat(calcRupees);
    if (isNaN(rupees) || rupees <= 0) return;

    const calculatedQty = Number((rupees / quickCalcProduct.selling_price).toFixed(3));
    addToCart(quickCalcProduct, calculatedQty);
    setQuickCalcProduct(null);
    setCalcRupees('');
  };

  // Process checkout with pre-sale stock/store/payment validation, double-submit guard & immutable tax snapshot
  const handleCheckout = async () => {
    if (cart.length === 0 || isCheckingOut) return;
    setCheckoutError(null);

    const activeStoreId = activeWorkspace?.store_id || workerProfile?.storeId || activeStore?.id;
    if (!activeStoreId) {
      setCheckoutError('No active authorized store selected. Please refresh workspace.');
      return;
    }

    if (paymentMode === 'Udhar' && !customerName.trim()) {
      setCheckoutError('Please enter customer name for Credit / Udhar sale!');
      return;
    }

    // Revalidate every line item against non-expired FEFO stock & positive pricing right before checkout
    for (const line of cart) {
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        setCheckoutError(`Invalid quantity for "${line.product_name}".`);
        return;
      }
      const liveProd = products.find((p) => p.id === line.product_id);
      if (liveProd) {
        const { availableStock, hasExpiredOnly } = resolveProductPosStockAndPrice(liveProd, batches);
        if (hasExpiredOnly || line.quantity > availableStock + 0.0001) {
          setCheckoutError(
            hasExpiredOnly
              ? `"${line.product_name}" has only expired batches and cannot be billed.`
              : `Insufficient stock for "${line.product_name}": requested ${line.quantity}, available ${availableStock}.`
          );
          return;
        }
      }
    }

    if (paymentMode === 'Split') {
      const cashAmt = Math.max(0, Number(splitCashAmount) || 0);
      const onlineAmt = splitOnlineAmount > 0 ? Number(splitOnlineAmount) : Math.max(0, Number((netTotal - cashAmt).toFixed(2)));
      if (Math.abs(cashAmt + onlineAmt - netTotal) > 1) {
        setCheckoutError(`Split Cash + UPI total (₹${(cashAmt + onlineAmt).toFixed(2)}) must equal Net Payable (₹${netTotal.toFixed(2)}).`);
        return;
      }
    }

    setIsCheckingOut(true);

    try {
      let cashAmount = 0;
      let onlineAmount = 0;
      let udharAmount = 0;

      if (paymentMode === 'Cash') {
        cashAmount = netTotal;
      } else if (paymentMode === 'Online_UPI') {
        onlineAmount = netTotal;
      } else if (paymentMode === 'Udhar') {
        udharAmount = netTotal;
      } else if (paymentMode === 'Split') {
        cashAmount = Math.max(0, Number(splitCashAmount) || 0);
        onlineAmount = splitOnlineAmount || Math.max(0, Number((netTotal - cashAmount).toFixed(2)));
      }

      const defaultCustomerName = 'Counter Customer';

      const sale = await createSale({
        customer_name: customerName.trim() || defaultCustomerName,
        customer_phone: customerPhone.trim() || undefined,
        customer_gender: customerGender,
        customer_age_group: customerAgeGroup,
        customer_age: customerAge ? parseInt(customerAge) : undefined,
        total_amount: grossSubtotal,
        discount: totalCombinedDiscount,
        net_amount: netTotal,
        payment_mode: paymentMode,
        cash_amount: cashAmount,
        online_amount: onlineAmount,
        udhar_amount: udharAmount,
        created_by_name: activeOperator.name,
        created_by_email: activeOperator.email,
        created_by_role: activeOperator.role,
        admin_slot: activeOperator.slot,
        counter_name: activeOperator.counter,
        items: cart
      });

      // Best-effort immutable GST tax snapshot (SQL 121) without breaking offline sales
      if (supabase && cartSummary.isGstRegistered && navigator.onLine) {
        const taxCfg = (activeWorkspace?.settings?.tax_settings || {}) as Record<string, unknown>;
        const stateCode = cartSummary.taxResult.isInterState ? undefined : undefined;
        void stateCode;
        void supabase.rpc('fn_record_sale_tax_snapshot', {
          p_sale_id: sale.id,
          p_taxable_value: cartSummary.taxableValue,
          p_cgst_amount: cartSummary.cgst,
          p_sgst_amount: cartSummary.sgst,
          p_igst_amount: cartSummary.igst,
          p_round_off_amount: cartSummary.roundOff,
          p_pricing_mode: taxCfg.pricing_mode === 'exclusive' ? 'exclusive' : 'inclusive',
          p_business_gstin: (taxCfg.gstin as string) || activeStore.gst_number || null,
          p_business_state_code: null,
          p_place_of_supply_code: null,
          p_is_gst_invoice: true,
        });
      }

      setLastCompletedSale(sale);
      setIsSuccessModalOpen(true);
      playSuccessChime();
      confetti({ particleCount: 50, spread: 60, origin: { y: 0.8 } });

      // Clear draft cart ONLY after checkout succeeds!
      clearCart();
      setMobileTab('products');
      setCustomerName('');
      setCustomerPhone('');
      setCustomerGender('Male');
      setCustomerAgeGroup('Adults (26-45)');
      setCustomerAge('');
    } catch (err) {
      console.error('Checkout error:', err);
      setCheckoutError(
        err instanceof Error ? err.message : 'Checkout failed. Your current bill items were preserved safely.'
      );
    } finally {
      setIsCheckingOut(false);
    }
  };

  const getInvoiceReportPayload = (sale: any) => {
    const { dateFormatted, timeFormatted, dateTimeFormatted } = formatSaleDateTime(sale.created_at, sale.sale_date);
    const shopSubtitle = [
      activeStore.tagline || 'Fresh Quality & Daily Essentials',
      activeStore.address ? [activeStore.address, activeStore.city].filter(Boolean).join(', ') : '',
      activeStore.phone ? `Mo: ${activeStore.phone}` : '',
      activeStore.gst_number ? `GSTIN: ${activeStore.gst_number}` : '',
      activeStore.fssai_number ? `FSSAI: ${activeStore.fssai_number}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    const footerNotes = [
      activeStore.bill_footer_note || 'Thank you! Visit again',
      activeStore.upi_id ? `UPI ID: ${activeStore.upi_id}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    return {
      title: `${activeStore.name || t('shopName')} - Cash Memo & Tax Invoice`,
      subtitle: shopSubtitle,
      periodText: `Invoice No.: ${sale.invoice_no} | Bill Date & Time: ${dateTimeFormatted}`,
      createdAt: sale.created_at,
      language,
      kpis: [
        { label: 'Net Payable', value: `₹${sale.net_amount.toLocaleString('en-IN')}`, color: 'emerald' },
        { 
          label: 'Payment Mode', 
          value: sale.payment_mode === 'Cash' ? ('Cash') :
                 sale.payment_mode === 'Online_UPI' ? ('Online UPI') :
                 sale.payment_mode === 'Udhar' ? ('Credit') :
                 sale.payment_mode === 'Split' ? ('Split') : sale.payment_mode, 
          color: 'blue' 
        },
        { label: 'Bill Date', value: dateFormatted, color: 'teal' },
        { label: 'Bill Time', value: timeFormatted || '—', color: 'purple' },
        { label: 'Counter', value: sale.counter_name || (sale.admin_slot === 2 ? 'Counter 2' : 'Counter 1'), color: 'teal' },
        { label: 'Operator', value: sale.created_by_name || 'Admin 1', color: 'purple' },
        { label: 'Customer Name', value: sale.customer_name || ('Counter Customer'), color: 'blue' }
      ],
      table: {
        headers: ['Sr.', 'Item Description', 'Qty', 'Rate (₹)', 'Disc (₹)', 'Total (₹)'],
        alignments: ['center', 'left', 'right', 'right', 'right', 'right'] as ('center' | 'left' | 'right' | 'right' | 'right' | 'right')[],
        rows: (sale.items || []).map((it: SaleItem, idx: number) => {
          const gross = Number(((Number(it.quantity) || 0) * (Number(it.unit_price) || 0)).toFixed(2));
          const itemDisc = typeof it.discount === 'number'
            ? it.discount
            : Math.max(0, Number((gross - (Number(it.total_price) || 0)).toFixed(2)));
          return [
            idx + 1,
            it.product_name,
            `${it.quantity} ${it.unit}`,
            `₹${it.unit_price}`,
            itemDisc > 0 ? `-₹${itemDisc.toLocaleString('en-IN')}` : '—',
            `₹${Number(it.total_price || 0).toLocaleString('en-IN')}`
          ];
        }),
        summaryRow: [
          'Net Total',
          `${sale.items?.length || 0} ${'Items'}`,
          '',
          '',
          sale.discount > 0 ? `-₹${Number(sale.discount).toLocaleString('en-IN')}` : '—',
          `₹${Number(sale.net_amount || 0).toLocaleString('en-IN')}`
        ]
      },
      notes: footerNotes
    };
  };

  const handleViewInvoicePDF = (sale: any) => {
    if (!sale) return;
    viewReportPDF(getInvoiceReportPayload(sale));
  };

  const handlePrintInvoicePDF = (sale: any) => {
    if (!sale) return;
    printReport(getInvoiceReportPayload(sale));
  };

  const handleDownloadInvoicePDF = (sale: any) => {
    if (!sale) return;
    downloadReportPDF(getInvoiceReportPayload(sale));
  };

  return (
    <div className="relative max-w-7xl mx-auto pb-24 sm:pb-8">
      {/* Mobile Sticky Top Header (Compact h-10 Tabs + ONE Row Search & Filters + ONE Category ChipRow) */}
      <div className="lg:hidden sticky top-0 z-20 -mx-2.5 sm:-mx-6 px-2.5 sm:px-6 pt-2 pb-2 bg-[#f8fafc] dark:bg-[#0B1210] border-b border-slate-200/80 dark:border-[#1E2E28] space-y-2 shadow-xs">
        {/* Row 1: Compact h-10 Tab Switcher */}
        <div className="flex items-center justify-center">
          <div className="grid grid-cols-2 p-1 bg-slate-200/80 dark:bg-[#1A2A25] rounded-xl w-full max-w-sm h-10 items-center">
            <button
              type="button"
              onClick={() => setMobileTab('products')}
              className={`h-8 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                mobileTab === 'products'
                  ? 'bg-white dark:bg-[#131F1B] text-emerald-700 dark:text-emerald-400 font-black shadow-xs'
                  : 'text-slate-600 dark:text-[#8FA69C]'
              }`}
            >
              <Package className="w-4 h-4" />
              <span>{'1. Products'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('cart')}
              className={`h-8 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                mobileTab === 'cart'
                  ? 'bg-white dark:bg-[#131F1B] text-emerald-700 dark:text-emerald-400 font-black shadow-xs'
                  : 'text-slate-600 dark:text-[#8FA69C]'
              }`}
            >
              <ShoppingCart className="w-4 h-4" />
              <span>{'2. Bill'} ({cart.length}) {netTotal > 0 ? `• ₹${netTotal.toFixed(0)}` : ''}</span>
            </button>
          </div>
        </div>

        {/* When Products tab is active: SearchBar with inside Barcode icon + Filters button */}
        {mobileTab === 'products' && (
          <div className="space-y-1.5 pt-0.5">
            <div className="flex items-center gap-2">
              <SearchBar
                value={searchQuery}
                onChange={setSearchQuery}
                onClear={() => setSearchQuery('')}
                placeholder={t('searchPlaceholder')}
                onScanBarcode={() => {
                  unlockAudioFeedback();
                  setShowBarcodeScanner(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const q = (e.currentTarget.value || searchQuery).trim();
                    if (isDirectBarcodeEntry(q)) {
                      e.preventDefault();
                      void handleDirectBarcodeScan(q, { clearSearch: true });
                      return;
                    }
                    if (filteredProducts.length === 1) {
                      e.preventDefault();
                      playBeepSound();
                      addToCart(filteredProducts[0], 1);
                      setSearchQuery('');
                    }
                  }
                }}
              />

              {/* Single "Filters" button (opens Brand and More options bottom sheet) */}
              <button
                type="button"
                onClick={() => setShowBrandSheet(true)}
                aria-label="Open Brands and Filters"
                title="Filter by Brands and more options"
                className={`relative h-11 w-11 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all ${
                  selectedBrand !== 'All'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700 shadow-xs'
                    : 'bg-white dark:bg-[#131F1B] text-slate-600 dark:text-[#C4D4CE] border-slate-200 dark:border-[#24352F] hover:border-emerald-500/50'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
                {selectedBrand !== 'All' && (
                  <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-600 ring-2 ring-white dark:ring-[#131F1B]" />
                )}
              </button>
            </div>

            {/* ONLY ONE ChipRow visible: Categories (cascades dynamically from brand) */}
            <ChipRow aria-label="Product Categories">
              {displayedCategories.map((cat) => (
                <FilterChip
                  key={cat.id}
                  label={cat.label}
                  active={selectedCategory === cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  icon={
                    categoryPhotos[cat.id] ? (
                      <img
                        src={categoryPhotos[cat.id]}
                        alt=""
                        className="w-3.5 h-3.5 rounded-full object-cover shrink-0"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : undefined
                  }
                />
              ))}
            </ChipRow>

            {/* Active Brand Indicator (if a brand is filtered) */}
            {selectedBrand !== 'All' && (
              <div className="flex items-center justify-between text-[11px] px-1 text-slate-500 dark:text-[#8FA69C]">
                <div className="flex items-center gap-1 font-medium">
                  <span>Brand:</span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">{selectedBrand}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectBrand('All')}
                  className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>Clear Brand</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Active Counter & Operator Badge Bar (Desktop Only) */}
      <div className="hidden lg:flex flex-wrap items-center justify-between gap-1.5 px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-white dark:bg-[#131F1B] border border-slate-200/90 dark:border-[#24352F] text-xs mb-2.5 shadow-2xs">
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
          <span className="font-semibold text-slate-600 dark:text-[#8FA69C]">
            {'Counter:'}
          </span>
          <span className="font-bold text-slate-900 dark:text-white px-2 py-0.5 rounded-lg bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-[11px]">
            📍 {activeOperator.counter}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-slate-600 dark:text-[#8FA69C]">
            {'Operator:'}
          </span>
          <span className={`inline-flex items-center gap-1.5 font-bold px-2 py-0.5 rounded-lg text-[11px] ${
            activeOperator.slot === 1 
              ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300 border border-blue-200 dark:border-blue-900/40' 
              : activeOperator.slot === 2 
              ? 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300 border border-teal-200 dark:border-teal-900/40' 
              : 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-200 dark:border-amber-900/40'
          }`}>
            {activeOperator.role === 'Owner' && ownerAvatarUrl ? (
              <img src={ownerAvatarUrl} alt="" className="w-4 h-4 rounded-full object-cover border border-amber-400 shrink-0" />
            ) : (
              <span>{activeOperator.role === 'Owner' ? '👑' : '👤'}</span>
            )}
            <span>{activeOperator.name}</span>
            <span className="text-[10px] font-normal opacity-80">({activeOperator.email})</span>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        
        {/* LEFT COLUMN: Product Catalog & Fast Selection (Pinned viewport height on desktop so Slide-to-Billing box is always visible!) */}
        <div className={`lg:col-span-7 flex flex-col space-y-2.5 sm:space-y-3 lg:h-[calc(100dvh-var(--nav-h)-6.75rem)] lg:min-h-[420px] lg:overflow-hidden ${mobileTab === 'cart' ? 'hidden lg:flex' : 'flex'}`}>
        
        {/* Desktop Search & Category Filter Pills */}
        <div className="hidden lg:block bg-white dark:bg-[#131F1B] p-3.5 rounded-2xl border border-slate-200/90 dark:border-[#24352F] shadow-xs space-y-2 transition-colors">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-[#8FA69C] pointer-events-none" />
              <input
                type="text"
                placeholder={t('searchPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const q = (e.currentTarget.value || searchQuery).trim();
                    if (isDirectBarcodeEntry(q)) {
                      e.preventDefault();
                      void handleDirectBarcodeScan(q, { clearSearch: true });
                      return;
                    }
                    if (filteredProducts.length === 1) {
                      playBeepSound();
                      addToCart(filteredProducts[0], 1);
                      setSearchQuery('');
                    }
                  }
                }}
                className="w-full h-10 pl-9 pr-8 rounded-xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] lg:dark:bg-[#1A2A25] text-slate-900 dark:text-[#E7F0EC] focus:outline-none focus:ring-0 focus:border-slate-300 dark:focus:border-[#344A42] text-xs sm:text-sm font-medium"
              />
              {searchQuery && (
                <button 
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="w-7 h-7 absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-400 hover:text-slate-600 dark:text-[#8FA69C] dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {isMobileDevice() && (
              <button
                type="button"
                onClick={async () => {
                  await requestMotionPermission();
                  setShakeToScanEnabled(!shakeToScanEnabled);
                }}
                aria-label="Toggle Shake to Scan"
                className={`w-10 sm:w-auto h-10 px-0 sm:px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-[0.97] shrink-0 cursor-pointer ${
                  shakeToScanEnabled
                    ? 'bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-amber-400'
                    : 'bg-white dark:bg-[#131F1B] border-slate-200 dark:border-[#24352F] text-slate-500 dark:text-slate-400'
                }`}
                title={'Global Shake to Scan'}
              >
                <Smartphone className={`w-4 h-4 ${shakeToScanEnabled ? 'text-amber-500' : ''}`} />
                <span className="hidden sm:inline">
                  {'Shake'}: {shakeToScanEnabled ? 'ON' : 'OFF'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveView('returns')}
              aria-label="Customer Returns"
              className="w-10 sm:w-auto h-10 px-0 sm:px-3 rounded-xl bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:hover:bg-purple-900/50 border border-purple-200 dark:border-purple-800/40 text-purple-700 dark:text-purple-300 flex items-center justify-center gap-1.5 text-xs font-bold shrink-0 transition active:scale-[0.97]"
              title={'Customer Returns'}
            >
              <RotateCcw className="w-4 h-4 text-purple-600 dark:text-purple-400" />
              <span className="hidden sm:inline">{'Return'}</span>
            </button>
          </div>

          {/* Row 2.5 (Desktop): Brand Filter Carousel */}
          {availableBrands.length > 0 && (
            <div className="relative">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pr-8 py-0.5">
                <button
                  type="button"
                  onClick={() => handleSelectBrand('All')}
                  className={`h-7 px-2.5 rounded-full border text-[11px] font-bold whitespace-nowrap inline-flex items-center gap-1 shrink-0 snap-start transition-all duration-150 active:scale-[0.97] cursor-pointer ${
                    selectedBrand === 'All'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white dark:bg-[#131F1B] lg:bg-slate-50 lg:dark:bg-[#1A2A25] border-slate-200 dark:border-[#24352F] text-slate-700 dark:text-[#A3B8AF] hover:border-slate-300'
                  }`}
                >
                  <Tag className="w-3 h-3 shrink-0" />
                  <span>All Brands</span>
                </button>

                {availableBrands.map((b) => {
                  const isSelected = selectedBrand.toLowerCase() === b.name.toLowerCase();
                  return (
                    <button
                      key={b.name}
                      type="button"
                      onClick={() => handleSelectBrand(b.name)}
                      className={`h-7 px-2.5 rounded-full border text-[11px] font-bold whitespace-nowrap inline-flex items-center gap-1 shrink-0 snap-start transition-all duration-150 active:scale-[0.97] cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs ring-2 ring-indigo-400/30'
                          : 'bg-white dark:bg-[#131F1B] lg:bg-slate-50 lg:dark:bg-[#1A2A25] border-slate-200/90 dark:border-[#2A3E37] text-slate-700 dark:text-slate-300 hover:border-indigo-400/50'
                      }`}
                    >
                      <span>{b.name}</span>
                      <span
                        className={`text-[9px] px-1 rounded-full font-mono font-bold ${
                          isSelected
                            ? 'bg-white/25 text-white'
                            : 'bg-slate-200/70 dark:bg-[#24352F] text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {b.count}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#f8fafc] dark:from-[#0B1210] lg:from-white lg:dark:from-[#131F1B] to-transparent"
              />
            </div>
          )}

          {/* Row 3 (Desktop): Cascaded Category Carousel */}
          <div className="relative">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pr-8 py-0.5">
              {displayedCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`h-8 px-3 rounded-full border text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center shrink-0 snap-start transition-all duration-150 active:scale-[0.97] ${
                    selectedCategory === cat.id
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-white dark:bg-[#131F1B] lg:bg-slate-50 lg:dark:bg-[#1A2A25] border-slate-200 dark:border-[#24352F] text-slate-700 dark:text-[#A3B8AF] hover:border-slate-300 dark:hover:border-[#324A42]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#f8fafc] dark:from-[#0B1210] lg:from-white lg:dark:from-[#131F1B] to-transparent"
            />
          </div>
        </div>

        {/* Product Cards Grid */}
        <div
          className={`grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3 lg:flex-1 lg:min-h-0 lg:overflow-y-auto pr-1 content-start ${
            cart.length > 0 ? 'pb-48 lg:pb-2' : 'pb-24 lg:pb-2'
          }`}
        >
          {filteredProducts.length === 0 ? (
            /^\d{5,}$/.test(searchQuery.trim()) ? (
              <div className="col-span-full py-10 px-5 bg-gradient-to-br from-emerald-50 via-white to-teal-50 dark:from-emerald-950/20 dark:via-[#131F1B] dark:to-[#1A2A25] rounded-2xl border-2 border-dashed border-emerald-500/50 text-center flex flex-col items-center justify-center space-y-3 shadow-sm">
                <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  <Barcode className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm sm:text-base text-slate-800 dark:text-white">
                    {'New Barcode Found!'}
                  </h3>
                  <p className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {searchQuery.trim()}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#8FA69C] mt-1 max-w-sm">
                    {'This barcode is not in the system. Enter name and price to add it to the bill in 1 second.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setQuickRegisterBarcode(searchQuery.trim());
                    setShowQuickRegisterModal(true);
                  }}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-emerald-600/30 active:scale-95 transition-all cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-amber-200" />
                  <span>{'⚡ Quick Add to Catalog & Bill'}</span>
                </button>
              </div>
            ) : (
              <div className="col-span-full py-16 px-4 bg-white dark:bg-[#131F1B] rounded-2xl border border-dashed border-slate-200 dark:border-[#24352F] text-center flex flex-col items-center justify-center">
                <Package className="w-12 h-12 text-slate-300 dark:text-slate-600 mb-2" />
                <p className="font-bold text-sm text-slate-700 dark:text-slate-300">
                  {'No Products Available for Billing'}
                </p>
                <p className="text-xs text-slate-400 dark:text-[#8FA69C] mt-1">
                  {'Add your products in "Products & Stock" first.'}
                </p>
              </div>
            )
          ) : (
            filteredProducts.map((prod) => (
              <ProductCard
                key={prod.id}
                prod={prod}
                batches={batches}
                displayName={getProductDisplayName(prod)}
                language={language}
                t={t}
                cartQty={cartQtyMap.get(prod.id) || 0}
                onAddToCart={addToCart}
                onUpdateCartQty={(qty) => updateQuantity(prod.id, qty)}
                onQuickCalc={handleQuickCalc}
                onPreviewImage={setPreviewImageProduct}
                isOwner={role === 'Owner' || activeOperator.role === 'Owner'}
              />
            ))
          )}
        </div>

        {/* MOBILE FLOATING SCAN FAB (Mobile only, sits above Slide-to-Billing box when cart has items) */}
        {mobileTab === 'products' && (
          <button
            type="button"
            onClick={() => {
              unlockAudioFeedback();
              setShowBarcodeScanner(true);
            }}
            aria-label="Scan barcode to add item to bill"
            title="Scan Barcode"
            className={`lg:hidden fixed right-4 ${
              cart.length > 0
                ? 'bottom-[calc(env(safe-area-inset-bottom,0px)+12.75rem)]'
                : 'bottom-[calc(env(safe-area-inset-bottom,0px)+5.25rem)]'
            } z-30 h-14 w-14 sm:w-auto sm:px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.97] text-white shadow-lg shadow-emerald-900/30 border border-emerald-400/30 inline-flex items-center justify-center gap-2 font-bold text-xs transition-all duration-150 ease-out motion-reduce:transition-none cursor-pointer`}
          >
            <Barcode className="w-6 h-6 shrink-0" />
            <span className="hidden sm:inline">Scan</span>
          </button>
        )}

        {/* DESKTOP BOTTOM ACTION BAR: Slide to Billing Box (Shown ONLY when items are added/scanned) */}
        {cart.length > 0 && (
          <div className="hidden lg:flex shrink-0 items-stretch gap-3 pt-1 animate-fadeIn">
            <div className="flex-1 min-w-0 rounded-2xl border border-slate-200 dark:border-[#24352F] bg-white/95 dark:bg-[#131F1B]/95 backdrop-blur-md p-2.5 shadow-lg shadow-slate-900/10 dark:shadow-black/40 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="min-w-[24px] h-6 px-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-black flex items-center justify-center tabular-nums">
                    {totalCartUnits}
                  </span>
                  <span className="text-xs font-bold text-slate-700 dark:text-[#C5D6CE] truncate">
                    {`${cart.length} ${cart.length === 1 ? 'product' : 'products'} (${totalCartUnits} qty)`}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={decrementLastAddedProduct}
                    aria-label={lastAddedItemName ? `Remove last added ${lastAddedItemName}` : 'Remove last added product'}
                    title={lastAddedItemName ? `Undo last: ${lastAddedItemName}` : 'Decrease last added product'}
                    className="h-7 px-2 rounded-lg bg-slate-100 dark:bg-[#1A2A25] hover:bg-slate-200 dark:hover:bg-[#223630] text-slate-700 dark:text-[#A3B8AF] text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                    <span>Undo</span>
                  </button>
                  <span className="text-sm font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                    ₹{netTotal.toFixed(2)}
                  </span>
                </div>
              </div>
              <SlideToBillingControl
                disabled={false}
                itemCount={totalCartUnits}
                netPayable={netTotal}
                onComplete={handleSlideToBillingSection}
                label="Slide to Billing"
              />
            </div>
          </div>
        )}
      </div>

      {/* RIGHT COLUMN: Active Cart, Customer Info & Payment Checkout */}
      <div
        ref={billReviewRef}
        className={`lg:col-span-5 scroll-mt-4 flex flex-col justify-between transition-all duration-300 -mx-2.5 sm:-mx-6 px-3 sm:px-6 pt-2 bg-transparent border-0 shadow-none lg:mx-0 lg:bg-white lg:dark:bg-[#131F1B] lg:rounded-2xl lg:border lg:p-5 ${
          isBillHighlighted
            ? 'lg:border-emerald-500 lg:dark:border-emerald-400 lg:ring-2 lg:ring-emerald-500/40 lg:shadow-xl lg:shadow-emerald-500/15'
            : 'lg:border-slate-200/90 lg:dark:border-[#24352F] lg:shadow-sm'
        } ${mobileTab === 'products' ? 'hidden lg:flex' : 'flex'} ${
          isMobileKeyboardOpen ? 'pb-8' : 'pb-40'
        } lg:pb-5`}
      >
        <div className="space-y-3 lg:space-y-4">
          
          {/* Header, Draft Bill Metadata, Scan More Products & Clear */}
          <div className="space-y-2 pb-2.5 border-b border-slate-200/80 dark:border-[#24352F]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileTab('products')}
                  className="lg:hidden h-10 px-2.5 rounded-xl bg-white dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] text-slate-700 dark:text-[#8FA69C] hover:text-slate-900 flex items-center gap-1 text-xs font-bold shrink-0 cursor-pointer"
                  title={'Back to products'}
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">{'Products'}</span>
                </button>

                <div className="hidden sm:flex p-2 rounded-xl bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-400 shrink-0">
                  <ShoppingCart className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="font-bold text-slate-900 dark:text-white text-base truncate">
                      {t('currentBill')}
                    </h3>
                    <span className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold shrink-0">
                      Draft Bill
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-[#8FA69C] block truncate">
                    {activeStore.name || 'Quiker Store'} &bull; {activeOperator.name} ({activeOperator.counter})
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    unlockAudioFeedback();
                    setShowBarcodeScanner(true);
                  }}
                  className="lg:hidden h-10 px-2.5 sm:px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs active:scale-95 transition cursor-pointer whitespace-nowrap"
                >
                  <Barcode className="w-4 h-4 shrink-0" />
                  <span className="hidden min-[400px]:inline">Scan More</span>
                  <span className="min-[400px]:hidden">Scan</span>
                </button>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={clearCart}
                    className="h-10 w-10 lg:h-9 lg:w-auto lg:px-2.5 rounded-xl text-xs font-semibold text-rose-600 bg-rose-50/70 lg:bg-transparent hover:bg-rose-50 dark:bg-rose-950/30 lg:dark:bg-transparent dark:hover:bg-rose-950/40 dark:text-rose-400 flex items-center justify-center gap-1 cursor-pointer shrink-0"
                    title={t('emptyCart')}
                    aria-label={t('emptyCart')}
                  >
                    <Trash2 className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {checkoutError && (
              <div
                role="alert"
                className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{checkoutError}</span>
              </div>
            )}
          </div>

          {/* Cart Item Rows (Single scroll area on mobile; bounded scroll on lg desktop only) */}
          <div className="space-y-3 lg:space-y-2 lg:max-h-[340px] lg:overflow-y-auto lg:pr-1">
            {cart.length > 0 ? (
              cart.map((item) => {
                const prodThumb = productThumbMap.get(item.product_id);
                const isFractional = isFractionalUnit(item.unit);
                const step = isFractional ? 0.5 : 1;
                const itemGross = Number((item.quantity * item.unit_price).toFixed(2));
                const itemDisc = Number(item.discount || 0);

                return (
                  <div 
                    key={item.product_id}
                    className="p-3 lg:p-2.5 rounded-2xl bg-white lg:bg-slate-50/90 dark:bg-[#131F1B] lg:dark:bg-[#1A2A25] border border-slate-200/90 dark:border-[#24352F] hover:border-emerald-500/30 transition shadow-2xs group"
                  >
                    {/* MOBILE 3-ROW CART ITEM CARD (No absolute positioning, zero overlap at 360px+) */}
                    <div className="lg:hidden space-y-2.5">
                      {/* Row 1: Thumbnail | Name + Barcode | Remove (×) */}
                      <div className="flex items-start gap-2.5">
                        <div className="w-10 h-10 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200/80 dark:border-[#24352F] flex items-center justify-center overflow-hidden shrink-0">
                          <ProductImage
                            src={prodThumb?.image_url}
                            alt={item.product_name}
                            category={prodThumb?.category}
                            fill
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h5 className="text-xs font-bold text-slate-900 dark:text-[#E7F0EC] truncate leading-snug">
                            {item.product_name}
                          </h5>
                          {prodThumb?.barcode && (
                            <div className="font-mono text-[10px] text-slate-500 dark:text-[#8FA69C] truncate mt-0.5">
                              {prodThumb.barcode}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFromCart(item.product_id)}
                          className="w-10 h-10 -mt-1 -mr-1 flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer shrink-0"
                          title={'Remove'}
                          aria-label={`Remove ${item.product_name}`}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Row 2: Rate × Qty Unit (left) | Stepper (middle) | Line Total (right) */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <span className="text-xs font-semibold text-slate-600 dark:text-[#8FA69C] tabular-nums block truncate">
                            ₹{item.unit_price} &times; {item.quantity} {item.unit}
                          </span>
                          {itemDisc > 0 && (
                            <span className="inline-block text-[10px] font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
                              Disc -₹{itemDisc}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] rounded-xl h-[42px] overflow-hidden shrink-0">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.product_id, Number((item.quantity - step).toFixed(2)))}
                            className="w-10 h-10 flex items-center justify-center hover:bg-white dark:hover:bg-[#131F1B] text-slate-700 dark:text-[#E7F0EC] active:scale-90 transition cursor-pointer"
                            title={'Decrease'}
                            aria-label={`Decrease quantity for ${item.product_name}`}
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            step={isFractional ? "0.1" : "1"}
                            value={item.quantity}
                            onChange={(e) => updateQuantity(item.product_id, parseFloat(e.target.value) || 0)}
                            aria-label={`Quantity for ${item.product_name}`}
                            className="w-11 h-10 text-center text-xs font-black text-slate-900 dark:text-white bg-transparent focus:outline-none tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.product_id, Number((item.quantity + step).toFixed(2)))}
                            className="w-10 h-10 flex items-center justify-center hover:bg-white dark:hover:bg-[#131F1B] text-slate-700 dark:text-[#E7F0EC] active:scale-90 transition cursor-pointer"
                            title={'Increase'}
                            aria-label={`Increase quantity for ${item.product_name}`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="min-w-[60px] text-right tabular-nums leading-tight shrink-0">
                          {itemDisc > 0 && (
                            <div className="text-[10px] text-slate-400 dark:text-slate-500 line-through font-semibold whitespace-nowrap">
                              ₹{itemGross.toLocaleString('en-IN')}
                            </div>
                          )}
                          <div className="font-black text-sm text-slate-900 dark:text-white whitespace-nowrap">
                            ₹{item.total_price.toLocaleString('en-IN')}
                          </div>
                        </div>
                      </div>

                      {/* Row 3: Item Discount chips & input on a single row */}
                      <div className="flex items-center justify-between gap-1.5 flex-nowrap pt-2 border-t border-slate-100 dark:border-[#24352F]/80">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-[#8FA69C] whitespace-nowrap shrink-0">
                          Discount
                        </span>
                        <div className="flex items-center gap-1 flex-nowrap min-w-0">
                          {[5, 10].map((quickDisc) => (
                            <button
                              key={quickDisc}
                              type="button"
                              disabled={itemGross < quickDisc}
                              onClick={() => updateItemDiscount(item.product_id, quickDisc)}
                              className="h-10 px-2 rounded-xl text-[11px] font-bold bg-slate-50 dark:bg-[#1A2A25] hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-700 dark:text-[#8FA69C] hover:text-emerald-700 dark:hover:text-emerald-300 border border-slate-200 dark:border-[#24352F] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              -₹{quickDisc}
                            </button>
                          ))}
                          {itemDisc > 0 && (
                            <button
                              type="button"
                              onClick={() => updateItemDiscount(item.product_id, 0)}
                              className="h-10 px-2 rounded-xl text-[11px] font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 cursor-pointer shrink-0"
                              title="Clear item discount"
                            >
                              0
                            </button>
                          )}
                          <div className="flex items-center gap-1 h-10 bg-slate-50 dark:bg-[#1A2A25] border border-slate-300 dark:border-[#24352F] rounded-xl px-2 shrink-0">
                            <span className="text-[11px] font-bold text-slate-500">₹</span>
                            <input
                              type="number"
                              min={0}
                              max={itemGross}
                              step="1"
                              value={itemDisc || ''}
                              placeholder="0"
                              aria-label={`Discount in rupees for ${item.product_name}`}
                              onChange={(e) => updateItemDiscount(item.product_id, parseFloat(e.target.value) || 0)}
                              className="w-12 h-full text-right text-xs font-bold text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:font-normal bg-transparent focus:outline-none tabular-nums"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* DESKTOP CART ITEM CARD (Unchanged layout) */}
                    <div className="hidden lg:block space-y-1.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-12 h-12 rounded-xl bg-white dark:bg-[#131F1B] border border-slate-200/80 dark:border-[#24352F] flex items-center justify-center overflow-hidden shrink-0 shadow-2xs">
                          <ProductImage
                            src={prodThumb?.image_url}
                            alt={item.product_name}
                            category={prodThumb?.category}
                            fill
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <h5 className="text-xs font-bold text-slate-900 dark:text-[#E7F0EC] truncate leading-tight">
                            {item.product_name}
                          </h5>
                          <div className="text-[11px] text-slate-500 dark:text-[#8FA69C] font-semibold mt-0.5 flex items-center gap-1 flex-wrap">
                            {prodThumb?.barcode && (
                              <span className="font-mono text-[10px] px-1 rounded bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F]">
                                {prodThumb.barcode}
                              </span>
                            )}
                            <span>₹{item.unit_price}</span>
                            <span>&times;</span>
                            <span className="font-bold text-slate-700 dark:text-slate-300">{item.quantity} {item.unit}</span>
                            {itemDisc > 0 && (
                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                                -₹{itemDisc}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] rounded-xl p-0.5 shadow-2xs">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.product_id, Number((item.quantity - step).toFixed(2)))}
                              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-[#1A2A25] text-slate-600 dark:text-[#8FA69C] active:scale-90 transition cursor-pointer"
                              title={'Decrease'}
                              aria-label={`Decrease quantity for ${item.product_name}`}
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              type="number"
                              step={isFractional ? "0.1" : "1"}
                              value={item.quantity}
                              onChange={(e) => updateQuantity(item.product_id, parseFloat(e.target.value) || 0)}
                              aria-label={`Quantity for ${item.product_name}`}
                              className="w-10 text-center text-xs font-black text-slate-900 dark:text-white bg-transparent focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.product_id, Number((item.quantity + step).toFixed(2)))}
                              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-[#1A2A25] text-slate-600 dark:text-[#8FA69C] active:scale-90 transition cursor-pointer"
                              title={'Increase'}
                              aria-label={`Increase quantity for ${item.product_name}`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="w-16 text-right tabular-nums leading-tight">
                            {itemDisc > 0 && (
                              <div className="text-[10px] text-slate-400 dark:text-slate-500 line-through font-semibold">
                                ₹{itemGross.toLocaleString('en-IN')}
                              </div>
                            )}
                            <div className="font-black text-xs text-slate-900 dark:text-white">
                              ₹{item.total_price.toLocaleString('en-IN')}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeFromCart(item.product_id)}
                            className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                            title={'Remove'}
                            aria-label={`Remove ${item.product_name}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-[#24352F]/80">
                        <span className="text-[10px] font-bold text-slate-500 dark:text-[#8FA69C]">
                          Item Discount (₹)
                        </span>
                        <div className="flex items-center gap-1">
                          {[5, 10].map((quickDisc) => (
                            <button
                              key={quickDisc}
                              type="button"
                              disabled={itemGross < quickDisc}
                              onClick={() => updateItemDiscount(item.product_id, quickDisc)}
                              className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-white dark:bg-[#131F1B] hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-600 dark:text-[#8FA69C] hover:text-emerald-700 dark:hover:text-emerald-300 border border-slate-200 dark:border-[#24352F] disabled:opacity-40 cursor-pointer"
                            >
                              -₹{quickDisc}
                            </button>
                          ))}
                          {itemDisc > 0 && (
                            <button
                              type="button"
                              onClick={() => updateItemDiscount(item.product_id, 0)}
                              className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 cursor-pointer"
                              title="Clear item discount"
                            >
                              0
                            </button>
                          )}
                          <div className="flex items-center gap-0.5 bg-white dark:bg-[#131F1B] border border-slate-300 dark:border-[#24352F] rounded-lg px-1.5 py-0.5">
                            <span className="text-[10px] font-bold text-slate-500">₹</span>
                            <input
                              type="number"
                              min={0}
                              max={itemGross}
                              step="1"
                              value={itemDisc || ''}
                              placeholder="0"
                              aria-label={`Discount in rupees for ${item.product_name}`}
                              onChange={(e) => updateItemDiscount(item.product_id, parseFloat(e.target.value) || 0)}
                              className="w-11 text-right text-[11px] font-bold text-slate-900 dark:text-white bg-transparent focus:outline-none tabular-nums"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="py-10 text-center text-slate-400 dark:text-[#8FA69C] text-xs space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-[#1A2A25] text-slate-300 dark:text-slate-600 mx-auto flex items-center justify-center">
                  <ShoppingCart className="w-6 h-6" />
                </div>
                <p className="font-bold">{t('cartEmptyMsg')}</p>
                <button
                  type="button"
                  onClick={() => setMobileTab('products')}
                  className="lg:hidden inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition active:scale-95 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{'Add Products'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Pricing Totals & Discount Card */}
          <div className="pt-3 border-t border-slate-200 dark:border-[#24352F] space-y-2.5 lg:space-y-2 text-xs">
            <div className="flex justify-between items-center text-slate-600 dark:text-[#8FA69C]">
              <span className="font-semibold">{t('subtotal')}</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">₹{grossSubtotal.toFixed(2)}</span>
            </div>

            {itemDiscountsTotal > 0 && (
              <div className="flex justify-between items-center text-emerald-700 dark:text-emerald-400">
                <span className="font-semibold">Product Discounts</span>
                <span className="font-bold tabular-nums">-₹{itemDiscountsTotal.toFixed(2)}</span>
              </div>
            )}

            <div className="flex items-center justify-between text-slate-600 dark:text-[#8FA69C] gap-1.5 flex-nowrap">
              <span className="font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap text-xs">
                <span>{itemDiscountsTotal > 0 ? 'Extra Disc' : t('discount')}</span>
              </span>
              <div className="flex items-center gap-1 lg:gap-1.5 flex-nowrap min-w-0">
                {[5, 10, 20].map(disc => (
                  <button
                    key={disc}
                    type="button"
                    onClick={() => setDiscount(disc)}
                    className="h-10 px-2 lg:h-auto lg:px-1.5 lg:py-0.5 rounded-xl lg:rounded-md text-[11px] lg:text-[10px] font-bold bg-white lg:bg-slate-100 dark:bg-[#1A2A25] hover:bg-slate-200 text-slate-600 dark:text-[#8FA69C] border border-slate-200 dark:border-[#24352F] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    -₹{disc}
                  </button>
                ))}
                {discount > 0 && (
                  <button
                    type="button"
                    onClick={() => setDiscount(0)}
                    className="h-10 px-2 lg:h-auto lg:px-1.5 lg:py-0.5 rounded-xl lg:rounded-md text-[11px] lg:text-[10px] font-bold bg-rose-50 text-rose-600 dark:bg-rose-950/40 hover:bg-rose-100 shrink-0 cursor-pointer"
                  >
                    0
                  </button>
                )}
                <div className="flex items-center gap-1 h-10 lg:h-auto bg-white dark:bg-[#1A2A25] border border-slate-300 dark:border-[#24352F] rounded-xl lg:rounded-lg px-2 lg:px-1.5 lg:py-0.5 shrink-0">
                  <span className="text-[11px] font-bold">₹</span>
                  <input
                    type="number"
                    value={discount || ''}
                    placeholder="0"
                    onChange={(e) => setDiscount(parseFloat(e.target.value) || 0)}
                    className="w-12 h-full text-right font-bold text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:font-normal focus:outline-none text-xs tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* GST Breakdown (displayed cleanly only when GST registration is active in settings) */}
            {cartSummary.isGstRegistered && (
              <div className="p-2.5 rounded-xl bg-white lg:bg-slate-50 dark:bg-[#1A2A25] border border-slate-200 dark:border-[#24352F] space-y-1 text-[11px] text-slate-600 dark:text-[#8FA69C]">
                <div className="flex justify-between">
                  <span>Taxable Value</span>
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                    ₹{cartSummary.taxableValue.toFixed(2)}
                  </span>
                </div>
                {cartSummary.taxResult.isInterState ? (
                  <div className="flex justify-between">
                    <span>IGST</span>
                    <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                      ₹{cartSummary.igst.toFixed(2)}
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span>CGST</span>
                      <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                        ₹{cartSummary.cgst.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>SGST</span>
                      <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                        ₹{cartSummary.sgst.toFixed(2)}
                      </span>
                    </div>
                  </>
                )}
                {cartSummary.roundOff !== 0 && (
                  <div className="flex justify-between">
                    <span>Rounding</span>
                    <span className="font-bold tabular-nums">
                      {cartSummary.roundOff > 0 ? `+₹${cartSummary.roundOff.toFixed(2)}` : `-₹${Math.abs(cartSummary.roundOff).toFixed(2)}`}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Compact Net Total Display Banner */}
            <div className="px-3 py-2 lg:p-3 rounded-xl lg:rounded-2xl bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-emerald-500/10 dark:from-emerald-950/40 dark:via-[#1A2A25] dark:to-emerald-950/40 border border-emerald-500/30 flex items-center justify-between gap-2 shadow-2xs">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 block leading-tight">
                  {'Net Payable Amount'}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-[#8FA69C] block truncate">
                  {cart.length} {cart.length === 1 ? 'unique product' : 'unique products'} &bull; {totalCartUnits} {'units'}
                  {totalCombinedDiscount > 0 ? ` • Saved ₹${totalCombinedDiscount.toFixed(0)}` : ''}
                </span>
              </div>
              <div className="text-xl sm:text-2xl lg:text-3xl font-black text-emerald-700 dark:text-emerald-400 tracking-tight tabular-nums whitespace-nowrap shrink-0">
                ₹{netTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>
          </div>

          {/* Payment Method Selector */}
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-[#E7F0EC] block mb-1.5">
              {t('paymentMethod')}
            </label>
            <div className="grid grid-cols-4 gap-1.5 relative">
              {[
                { id: 'Cash', label: t('cash'), icon: Banknote, color: 'text-blue-600 dark:text-blue-400' },
                { id: 'Online_UPI', label: t('onlineUpi'), icon: Smartphone, color: 'text-purple-600 dark:text-purple-400' },
                { id: 'Split', label: t('splitPay'), icon: CreditCard, color: 'text-teal-600 dark:text-teal-400' },
                { id: 'Udhar', label: t('udharPay'), icon: BookOpen, color: 'text-amber-600 dark:text-amber-400' },
              ].map((m) => {
                const Icon = m.icon;
                const isSelected = paymentMode === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => {
                      setPaymentMode(m.id as PaymentMode);
                      if (m.id === 'Online_UPI') setShowQrModal(true);
                    }}
                    className={`min-h-[48px] p-2 rounded-xl border text-center transition-all cursor-pointer active:scale-95 ${
                      isSelected
                        ? 'border-emerald-600 dark:border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-300 font-bold shadow-xs ring-1 ring-emerald-500/30'
                        : 'border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-600 dark:text-[#8FA69C] hover:bg-slate-50 dark:hover:bg-[#223630]'
                    }`}
                  >
                    <Icon className={`w-4 h-4 mx-auto mb-1 ${m.color}`} />
                    <span className="text-[11px] block leading-tight">{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Online UPI Quick Card with QR Preview */}
          {paymentMode === 'Online_UPI' && (
            <div className="bg-purple-50/80 dark:bg-purple-950/25 p-3 rounded-2xl border border-purple-200/80 dark:border-purple-800/40 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white p-0.5 shadow-xs border border-purple-200 dark:border-purple-800/60 overflow-hidden flex items-center justify-center shrink-0">
                    <img src="/QR.jpg" alt="UPI QR" className="w-full h-full object-cover" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-purple-950 dark:text-purple-200 block">
                      {'QR Payment Ready'}
                    </span>
                    <span className="text-[11px] font-mono font-bold text-purple-700 dark:text-purple-400 block truncate">
                      UPI: Q226038088@ybl
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowQrModal(true)}
                  className="h-10 lg:h-auto px-3 lg:px-2.5 lg:py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition active:scale-95 cursor-pointer shrink-0"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>{'View QR'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Cash Tender & Change Calculator */}
          {paymentMode === 'Cash' && (
            <div className="bg-white lg:bg-blue-50/70 dark:bg-[#1A2A25] p-3 rounded-2xl border border-blue-200/90 dark:border-blue-500/30 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-blue-900 dark:text-blue-300">
                <div className="min-w-0">
                  <span className="block">{t('cashReceived')}</span>
                  {tenderedCash > 0 ? (
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">Entered amount</span>
                  ) : (
                    <span className="text-[10px] font-normal text-slate-400 dark:text-[#8FA69C]">Leave blank for exact</span>
                  )}
                </div>
                <div className={`flex items-center gap-1 h-10 px-2.5 rounded-xl border transition ${
                  tenderedCash > 0
                    ? 'bg-emerald-50/60 dark:bg-[#131F1B] border-emerald-500 ring-1 ring-emerald-500/25'
                    : 'bg-slate-50 dark:bg-[#131F1B] border-slate-300 dark:border-blue-500/40'
                }`}>
                  <span className={`font-bold ${tenderedCash > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}`}>₹</span>
                  <input
                    type="number"
                    value={tenderedCash || ''}
                    placeholder={netTotal > 0 ? Math.round(netTotal).toString() : '0'}
                    onChange={(e) => setTenderedCash(parseFloat(e.target.value) || 0)}
                    className="w-24 h-full bg-transparent text-right text-sm font-black text-slate-900 dark:text-white placeholder:text-slate-400/75 placeholder:font-normal focus:outline-none tabular-nums"
                  />
                </div>
              </div>

              {/* Quick Cash Buttons (Single non-wrapping 5-column row on mobile; wraps cleanly on desktop if needed) */}
              <div className="grid grid-cols-5 gap-1.5 lg:flex lg:items-center lg:flex-wrap">
                <button
                  type="button"
                  onClick={() => setTenderedCash(Math.round(netTotal))}
                  className="h-10 lg:h-auto lg:px-2.5 lg:py-1 bg-emerald-600 text-white rounded-xl lg:rounded-lg text-xs font-bold hover:bg-emerald-700 active:scale-95 transition cursor-pointer shadow-2xs whitespace-nowrap"
                >
                  {'Exact'}
                </button>
                {[50, 100, 200, 500].map(val => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setTenderedCash(val)}
                    className={`h-10 lg:h-auto lg:px-2.5 lg:py-1 rounded-xl lg:rounded-lg text-xs font-bold border active:scale-95 transition cursor-pointer whitespace-nowrap tabular-nums ${
                      tenderedCash === val
                        ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                        : 'bg-white dark:bg-[#131F1B] border-blue-200 dark:border-blue-500/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-[#223630]'
                    }`}
                  >
                    ₹{val}
                  </button>
                ))}
              </div>

              {tenderedCash > netTotal && (
                <div className="flex justify-between items-center text-xs font-bold text-emerald-700 dark:text-emerald-400 pt-1.5 border-t border-blue-200 dark:border-blue-500/30">
                  <span>{t('changeToReturn')}</span>
                  <span className="text-base font-black tabular-nums">₹{cashChange.toFixed(2)}</span>
                </div>
              )}
            </div>
          )}

          {/* Split Payment inputs */}
          {paymentMode === 'Split' && (
            <div className="grid grid-cols-2 gap-2 bg-teal-50/70 dark:bg-[#1A2A25] p-3 rounded-2xl border border-teal-200/80 dark:border-teal-500/30">
              <div>
                <label className="text-[11px] font-bold text-teal-900 dark:text-teal-300 block mb-1">
                  {'Cash Amount:'}
                </label>
                <input
                  type="number"
                  value={splitCashAmount || ''}
                  onChange={(e) => {
                    const cashVal = parseFloat(e.target.value) || 0;
                    setSplitCashAmount(cashVal);
                    setSplitOnlineAmount(Math.max(0, netTotal - cashVal));
                  }}
                  className="w-full h-10 lg:h-auto px-2.5 lg:px-2 lg:py-1 rounded-xl bg-white dark:bg-[#131F1B] border border-teal-300 dark:border-teal-500/40 text-xs font-bold text-slate-900 dark:text-white tabular-nums"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-teal-900 dark:text-teal-300 block mb-1">
                  {'UPI Online Amount:'}
                </label>
                <input
                  type="number"
                  value={splitOnlineAmount || ''}
                  onChange={(e) => setSplitOnlineAmount(parseFloat(e.target.value) || 0)}
                  className="w-full h-10 lg:h-auto px-2.5 lg:px-2 lg:py-1 rounded-xl bg-white dark:bg-[#131F1B] border border-teal-300 dark:border-teal-500/40 text-xs font-bold text-slate-900 dark:text-white tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => setShowQrModal(true)}
                  className="mt-1 h-10 lg:h-auto px-2 lg:px-0 text-[11px] font-bold text-purple-600 dark:text-purple-400 hover:underline flex items-center gap-1"
                >
                  <QrCode className="w-3 h-3" />
                  <span>{'View Online QR'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Udhar / Credit Customer Input with Repeat Customer Auto-Search */}
          {paymentMode === 'Udhar' && (
            <div className="bg-amber-50/80 dark:bg-amber-950/25 p-3 rounded-2xl border border-amber-300 dark:border-amber-700/50 space-y-2 relative">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-950 dark:text-amber-200">
                  {'Customer Name for Credit / Udhar'}
                </span>
                <span className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                  {'* Name Required'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={customerName}
                  onFocus={() => setShowCustomerSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowCustomerSuggestions(false), 160)}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    setShowCustomerSuggestions(true);
                  }}
                  placeholder={'Search or enter name'}
                  autoComplete="off"
                  className="w-full h-10 lg:h-auto px-2.5 lg:py-1.5 rounded-xl border border-amber-300 dark:border-amber-700/60 bg-white dark:bg-[#131F1B] text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:font-normal text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-amber-500"
                />
                <input
                  type="tel"
                  value={customerPhone}
                  onFocus={() => setShowCustomerSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowCustomerSuggestions(false), 160)}
                  onChange={(e) => {
                    setCustomerPhone(e.target.value);
                    setShowCustomerSuggestions(true);
                  }}
                  placeholder={'Phone Number'}
                  autoComplete="off"
                  className="w-full h-10 lg:h-auto px-2.5 lg:py-1.5 rounded-xl border border-amber-300 dark:border-amber-700/60 bg-white dark:bg-[#131F1B] text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:font-normal text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-amber-500"
                />
              </div>

              {showCustomerSuggestions && matchedCustomers.length > 0 && (
                <div className="mt-1 rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-white dark:bg-[#131F1B] shadow-lg overflow-hidden divide-y divide-slate-100 dark:divide-[#24352F] max-h-48 overflow-y-auto">
                  <div className="px-2.5 py-1 bg-amber-50/90 dark:bg-amber-950/40 text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                    Saved Customers ({matchedCustomers.length})
                  </div>
                  {matchedCustomers.map((cust) => (
                    <button
                      key={`${cust.name}-${cust.phone}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setCustomerName(cust.name);
                        setCustomerPhone(cust.phone);
                        setShowCustomerSuggestions(false);
                      }}
                      className="w-full min-h-[40px] px-2.5 py-2 text-left hover:bg-amber-50 dark:hover:bg-[#1A2A25] transition flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {cust.name}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-[#8FA69C] font-mono">
                          {cust.phone || 'No phone saved'}
                        </div>
                      </div>
                      {cust.currentBalance > 0 ? (
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 shrink-0 tabular-nums">
                          Due ₹{cust.currentBalance.toLocaleString('en-IN')}
                        </span>
                      ) : cust.isCreditCustomer ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 shrink-0">
                          Cleared
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Customer Details & Demographics (Collapsed by default; exact grid ratios when expanded) */}
          <div className="border border-slate-200/90 dark:border-[#24352F] rounded-2xl overflow-hidden bg-white lg:bg-slate-50/70 dark:bg-[#1A2A25]/50">
            <button
              type="button"
              onClick={() => setShowCustomerDetails(!showCustomerDetails)}
              className="w-full min-h-[44px] lg:min-h-0 px-3 py-2 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-[#20332D] transition cursor-pointer"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-emerald-600 dark:text-emerald-400">👤</span>
                <span className="truncate">{'Customer Info (Optional)'}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-slate-50 lg:bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] text-slate-500 font-semibold shrink-0">
                  {customerGender === 'Male' ? '👨' : customerGender === 'Female' ? '👩' : '🧑'} {customerAgeGroup.split(' ')[0]}
                </span>
              </div>
              <div className="flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-bold shrink-0">
                <span>{showCustomerDetails ? 'Hide' : 'Edit'}</span>
                <span className="text-xs transition-transform duration-200" style={{ transform: showCustomerDetails ? 'rotate(180deg)' : 'none' }}>▼</span>
              </div>
            </button>

            {showCustomerDetails && (
              <div className="p-3 pt-2.5 border-t border-slate-200/80 dark:border-[#24352F] space-y-2.5 bg-white dark:bg-[#131F1B]">
                {/* Customer Name & Phone: 2 equal columns */}
                {paymentMode !== 'Udhar' && (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={customerName}
                        onFocus={() => setShowCustomerSuggestions(true)}
                        onBlur={() => setTimeout(() => setShowCustomerSuggestions(false), 160)}
                        onChange={(e) => {
                          setCustomerName(e.target.value);
                          setShowCustomerSuggestions(true);
                        }}
                        placeholder={'Customer Name'}
                        autoComplete="off"
                        className="w-full h-10 lg:h-auto px-2.5 lg:py-1.5 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#1A2A25] text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:font-normal text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                      <input
                        type="tel"
                        value={customerPhone}
                        onFocus={() => setShowCustomerSuggestions(true)}
                        onBlur={() => setTimeout(() => setShowCustomerSuggestions(false), 160)}
                        onChange={(e) => {
                          setCustomerPhone(e.target.value);
                          setShowCustomerSuggestions(true);
                        }}
                        placeholder={'Phone Number'}
                        autoComplete="off"
                        className="w-full h-10 lg:h-auto px-2.5 lg:py-1.5 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#1A2A25] text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:font-normal text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                    {showCustomerSuggestions && (customerName.trim() || customerPhone.trim()) && matchedCustomers.length > 0 && (
                      <div className="rounded-xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] shadow-md overflow-hidden divide-y divide-slate-100 dark:divide-[#24352F] max-h-40 overflow-y-auto">
                        {matchedCustomers.map((cust) => (
                          <button
                            key={`${cust.name}-${cust.phone}`}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setCustomerName(cust.name);
                              setCustomerPhone(cust.phone);
                              setShowCustomerSuggestions(false);
                            }}
                            className="w-full min-h-[40px] px-2.5 py-1.5 text-left hover:bg-emerald-50 dark:hover:bg-[#223630] transition flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{cust.name}</div>
                              <div className="text-[10px] text-slate-500 dark:text-[#8FA69C] font-mono">
                                {cust.phone || 'No phone saved'}
                              </div>
                            </div>
                            {cust.currentBalance > 0 && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 shrink-0 tabular-nums">
                                Due ₹{cust.currentBalance.toLocaleString('en-IN')}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Gender Selector: 3 equal columns */}
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] block mb-1">
                    {'Gender:'}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([
                      { value: 'Male',   emoji: '👨',  labelEn: 'Male'   },
                      { value: 'Female', emoji: '👩',  labelEn: 'Female' },
                      { value: 'Other',  emoji: '🧑',   labelEn: 'Other'  },
                    ] as { value: CustomerGender; emoji: string; labelMr: string; labelHi: string; labelEn: string }[]).map((g) => (
                      <button
                        key={g.value}
                        type="button"
                        onClick={() => setCustomerGender(g.value)}
                        className={`h-10 lg:h-auto lg:py-1 rounded-xl lg:rounded-lg border text-[11px] font-bold transition-all flex items-center justify-center gap-1 cursor-pointer active:scale-95 ${
                          customerGender === g.value
                            ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 shadow-xs'
                            : 'border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] text-slate-500 dark:text-[#8FA69C] hover:bg-slate-100 dark:hover:bg-[#223630]'
                        }`}
                      >
                        <span>{g.emoji}</span>
                        <span>{g.labelEn}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Age Group Selector: 4 equal columns */}
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] block mb-1">
                    {'Age Group:'}
                  </label>
                  <div className="grid grid-cols-4 gap-1.5 lg:gap-1">
                    {([
                      { value: 'Kids (<18)',      labelMr: '<18',      labelHi: '<18',      labelEn: '<18'    },
                      { value: 'Youth (18-25)',   labelMr: '18-25',    labelHi: '18-25',    labelEn: '18-25'  },
                      { value: 'Adults (26-45)',  labelMr: '26-45',    labelHi: '26-45',    labelEn: '26-45'  },
                      { value: 'Senior (45+)',    labelMr: '45+',      labelHi: '45+',      labelEn: '45+'    },
                    ] as { value: CustomerAgeGroup; labelMr: string; labelHi: string; labelEn: string }[]).map((ag) => (
                      <button
                        key={ag.value}
                        type="button"
                        onClick={() => setCustomerAgeGroup(ag.value)}
                        className={`h-10 lg:h-auto lg:py-1 rounded-xl lg:rounded-lg border text-[11px] font-bold transition-all text-center cursor-pointer active:scale-95 ${
                          customerAgeGroup === ag.value
                            ? 'border-purple-500 bg-purple-50 dark:bg-purple-950/40 text-purple-800 dark:text-purple-300 shadow-xs'
                            : 'border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] text-slate-500 dark:text-[#8FA69C] hover:bg-slate-100 dark:hover:bg-[#223630]'
                        }`}
                      >
                        {ag.labelEn}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

        </div>

        {/* Sticky Complete Sale / Checkout Bar on Mobile (just above bottom nav; unsticks when keyboard open) */}
        <div
          data-pos-sticky-checkout
          className={`${
            isMobileKeyboardOpen
              ? 'pt-2'
              : 'fixed bottom-[calc(env(safe-area-inset-bottom,0px)+4.35rem)] left-0 right-0 z-30 px-3 py-2 bg-white/95 dark:bg-[#0B1210]/95 backdrop-blur-md border-t border-slate-200 dark:border-[#24352F] shadow-[0_-4px_16px_rgba(0,0,0,0.08)]'
          } lg:static lg:p-0 lg:pt-4 lg:bg-transparent lg:dark:bg-transparent lg:backdrop-blur-none lg:border-t lg:border-slate-100 lg:dark:border-[#24352F] lg:shadow-none`}
        >
          <button
            disabled={cart.length === 0 || isCheckingOut}
            aria-busy={isCheckingOut}
            onClick={handleCheckout}
            className="w-full min-h-[48px] py-3 lg:py-3.5 px-3 sm:px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:from-slate-300 disabled:to-slate-300 dark:disabled:from-slate-700 dark:disabled:to-slate-700 text-white font-black text-[13.5px] min-[390px]:text-sm sm:text-base shadow-lg shadow-emerald-600/20 active:scale-98 transition-all flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
          >
            {isCheckingOut ? (
              <>
                <QLoader variant="button" label="Processing Sale" />
                <span>{'Processing Sale...'}</span>
              </>
            ) : (
              <>
                <Printer className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                <span className="truncate">{t('completeAndPrint')} ({'Pay'} ₹{netTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})</span>
              </>
            )}
          </button>
        </div>

      </div>

      </div>

      {/* Floating Slide-to-Billing Box on Mobile POS Products View (Shown ONLY when items are added/scanned) */}
      {cart.length > 0 && mobileTab === 'products' && (
        <div className="lg:hidden fixed bottom-[calc(env(safe-area-inset-bottom,0px)+4.65rem)] left-3 right-3 z-30 animate-fadeIn">
          <div className="w-full p-2 rounded-2xl bg-white/95 dark:bg-[#131F1B]/95 backdrop-blur-md shadow-xl shadow-slate-900/20 dark:shadow-black/50 border border-emerald-500/40 dark:border-emerald-700/60 space-y-1.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="min-w-[24px] h-[24px] px-1.5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xs font-black shrink-0 tabular-nums">
                  {totalCartUnits}
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-[#C5D6CE] block leading-tight truncate">
                    {`${cart.length} ${cart.length === 1 ? 'product' : 'products'} (${totalCartUnits} qty)`}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    decrementLastAddedProduct();
                  }}
                  aria-label={lastAddedItemName ? `Remove last added ${lastAddedItemName}` : 'Remove last added product'}
                  title={lastAddedItemName ? `Undo last: ${lastAddedItemName}` : 'Decrease last added product'}
                  className="h-7 px-2 rounded-lg bg-slate-100 dark:bg-[#1A2A25] hover:bg-slate-200 dark:hover:bg-[#223630] active:scale-95 text-slate-700 dark:text-[#A3B8AF] flex items-center justify-center gap-1 text-[11px] font-bold border border-slate-200 dark:border-[#24352F] transition cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Undo</span>
                </button>
                <span className="text-sm font-black text-emerald-700 dark:text-emerald-400 leading-tight tabular-nums">
                  ₹{netTotal.toFixed(2)}
                </span>
              </div>
            </div>

            <SlideToBillingControl
              disabled={false}
              itemCount={totalCartUnits}
              netPayable={netTotal}
              onComplete={handleSlideToBillingSection}
              label="Slide to Billing"
            />
          </div>
        </div>
      )}

      {/* QUICK RUPEE TO QTY CALCULATOR MODAL */}
      {quickCalcProduct && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#131F1B] rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4 border border-slate-200/80 dark:border-[#24352F]">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#24352F] pb-2">
              <div>
                <h4 className="font-bold text-slate-900 dark:text-white text-sm">
                  {t('measureInRupees')}
                </h4>
                <p className="text-xs text-slate-500 dark:text-[#8FA69C]">
                  {getProductDisplayName(quickCalcProduct)} (₹{quickCalcProduct.selling_price}/{quickCalcProduct.unit})
                </p>
              </div>
              <button 
                onClick={() => setQuickCalcProduct(null)}
                className="text-slate-400 hover:text-slate-600 dark:text-[#8FA69C] dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-[#E7F0EC] block mb-1">
                {t('enterRupees')}
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-500 dark:text-[#8FA69C]">₹</span>
                <input
                  type="number"
                  autoFocus
                  value={calcRupees}
                  placeholder="20, 50, 100"
                  onChange={(e) => setCalcRupees(e.target.value)}
                  className="w-full pl-8 pr-4 py-2 border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white rounded-xl font-bold text-base focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              {/* Quick shortcut chips */}
              <div className="flex gap-2 mt-2">
                {[20, 30, 50, 100, 200].map(amt => (
                  <button
                    key={amt}
                    onClick={() => setCalcRupees(amt.toString())}
                    className="px-2.5 py-1 bg-slate-100 dark:bg-[#1A2A25] hover:bg-slate-200 dark:hover:bg-[#223630] border border-slate-200 dark:border-[#24352F] rounded-lg text-xs font-bold text-slate-700 dark:text-[#E7F0EC]"
                  >
                    ₹{amt}
                  </button>
                ))}
              </div>

              {calcRupees && parseFloat(calcRupees) > 0 && (
                <div className="mt-3 p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl border border-emerald-200 dark:border-emerald-800/40 text-xs text-emerald-900 dark:text-emerald-300">
                  <span>{t('calculatedQuantityIs')} </span>
                  <span className="text-base font-extrabold text-emerald-700 dark:text-emerald-400">
                    {(parseFloat(calcRupees) / quickCalcProduct.selling_price).toFixed(3)} {quickCalcProduct.unit}
                  </span>
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setQuickCalcProduct(null)}
                className="w-1/2 py-2 rounded-xl bg-slate-100 dark:bg-[#1A2A25] hover:bg-slate-200 dark:hover:bg-[#223630] border border-slate-200 dark:border-[#24352F] font-semibold text-xs text-slate-700 dark:text-[#E7F0EC]"
              >
                {t('cancel')}
              </button>
              <button
                onClick={handleRupeeCalcApply}
                disabled={!calcRupees || parseFloat(calcRupees) <= 0}
                className="w-1/2 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs disabled:bg-slate-300 dark:disabled:bg-slate-800"
              >
                {t('addToBasket')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UPI QR CODE POPUP MODAL (Official QR.jpg Merchant Standee) */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-[#131F1B] rounded-3xl max-w-sm sm:max-w-md w-full p-5 sm:p-6 shadow-2xl text-center space-y-3.5 border border-slate-200/90 dark:border-[#24352F] max-h-[92vh] overflow-y-auto">
            {/* Header: App badges + Close */}
            <div className="flex justify-between items-center">
              <span className="text-[11px] font-bold text-purple-700 dark:text-purple-300 bg-purple-100 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800/40 px-2.5 py-0.5 rounded-full">
                PhonePe &bull; GPay &bull; Paytm &bull; BHIM
              </span>
              <button
                onClick={() => setShowQrModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:text-[#8FA69C] dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Bill Net Amount Card */}
            <div className="bg-gradient-to-br from-emerald-50 to-teal-50 dark:from-[#1A2A25] dark:to-[#131F1B] p-3 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/50">
              <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 block">
                {'Total Bill Payable'}
              </span>
              <div className="text-2xl sm:text-3xl font-black text-emerald-700 dark:text-emerald-400 tracking-tight">
                ₹{(paymentMode === 'Split' ? (splitOnlineAmount || netTotal) : netTotal).toFixed(2)}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] mt-0.5 font-medium">
                {activeStore.name || t('shopName')} Official Merchant QR
              </p>
            </div>

            {/* The Authentic Cropped High-Res QR.jpg Display */}
            <div className="bg-white p-2 sm:p-3 rounded-2xl border-2 border-emerald-500/40 shadow-md inline-block max-w-[280px] sm:max-w-[320px] mx-auto overflow-hidden">
              <img
                src="/QR.jpg"
                alt={`${activeStore.name || 'Shop'} Official UPI QR Code`}
                className="w-full max-h-[300px] sm:max-h-[340px] object-contain rounded-xl"
              />
            </div>

            {/* Copyable Official UPI ID Box */}
            <div className="bg-slate-50 dark:bg-[#1A2A25] p-2.5 rounded-2xl border border-slate-200 dark:border-[#24352F] flex items-center justify-between gap-2 text-left">
              <div className="min-w-0">
                <span className="text-[10px] uppercase font-bold text-slate-400 dark:text-[#8FA69C] block leading-tight">
                  {'Official UPI ID:'}
                </span>
                <span className="text-xs sm:text-sm font-black font-mono text-purple-700 dark:text-purple-300 truncate select-all block">
                  {activeStore.upi_id || 'Q226038088@ybl'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(activeStore.upi_id || 'Q226038088@ybl');
                  setCopiedUpi(true);
                  setTimeout(() => setCopiedUpi(false), 2000);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 transition-all ${
                  copiedUpi
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-purple-600 hover:bg-purple-700 text-white shadow-xs active:scale-95'
                }`}
                title="Copy UPI ID"
              >
                {copiedUpi ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                    <span>{'Copied!'}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{'Copy'}</span>
                  </>
                )}
              </button>
            </div>

            {/* Instruction Footer */}
            <p className="text-xs text-slate-600 dark:text-[#8FA69C] font-medium leading-relaxed">
              {'Customer can scan this merchant QR code with any UPI app to pay.'}
            </p>

            {/* Confirmation & Done Button */}
            <button
              onClick={() => setShowQrModal(false)}
              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-sm shadow-md transition-all active:scale-[0.99] flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {'Payment Received ✓'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* SALE SUCCESS & PRINT RECEIPT MODAL */}
      {isSuccessModalOpen && lastCompletedSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#131F1B] rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-[#24352F] space-y-4 max-h-[90vh] overflow-y-auto">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center mx-auto border border-emerald-200 dark:border-emerald-800/40">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h3 className="text-xl font-black text-slate-900 dark:text-white">
              {'Sale Recorded Successfully!'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#8FA69C]">
              {'Invoice:'} <b className="text-slate-800 dark:text-white">{lastCompletedSale?.invoice_no}</b>
            </p>
          </div>

          {/* Printable Thermal Receipt Container */}
          <div id="printable-receipt" className="bg-slate-50 dark:bg-[#1A2A25] p-4 rounded-xl border border-dashed border-slate-300 dark:border-[#24352F] font-mono text-xs space-y-2">
            <div className="text-center border-b border-slate-200 dark:border-[#24352F] pb-2 space-y-0.5">
              {hasCustomStoreLogo(activeStore) && (
                <img
                  src={activeStore.logo_url!}
                  alt={activeStore.name}
                  className="w-11 h-11 rounded-xl object-contain mx-auto mb-1 border border-slate-200 dark:border-[#24352F] bg-white p-0.5"
                />
              )}
              <div className="font-bold text-sm text-slate-900 dark:text-white">{activeStore.name || t('shopName')}</div>
              {activeStore.tagline && (
                <div className="text-[10px] text-slate-500 dark:text-[#8FA69C]">{activeStore.tagline}</div>
              )}
              {(activeStore.address || activeStore.city || activeStore.phone) && (
                <div className="text-[10px] text-slate-500 dark:text-[#8FA69C]">
                  {[
                    [activeStore.address, activeStore.city, activeStore.pincode].filter(Boolean).join(', '),
                    activeStore.phone ? `Mo: ${activeStore.phone}` : ''
                  ].filter(Boolean).join(' • ')}
                </div>
              )}
              {(activeStore.gst_number || activeStore.fssai_number) && (
                <div className="text-[10px] text-slate-500 dark:text-[#8FA69C]">
                  {[
                    activeStore.gst_number ? `GSTIN: ${activeStore.gst_number}` : '',
                    activeStore.fssai_number ? `FSSAI: ${activeStore.fssai_number}` : ''
                  ].filter(Boolean).join(' • ')}
                </div>
              )}
            </div>

            <div className="flex justify-between items-center text-[11px] text-slate-700 dark:text-[#E7F0EC] pt-1">
              <span>{'Bill:'} <b className="font-mono text-slate-900 dark:text-white">{lastCompletedSale?.invoice_no}</b></span>
              <span className="font-bold">{formatSaleDate(lastCompletedSale?.created_at, lastCompletedSale?.sale_date)}</span>
            </div>
            <div className="flex justify-between items-center text-[10px] text-slate-500 dark:text-[#8FA69C]">
              <span>{'Counter:'} {lastCompletedSale?.counter_name || (lastCompletedSale?.admin_slot === 2 ? 'Counter 2' : 'Counter 1')}</span>
              <span className="inline-flex items-center gap-1 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                <Clock className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span>{formatSaleTime(lastCompletedSale?.created_at) || '—'}</span>
              </span>
            </div>
            <div className="flex justify-between text-[11px] text-slate-700 dark:text-[#E7F0EC]">
              <span>{t('customerName')}: {lastCompletedSale?.customer_name}</span>
              {lastCompletedSale?.customer_gender && (
                <span className="text-[10px] text-slate-500">
                  {lastCompletedSale.customer_gender === 'Male' ? '👨 ' : lastCompletedSale.customer_gender === 'Female' ? '👩 ' : '🧑 '}
                  {lastCompletedSale.customer_gender} ({lastCompletedSale.customer_age_group || (lastCompletedSale.customer_age ? `${lastCompletedSale.customer_age}y` : '')})
                </span>
              )}
            </div>

            <div className="border-t border-b border-slate-200 dark:border-[#24352F] py-1.5 space-y-1">
              {lastCompletedSale?.items?.map((it: SaleItem, i: number) => {
                const gross = Number(((Number(it.quantity) || 0) * (Number(it.unit_price) || 0)).toFixed(2));
                const itemDisc = typeof it.discount === 'number'
                  ? it.discount
                  : Math.max(0, Number((gross - (Number(it.total_price) || 0)).toFixed(2)));
                return (
                  <div key={i} className="space-y-0.5 text-[11px] text-slate-800 dark:text-[#E7F0EC]">
                    <div className="flex justify-between gap-2">
                      <span className="truncate max-w-[165px]">{it.product_name}</span>
                      <span>{it.quantity} {it.unit} &times; ₹{it.unit_price} = ₹{it.total_price}</span>
                    </div>
                    {itemDisc > 0 && (
                      <div className="text-[10px] text-emerald-700 dark:text-emerald-400 text-right font-semibold">
                        Item Disc: -₹{itemDisc}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="space-y-0.5 text-right font-bold text-xs pt-1 text-slate-900 dark:text-white">
              {lastCompletedSale?.discount > 0 && (
                <div className="text-slate-500 dark:text-[#8FA69C]">{t('discount')} -₹{lastCompletedSale.discount}</div>
              )}
              <div className="text-sm text-emerald-700 dark:text-emerald-400">{t('netAmount')} ₹{lastCompletedSale?.net_amount}</div>
              <div className="text-[10px] font-normal text-slate-500 dark:text-[#8FA69C]">
                {t('paymentMethod')}: {lastCompletedSale?.payment_mode}
                {lastCompletedSale?.payment_mode === 'Online_UPI' && activeStore.upi_id && (
                  <span className="block font-mono text-[9px] text-purple-700 dark:text-purple-400 font-bold">
                    UPI ID: {activeStore.upi_id}
                  </span>
                )}
              </div>
            </div>

            <div className="text-center text-[10px] text-slate-500 dark:text-[#8FA69C] pt-2 border-t border-slate-200 dark:border-[#24352F]">
              {activeStore.bill_footer_note || 'Thank you! Visit again'}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
            <button
              type="button"
              onClick={() => handleViewInvoicePDF(lastCompletedSale)}
              className="py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1A2A25] text-slate-800 dark:text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs border border-slate-300 dark:border-slate-700"
              title="View Invoice PDF"
            >
              <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>{'View'}</span>
            </button>
            <button
              type="button"
              onClick={() => handlePrintInvoicePDF(lastCompletedSale)}
              className="py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs"
              title="Print Invoice"
            >
              <Printer className="w-4 h-4 text-emerald-400" />
              <span>{'Print'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownloadInvoicePDF(lastCompletedSale)}
              className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs"
              title="Download Bill as PDF"
            >
              <Download className="w-4 h-4" />
              <span>{'Bill PDF'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsSuccessModalOpen(false)}
              className="py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-[#1A2A25] dark:hover:bg-[#24352F] text-slate-800 dark:text-white font-bold text-xs"
            >
              {t('nextBill')}
            </button>
          </div>
        </div>
      </div>
    )}

      {/* Continuous POS Barcode Scanner & Slide-to-Billing Modal */}
      <ContinuousPosScannerModal
        isOpen={showBarcodeScanner}
        storeId={activeWorkspace?.store_id || workerProfile?.storeId || activeStore?.id || null}
        storeName={activeStore.name || activeWorkspace?.name || t('shopName')}
        counterName={activeOperator.counter}
        stateName={activeStore.state || activeWorkspace?.state || null}
        businessSettings={activeWorkspace?.settings || null}
        products={products}
        batches={batches}
        cart={cart}
        billDiscount={discount}
        canQuickRegisterProduct={canQuickRegisterProduct}
        onAddProductToCart={(prod, qty) => addToCart(prod, qty ?? 1, { silent: true })}
        onUpdateCartQuantity={updateQuantity}
        onRemoveFromCart={removeFromCart}
        onRequestQuickRegister={(code) => {
          setQuickRegisterBarcode(code);
          setShowQuickRegisterModal(true);
        }}
        onRequestManualSearch={(q) => {
          setSearchQuery(q);
          setMobileTab('products');
        }}
        onSlideToBillingComplete={() => {
          setShowBarcodeScanner(false);
          setMobileTab('cart');
        }}
        onClose={() => setShowBarcodeScanner(false)}
      />

      {/* Quick Register Modal for Unknown Barcodes */}
      {showQuickRegisterModal && quickRegisterBarcode && (
        <QuickProductRegisterModal
          isOpen={showQuickRegisterModal}
          onClose={() => {
            setShowQuickRegisterModal(false);
            setQuickRegisterBarcode(null);
          }}
          barcode={quickRegisterBarcode}
          mode="pos"
          onProductCreated={(createdProd) => {
            addToCart(createdProd, 1);
            setShowQuickRegisterModal(false);
            setQuickRegisterBarcode(null);
            setSearchQuery('');
          }}
        />
      )}

      {/* Click-on-Photo Lightbox + Image URL Viewer & Updater */}
      <ProductImagePreviewModal
        product={previewImageProduct}
        onClose={() => setPreviewImageProduct(null)}
        onImageUpdated={(productId, newUrl) => {
          const nextImg = newUrl || undefined;
          setOnlineSearchResults(prev => prev.map(p => p.id === productId ? { ...p, image_url: nextImg } : p));
          setOnlineSearchedProduct(prev => prev && prev.id === productId ? { ...prev, image_url: nextImg } : prev);
          setPreviewImageProduct(prev => prev && prev.id === productId ? { ...prev, image_url: nextImg } : prev);
        }}
      />

      {/* Brand & Filter Bottom Sheet */}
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
          setSelectedCategory('IN_STOCK');
        }}
        extraOptions={
          <div className="flex items-center justify-between gap-2 flex-wrap">
            {isMobileDevice() && (
              <button
                type="button"
                onClick={async () => {
                  await requestMotionPermission();
                  setShakeToScanEnabled(!shakeToScanEnabled);
                }}
                className={`h-9 px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${
                  shakeToScanEnabled
                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Shake: {shakeToScanEnabled ? 'ON' : 'OFF'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowBrandSheet(false);
                setActiveView('returns');
              }}
              className="h-9 px-3 rounded-xl bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-700 text-xs font-bold flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Customer Returns</span>
            </button>
          </div>
        }
      />

    </div>
  );
};
