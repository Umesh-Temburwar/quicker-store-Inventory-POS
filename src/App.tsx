import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { VolumeX } from 'lucide-react';
import { ViewFallbackSkeleton, DelayedPageLoader } from './components/ui/Skeleton';
import { QLoader } from './components/brand/QLoader';
import { StoreProvider, useStore, VALID_APP_VIEWS, type AppView } from './context/StoreContext';
import { LanguageProvider } from './context/LanguageContext';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SubscriptionProvider, useSubscription } from './context/SubscriptionContext';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { UnsavedChangesProvider, useUnsavedChangesContext } from './components/Settings/hooks/useUnsavedChanges';
import { getEffectiveUserAccess, canAccessView, getDefaultAllowedView } from './lib/permissions';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { NotFoundPage } from './components/brand/NotFoundPage';
import {
  getLegalDocFromLocation,
  getStoredPermissionsConsent,
  OPEN_LEGAL_DOC_EVENT,
  OPEN_PERMISSIONS_MODAL_EVENT,
} from './components/Legal/legalModalsBridge';
import type { LegalDocKey } from './components/Legal/playStoreLegalContent';
import { SplashScreen } from './components/Common/SplashScreen';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { MobileActionBar } from './components/MobileActionBar';
import { MasterSecurityModal } from './components/Auth/MasterSecurityModal';
import { useUnlockTransition, UnlockOverlay } from './components/security/UnlockTransition';
import { NetworkStatusBanner } from './components/Common/NetworkStatusBanner';
import { GlobalShakeDetector } from './components/Common/GlobalShakeDetector';
import { MAIN_SCROLL_CONTAINER_ID } from './utils/scrollUtils';
import { Product } from './types';
import { initNativeApp, isNativePlatform, App as CapacitorApp } from './services/capacitorService';
import { useAppUpdate } from './services/appUpdateService';
import { isBlinkitAlarmRinging, stopBlinkitOrderAlarm, subscribeToBlinkitAlarmState } from './utils/audioChime';

// Lazy-load non-initial routes & heavy modals with safe single-retry chunk reload
const LoginPage = lazyWithRetry(() => import('./components/Auth/LoginPage').then(m => ({ default: m.LoginPage })));
const BrandPreviewPage = lazyWithRetry(() => import('./components/brand/BrandPreviewPage').then(m => ({ default: m.BrandPreviewPage })));
const LoaderPreviewPage = lazyWithRetry(() => import('./components/brand/LoaderPreviewPage').then(m => ({ default: m.LoaderPreviewPage })));
const PlayStoreLegalPage = lazyWithRetry(() => import('./components/Legal/PlayStoreLegalPage').then(m => ({ default: m.PlayStoreLegalPage })));
const LegalDocModal = lazyWithRetry(() => import('./components/Legal/PlayStoreLegalPage').then(m => ({ default: m.LegalDocModal })));
const PermissionsConsentModal = lazyWithRetry(() => import('./components/Legal/PermissionsConsentModal').then(m => ({ default: m.PermissionsConsentModal })));
const DashboardView = lazyWithRetry(() => import('./components/Dashboard/DashboardView').then(m => ({ default: m.DashboardView })));
const WelcomeScreen = lazyWithRetry(() => import('./components/Onboarding/WelcomeScreen').then(m => ({ default: m.WelcomeScreen })));
const BusinessOnboardingWizard = lazyWithRetry(() => import('./components/Onboarding/BusinessOnboardingWizard').then(m => ({ default: m.BusinessOnboardingWizard })));
const WorkspacesPage = lazyWithRetry(() => import('./components/Workspaces/WorkspacesPage').then(m => ({ default: m.WorkspacesPage })));
const BranchSelectScreen = lazyWithRetry(() => import('./components/Workspaces/WorkspaceStatusScreens').then(m => ({ default: m.BranchSelectScreen })));
const SuspendedBusinessScreen = lazyWithRetry(() => import('./components/Workspaces/WorkspaceStatusScreens').then(m => ({ default: m.SuspendedBusinessScreen })));
const NoMembershipScreen = lazyWithRetry(() => import('./components/Workspaces/WorkspaceStatusScreens').then(m => ({ default: m.NoMembershipScreen })));
const SuperAdminNoticeScreen = lazyWithRetry(() => import('./components/Workspaces/WorkspaceStatusScreens').then(m => ({ default: m.SuperAdminNoticeScreen })));
const AddProductModal = lazyWithRetry(() => import('./components/Inventory/AddProductModal').then(m => ({ default: m.AddProductModal })));
const AppDownloadModal = lazyWithRetry(() => import('./components/Common/AppDownloadModal').then(m => ({ default: m.AppDownloadModal })));
const AppUpdateModal = lazyWithRetry(() => import('./components/Common/AppUpdateModal').then(m => ({ default: m.AppUpdateModal })));
const KeyboardShortcutsModal = lazyWithRetry(() => import('./components/Common/KeyboardShortcutsModal').then(m => ({ default: m.KeyboardShortcutsModal })));

