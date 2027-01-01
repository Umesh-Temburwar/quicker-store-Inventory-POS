import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Logo } from './brand/Logo';
import { hasCustomStoreLogo, useActiveStoreProfile } from '../services/storeProfileService';
import { useStore, AppView } from '../context/StoreContext';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { useUnsavedChangesContext } from './Settings/hooks/useUnsavedChanges';
import { getEffectiveUserAccess, canAccessView, getDefaultAllowedView, getWorkerDisplayRole } from '../lib/permissions';
import { MAIN_SCROLL_CONTAINER_ID } from '../utils/scrollUtils';
import {
  House,
  ShoppingCart,
  Package,
  AlertCircle,
  ReceiptIndianRupee,
  Truck,
  PackageX,
  RotateCcw,
  BookOpen,
  Fuel,
  BadgeIndianRupee,
  TrendingUp,
  ShieldAlert,
  X,
  Camera,
  Settings,
  LogOut,
  Check,
  ChevronDown,
  ChevronsUpDown,
  PanelLeftClose,
  PanelLeft,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ShoppingBag,
  HelpCircle,
  Building2,
  Plus,
  Wrench,
  Globe,
} from 'lucide-react';

interface SidebarProps {
  isCollapsed: boolean;
  onToggleCollapse?: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenAppDownload?: () => void;
  onOpenSettings?: () => void;
  onOpenHelp?: () => void;
  onOpenPhotoDatabase?: () => void;
  onOpenChangePasscode?: () => void;
}

type GroupKey = 'main' | 'inventory' | 'accounts';

interface SidebarNavItem {
  id: AppView | 'photo-db';
  label: string;
  tooltip?: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeCount?: number;
  badgeTone?: 'danger' | 'warning';
  group: GroupKey;
  onClick?: () => void;
}

const GROUPS_STORAGE_KEY = 'ydo_sidebar_groups_v1';
const HIDE_AMOUNTS_STORAGE_KEY = 'ydo_sidebar_hide_amounts_v1';

const getGroupForView = (view: AppView): GroupKey => {
  if (view === 'dashboard' || view === 'sales' || view === 'pos' || view === 'ecommerce-orders') return 'main';
  if (view === 'udhar' || view === 'expenses' || view === 'analytics' || view === 'billing') return 'accounts';
  return 'inventory';
};

const formatBadgeCount = (count: number): string => (count > 99 ? '99+' : String(count));

