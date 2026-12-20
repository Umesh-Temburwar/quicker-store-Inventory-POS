import React, { useState, useRef, useEffect } from 'react';
import { Logo } from './brand/Logo';
import { useActiveStoreProfile } from '../services/storeProfileService';
import { useTheme, BRAND_THEMES } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useRealtimeStatus } from '../hooks/useRealtimeStatus';
import { useStore } from '../context/StoreContext';
import { canAccessView, getDefaultAllowedView, getEffectiveUserAccess, getWorkerDisplayRole } from '../lib/permissions';
import { MAIN_SCROLL_CONTAINER_ID } from '../utils/scrollUtils';
import { 
  PanelLeftClose, 
  PanelLeft,
  Smartphone,
  Settings,
  LogOut,
  ChevronDown,
  ShoppingBag,
  Check,
  HelpCircle,
  Globe,
  Palette
} from 'lucide-react';

interface NavbarProps {
  onOpenSettings?: () => void;
  onOpenHelp?: () => void;
  onOpenPhotoDatabase?: () => void;
  onOpenAppDownload?: () => void;
  isSidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
  onOpenMobileSidebar: () => void;
  isMobileSidebarOpen?: boolean;
}

const APP_LANGUAGE_BADGES = [
  { code: 'en', shortLabel: 'EN', nativeLabel: 'English' },
  { code: 'mr', shortLabel: 'मराठी', nativeLabel: 'मराठी' },
  { code: 'hi', shortLabel: 'हिंदी', nativeLabel: 'हिंदी' },
] as const;