// Lazy-load secondary heavy view modules for initial bundle optimization
const BillingCounter = lazyWithRetry(() => import('./components/POS/BillingCounter').then(m => ({ default: m.BillingCounter })));
const ProductList = lazyWithRetry(() => import('./components/Inventory/ProductList').then(m => ({ default: m.ProductList })));
const ReorderNeedsView = lazyWithRetry(() => import('./components/Inventory/ReorderNeedsView').then(m => ({ default: m.ReorderNeedsView })));
const ExpiryDashboard = lazyWithRetry(() => import('./components/Expiry/ExpiryDashboard').then(m => ({ default: m.ExpiryDashboard })));
const PurchaseTracker = lazyWithRetry(() => import('./components/Purchases/PurchaseTracker').then(m => ({ default: m.PurchaseTracker })));
const DamageTracker = lazyWithRetry(() => import('./components/Damages/DamageTracker').then(m => ({ default: m.DamageTracker })));
const KhataBook = lazyWithRetry(() => import('./components/UdharKhata/KhataBook').then(m => ({ default: m.KhataBook })));
const ExpenseTracker = lazyWithRetry(() => import('./components/Expenses/ExpenseTracker').then(m => ({ default: m.ExpenseTracker })));
const ProfitReport = lazyWithRetry(() => import('./components/Analytics/ProfitReport').then(m => ({ default: m.ProfitReport })));
const DailySalesTracker = lazyWithRetry(() => import('./components/Sales/DailySalesTracker').then(m => ({ default: m.DailySalesTracker })));
const ReturnsTracker = lazyWithRetry(() => import('./components/Returns/ReturnsTracker').then(m => ({ default: m.ReturnsTracker })));
const ReturnProductModal = lazyWithRetry(() => import('./components/Returns/ReturnProductModal').then(m => ({ default: m.ReturnProductModal })));
const SettingsPage = lazyWithRetry(() => import('./components/Settings/SettingsPage').then(m => ({ default: m.SettingsPage })));
const ChangeMasterPasscodeModal = lazyWithRetry(() => import('./components/Settings/ChangeMasterPasscodeModal').then(m => ({ default: m.ChangeMasterPasscodeModal })));
const ProductImageManagerModal = lazyWithRetry(() => import('./components/Admin/ProductImageManagerModal').then(m => ({ default: m.ProductImageManagerModal })));
const CategoryPhotoManagerModal = lazyWithRetry(() => import('./components/Admin/CategoryPhotoManagerModal').then(m => ({ default: m.CategoryPhotoManagerModal })));
const BrandLogoManagerModal = lazyWithRetry(() => import('./components/Admin/BrandLogoManagerModal').then(m => ({ default: m.BrandLogoManagerModal })));
const WorkerManagerModal = lazyWithRetry(() => import('./components/Admin/WorkerManagerModal').then(m => ({ default: m.WorkerManagerModal })));
const ImageHealthView = lazyWithRetry(() => import('./components/Admin/ImageHealthView').then(m => ({ default: m.ImageHealthView })));
const BarcodeIntegrationsDashboard = lazyWithRetry(() => import('./components/Admin/BarcodeIntegrationsDashboard').then(m => ({ default: m.BarcodeIntegrationsDashboard })));
const AutomotivePartsView = lazyWithRetry(() => import('./components/Automotive/AutomotivePartsView').then(m => ({ default: m.AutomotivePartsView })));
const SupplierPdfImportView = lazyWithRetry(() => import('./components/SupplierImport/SupplierPdfImportView').then(m => ({ default: m.SupplierPdfImportView })));
const EcommerceOrdersView = lazyWithRetry(() => import('./components/Admin/EcommerceOrdersView').then(m => ({ default: m.EcommerceOrdersView })));
const ManageBusinessPage = lazyWithRetry(() => import('./components/Workspaces/ManageBusinessPage').then(m => ({ default: m.ManageBusinessPage })));
const ManageBranchesPage = lazyWithRetry(() => import('./components/Workspaces/ManageBranchesPage').then(m => ({ default: m.ManageBranchesPage })));
const ManageWorkspacePage = lazyWithRetry(() => import('./components/Workspaces/ManageWorkspacePage').then(m => ({ default: m.ManageWorkspacePage })));
const SupportPage = lazyWithRetry(() => import('./components/Support/SupportPage').then(m => ({ default: m.SupportPage })));
const ActivationCheckout = lazyWithRetry(() => import('./components/Subscription/ActivationCheckout').then(m => ({ default: m.ActivationCheckout })));
const BillingSubscriptionView = lazyWithRetry(() => import('./components/Subscription/BillingSubscriptionView').then(m => ({ default: m.BillingSubscriptionView })));
const BarcodeStockInModal = lazyWithRetry(() => import('./components/Scanner/BarcodeStockInModal').then(m => ({ default: m.BarcodeStockInModal })));
import { useHardwareBarcodeScanner } from './hooks/useHardwareBarcodeScanner';

type WorkspaceScreen =
  | 'app'
  | 'onboarding_welcome'
  | 'onboarding_wizard'
  | 'workspaces'
  | 'branch_select'
  | 'suspended'
  | 'no_membership'
  | 'super_admin';