export const Sidebar: React.FC<SidebarProps> = ({
  isCollapsed,
  onToggleCollapse,
  isMobileOpen,
  onCloseMobile,
  onOpenPhotoDatabase,
  onOpenHelp
}) => {
  const { activeView, setActiveView, metrics } = useStore();
  const { guardNavigation } = useUnsavedChangesContext();
  const { t, tr } = useLanguage();
  const activeStore = useActiveStoreProfile();
  const { user, role, workerProfile, setRole, signOut, avatarUrl, ownerAvatarUrl } = useAuth();
  const { workspaces, activeWorkspace, isSwitching, switchWorkspace, openWorkspacesPage, openOnboardingWizard } = useWorkspace();

  // Collapsible group state persisted in localStorage
  // Default: all open on desktop (>=1024px); only active route's group open on mobile
  const [openGroups, setOpenGroups] = useState<Record<GroupKey, boolean>>(() => {
    try {
      const saved = localStorage.getItem(GROUPS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<Record<GroupKey, boolean>>;
        if (
          typeof parsed.main === 'boolean' &&
          typeof parsed.inventory === 'boolean' &&
          typeof parsed.accounts === 'boolean'
        ) {
          return {
            main: parsed.main,
            inventory: parsed.inventory,
            accounts: parsed.accounts
          };
        }
      }
    } catch {
      // ignore storage errors
    }

    const isDesktop = typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
    if (isDesktop) {
      return { main: true, inventory: true, accounts: true };
    }
    const activeGroup = getGroupForView(activeView);
    return {
      main: activeGroup === 'main',
      inventory: activeGroup === 'inventory',
      accounts: activeGroup === 'accounts'
    };
  });

  // Counter privacy toggle for summary amounts (remembered in localStorage)
  const [hideAmounts, setHideAmounts] = useState<boolean>(() => {
    try {
      return localStorage.getItem(HIDE_AMOUNTS_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Profile popover + Sign Out confirm state
  const [isProfilePopoverOpen, setIsProfilePopoverOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const profilePopoverRef = useRef<HTMLDivElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  const toggleGroup = (key: GroupKey) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleHideAmounts = (e: React.MouseEvent) => {
    e.stopPropagation();
    setHideAmounts((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HIDE_AMOUNTS_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Ensure active route's group is open when navigating & auto-close mobile drawer on route change
  const prevActiveViewRef = useRef<AppView>(activeView);
  useEffect(() => {
    if (prevActiveViewRef.current !== activeView) {
      prevActiveViewRef.current = activeView;
      if (isMobileOpen) {
        onCloseMobile();
      }
    }
    if (activeView === 'settings' || activeView === 'pos') return;
    const activeGroup = getGroupForView(activeView);
    setOpenGroups((prev) => (prev[activeGroup] ? prev : { ...prev, [activeGroup]: true }));
  }, [activeView, isMobileOpen, onCloseMobile]);

  // Lock body scroll while mobile drawer is open
  useEffect(() => {
    if (!isMobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isMobileOpen]);

  // Close profile popover on outside click
  useEffect(() => {
    if (!isProfilePopoverOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (profilePopoverRef.current && !profilePopoverRef.current.contains(e.target as Node)) {
        setIsProfilePopoverOpen(false);
        setConfirmSignOut(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isProfilePopoverOpen]);

  // Escape key closes profile popover first, then mobile drawer
  useEffect(() => {
    if (!isProfilePopoverOpen && !isMobileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isProfilePopoverOpen) {
        setIsProfilePopoverOpen(false);
        setConfirmSignOut(false);
      } else if (isMobileOpen) {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isProfilePopoverOpen, isMobileOpen, onCloseMobile]);

  const currentUserName =
    typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
      ? user.user_metadata.full_name.trim()
      : role === 'Owner'
      ? 'Shop Owner'
      : 'Store Worker';

  const isOwnerUser =
    workerProfile !== null
      ? workerProfile.isStoreOwner
      : !user?.email ||
        user.user_metadata?.role === 'Owner' ||
        role === 'Owner';

  const userAccess = useMemo(
    () => getEffectiveUserAccess(role, workerProfile),
    [role, workerProfile]
  );

  const expiringActionCount =
    (metrics.expiredBatchesCount || 0) +
    (metrics.expiringTodayBatchesCount || 0) +
    (metrics.expiringTomorrowBatchesCount || 0) +
    (metrics.expiring3DaysBatchesCount || 0);

  const navItems: SidebarNavItem[] = useMemo(() => {
    const items: SidebarNavItem[] = [
      // GROUP 1: OPERATIONS
      {
        id: 'dashboard',
        label: t('dashboard'),
        icon: House,
        group: 'main'
      },
      {
        id: 'sales',
        label: t('dailySalesNav'),
        icon: ReceiptIndianRupee,
        group: 'main'
      },
      {
        id: 'ecommerce-orders',
        label: t('onlineOrdersNav') || 'Online Orders',
        tooltip: 'Online Customer Orders & Dispatch',
        icon: ShoppingBag,
        badgeCount: (metrics.pendingOnlineOrdersCount && metrics.pendingOnlineOrdersCount > 0) ? metrics.pendingOnlineOrdersCount : undefined,
        badgeTone: 'warning',
        group: 'main'
      },

      // GROUP 2: INVENTORY & BUY (daily-use first, rare items last)
      {
        id: 'inventory',
        label: t('inventoryNav'),
        icon: Package,
        group: 'inventory'
      },
      {
        id: 'purchases',
        label: t('purchasesNav'),
        icon: Truck,
        group: 'inventory'
      },
      {
        id: 'supplier-pdf-import',
        label: 'Supplier PDF & Tally',
        tooltip: 'Supplier PDF Import & Tally Stock Entry',
        icon: FileSpreadsheet,
        group: 'inventory'
      },
      {
        id: 'automotive-parts',
        label: 'Auto Spare Parts',
        tooltip: 'Automotive Barcode, OEM & VIN Lookup',
        icon: Wrench,
        group: 'inventory'
      },
      {
        id: 'barcode-integrations',
        label: 'Universal Barcode Search',
        tooltip: 'Global Catalogue & External Barcode Databases',
        icon: Globe,
        group: 'inventory'
      },
      {
        id: 'expiry',
        label: t('expiryNav'),
        icon: ShieldAlert,
        badgeCount: expiringActionCount > 0 ? expiringActionCount : undefined,
        badgeTone: metrics.expiredBatchesCount > 0 ? 'danger' : 'warning',
        group: 'inventory'
      },
      {
        id: 'reorder',
        label: t('stockNeedNav'),
        icon: AlertCircle,
        badgeCount: metrics.lowStockCount > 0 ? metrics.lowStockCount : undefined,
        badgeTone: 'danger',
        group: 'inventory'
      },
      {
        id: 'damages',
        label: t('damagesNav'),
        icon: PackageX,
        group: 'inventory'
      },
      {
        id: 'returns',
        label: t('returnsNav'),
        icon: RotateCcw,
        group: 'inventory'
      }
    ];

    if (onOpenPhotoDatabase) {
      items.push({
        id: 'photo-db',
        label: 'Photo Database',
        tooltip: 'Photo Database (Images & Barcodes)',
        icon: Camera,
        group: 'inventory',
        onClick: onOpenPhotoDatabase
      });
    }

    // GROUP 3: ACCOUNTS & REPORTS
    items.push(
      {
        id: 'udhar',
        label: t('udharNav'),
        icon: BookOpen,
        group: 'accounts'
      },
      {
        id: 'expenses',
        label: 'Expenses',
        tooltip: 'Rent, Electricity, Fuel',
        icon: Fuel,
        group: 'accounts'
      },
      {
        id: 'analytics',
        label: t('analyticsNav'),
        icon: TrendingUp,
        group: 'accounts'
      },
      {
        id: 'billing',
        label: 'Billing & Subscription',
        tooltip: 'Plan, Renewal & Invoices',
        icon: BadgeIndianRupee,
        group: 'accounts'
      }
    );

    // Filter strictly to links permitted for this Owner / Worker
    return items.filter((item) => canAccessView(item.id, userAccess));
  }, [t, tr, expiringActionCount, metrics.expiredBatchesCount, metrics.lowStockCount, metrics.pendingOnlineOrdersCount, onOpenPhotoDatabase, userAccess]);

  const handleNavigate = (view: AppView, isMobileDrawer: boolean) => {
    const go = () => {
      setActiveView(view);
      setIsProfilePopoverOpen(false);
      setConfirmSignOut(false);
      if (isMobileDrawer) onCloseMobile();
    };
    if (view !== activeView) {
      guardNavigation(go);
    } else {
      go();
    }
  };

  // Touch swipe-left to close mobile drawer
  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (!isMobileOpen || e.touches.length !== 1) return;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    if (!isMobileOpen || touchStartXRef.current === null || touchStartYRef.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartXRef.current;
    const dy = Math.abs(e.changedTouches[0].clientY - touchStartYRef.current);
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    if (dx < -56 && dy < 80) {
      onCloseMobile();
    }
  };

  const renderGroup = (groupKey: GroupKey, title: string, isMobileDrawer: boolean) => {
    const rail = !isMobileDrawer && isCollapsed;
    const items = navItems.filter((item) => item.group === groupKey);
    if (items.length === 0) return null;
    const isOpen = rail ? true : openGroups[groupKey];

    return (
      <div key={groupKey} className="space-y-0.5">
        {!rail ? (
          <button
            type="button"
            onClick={() => toggleGroup(groupKey)}
            aria-expanded={isOpen}
            className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#7E968C] hover:text-slate-700 dark:hover:text-[#B3C8BF] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 cursor-pointer"
          >
            <span className="truncate">{title}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
                isOpen ? 'rotate-0' : '-rotate-90'
              }`}
            />
          </button>
        ) : (
          <div className="h-px bg-slate-200/80 dark:bg-[#22332D] my-2 mx-2" />
        )}

        {isOpen && (
          <div className="space-y-0.5">
            {items.map((item) => {
              const Icon = item.icon;
              const isActive = item.id !== 'photo-db' && activeView === item.id;
              const hasBadge = typeof item.badgeCount === 'number' && item.badgeCount > 0;
              const badgeClass =
                item.badgeTone === 'warning'
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30';
              const dotClass = item.badgeTone === 'warning' ? 'bg-amber-500' : 'bg-rose-500';

              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  title={item.tooltip || item.label}
                  onClick={() => {
                    if (item.onClick) {
                      if (isMobileDrawer) onCloseMobile();
                      item.onClick();
                    } else if (item.id !== 'photo-db') {
                      handleNavigate(item.id, isMobileDrawer);
                    }
                  }}
                  className={`relative w-full h-11 rounded-xl flex items-center transition-all duration-150 motion-reduce:transition-none active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 cursor-pointer group ${
                    rail ? 'justify-center px-0' : 'justify-between px-3'
                  } ${
                    isActive
                      ? 'bg-emerald-500/[0.12] dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 font-semibold'
                      : 'text-slate-700 dark:text-[#A3B8AF] hover:bg-slate-100 dark:hover:bg-[#162520] hover:text-slate-900 dark:hover:text-[#E7F0EC] font-medium'
                  }`}
                >
                  {/* 3px Left Accent Bar for Active Item */}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-emerald-500"
                    />
                  )}

                  <div className={`flex items-center ${rail ? 'justify-center' : 'gap-3 min-w-0 flex-1'}`}>
                    <span className="relative shrink-0">
                      <Icon
                        className={`w-5 h-5 transition-colors ${
                          isActive
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-[#8FA69C] group-hover:text-emerald-600 dark:group-hover:text-emerald-400'
                        }`}
                      />
                      {rail && hasBadge && (
                        <span
                          aria-hidden="true"
                          className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-white dark:ring-[#0F1A17] ${dotClass}`}
                        />
                      )}
                    </span>

                    {!rail && (
                      <span className="text-[14px] leading-none truncate">
                        {item.label}
                      </span>
                    )}
                  </div>

                  {!rail && hasBadge && item.badgeCount !== undefined && (
                    <span
                      className={`ml-2 shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums leading-none ${badgeClass}`}
                    >
                      {formatBadgeCount(item.badgeCount)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderSidebarInner = (isMobileDrawer = false) => {
    const rail = !isMobileDrawer && isCollapsed;
    const isPosActive = activeView === 'pos';
    const isSettingsActive = activeView === 'settings';
    const formattedProfit = hideAmounts ? '••••' : `₹${metrics.netProfit.toLocaleString('en-IN')}`;
    const formattedCredit = hideAmounts ? '••••' : `₹${metrics.totalOutstandingUdhar.toLocaleString('en-IN')}`;

    return (
      <div className="flex flex-col h-full min-h-0">
        {/* 1. FIXED HEADER: Active Shop Logo + Shop Name + Collapse / Close */}
        <div
          className={`shrink-0 h-14 px-3 border-b border-slate-200/80 dark:border-[#1E2E28] flex items-center ${
            rail ? 'justify-center' : 'justify-between gap-2'
          }`}
        >
          {!rail ? (
            <>
              <button
                type="button"
                onClick={() => {
                  handleNavigate(getDefaultAllowedView(userAccess), isMobileDrawer);
                  document.getElementById(MAIN_SCROLL_CONTAINER_ID)?.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                aria-label="Go to Home"
                title="Go to Home"
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-xl py-1 pr-1 hover:opacity-85 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
              >
                {hasCustomStoreLogo(activeStore) ? (
                  <img
                    src={activeStore.logo_url!}
                    alt={activeStore.name}
                    className="w-8 h-8 rounded-lg object-contain bg-white border border-slate-200 dark:border-emerald-800/40 p-0.5 shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-lg bg-brand-primary/10 border border-brand-border flex items-center justify-center shrink-0">
                    <Logo variant="symbol" app="store" size={20} />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-[14px] font-extrabold text-slate-900 dark:text-[#E7F0EC] tracking-tight truncate">
                    {activeStore.name}
                  </div>
                  <div className="text-[10px] font-medium text-slate-500 dark:text-[#8FA69C] truncate">
                    {activeStore.city ? `${activeStore.city} • ` : ''}{activeStore.code}
                  </div>
                </div>
              </button>

              {/* Desktop Collapse Toggle */}
              {!isMobileDrawer && onToggleCollapse && (
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  aria-label={'Collapse sidebar'}
                  title={'Collapse sidebar'}
                  className="hidden lg:flex w-8 h-8 rounded-lg items-center justify-center text-slate-500 dark:text-[#8FA69C] hover:bg-slate-100 dark:hover:bg-[#162520] hover:text-slate-900 dark:hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 cursor-pointer shrink-0"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              )}

              {/* Mobile Close Button */}
              {isMobileDrawer && (
                <button
                  type="button"
                  onClick={onCloseMobile}
                  aria-label={'Close navigation menu'}
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 dark:text-[#8FA69C] hover:bg-slate-100 dark:hover:bg-[#162520] hover:text-slate-900 dark:hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 cursor-pointer shrink-0 lg:hidden"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={'Expand sidebar'}
              title={'Expand sidebar'}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 dark:text-[#8FA69C] hover:bg-slate-100 dark:hover:bg-[#162520] hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 cursor-pointer"
            >
              <PanelLeft className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* 2. PRIMARY ACTION: Prominent Emerald Counter Billing CTA (only if permitted) */}
        {canAccessView('pos', userAccess) && (
          <div className="shrink-0 px-3 pt-3 pb-2">
            <button
              type="button"
              aria-current={isPosActive ? 'page' : undefined}
              title={`${t('quickPos')} (F2)`}
              onClick={() => handleNavigate('pos', isMobileDrawer)}
              className={`w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center transition-all duration-150 motion-reduce:transition-none active:scale-[0.98] shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#0F1A17] cursor-pointer ${
                rail ? 'justify-center px-0' : 'justify-between px-3'
              } ${isPosActive ? 'ring-2 ring-emerald-400/60' : ''}`}
            >
              <span className={`flex items-center ${rail ? 'justify-center' : 'gap-2.5 min-w-0'}`}>
                <ShoppingCart className="w-5 h-5 shrink-0" />
                {!rail && <span className="text-[14px] truncate">{t('quickPos')}</span>}
              </span>
              {!rail && (
                <kbd className="px-1.5 py-0.5 rounded-md bg-white/20 text-white text-[11px] font-mono font-bold leading-none shrink-0">
                  F2
                </kbd>
              )}
            </button>
          </div>
        )}

        {/* 3. SCROLLABLE NAV GROUPS (slim hidden-style scrollbar) */}
        <nav
          aria-label={'Primary navigation'}
          className="flex-1 min-h-0 overflow-y-auto px-3 py-1.5 space-y-3 no-scrollbar"
        >
          {renderGroup('main', t('navSectionMain'), isMobileDrawer)}
          {renderGroup('inventory', t('navSectionInventory'), isMobileDrawer)}
          {renderGroup('accounts', t('navSectionAccounts'), isMobileDrawer)}
        </nav>

        {/* 4. PINNED HELP & SETTINGS ITEMS (Owners & Workers) */}
        <div className="shrink-0 px-3 py-2 border-t border-slate-200/80 dark:border-[#1E2E28] space-y-1">
          {onOpenHelp && (
            <button
              type="button"
              title={'Help & Shortcuts (F1)'}
              onClick={() => {
                onOpenHelp();
                if (isMobileDrawer) onCloseMobile();
              }}
              className={`relative w-full h-10 rounded-xl flex items-center transition-all duration-150 motion-reduce:transition-none active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 cursor-pointer group text-slate-700 dark:text-[#A3B8AF] hover:bg-slate-100 dark:hover:bg-[#162520] hover:text-slate-900 dark:hover:text-[#E7F0EC] font-medium ${
                rail ? 'justify-center px-0' : 'gap-3 px-3'
              }`}
            >
              <HelpCircle className="w-5 h-5 shrink-0 text-slate-500 dark:text-[#8FA69C] group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors" />
              {!rail && (
                <span className="text-[14px] leading-none truncate">
                  {'Help'}
                </span>
              )}
            </button>
          )}

          {canAccessView('settings', userAccess) && (
            <button
              type="button"
              aria-current={isSettingsActive ? 'page' : undefined}
              title={'Settings'}
              onClick={() => handleNavigate('settings', isMobileDrawer)}
              className={`relative w-full h-10 rounded-xl flex items-center transition-all duration-150 motion-reduce:transition-none active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 cursor-pointer group ${
                rail ? 'justify-center px-0' : 'gap-3 px-3'
              } ${
                isSettingsActive
                  ? 'bg-emerald-500/[0.12] dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 font-semibold'
                  : 'text-slate-700 dark:text-[#A3B8AF] hover:bg-slate-100 dark:hover:bg-[#162520] hover:text-slate-900 dark:hover:text-[#E7F0EC] font-medium'
              }`}
            >
              {isSettingsActive && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-emerald-500"
                />
              )}
              <Settings
                className={`w-5 h-5 shrink-0 transition-colors ${
                  isSettingsActive
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-[#8FA69C] group-hover:text-emerald-600 dark:group-hover:text-emerald-400'
                }`}
              />
              {!rail && (
                <span className="text-[14px] leading-none truncate">
                  {'Settings'}
                </span>
              )}
            </button>
          )}
        </div>

        {/* 5. SIMPLIFIED BOTTOM AREA: Slim 2-Line Summary (only if reports/dashboard permitted) + Single Compact Profile Row */}
        <div
          className={`shrink-0 px-3 pt-2 border-t border-slate-200/80 dark:border-[#1E2E28] space-y-2 ${
            isMobileDrawer ? 'pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]' : 'pb-3'
          }`}
        >
          {/* Slim 2-Line Summary Row (Tap opens Dashboard; Eye toggles counter privacy) */}
          {!rail && canAccessView('dashboard', userAccess) && (
            <div
              role="button"
              tabIndex={0}
              onClick={() => handleNavigate('dashboard', isMobileDrawer)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleNavigate('dashboard', isMobileDrawer);
                }
              }}
              aria-label={'Open Dashboard summary'}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#131F1B] hover:bg-slate-100/90 dark:hover:bg-[#162520] border border-slate-200/80 dark:border-[#22332D] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2 text-[12px] leading-tight">
                <span className="text-slate-500 dark:text-[#8FA69C] truncate">
                  {t('todayNetProfit')}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formattedProfit}
                  </span>
                  <button
                    type="button"
                    onClick={toggleHideAmounts}
                    aria-label={
                      hideAmounts
                        ? 'Show summary amounts'
                        : 'Hide summary amounts'
                    }
                    title={
                      hideAmounts
                        ? 'Show amounts'
                        : 'Hide amounts'
                    }
                    className="w-6 h-6 -mr-1 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-[#1E312B] transition-colors cursor-pointer"
                  >
                    {hideAmounts ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-[12px] leading-tight mt-1">
                <span className="text-slate-500 dark:text-[#8FA69C] truncate">
                  {t('totalDueCredit')}
                </span>
                <span className="font-bold text-amber-600 dark:text-amber-400 tabular-nums shrink-0 pr-5">
                  {formattedCredit}
                </span>
              </div>
            </div>
          )}

          {/* ONE Compact Profile Row + Upward Popover for Role Switch & Confirmed Sign Out */}
          <div className="relative" ref={profilePopoverRef}>
            <button
              type="button"
              onClick={() => {
                setIsProfilePopoverOpen((prev) => !prev);
                setConfirmSignOut(false);
              }}
              aria-expanded={isProfilePopoverOpen}
              aria-haspopup="menu"
              aria-label={'Open profile, role switcher, and sign out menu'}
              title={`${currentUserName} • ${
                isOwnerUser && role === 'Owner'
                  ? 'Shop Owner'
                  : workerProfile
                  ? `${workerProfile.counterName || 'Counter 1'} • ${getWorkerDisplayRole(workerProfile.staffRole)}`
                  : 'Store Worker'
              }`}
              className={`w-full h-12 rounded-xl flex items-center border border-slate-200/80 dark:border-[#22332D] bg-slate-50/90 dark:bg-[#131F1B] hover:bg-slate-100 dark:hover:bg-[#162520] transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 cursor-pointer ${
                rail ? 'justify-center px-0' : 'justify-between px-2.5 gap-2'
              }`}
            >
              <div className={`flex items-center ${rail ? 'justify-center' : 'gap-2.5 min-w-0'}`}>
                <div className="relative shrink-0">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={currentUserName}
                      className="w-8 h-8 rounded-full object-cover border border-amber-400/90"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center text-white font-bold text-xs border border-amber-400/90">
                      {(currentUserName[0] || 'U').toUpperCase()}
                    </div>
                  )}
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#131F1B]"
                  />
                </div>

                {!rail && (
                  <div className="min-w-0 text-left">
                    <p className="text-[13px] font-semibold text-slate-900 dark:text-[#E7F0EC] truncate leading-tight">
                      {currentUserName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] truncate leading-tight mt-0.5">
                      {isOwnerUser && role === 'Owner'
                        ? 'Shop Owner'
                        : workerProfile
                        ? `${workerProfile.counterName || 'Counter 1'} • ${getWorkerDisplayRole(workerProfile.staffRole)}`
                        : 'Store Worker'}
                    </p>
                  </div>
                )}
              </div>

              {!rail && (
                <ChevronsUpDown className="w-4 h-4 text-slate-400 dark:text-[#7E968C] shrink-0" />
              )}
            </button>

            {/* Profile Popover (Business Switcher + Role Switcher + Separated Confirmed Sign Out) */}
            {isProfilePopoverOpen && (
              <div
                role="menu"
                aria-label={'Account and role menu'}
                className={`absolute z-[60] bottom-[calc(100%+8px)] ${
                  rail ? 'left-0 w-64' : 'left-0 right-0'
                } rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] shadow-xl p-2 space-y-1.5 animate-in fade-in slide-in-from-bottom-2 duration-150 motion-reduce:animate-none`}
              >
                {workspaces.length > 1 && (
                  <div className="space-y-1 pb-1.5 border-b border-slate-200/80 dark:border-[#24352F]">
                    <div className="px-2 pt-0.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#7E968C]">
                      <span>Switch Business</span>
                      <span>{workspaces.length}</span>
                    </div>
                    <div className="max-h-36 overflow-y-auto space-y-1">
                      {workspaces.map((ws) => {
                        const isCurrent = activeWorkspace?.store_id === ws.store_id;
                        const isSuspended = ws.status === 'suspended' || ws.membership_status === 'suspended';
                        return (
                          <button
                            key={ws.store_id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={isCurrent}
                            disabled={isSwitching || isSuspended}
                            onClick={() => {
                              setIsProfilePopoverOpen(false);
                              setConfirmSignOut(false);
                              if (isMobileDrawer) onCloseMobile();
                              if (!isCurrent) {
                                guardNavigation(() => void switchWorkspace(ws.store_id));
                              }
                            }}
                            className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                              isCurrent
                                ? 'bg-emerald-500/[0.12] dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-500/30'
                                : 'text-slate-700 dark:text-[#A3B8AF] hover:bg-slate-100 dark:hover:bg-[#1A2A25] border border-transparent'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Building2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                              <span className="truncate">{ws.name}</span>
                            </span>
                            {isCurrent && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                    {isOwnerUser && (
                      <div className="grid grid-cols-2 gap-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setIsProfilePopoverOpen(false);
                            if (isMobileDrawer) onCloseMobile();
                            guardNavigation(() => openWorkspacesPage());
                          }}
                          className="h-7 rounded-lg border border-slate-200 dark:border-[#24352F] text-[10px] font-bold text-slate-600 dark:text-[#A3B8AF] hover:bg-slate-100 dark:hover:bg-[#1A2A25] cursor-pointer"
                        >
                          All Businesses
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsProfilePopoverOpen(false);
                            if (isMobileDrawer) onCloseMobile();
                            openOnboardingWizard(false);
                          }}
                          className="h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>New</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {isOwnerUser && (
                  <>
                    <div className="px-2 pt-1 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#7E968C]">
                      {'Switch Role'}
                    </div>

                    <div className="space-y-1">
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={role === 'Owner'}
                        onClick={() => {
                          setRole('Owner', null);
                          setIsProfilePopoverOpen(false);
                          setConfirmSignOut(false);
                          if (isMobileDrawer) onCloseMobile();
                        }}
                        className={`w-full min-h-[40px] px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-xs font-semibold transition-colors cursor-pointer ${
                          role === 'Owner'
                            ? 'bg-emerald-500/[0.12] dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-500/30'
                            : 'text-slate-700 dark:text-[#A3B8AF] hover:bg-slate-100 dark:hover:bg-[#1A2A25] border border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          {ownerAvatarUrl ? (
                            <img
                              src={ownerAvatarUrl}
                              alt="Shop Owner"
                              className="w-5 h-5 rounded-full object-cover border border-amber-400 shrink-0"
                            />
                          ) : (
                            <span className="w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-950/60 border border-amber-400 flex items-center justify-center text-[10px] shrink-0">👑</span>
                          )}
                          <span className="truncate">Shop Owner ({'Owner'})</span>
                        </span>
                        {role === 'Owner' && (
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )}
                      </button>

                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={role === 'Admin'}
                        onClick={() => {
                          setRole('Admin', 1);
                          setIsProfilePopoverOpen(false);
                          setConfirmSignOut(false);
                          if (isMobileDrawer) onCloseMobile();
                        }}
                        className={`w-full min-h-[40px] px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-xs font-semibold transition-colors cursor-pointer ${
                          role === 'Admin'
                            ? 'bg-emerald-500/[0.12] dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-500/30'
                            : 'text-slate-700 dark:text-[#A3B8AF] hover:bg-slate-100 dark:hover:bg-[#1A2A25] border border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 flex items-center justify-center text-[11px] shrink-0">
                            🛡️
                          </span>
                          <span className="truncate">Counter Staff ({'Admin'})</span>
                        </span>
                        {role === 'Admin' && (
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )}
                      </button>
                    </div>
                  </>
                )}

                {/* Separated Sign Out with Two-Step Confirmation */}
                <div className="pt-1.5 border-t border-slate-200/80 dark:border-[#24352F]">
                  {!confirmSignOut ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => setConfirmSignOut(true)}
                      className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl flex items-center gap-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span>{'Sign Out'}</span>
                    </button>
                  ) : (
                    <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-900/50 space-y-2">
                      <p className="text-[11px] font-semibold text-rose-800 dark:text-rose-200">
                        {'Sign out of this counter?'}
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmSignOut(false)}
                          className="h-8 rounded-lg bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] text-slate-700 dark:text-[#E7F0EC] text-[11px] font-semibold cursor-pointer"
                        >
                          {'Cancel'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmSignOut(false);
                            setIsProfilePopoverOpen(false);
                            if (isMobileDrawer) onCloseMobile();
                            guardNavigation(() => void signOut());
                          }}
                          className="h-8 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          {'Sign Out'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Mobile Dark Scrim (no heavy blur) */}
      {isMobileOpen && (
        <div
          aria-hidden="true"
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-black/60 lg:hidden animate-in fade-in duration-200 motion-reduce:animate-none"
        />
      )}

      {/* Sidebar: w-[272px] drawer on mobile, w-[260px] or w-[72px] rail on desktop */}
      <aside
        aria-label={'Sidebar navigation'}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`fixed inset-y-0 left-0 z-50 lg:static flex flex-col bg-white dark:bg-[#0F1A17] border-r border-slate-200/90 dark:border-[#1E2E28] shrink-0 h-full overflow-visible transition-transform lg:transition-[width] duration-[250ms] ease-out motion-reduce:transition-none ${
          isMobileOpen
            ? 'translate-x-0 w-[272px] max-w-[85vw] shadow-2xl'
            : '-translate-x-full lg:translate-x-0'
        } ${isCollapsed ? 'lg:w-[72px]' : 'lg:w-[260px]'}`}
      >
        {renderSidebarInner(isMobileOpen)}
      </aside>
    </>
  );
};