export const Navbar: React.FC<NavbarProps> = ({ 
  onToggleSidebarCollapse,
  isSidebarCollapsed,
  onOpenSettings,
  onOpenHelp,
  onOpenAppDownload,
}) => {
  const { user, role, workerProfile, signOut, avatarUrl, hasCustomAvatar } = useAuth();
  const { brandTheme, setBrandTheme, themeMeta } = useTheme();
  const realtimeStatus = useRealtimeStatus();
  const { activeView, setActiveView, metrics } = useStore();
  const activeStore = useActiveStoreProfile();
  const userAccess = getEffectiveUserAccess(role, workerProfile);
  const canViewOnlineOrders = canAccessView('ecommerce-orders', userAccess);

  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [openQuickMenu, setOpenQuickMenu] = useState<'lang' | 'theme' | null>(null);
  const [preferredLang, setPreferredLang] = useState<string>(() => {
    try {
      return localStorage.getItem('quicker_login_lang') || 'en';
    } catch {
      return 'en';
    }
  });
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const quickControlsRef = useRef<HTMLDivElement>(null);

  // Close profile dropdown / quick popovers on outside click or Escape key
  useEffect(() => {
    if (!isProfileMenuOpen && !openQuickMenu) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (profileMenuRef.current && !profileMenuRef.current.contains(target)) {
        setIsProfileMenuOpen(false);
      }
      if (quickControlsRef.current && !quickControlsRef.current.contains(target)) {
        setOpenQuickMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsProfileMenuOpen(false);
        setOpenQuickMenu(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isProfileMenuOpen, openQuickMenu]);

  const currentUserName =
    typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
      ? user.user_metadata.full_name.trim()
      : role === 'Owner'
      ? 'Shop Owner'
      : 'Store Worker';

  const roleLabel =
    userAccess.isOwnerAccount
      ? 'Shop Owner'
      : workerProfile
      ? `${workerProfile.counterName ? `${workerProfile.counterName} • ` : ''}${getWorkerDisplayRole(workerProfile.staffRole)}${
          workerProfile.workerCode ? ` (${workerProfile.workerCode})` : ''
        }`
      : 'Store Worker';

  const handleGoHome = () => {
    setActiveView(getDefaultAllowedView(userAccess));
    setIsProfileMenuOpen(false);
    document.getElementById(MAIN_SCROLL_CONTAINER_ID)?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <header className="sticky top-0 z-30 min-h-16 w-full bg-white/95 dark:bg-dark-surface/95 backdrop-blur-md border-b border-slate-100 sm:border-slate-200 dark:border-[#24352F]/40 shadow-xs shrink-0 transition-colors duration-150 pt-[env(safe-area-inset-top,0px)]">
      <div className="max-w-[1440px] mx-auto h-16 px-3 sm:px-6 flex items-center justify-between gap-3 min-w-0">
        
        {/* Left: Sidebar Toggle + Brand Logo & Shop Name */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 sm:flex-initial">
          {/* Desktop Rail Collapse Toggle */}
          <button
            type="button"
            onClick={onToggleSidebarCollapse}
            className="hidden lg:flex p-2 rounded-xl text-slate-500 dark:text-[#8FA69C] hover:bg-slate-100 dark:hover:bg-[#1A2A25] hover:text-slate-900 dark:hover:text-[#E7F0EC] transition cursor-pointer"
            title={isSidebarCollapsed ? "Expand Sidebar (264px)" : "Collapse Sidebar (72px)"}
          >
            {isSidebarCollapsed ? <PanelLeft className="w-5 h-5" /> : <PanelLeftClose className="w-5 h-5" />}
          </button>

          {/* Quiker Integrated Lockup + Inventory & POS Billing Title (Click -> Home) */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={handleGoHome}
              aria-label="Go to Home"
              title="Go to Home"
              className="flex items-center gap-2 sm:gap-2.5 min-w-0 text-left rounded-xl py-1 pr-1 hover:opacity-85 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
            >
              <Logo variant="full" app="store" size={24} mono={brandTheme === 'mono'} />
              <span className="hidden sm:inline-block h-4 w-px bg-slate-200 dark:bg-[#24352F] shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline-block text-xs font-bold tracking-tight text-slate-700 dark:text-[#E7F0EC] truncate">
                Inventory ERP &amp; POS Billing
              </span>
              <span className="text-[11px] text-brand-muted font-medium truncate lg:hidden">
                {activeStore.name}
              </span>
            </button>

            {/* Live sync dot beside title */}
            <span className="relative flex h-2 w-2 shrink-0" title={realtimeStatus === 'CONNECTED' ? 'Online' : 'Syncing'}>
              {realtimeStatus === 'CONNECTED' ? (
                <>
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-brand-primary opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-brand-primary"></span>
                </>
              ) : (
                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
              )}
            </span>
          </div>
        </div>

        {/* Right Controls: App Install, Language/Theme Icons, Live Status, Online Orders, Profile */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Quick Language & Theme Logo Triggers */}
          <div className="relative flex items-center gap-1" ref={quickControlsRef}>
            <button
              type="button"
              onClick={() => {
                setIsProfileMenuOpen(false);
                setOpenQuickMenu((prev) => (prev === 'lang' ? null : 'lang'));
              }}
              aria-expanded={openQuickMenu === 'lang'}
              aria-haspopup="menu"
              aria-label="Language"
              title="Language"
              className="w-9 h-9 rounded-xl border border-slate-200/90 dark:border-[#24352F] bg-white dark:bg-[#131F1B] hover:bg-slate-100 dark:hover:bg-[#1A2A25] text-slate-600 dark:text-[#A3B8AF] flex items-center justify-center transition active:scale-95 cursor-pointer"
            >
              <Globe className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setIsProfileMenuOpen(false);
                setOpenQuickMenu((prev) => (prev === 'theme' ? null : 'theme'));
              }}
              aria-expanded={openQuickMenu === 'theme'}
              aria-haspopup="dialog"
              aria-label={`Theme (${themeMeta.label})`}
              title={`Theme: ${themeMeta.label}`}
              className="relative w-9 h-9 rounded-xl border border-slate-200/90 dark:border-[#24352F] bg-white dark:bg-[#131F1B] hover:bg-slate-100 dark:hover:bg-[#1A2A25] text-slate-600 dark:text-[#A3B8AF] flex items-center justify-center transition active:scale-95 cursor-pointer"
            >
              <Palette className="w-4 h-4" />
              <span
                className="w-2.5 h-2.5 rounded-full ring-1 ring-white dark:ring-[#131F1B] absolute bottom-1 right-1"
                style={{ backgroundColor: themeMeta.primary }}
                aria-hidden="true"
              />
            </button>

            {openQuickMenu === 'lang' && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-2 w-44 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200/90 dark:border-[#24352F] shadow-xl p-1.5 z-50"
              >
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#8FA69C]">
                  Language
                </div>
                {APP_LANGUAGE_BADGES.map((langOpt) => {
                  const isActive = preferredLang === langOpt.code;
                  return (
                    <button
                      key={langOpt.code}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      onClick={() => {
                        setPreferredLang(langOpt.code);
                        try {
                          localStorage.setItem('quicker_login_lang', langOpt.code);
                        } catch {}
                        setOpenQuickMenu(null);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                        isActive
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                          : 'text-slate-700 dark:text-[#E7F0EC] hover:bg-slate-100 dark:hover:bg-[#1A2A25]'
                      }`}
                    >
                      <span>{langOpt.nativeLabel}</span>
                      {isActive && <Check className="w-3.5 h-3.5 text-emerald-500" />}
                    </button>
                  );
                })}
              </div>
            )}

            {openQuickMenu === 'theme' && (
              <div
                role="dialog"
                aria-label="Select Theme"
                className="absolute right-0 top-full mt-2 w-56 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200/90 dark:border-[#24352F] shadow-xl p-2 z-50 space-y-1.5"
              >
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#8FA69C]">
                  Select Theme (4)
                </div>
                <div className="grid grid-cols-1 gap-1">
                  {BRAND_THEMES.map((meta) => {
                    const isActive = brandTheme === meta.id;
                    return (
                      <button
                        key={meta.id}
                        type="button"
                        onClick={() => {
                          setBrandTheme(meta.id);
                          setOpenQuickMenu(null);
                        }}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                          isActive
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-slate-900 dark:text-white ring-1 ring-emerald-500/60'
                            : 'text-slate-700 dark:text-[#E7F0EC] hover:bg-slate-100 dark:hover:bg-[#1A2A25]'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/15 dark:border-white/20"
                            style={{ backgroundColor: meta.primary }}
                          />
                          <span className="truncate">{meta.label}</span>
                        </span>
                        {isActive && <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Quick App Download Button (Tablet & Desktop) */}
          {onOpenAppDownload && (
            <button
              type="button"
              onClick={onOpenAppDownload}
              className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-emerald-300/60 dark:border-emerald-800/60 bg-emerald-50/80 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-xs font-bold transition active:scale-95 shadow-2xs cursor-pointer"
              title={
                'Install Mobile App'
              }
            >
              <Smartphone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="text-[11px]">
                {'Install App'}
              </span>
            </button>
          )}

          {/* Realtime Live Sync Status Indicator (Desktop/Tablet) */}
          <div 
            className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded-lg text-[10px] font-black tracking-tight"
            title={
              realtimeStatus === 'CONNECTED'
                ? 'Realtime Database Synced'
                : realtimeStatus === 'CONNECTING' || realtimeStatus === 'RECONNECTING'
                ? 'Reconnecting to Realtime...'
                : 'Offline mode'
            }
          >
            <span className="relative flex h-2 w-2">
              {realtimeStatus === 'CONNECTED' ? (
                <>
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </>
              ) : realtimeStatus === 'CONNECTING' || realtimeStatus === 'RECONNECTING' ? (
                <>
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                </>
              ) : (
                <span className="relative inline-flex rounded-full h-2 w-2 bg-slate-400"></span>
              )}
            </span>
            <span className="hidden sm:inline text-slate-500 dark:text-[#8FA69C]">
              {realtimeStatus === 'CONNECTED' ? 'Live' : realtimeStatus === 'RECONNECTING' ? 'Sync...' : 'Offline'}
            </span>
          </div>

          {/* Online Orders Quick Button (Only if permitted) */}
          {canViewOnlineOrders && (
            <button
              type="button"
              onClick={() => setActiveView('ecommerce-orders')}
              className={`relative p-2 rounded-xl border transition active:scale-95 cursor-pointer flex items-center justify-center ${
                activeView === 'ecommerce-orders'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-white dark:bg-[#131F1B] hover:bg-slate-100 dark:hover:bg-[#1A2A25] border-slate-200/90 dark:border-[#24352F] text-slate-700 dark:text-[#E7F0EC]'
              }`}
              title="Online Customer Orders"
              aria-label="Online Orders"
            >
              <ShoppingBag className="w-4 h-4" />
              {metrics.pendingOnlineOrdersCount && metrics.pendingOnlineOrdersCount > 0 ? (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center animate-pulse shadow-sm">
                  {metrics.pendingOnlineOrdersCount}
                </span>
              ) : null}
            </button>
          )}

          {/* Profile Button + Dropdown Menu (Theme Change, Photo Database, Settings, Logout) */}
          <div className="relative" ref={profileMenuRef}>
            <button
              type="button"
              onClick={() => setIsProfileMenuOpen(prev => !prev)}
              aria-expanded={isProfileMenuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-1.5 pl-0.5 pr-1.5 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200/80 dark:bg-[#1A2A25] dark:hover:bg-[#223630] border border-slate-200/90 dark:border-[#24352F] shadow-2xs transition active:scale-95 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 cursor-pointer"
              title={`${currentUserName} (${roleLabel})`}
            >
              <div className="w-9 h-9 rounded-full p-0.5 border-2 border-amber-400/90 dark:border-amber-400 overflow-hidden bg-white dark:bg-[#131F1B] flex items-center justify-center shrink-0">
                {role === 'Owner' || hasCustomAvatar ? (
                  <img 
                    src={avatarUrl} 
                    alt={currentUserName} 
                    className="w-full h-full rounded-full object-cover" 
                  />
                ) : (
                  <div className="w-full h-full rounded-full flex items-center justify-center text-sm font-black bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                    🛡️
                  </div>
                )}
              </div>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-500 dark:text-[#8FA69C] transition-transform duration-150 ${
                  isProfileMenuOpen ? 'rotate-180 text-emerald-600 dark:text-emerald-400' : ''
                }`}
              />
            </button>

            {/* Profile Dropdown Menu */}
            {isProfileMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-64 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200/90 dark:border-[#24352F] shadow-xl py-2 z-50"
              >
                {/* User Identity Header */}
                <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-[#24352F] flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-full p-0.5 border-2 border-amber-400 overflow-hidden bg-white dark:bg-[#1A2A25] shrink-0">
                    {role === 'Owner' || hasCustomAvatar ? (
                      <img src={avatarUrl} alt={currentUserName} className="w-full h-full rounded-full object-cover" />
                    ) : (
                      <div className="w-full h-full rounded-full flex items-center justify-center text-sm bg-emerald-100 dark:bg-emerald-950/60">
                        🛡️
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                      {currentUserName}
                    </div>
                    <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 truncate">
                      {roleLabel}
                    </div>
                    {user?.email && (
                      <div className="text-[10px] text-slate-400 dark:text-[#8FA69C] truncate">
                        {user.email}
                      </div>
                    )}
                  </div>
                </div>

                {/* Menu Actions */}
                <div className="p-1.5 space-y-1">
                  {/* 1. Unified 4 Themes (Dark + Light mixed) */}
                  <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0F1A17] border border-slate-100 dark:border-[#24352F]">
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#8FA69C] mb-2">
                      <span>Theme (4)</span>
                      <span className="text-slate-600 dark:text-[#E7F0EC]">{themeMeta.label}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {BRAND_THEMES.map((meta) => {
                        const isActive = brandTheme === meta.id;
                        return (
                          <button
                            key={meta.id}
                            type="button"
                            onClick={() => setBrandTheme(meta.id)}
                            aria-pressed={isActive}
                            title={meta.label}
                            className={`flex items-center justify-between gap-1.5 py-1.5 px-2 rounded-lg text-left text-[11px] font-bold transition cursor-pointer ${
                              isActive
                                ? 'bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white shadow-2xs ring-1 ring-emerald-500/70'
                                : 'text-slate-600 dark:text-[#8FA69C] hover:bg-white/70 dark:hover:bg-[#1A2A25]/70'
                            }`}
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="w-3 h-3 rounded-full shrink-0 border border-black/15 dark:border-white/20"
                                style={{ backgroundColor: meta.primary }}
                              />
                              <span className="truncate">{meta.label}</span>
                            </span>
                            {isActive && <Check className="w-3 h-3 text-emerald-500 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 2. Settings Page (Owners: full settings; Workers: safe counter preferences) */}
                  {onOpenSettings && canAccessView('settings', userAccess) && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        onOpenSettings();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-slate-700 dark:text-[#E7F0EC] hover:bg-slate-100 dark:hover:bg-[#1A2A25] transition cursor-pointer"
                    >
                      <Settings className="w-4 h-4 text-slate-500 dark:text-[#8FA69C] shrink-0" />
                      <span>
                        {'Settings'}
                      </span>
                    </button>
                  )}
                  {/* 3. App Help & Keyboard Shortcuts */}
                  {onOpenHelp && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        onOpenHelp();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-slate-700 dark:text-[#E7F0EC] hover:bg-slate-100 dark:hover:bg-[#1A2A25] transition cursor-pointer"
                    >
                      <HelpCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>
                        {'Help & Quick Guide'}
                      </span>
                    </button>
                  )}
                </div>

                {/* 4. Logout */}
                <div className="pt-1.5 mt-1 border-t border-slate-100 dark:border-[#24352F] px-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      signOut();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-extrabold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 shrink-0" />
                    <span>
                      {'Logout'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

      </div>
    </header>
  );
};