const MainContent: React.FC<{ isCatchAllNotFound?: boolean }> = ({ isCatchAllNotFound = false }) => {
  const { activeView, setActiveView } = useStore();
  const { role, workerProfile } = useAuth();
  const { guardNavigation } = useUnsavedChangesContext();
  const userAccess = getEffectiveUserAccess(role, workerProfile);

  const [isAddProductOpen, setIsAddProductOpen] = useState(false);
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);
  const [isChangePasscodeOpen, setIsChangePasscodeOpen] = useState(false);
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [returnPrefill, setReturnPrefill] = useState<{ productId?: string; invoiceNo?: string; customerName?: string; customerPhone?: string }>({});
  const [isPhotoDatabaseOpen, setIsPhotoDatabaseOpen] = useState(false);
  const [isCategoryPhotosOpen, setIsCategoryPhotosOpen] = useState(false);
  const [isBrandLogosOpen, setIsBrandLogosOpen] = useState(false);
  const [isWorkerManagerOpen, setIsWorkerManagerOpen] = useState(false);
  const [isAppDownloadOpen, setIsAppDownloadOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [globalScannedBarcode, setGlobalScannedBarcode] = useState<string | null>(null);

  // In-App Remote Update Manager (Automatic update check on startup + manual check in Settings)
  const {
    updateInfo,
    isUpdateModalOpen,
    dismissUpdate,
    checkNow,
    isChecking: isCheckingAppUpdate,
  } = useAppUpdate();

  // Sidebar states: Collapsible on desktop (264px <-> 72px, persisted) and Drawer on mobile
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ydo_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Global USB / Bluetooth scanner fallback when on Dashboard/Operations views outside POS & Inventory
  useHardwareBarcodeScanner({
    enabled:
      ['dashboard', 'reorder', 'expiry', 'purchases', 'damages', 'sales', 'returns'].includes(activeView) &&
      canAccessView('inventory', userAccess) &&
      !globalScannedBarcode &&
      !isAddProductOpen &&
      !isReturnModalOpen &&
      !isPhotoDatabaseOpen &&
      !isCategoryPhotosOpen &&
      !isBrandLogosOpen &&
      !isWorkerManagerOpen &&
      !isChangePasscodeOpen &&
      !isAppDownloadOpen &&
      !isShortcutsOpen &&
      !isUpdateModalOpen &&
      !isMobileSidebarOpen,
    onScan: (code) => {
      if (typeof document !== 'undefined' && document.querySelector('[role="dialog"]')) return;
      setGlobalScannedBarcode(code);
    },
  });

  const handleToggleSidebarCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ydo_sidebar_collapsed', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Enforce strict view access: redirect workers away from unpermitted / Owner-only views immediately
  useEffect(() => {
    if (!canAccessView(activeView, userAccess)) {
      setActiveView(getDefaultAllowedView(userAccess));
    }
  }, [activeView, userAccess, setActiveView]);

  // Global Keyboard Shortcuts (F1, F2, F3, F4) scoped to permitted actions
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        setIsShortcutsOpen((prev) => !prev);
      } else if (e.key === 'F2' && canAccessView('pos', userAccess)) {
        e.preventDefault();
        setActiveView('pos');
      } else if (e.key === 'F3' && (userAccess.hasOwnerUiAccess || userAccess.permissions.inventory_edit)) {
        e.preventDefault();
        setProductToEdit(null);
        setIsAddProductOpen(true);
      } else if (e.key === 'F4' && canAccessView('udhar', userAccess)) {
        e.preventDefault();
        setActiveView('udhar');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setActiveView, userAccess]);

  // Handle hardware / browser Back button when modals or mobile drawers are open
  useEffect(() => {
    const isAnyModalOpen = isAddProductOpen || isChangePasscodeOpen || isReturnModalOpen || isMobileSidebarOpen || isAppDownloadOpen || isPhotoDatabaseOpen || isWorkerManagerOpen || isShortcutsOpen || isUpdateModalOpen;
    if (isAnyModalOpen) {
      window.history.pushState({ modalOpen: true }, '');
      const handleModalPop = () => {
        if (isMobileSidebarOpen) setIsMobileSidebarOpen(false);
        if (isAddProductOpen) { setIsAddProductOpen(false); setProductToEdit(null); }
        if (isChangePasscodeOpen) setIsChangePasscodeOpen(false);
        if (isReturnModalOpen) setIsReturnModalOpen(false);
        if (isAppDownloadOpen) setIsAppDownloadOpen(false);
        if (isPhotoDatabaseOpen) setIsPhotoDatabaseOpen(false);
        if (isWorkerManagerOpen) setIsWorkerManagerOpen(false);
        if (isShortcutsOpen) setIsShortcutsOpen(false);
        if (isUpdateModalOpen) dismissUpdate(true);
      };
      window.addEventListener('popstate', handleModalPop, { once: true });
      return () => {
        window.removeEventListener('popstate', handleModalPop);
      };
    }
  }, [isAddProductOpen, isChangePasscodeOpen, isReturnModalOpen, isMobileSidebarOpen, isAppDownloadOpen, isPhotoDatabaseOpen, isWorkerManagerOpen, isShortcutsOpen, isUpdateModalOpen, dismissUpdate]);

  // Capacitor Android Hardware Back-Button Management & Accidental Exit Prevention
  const lastBackPressTimeRef = useRef<number>(0);
  const [showExitToast, setShowExitToast] = useState(false);
  const [newOrderAlert, setNewOrderAlert] = useState<{ orderNo: string; customer: string; amount: number } | null>(null);
  const [isOrderAlarmRinging, setIsOrderAlarmRinging] = useState<boolean>(() => isBlinkitAlarmRinging());
  const [alarmReason, setAlarmReason] = useState<string>('');

  // Subscribe to persistent Blinkit order siren / alarm
  useEffect(() => {
    return subscribeToBlinkitAlarmState((ringing, reason) => {
      setIsOrderAlarmRinging(ringing);
      if (reason) setAlarmReason(reason);
    });
  }, []);

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail?.order) {
        setNewOrderAlert({
          orderNo: e.detail.order.order_no,
          customer: e.detail.order.customer_name,
          amount: e.detail.order.total_amount,
        });
        setTimeout(() => setNewOrderAlert(null), 20000);
      }
    };
    window.addEventListener('yd_new_online_order_alert', handler);
    return () => window.removeEventListener('yd_new_online_order_alert', handler);
  }, []);

  // Handle direct navigation to Online Orders from OS notifications, Service Worker, or URL hash
  useEffect(() => {
    const handleUrlHashOrNavigation = () => {
      const hash = window.location.hash.toLowerCase();
      if (
        hash.includes('ecommerce-orders') ||
        hash.includes('online-orders') ||
        hash.includes('view=ecommerce-orders')
      ) {
        setActiveView('ecommerce-orders');
      }
    };

    handleUrlHashOrNavigation();
    window.addEventListener('hashchange', handleUrlHashOrNavigation);

    const handleNavEvent = (e: any) => {
      if (e.detail === 'ecommerce-orders' || e.detail?.view === 'ecommerce-orders') {
        setActiveView('ecommerce-orders');
      }
    };
    window.addEventListener('yd_navigate_view', handleNavEvent);

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'NAVIGATE_VIEW' && event.data?.view === 'ecommerce-orders') {
        setActiveView('ecommerce-orders');
      }
    };
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    return () => {
      window.removeEventListener('hashchange', handleUrlHashOrNavigation);
      window.removeEventListener('yd_navigate_view', handleNavEvent);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [setActiveView]);

  useEffect(() => {
    if (!isNativePlatform()) return;

    let toastTimer: ReturnType<typeof setTimeout> | null = null;

    const backListenerPromise = CapacitorApp.addListener('backButton', () => {
      // 1. Close mobile sidebar drawer if open
      if (isMobileSidebarOpen) {
        setIsMobileSidebarOpen(false);
        return;
      }
      // 2. Close any open top-level modals
      if (isAddProductOpen) {
        setIsAddProductOpen(false);
        setProductToEdit(null);
        return;
      }
      if (isReturnModalOpen) {
        setIsReturnModalOpen(false);
        return;
      }
      if (isPhotoDatabaseOpen) {
        setIsPhotoDatabaseOpen(false);
        return;
      }
      if (isWorkerManagerOpen) {
        setIsWorkerManagerOpen(false);
        return;
      }
      if (isChangePasscodeOpen) {
        setIsChangePasscodeOpen(false);
        return;
      }
      if (isAppDownloadOpen) {
        setIsAppDownloadOpen(false);
        return;
      }
      if (isShortcutsOpen) {
        setIsShortcutsOpen(false);
        return;
      }
      if (isUpdateModalOpen) {
        dismissUpdate(true);
        return;
      }

      // 3. Close any active child modal / dialog if open (like BarcodeScannerModal, ImagePreviewModal)
      const closeButton = document.querySelector('[data-dialog-close], button[aria-label="Close"], button[aria-label="close"]') as HTMLButtonElement | null;
      const activeModal = document.querySelector('[role="dialog"]');
      if (activeModal && closeButton) {
        closeButton.click();
        return;
      }

      // 4. If on any secondary view, navigate back to the user's default allowed view
      const defaultView = getDefaultAllowedView(userAccess);
      if (activeView !== defaultView) {
        guardNavigation(() => setActiveView(defaultView));
        return;
      }

      // 5. If already on dashboard, require double-tap within 2000ms to exit app
      const now = Date.now();
      if (now - lastBackPressTimeRef.current < 2000) {
        void CapacitorApp.exitApp();
      } else {
        lastBackPressTimeRef.current = now;
        setShowExitToast(true);
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => setShowExitToast(false), 2000);
      }
    });

    return () => {
      void backListenerPromise.then((handle) => handle.remove());
      if (toastTimer) clearTimeout(toastTimer);
    };
  }, [
    activeView,
    setActiveView,
    isMobileSidebarOpen,
    isAddProductOpen,
    isReturnModalOpen,
    isPhotoDatabaseOpen,
    isWorkerManagerOpen,
    isChangePasscodeOpen,
    isAppDownloadOpen,
    isShortcutsOpen,
    userAccess,
    guardNavigation,
  ]);

  const handleEditProduct = (prod: Product) => {
    setProductToEdit(prod);
    setIsAddProductOpen(true);
  };

  return (
    <div className="h-dvh min-h-screen w-full flex flex-col overflow-hidden bg-[#f8fafc] dark:bg-[#0B1210] text-[#0f172a] dark:text-[#E7F0EC] transition-colors duration-150 selection:bg-emerald-500 selection:text-white">
      {/* Native Double-Tap Exit Notification Toast */}
      {showExitToast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[999999] px-4 py-2 rounded-full bg-slate-900/95 dark:bg-slate-800/95 text-white text-xs font-semibold shadow-2xl border border-slate-700/60 flex items-center gap-2 pointer-events-none animate-view-enter">
          <span>Press back again to exit Inventory &amp; POS Billing</span>
        </div>
      )}
      {/* Global Root-Level Shake-to-Scan Detector across all pages */}
      <GlobalShakeDetector />

      {/* Global Floating Online Order Alert Banner (Blinkit Looping Siren + Instant Accept Link) */}
      {(isOrderAlarmRinging || newOrderAlert) && (
        <div
          onClick={() => {
            setActiveView('ecommerce-orders');
            setNewOrderAlert(null);
          }}
          className={`fixed top-18 right-3 sm:right-6 z-[999999] max-w-sm sm:max-w-md p-3 sm:p-4 rounded-2xl shadow-2xl border-2 border-white/60 flex items-center justify-between gap-3 cursor-pointer transition-all ${
            isOrderAlarmRinging
              ? 'bg-gradient-to-r from-rose-600 via-amber-600 to-rose-700 text-white animate-bounce ring-4 ring-rose-500/30'
              : 'bg-gradient-to-r from-emerald-600 to-teal-700 text-white animate-view-enter'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-2xl sm:text-3xl shrink-0 animate-pulse">
              {isOrderAlarmRinging ? '🚨' : '🛍️'}
            </span>
            <div className="min-w-0">
              <p className="font-black text-xs sm:text-sm text-white flex items-center gap-1.5 truncate">
                {isOrderAlarmRinging ? '🚨 नया ऑर्डर स्वीकार करें!' : '🛍️ नया ऑनलाइन ऑर्डर!'}
                {newOrderAlert && <span className="text-[11px] font-bold opacity-90">#{newOrderAlert.orderNo}</span>}
              </p>
              <p className="text-[11px] sm:text-xs text-white/90 font-medium truncate">
                {newOrderAlert
                  ? `${newOrderAlert.customer} • ₹${newOrderAlert.amount} (ऑर्डर देखने हेतु टैप करें)`
                  : alarmReason || 'ऑर्डर स्वीकार करने हेतु यहाँ क्लिक करें'}
              </p>
            </div>
          </div>
          {isOrderAlarmRinging && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                stopBlinkitOrderAlarm();
              }}
              className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-rose-700 font-bold text-xs flex items-center gap-1 shadow-md shrink-0 cursor-pointer active:scale-95 transition"
              title="घंटी बंद करें"
            >
              <VolumeX className="w-3.5 h-3.5 text-rose-700" />
              <span>🔕 Mute</span>
            </button>
          )}
        </div>
      )}

      {/* Top Header (Fixed 64px, nothing clipped or overflowing) */}
      <Navbar
        onOpenSettings={canAccessView('settings', userAccess) ? () => setActiveView('settings') : undefined}
        onOpenHelp={() => setIsShortcutsOpen(true)}
        onOpenPhotoDatabase={canAccessView('photo-db', userAccess) ? () => setIsPhotoDatabaseOpen(true) : undefined}
        onOpenAppDownload={userAccess.hasOwnerUiAccess ? () => setIsAppDownloadOpen(true) : undefined}
        isSidebarCollapsed={isSidebarCollapsed}
        onToggleSidebarCollapse={handleToggleSidebarCollapse}
        onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
        isMobileSidebarOpen={isMobileSidebarOpen}
      />

      {/* Main Workspace with Sidebar & Content */}
      <div className="flex-1 flex overflow-hidden max-w-[1440px] w-full mx-auto min-h-0">
        {/* Sidebar: 264px / 72px rail on desktop, drawer on mobile */}
        <Sidebar
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={handleToggleSidebarCollapse}
          isMobileOpen={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          onOpenAppDownload={userAccess.hasOwnerUiAccess ? () => setIsAppDownloadOpen(true) : undefined}
          onOpenSettings={canAccessView('settings', userAccess) ? () => setActiveView('settings') : undefined}
          onOpenHelp={() => setIsShortcutsOpen(true)}
          onOpenPhotoDatabase={canAccessView('photo-db', userAccess) ? () => setIsPhotoDatabaseOpen(true) : undefined}
          onOpenChangePasscode={userAccess.hasOwnerUiAccess ? () => setIsChangePasscodeOpen(true) : undefined}
        />

        {/* Main Content Area - padding lives on the inner wrapper so sticky bars pin flush at scrollport top (y = 0) with zero gap */}
        <main
          id={MAIN_SCROLL_CONTAINER_ID}
          className="flex-1 h-full min-w-0 overflow-y-auto scroll-smooth overscroll-y-auto relative"
        >
          <div className="w-full px-2.5 sm:px-6 pt-2.5 sm:pt-6 pb-32 sm:pb-28 lg:pb-6">
            {isCatchAllNotFound ? (
              <NotFoundPage
                fullScreen={false}
                onNavigateHome={() => {
                  const defaultView = getDefaultAllowedView(userAccess);
                  setActiveView(defaultView);
                  window.history.replaceState({ view: defaultView }, '', `/#/${defaultView}`);
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }}
              />
            ) : (
            <Suspense fallback={<DelayedPageLoader label="Loading module" />}>
              <div key={activeView} className="w-full animate-view-enter">
              {activeView === 'dashboard' && canAccessView('dashboard', userAccess) && (
                <DashboardView
                  onOpenAddProduct={() => {
                    setProductToEdit(null);
                    setIsAddProductOpen(true);
                  }}
                />
              )}

              {activeView === 'pos' && canAccessView('pos', userAccess) && <BillingCounter />}

              {activeView === 'sales' && canAccessView('sales', userAccess) && <DailySalesTracker />}

              {activeView === 'inventory' && canAccessView('inventory', userAccess) && (
                <ProductList
                  onOpenAddProduct={() => {
                    setProductToEdit(null);
                    setIsAddProductOpen(true);
                  }}
                  onEditProduct={handleEditProduct}
                />
              )}

              {activeView === 'reorder' && canAccessView('reorder', userAccess) && <ReorderNeedsView />}

              {activeView === 'expiry' && canAccessView('expiry', userAccess) && <ExpiryDashboard />}

              {activeView === 'purchases' && canAccessView('purchases', userAccess) && <PurchaseTracker />}

              {activeView === 'damages' && canAccessView('damages', userAccess) && <DamageTracker />}

              {activeView === 'udhar' && canAccessView('udhar', userAccess) && <KhataBook />}

              {activeView === 'expenses' && canAccessView('expenses', userAccess) && <ExpenseTracker />}

              {activeView === 'analytics' && canAccessView('analytics', userAccess) && <ProfitReport />}

              {activeView === 'billing' && canAccessView('billing', userAccess) && <BillingSubscriptionView />}

              {activeView === 'returns' && canAccessView('returns', userAccess) && (
                <ReturnsTracker
                  onOpenReturnModal={() => {
                    setReturnPrefill({});
                    setIsReturnModalOpen(true);
                  }}
                />
              )}

              {activeView === 'settings' && canAccessView('settings', userAccess) && (
                <SettingsPage
                  onOpenChangePasscode={() => setIsChangePasscodeOpen(true)}
                  onOpenPhotoDatabase={() => setIsPhotoDatabaseOpen(true)}
                  onOpenCategoryPhotos={() => setIsCategoryPhotosOpen(true)}
                  onOpenBrandLogos={() => setIsBrandLogosOpen(true)}
                  onOpenWorkerManager={() => setIsWorkerManagerOpen(true)}
                  onOpenImageHealth={() => setActiveView('image-health')}
                  onOpenBarcodeIntegrations={() => setActiveView('barcode-integrations')}
                  onOpenAppDownload={() => setIsAppDownloadOpen(true)}
                  onCheckAppUpdate={() => checkNow(true)}
                  isCheckingAppUpdate={isCheckingAppUpdate}
                />
              )}

              {activeView === 'image-health' && canAccessView('image-health', userAccess) && <ImageHealthView />}
              {activeView === 'barcode-integrations' && canAccessView('barcode-integrations', userAccess) && <BarcodeIntegrationsDashboard />}
              {activeView === 'automotive-parts' && canAccessView('automotive-parts', userAccess) && <AutomotivePartsView />}
              {activeView === 'supplier-pdf-import' && canAccessView('supplier-pdf-import', userAccess) && <SupplierPdfImportView />}
              {activeView === 'ecommerce-orders' && canAccessView('ecommerce-orders', userAccess) && <EcommerceOrdersView />}
              {activeView === 'manage-business' && canAccessView('manage-business', userAccess) && <ManageBusinessPage />}
              {activeView === 'manage-branches' && canAccessView('manage-branches', userAccess) && <ManageBranchesPage />}
              {activeView === 'manage-workspace' && canAccessView('manage-workspace', userAccess) && <ManageWorkspacePage />}
              {activeView === 'support' && canAccessView('support', userAccess) && (
                <SupportPage onOpenAppDownload={() => setIsAppDownloadOpen(true)} />
              )}
            </div>
          </Suspense>
            )}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (PWA / App Navigation) */}
      <MobileActionBar
        onOpenAddProduct={() => {
          setProductToEdit(null);
          setIsAddProductOpen(true);
        }}
        onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
        isMobileSidebarOpen={isMobileSidebarOpen}
      />

      {/* Modals with Suspense (loaded strictly on demand so startup stays fast) */}
      {isAddProductOpen && (
        <Suspense fallback={null}>
          <AddProductModal
            isOpen={isAddProductOpen}
            onClose={() => {
              setIsAddProductOpen(false);
              setProductToEdit(null);
            }}
            productToEdit={productToEdit}
          />
        </Suspense>
      )}

      <Suspense fallback={null}>
        {isChangePasscodeOpen && (
          <ChangeMasterPasscodeModal
            isOpen={isChangePasscodeOpen}
            onClose={() => setIsChangePasscodeOpen(false)}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {isPhotoDatabaseOpen && (
          <ProductImageManagerModal
            isOpen={isPhotoDatabaseOpen}
            onClose={() => setIsPhotoDatabaseOpen(false)}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {isCategoryPhotosOpen && (
          <CategoryPhotoManagerModal
            isOpen={isCategoryPhotosOpen}
            onClose={() => setIsCategoryPhotosOpen(false)}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {isBrandLogosOpen && (
          <BrandLogoManagerModal
            isOpen={isBrandLogosOpen}
            onClose={() => setIsBrandLogosOpen(false)}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {isWorkerManagerOpen && (
          <WorkerManagerModal
            isOpen={isWorkerManagerOpen}
            onClose={() => setIsWorkerManagerOpen(false)}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {isReturnModalOpen && (
          <ReturnProductModal
            onClose={() => setIsReturnModalOpen(false)}
            prefillProductId={returnPrefill.productId}
            prefillInvoiceNo={returnPrefill.invoiceNo}
            prefillCustomerName={returnPrefill.customerName}
            prefillCustomerPhone={returnPrefill.customerPhone}
          />
        )}
      </Suspense>

      {/* Mobile Application Download & PWA Install Popup */}
      {isAppDownloadOpen && (
        <Suspense fallback={null}>
          <AppDownloadModal
            isOpen={isAppDownloadOpen}
            onClose={() => setIsAppDownloadOpen(false)}
          />
        </Suspense>
      )}

      {/* Help & Keyboard Shortcuts Guide Modal (F1) */}
      {isShortcutsOpen && (
        <Suspense fallback={null}>
          <KeyboardShortcutsModal
            isOpen={isShortcutsOpen}
            onClose={() => setIsShortcutsOpen(false)}
            onOpenSupport={() => setActiveView('support')}
          />
        </Suspense>
      )}

      {/* Global USB / Bluetooth Scanner Quick Stock-In Modal (outside POS & Inventory) */}
      {globalScannedBarcode && (
        <Suspense fallback={null}>
          <BarcodeStockInModal
            isOpen={Boolean(globalScannedBarcode)}
            initialBarcode={globalScannedBarcode}
            onClose={() => setGlobalScannedBarcode(null)}
            onSuccess={() => setGlobalScannedBarcode(null)}
          />
        </Suspense>
      )}

      {/* Support is reachable from Settings and the Dashboard quick actions */}

      {/* Remote In-App Update Popup Modal (Auto on startup + Manual check in Settings) */}
      {isUpdateModalOpen && (
        <Suspense fallback={null}>
          <AppUpdateModal
            isOpen={isUpdateModalOpen}
            onClose={dismissUpdate}
            updateInfo={updateInfo}
          />
        </Suspense>
      )}
    </div>
  );
};

const AppRoot: React.FC = () => {
  const { user, isSecurityUnlocked, isLoading, confirmSecurityUnlock, role, workerProfile } = useAuth();
  const { needsCheckout } = useSubscription();
  const { screenMode, routeDecision, envelope } = useWorkspace();
  const [isSplashComplete, setIsSplashComplete] = useState(false);
  const handleSplashFinished = useCallback(() => setIsSplashComplete(true), []);
  const [workspaceWaitTimedOut, setWorkspaceWaitTimedOut] = useState(false);

  const userAccess = getEffectiveUserAccess(role, workerProfile);
  // Only owners can be blocked by the subscription checkout gate; workers inherit access.
  const showCheckoutGate = userAccess.hasOwnerUiAccess && needsCheckout;

  // An existing business membership is the authoritative signal that the user
  // already belongs to a workspace; it protects active users from being bounced
  // into onboarding if the workspace envelope load degrades (offline / RPC error).
  const hasExistingBusiness = Boolean(workerProfile?.storeId);
  const isResolvingWorkspaces = Boolean(user) && !envelope && !workspaceWaitTimedOut;

  // Safety ceiling so a slow/stalled workspace call can never trap users on a loader
  useEffect(() => {
    if (!user || envelope) {
      setWorkspaceWaitTimedOut(false);
      return;
    }
    const timer = window.setTimeout(() => setWorkspaceWaitTimedOut(true), 6000);
    return () => window.clearTimeout(timer);
  }, [user, envelope]);

  const workspaceScreen: WorkspaceScreen = (() => {
    if (!user || !isSecurityUnlocked) return 'app';
    // Explicit, user-driven navigation always wins.
    if (screenMode === 'onboarding_welcome') return 'onboarding_welcome';
    if (screenMode === 'onboarding_wizard') return 'onboarding_wizard';
    if (screenMode === 'workspaces') return 'workspaces';
    if (screenMode === 'branch_select') return 'branch_select';
    if (screenMode === 'dashboard') return 'app';
    // `auto`: follow the deterministic Smart Post-Login Routing decision.
    if (!routeDecision) return 'app';
    const dest = routeDecision.destination;
    if (dest === 'suspended') return 'suspended';
    if (dest === 'super_admin') return 'super_admin';
    // Workers always land directly in their assigned business/branch.
    if (userAccess.isWorkerAccount) return 'app';
    if (dest === 'onboarding_welcome') return hasExistingBusiness ? 'app' : 'onboarding_welcome';
    if (dest === 'onboarding_resume') return hasExistingBusiness ? 'app' : 'onboarding_wizard';
    if (dest === 'no_membership') return hasExistingBusiness ? 'app' : 'no_membership';
    if (dest === 'workspaces') return 'workspaces';
    if (dest === 'branch_select') return 'branch_select';
    return 'app';
  })();

  const [routeTick, setRouteTick] = useState(0);
  const [activeLegalModalDoc, setActiveLegalModalDoc] = useState<LegalDocKey | null>(null);
  const [permissionsModalState, setPermissionsModalState] = useState<{
    open: boolean;
    firstRun: boolean;
  }>({ open: false, firstRun: true });
  const firstRunCheckedRef = useRef(false);

  useEffect(() => {
    const syncRoute = () => setRouteTick((t) => t + 1);
    const onOpenLegal = (e: Event) => {
      const custom = e as CustomEvent<LegalDocKey>;
      setActiveLegalModalDoc(custom.detail || 'privacy');
    };
    const onOpenPermissions = () => {
      setPermissionsModalState({ open: true, firstRun: false });
    };

    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    window.addEventListener(OPEN_LEGAL_DOC_EVENT, onOpenLegal);
    window.addEventListener(OPEN_PERMISSIONS_MODAL_EVENT, onOpenPermissions);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener(OPEN_LEGAL_DOC_EVENT, onOpenLegal);
      window.removeEventListener(OPEN_PERMISSIONS_MODAL_EVENT, onOpenPermissions);
    };
  }, []);

  void routeTick;
  const rawPathname = typeof window !== 'undefined' ? window.location.pathname.replace(/\/+$/, '') || '/' : '/';
  const rawHash = typeof window !== 'undefined' ? window.location.hash : '';
  const legalDocRoute = getLegalDocFromLocation();
  const isBrandPreviewRoute =
    rawPathname === '/brand/preview' ||
    rawHash === '#/brand/preview' ||
    rawHash.startsWith('#/brand/preview?');
  const isLoaderPreviewRoute =
    rawPathname === '/brand/loader' ||
    rawHash === '#/brand/loader' ||
    rawHash.startsWith('#/brand/loader?');
  const hashViewCandidate = rawHash.startsWith('#/')
    ? rawHash.replace(/^#\//, '').split('?')[0]
    : '';
  const isUnknownHashRoute =
    Boolean(hashViewCandidate) &&
    !isBrandPreviewRoute &&
    !isLoaderPreviewRoute &&
    !VALID_APP_VIEWS.includes(hashViewCandidate as AppView);

  const isNotFoundRoute =
    (rawPathname !== '/' &&
      rawPathname !== '/index.html' &&
      rawPathname !== '/onboarding/business' &&
      rawPathname !== '/workspaces' &&
      rawPathname !== '/confirm-email' &&
      rawPathname !== '/reset-password' &&
      !rawPathname.startsWith('/brand/preview') &&
      !rawPathname.startsWith('/brand/loader') &&
      !legalDocRoute) ||
    isUnknownHashRoute;

  // Show the Permission & Consent disclosure popup once, AFTER the user signs in and enters the app
  useEffect(() => {
    if (firstRunCheckedRef.current) return;
    if (!isSplashComplete || !user || !isSecurityUnlocked) return;
    if (showCheckoutGate) return;
    if (isBrandPreviewRoute || isLoaderPreviewRoute || legalDocRoute || isNotFoundRoute) return;
    firstRunCheckedRef.current = true;

    if (!getStoredPermissionsConsent()) {
      const timer = window.setTimeout(() => {
        setPermissionsModalState({ open: true, firstRun: true });
      }, 320);
      return () => window.clearTimeout(timer);
    }
  }, [
    isSplashComplete,
    user,
    isSecurityUnlocked,
    showCheckoutGate,
    isBrandPreviewRoute,
    isLoaderPreviewRoute,
    legalDocRoute,
    isNotFoundRoute,
  ]);

  // Initialize native status bar and splash screen on startup
  useEffect(() => {
    void initNativeApp();
  }, []);

  const { phase, play, reset } = useUnlockTransition(() => {
    confirmSecurityUnlock();
  });

  const prevUnlockedRef = useRef(isSecurityUnlocked);
  useEffect(() => {
    if (!user || (prevUnlockedRef.current && !isSecurityUnlocked)) {
      reset();
    }
    prevUnlockedRef.current = isSecurityUnlocked;
  }, [user, isSecurityUnlocked, reset]);

  if (isBrandPreviewRoute) {
    return (
      <Suspense fallback={<QLoader variant="page" size="lg" label="Loading preview" />}>
        <BrandPreviewPage />
      </Suspense>
    );
  }

  if (isLoaderPreviewRoute) {
    return (
      <Suspense fallback={<QLoader variant="page" size="lg" label="Loading preview" />}>
        <LoaderPreviewPage />
      </Suspense>
    );
  }

  if (legalDocRoute) {
    return (
      <>
        <Suspense fallback={<QLoader variant="page" size="lg" label="Loading legal documents" />}>
          <PlayStoreLegalPage
            initialDoc={legalDocRoute}
            onBackHome={() => {
              if (typeof window !== 'undefined') {
                window.history.pushState(null, '', '/');
                setRouteTick((t) => t + 1);
              }
            }}
            onOpenPermissionsManager={() =>
              setPermissionsModalState({ open: true, firstRun: false })
            }
          />
        </Suspense>
        {permissionsModalState.open && (
          <Suspense fallback={null}>
            <PermissionsConsentModal
              isOpen={permissionsModalState.open}
              isFirstRun={permissionsModalState.firstRun}
              onClose={() => setPermissionsModalState((prev) => ({ ...prev, open: false }))}
              onOpenLegalDoc={(doc) => setActiveLegalModalDoc(doc)}
            />
          </Suspense>
        )}
        {Boolean(activeLegalModalDoc) && (
          <Suspense fallback={null}>
            <LegalDocModal
              isOpen={Boolean(activeLegalModalDoc)}
              docKey={activeLegalModalDoc || 'privacy'}
              onClose={() => setActiveLegalModalDoc(null)}
              onSelectDoc={(doc) => setActiveLegalModalDoc(doc)}
              onOpenPermissionsManager={() =>
                setPermissionsModalState({ open: true, firstRun: false })
              }
            />
          </Suspense>
        )}
      </>
    );
  }

  if (isNotFoundRoute) {
    if (user && isSecurityUnlocked && !isLoading) {
      return (
        <>
          <NetworkStatusBanner />
          <div className="h-dvh min-h-screen w-full overflow-hidden">
            <MainContent isCatchAllNotFound />
          </div>
        </>
      );
    }
    return <NotFoundPage fullScreen />;
  }

  return (
    <>
      {/* Live offline/online network status alert */}
      <NetworkStatusBanner />

      {/* Crisp opening splash screen — exits immediately on warm reloads */}
      {!isSplashComplete && (
        <SplashScreen
          isAppReady={!isLoading}
          onFinished={handleSplashFinished}
          minDurationMs={220}
        />
      )}

      {/* Render underlying views: Only authorized Owner and Admin users can enter */}
      {isSplashComplete && (
        isLoading ? (
          <QLoader variant="page" size="lg" label="Restoring session" />
        ) : !user ? (
          <Suspense fallback={<QLoader variant="page" size="lg" label="Loading sign in" />}>
            <LoginPage />
          </Suspense>
        ) : (
          <>
            {isSecurityUnlocked ? (
              showCheckoutGate ? (
                <Suspense fallback={<QLoader variant="page" size="lg" label="Opening secure checkout" />}>
                  <ActivationCheckout />
                </Suspense>
              ) : isResolvingWorkspaces ? (
                <QLoader variant="page" size="lg" label="Loading your workspaces" />
              ) : workspaceScreen === 'onboarding_welcome' ? (
                <Suspense fallback={<QLoader variant="page" size="lg" label="Opening onboarding" />}>
                  <WelcomeScreen />
                </Suspense>
              ) : workspaceScreen === 'onboarding_wizard' ? (
                <Suspense fallback={<QLoader variant="page" size="lg" label="Opening business setup" />}>
                  <BusinessOnboardingWizard />
                </Suspense>
              ) : workspaceScreen === 'workspaces' ? (
                <Suspense fallback={<QLoader variant="page" size="lg" label="Loading businesses" />}>
                  <WorkspacesPage />
                </Suspense>
              ) : workspaceScreen === 'branch_select' ? (
                <Suspense fallback={<QLoader variant="page" size="lg" label="Loading branches" />}>
                  <BranchSelectScreen />
                </Suspense>
              ) : workspaceScreen === 'suspended' ? (
                <Suspense fallback={<QLoader variant="page" size="lg" label="Checking workspace" />}>
                  <SuspendedBusinessScreen />
                </Suspense>
              ) : workspaceScreen === 'no_membership' ? (
                <Suspense fallback={<QLoader variant="page" size="lg" label="Checking access" />}>
                  <NoMembershipScreen />
                </Suspense>
              ) : workspaceScreen === 'super_admin' ? (
                <Suspense fallback={<QLoader variant="page" size="lg" label="Checking access" />}>
                  <SuperAdminNoticeScreen />
                </Suspense>
              ) : (
                <div className="h-dvh min-h-screen w-full overflow-hidden">
                  <MainContent />
                </div>
              )
            ) : (
              /* Dedicated secure lock screen — main dashboard never renders underneath while locked */
              <MasterSecurityModal isOpen={true} onVerified={play} />
            )}
            <UnlockOverlay phase={phase} />
          </>
        )
      )}

      {/* First-Time Permissions & Legal Disclosure Modal + Legal Document Viewer */}
      {permissionsModalState.open && (
        <Suspense fallback={null}>
          <PermissionsConsentModal
            isOpen={permissionsModalState.open}
            isFirstRun={permissionsModalState.firstRun}
            onClose={() => setPermissionsModalState((prev) => ({ ...prev, open: false }))}
            onOpenLegalDoc={(doc) => setActiveLegalModalDoc(doc)}
          />
        </Suspense>
      )}

      {Boolean(activeLegalModalDoc) && (
        <Suspense fallback={null}>
          <LegalDocModal
            isOpen={Boolean(activeLegalModalDoc)}
            docKey={activeLegalModalDoc || 'privacy'}
            onClose={() => setActiveLegalModalDoc(null)}
            onSelectDoc={(doc) => setActiveLegalModalDoc(doc)}
            onOpenPermissionsManager={() =>
              setPermissionsModalState({ open: true, firstRun: false })
            }
          />
        </Suspense>
      )}
    </>
  );
};

export function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <SubscriptionProvider>
            <WorkspaceProvider>
              <StoreProvider>
                <UnsavedChangesProvider>
                  <AppRoot />
                </UnsavedChangesProvider>
              </StoreProvider>
            </WorkspaceProvider>
          </SubscriptionProvider>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}

export default App;
