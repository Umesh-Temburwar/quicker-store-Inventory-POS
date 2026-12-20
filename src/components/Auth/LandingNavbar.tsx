import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Headset, Palette } from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { Logo } from '@/components/brand/Logo';
import { BRAND_THEMES, useTheme } from '@/context/ThemeContext';
import type { QuikerAppVariant } from '@/brand/quikerGeometry';

export interface LandingNavItem {
  id: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
}

export interface LandingLanguageOption {
  code: string;
  shortLabel: string;
  nativeLabel: string;
}

interface LandingNavbarProps {
  items: LandingNavItem[];
  activeId: string | null;
  onSelectItem: (id: string) => void;
  onLogoClick: () => void;
  app?: QuikerAppVariant;
  isMonoTheme?: boolean;
  isScrolled?: boolean;
  embeddedPreview?: boolean;
  onSignIn: () => void;
  onRegisterShop: () => void;
  onSupport: () => void;
  onMobileMenuOpenChange?: (open: boolean) => void;
  signInLabel?: string;
  registerLabel?: string;
  supportLabel?: string;
  languages: LandingLanguageOption[];
  currentLanguage: string;
  onChangeLanguage: (code: string) => void;
  themeLabel: string;
  themePrimaryColor: string;
}

export const LandingNavbar: React.FC<LandingNavbarProps> = ({
  items,
  activeId,
  onSelectItem,
  onLogoClick,
  app = 'store',
  isMonoTheme = false,
  isScrolled = false,
  embeddedPreview = false,
  onSignIn,
  onRegisterShop,
  onSupport,
  onMobileMenuOpenChange,
  signInLabel = 'Sign In',
  registerLabel = 'Register Shop',
  supportLabel = 'Support & Help',
  languages,
  currentLanguage,
  onChangeLanguage,
  themeLabel,
  themePrimaryColor,
}) => {
  const shouldReduceMotion = useReducedMotion();
  const { brandTheme, setBrandTheme } = useTheme();
  const uid = useId();
  const activePillLayoutId = `quiker-flat-nav-pill-${uid}`;

  const [openMenu, setOpenMenu] = useState<'lang' | 'theme' | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [drawerUtility, setDrawerUtility] = useState<'lang' | 'theme' | null>(null);

  const controlsDesktopRef = useRef<HTMLDivElement | null>(null);
  const controlsCompactRef = useRef<HTMLDivElement | null>(null);
  const mobileDrawerRef = useRef<HTMLElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);

  const activeItem = items.find((item) => item.id === activeId) || null;
  const activeLangMeta =
    languages.find((l) => l.code === currentLanguage) || languages[0];
  const activeThemeMeta =
    BRAND_THEMES.find((t) => t.id === brandTheme) || BRAND_THEMES[0];

  const closeMobileDrawer = (restoreFocus = false) => {
    setIsMobileMenuOpen(false);
    setDrawerUtility(null);
    if (restoreFocus) {
      window.setTimeout(() => {
        menuBtnRef.current?.focus();
      }, 20);
    }
  };

  useEffect(() => {
    onMobileMenuOpenChange?.(isMobileMenuOpen);
  }, [isMobileMenuOpen, onMobileMenuOpenChange]);

  // Esc + outside click for dropdowns & drawer
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (openMenu) setOpenMenu(null);
        if (isMobileMenuOpen) {
          e.preventDefault();
          closeMobileDrawer(true);
        }
      }
    };
    const onOutsideClick = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      const inDesktop = controlsDesktopRef.current?.contains(target);
      const inCompact = controlsCompactRef.current?.contains(target);
      if (openMenu && !inDesktop && !inCompact) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('keydown', onEsc);
    document.addEventListener('mousedown', onOutsideClick);
    document.addEventListener('touchstart', onOutsideClick);
    return () => {
      window.removeEventListener('keydown', onEsc);
      document.removeEventListener('mousedown', onOutsideClick);
      document.removeEventListener('touchstart', onOutsideClick);
    };
  }, [openMenu, isMobileMenuOpen]);

  // Mobile/tablet drawer lifecycle: scroll lock, focus move/trap, close on resize/hash
  useEffect(() => {
    if (!isMobileMenuOpen || typeof window === 'undefined') return;

    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    const prevPaddingRight = html.style.paddingRight;
    const scrollbarW = window.innerWidth - html.clientWidth;
    if (scrollbarW > 0) {
      html.style.paddingRight = `${scrollbarW}px`;
    }
    html.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const firstFocusable = mobileDrawerRef.current?.querySelector<HTMLElement>(
        'button:not([disabled]), a[href]'
      );
      firstFocusable?.focus();
    }, 30);

    const handleTabTrap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !mobileDrawerRef.current) return;
      const focusables = Array.from(
        mobileDrawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);

      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    const handleResizeOrOrient = () => closeMobileDrawer(false);
    const handleHashOrPop = () => closeMobileDrawer(false);

    window.addEventListener('keydown', handleTabTrap);
    window.addEventListener('resize', handleResizeOrOrient);
    window.addEventListener('orientationchange', handleResizeOrOrient);
    window.addEventListener('hashchange', handleHashOrPop);
    window.addEventListener('popstate', handleHashOrPop);

    return () => {
      window.clearTimeout(focusTimer);
      html.style.overflow = prevOverflow;
      html.style.paddingRight = prevPaddingRight;
      window.removeEventListener('keydown', handleTabTrap);
      window.removeEventListener('resize', handleResizeOrOrient);
      window.removeEventListener('orientationchange', handleResizeOrOrient);
      window.removeEventListener('hashchange', handleHashOrPop);
      window.removeEventListener('popstate', handleHashOrPop);
    };
  }, [isMobileMenuOpen]);

  const controlFocusClass =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--nav-bg)]';

  const renderDropdownPopover = () => {
    if (!openMenu) return null;

    if (openMenu === 'lang') {
      return (
        <div
          role="menu"
          aria-label="Select Language"
          className="absolute right-0 top-full mt-2 w-44 max-w-[calc(100vw-2rem)] rounded-2xl bg-[var(--surface-1)] text-[var(--fg)] border border-[var(--nav-border)] shadow-xl p-1.5 z-[60]"
        >
          <div className="px-2.5 py-1.5 text-xs font-semibold text-[var(--fg-muted)]">
            Language
          </div>
          {languages.map((opt) => {
            const isActive = currentLanguage === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                onClick={() => {
                  onChangeLanguage(opt.code);
                  setOpenMenu(null);
                }}
                className={`w-full min-h-[40px] flex items-center justify-between px-3 py-1.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${controlFocusClass} ${
                  isActive
                    ? 'bg-[var(--nav-active-bg)] text-[var(--nav-active-fg)] font-semibold'
                    : 'text-[var(--fg-muted)] hover:bg-[var(--nav-hover)] hover:text-[var(--fg)]'
                }`}
              >
                <span>{opt.nativeLabel}</span>
                {isActive && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      );
    }

    return (
      <div
        role="dialog"
        aria-label="Select Theme"
        className="absolute right-0 top-full mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-2xl bg-[var(--surface-1)] text-[var(--fg)] border border-[var(--nav-border)] shadow-xl p-2 z-[60] space-y-1"
      >
        <div className="px-2.5 py-1 text-xs font-semibold text-[var(--fg-muted)]">
          Themes ({BRAND_THEMES.length})
        </div>
        {BRAND_THEMES.map((t) => {
          const isActive = brandTheme === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => {
                setBrandTheme(t.id);
                setOpenMenu(null);
              }}
              className={`w-full min-h-[40px] px-3 py-1.5 rounded-xl text-sm font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${controlFocusClass} ${
                isActive
                  ? 'bg-[var(--nav-active-bg)] text-[var(--nav-active-fg)] font-semibold'
                  : 'text-[var(--fg-muted)] hover:bg-[var(--nav-hover)] hover:text-[var(--fg)]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-3.5 h-3.5 rounded-full border border-black/20 dark:border-white/25 shrink-0"
                  style={{ backgroundColor: t.primary }}
                  aria-hidden="true"
                />
                <span className="truncate">{t.label}</span>
              </span>
              {isActive && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <>
      {/* Backdrop under mobile/tablet drawer */}
      <AnimatePresence>
        {isMobileMenuOpen && !embeddedPreview && (
          <motion.div
            aria-hidden="true"
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.18, ease: 'easeOut' }}
            onClick={() => closeMobileDrawer(true)}
            className="xl:hidden fixed inset-0 z-30 bg-black/40 backdrop-blur-xs"
          />
        )}
      </AnimatePresence>

      {/* FLAT THEME-AWARE STICKY NAVBAR (h-16 / 64px desktop, aligned to max-w-7xl hero container) */}
      <header
        data-flat-nav="true"
        className={`sticky top-0 z-50 w-full border-b border-[var(--nav-border)] bg-[rgb(var(--nav-bg-rgb)/0.92)] backdrop-blur-md supports-[backdrop-filter]:bg-[rgb(var(--nav-bg-rgb)/0.82)] pt-[env(safe-area-inset-top)] select-none transition-shadow duration-150 ${
          isScrolled ? 'shadow-sm' : ''
        }`}
      >
        {/* DESKTOP (>= 1280px): Strict symmetric 3-column grid keeping center nav mathematically centered */}
        <div
          data-nav-desktop="true"
          className="hidden xl:grid mx-auto h-16 w-full max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 sm:px-6 lg:px-8"
        >
          {/* LEFT: Integrated Quiker lockup (26px) + optional tagline on 2xl+ (>= 1536px) */}
          <div className="justify-self-start min-w-0 flex items-center">
            <a
              href="#top"
              data-nav-logo="true"
              onClick={(e) => {
                e.preventDefault();
                setOpenMenu(null);
                onLogoClick();
              }}
              aria-label="Quiker Home"
              className={`min-h-[44px] inline-flex items-center rounded-lg py-1 hover:opacity-85 transition-opacity cursor-pointer shrink-0 ${controlFocusClass}`}
            >
              <Logo variant="full" app={app} size={26} mono={isMonoTheme} />
            </a>
            {/* One-line removal: delete the <span> pair below to hide tagline at >= 1536px */}
            <span
              className="hidden 2xl:inline-block h-5 w-px bg-[var(--nav-border)] mx-3 shrink-0"
              aria-hidden="true"
            />
            <span className="hidden 2xl:inline text-sm font-medium text-[var(--nav-fg-muted)] whitespace-nowrap">
              Inventory ERP &amp; POS Billing
            </span>
          </div>

          {/* CENTER: Primary Section Links (true viewport/container center) */}
          <nav
            aria-label="Primary"
            data-nav-center="true"
            className="justify-self-center min-w-0 flex items-center gap-1"
          >
            <LayoutGroup id={activePillLayoutId}>
              {items.map((item) => {
                const isActive = activeId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => {
                      setOpenMenu(null);
                      onSelectItem(item.id);
                    }}
                    className={`relative h-10 px-2.5 2xl:px-3 rounded-full text-sm whitespace-nowrap inline-flex items-center justify-center transition-colors cursor-pointer ${controlFocusClass} ${
                      isActive
                        ? 'text-[var(--nav-active-fg)] font-semibold'
                        : 'text-[var(--nav-fg-muted)] hover:text-[var(--nav-fg)] hover:bg-[var(--nav-hover)] font-medium'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId={`${activePillLayoutId}-pill`}
                        aria-hidden="true"
                        transition={
                          shouldReduceMotion
                            ? { duration: 0 }
                            : { type: 'spring', stiffness: 420, damping: 34 }
                        }
                        className="absolute inset-0 rounded-full bg-[var(--nav-active-bg)]"
                      />
                    )}
                    {/* Reserve bold text width so active font-semibold switch causes zero horizontal jump */}
                    <span
                      data-label={item.label}
                      className="relative z-10 inline-flex flex-col items-center after:content-[attr(data-label)] after:h-0 after:invisible after:overflow-hidden after:font-semibold after:pointer-events-none"
                    >
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </LayoutGroup>
          </nav>

          {/* RIGHT: Uniform h-10 rounded-full controls: [Language] [Theme] | [Sign In] [Register Shop] */}
          <div
            ref={controlsDesktopRef}
            data-nav-right="true"
            className="relative justify-self-end flex items-center gap-1.5 shrink-0"
          >
            <button
              type="button"
              data-nav-control="true"
              onClick={() => setOpenMenu((prev) => (prev === 'lang' ? null : 'lang'))}
              aria-expanded={openMenu === 'lang'}
              aria-haspopup="menu"
              aria-label={`Change language (${activeLangMeta?.nativeLabel || 'English'})`}
              title={`Language: ${activeLangMeta?.nativeLabel || 'English'}`}
              className={`h-10 px-2.5 rounded-full border border-[var(--nav-border)] bg-transparent text-[var(--nav-fg)] hover:bg-[var(--nav-hover)] inline-flex items-center gap-1 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${controlFocusClass}`}
            >
              <Globe className="w-4 h-4 text-[var(--nav-fg-muted)] shrink-0" aria-hidden="true" />
              <span>{activeLangMeta?.shortLabel || 'EN'}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--nav-fg-muted)] transition-transform ${
                  openMenu === 'lang' ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              data-nav-control="true"
              onClick={() => setOpenMenu((prev) => (prev === 'theme' ? null : 'theme'))}
              aria-expanded={openMenu === 'theme'}
              aria-haspopup="dialog"
              aria-label={`Change theme (${themeLabel})`}
              title={`Theme: ${themeLabel}`}
              className={`h-10 px-2.5 rounded-full border border-[var(--nav-border)] bg-transparent text-[var(--nav-fg)] hover:bg-[var(--nav-hover)] inline-flex items-center gap-1.5 text-sm font-medium transition-colors cursor-pointer shrink-0 ${controlFocusClass}`}
            >
              <span
                className="w-3.5 h-3.5 rounded-full border border-black/15 dark:border-white/25 shrink-0"
                style={{ backgroundColor: themePrimaryColor }}
                aria-hidden="true"
              />
              <Palette className="hidden 2xl:inline-block w-4 h-4 text-[var(--nav-fg-muted)] shrink-0" aria-hidden="true" />
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--nav-fg-muted)] transition-transform ${
                  openMenu === 'theme' ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            <span className="h-6 w-px bg-[var(--nav-border)] mx-0.5 shrink-0" aria-hidden="true" />

            <button
              type="button"
              data-nav-control="true"
              onClick={() => {
                setOpenMenu(null);
                onSignIn();
              }}
              className={`h-10 px-3.5 rounded-full border border-[var(--nav-border)] bg-transparent text-[var(--nav-fg)] hover:bg-[var(--nav-hover)] text-sm font-semibold inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap shrink-0 ${controlFocusClass}`}
            >
              {signInLabel}
            </button>

            <button
              type="button"
              data-nav-control="true"
              data-nav-register="true"
              onClick={() => {
                setOpenMenu(null);
                onRegisterShop();
              }}
              className={`h-10 px-4 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap shrink-0 ${controlFocusClass}`}
            >
              {registerLabel}
            </button>

            {renderDropdownPopover()}
          </div>
        </div>

        {/* TABLET & MOBILE (< 1280px): Clean flat bar + accessible drawer */}
        <div
          data-mobile-bar="true"
          className="xl:hidden mx-auto h-14 sm:h-16 w-full max-w-7xl px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-3"
        >
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setOpenMenu(null);
              closeMobileDrawer(false);
              onLogoClick();
            }}
            aria-label="Quiker — Inventory ERP & POS Billing Home"
            className={`min-h-[44px] min-w-[44px] inline-flex items-center gap-2 min-w-0 py-1 rounded-lg hover:opacity-85 transition-opacity cursor-pointer ${controlFocusClass}`}
          >
            <Logo variant="full" app={app} size={22} mono={isMonoTheme} className="sm:hidden" />
            <Logo variant="full" app={app} size={24} mono={isMonoTheme} className="hidden sm:block" />
            <span className="h-4 w-px bg-[var(--nav-border)] shrink-0" aria-hidden="true" />
            <span className="text-xs font-medium tracking-tight text-[var(--nav-fg-muted)] truncate">
              Inventory ERP &amp; POS Billing
            </span>
          </a>

          <div ref={controlsCompactRef} className="relative flex items-center gap-2 shrink-0">
            {/* Tablet controls (md+) */}
            <button
              type="button"
              onClick={() => setOpenMenu((prev) => (prev === 'lang' ? null : 'lang'))}
              aria-expanded={openMenu === 'lang'}
              aria-haspopup="menu"
              aria-label={`Change language (${activeLangMeta?.nativeLabel || 'English'})`}
              className={`hidden md:inline-flex h-10 px-3 rounded-full border border-[var(--nav-border)] text-[var(--nav-fg)] hover:bg-[var(--nav-hover)] items-center gap-1.5 text-sm font-medium transition-colors cursor-pointer ${controlFocusClass}`}
            >
              <Globe className="w-4 h-4 text-[var(--nav-fg-muted)] shrink-0" aria-hidden="true" />
              <span>{activeLangMeta?.shortLabel || 'EN'}</span>
            </button>

            <button
              type="button"
              onClick={() => setOpenMenu((prev) => (prev === 'theme' ? null : 'theme'))}
              aria-expanded={openMenu === 'theme'}
              aria-haspopup="dialog"
              aria-label={`Change theme (${themeLabel})`}
              className={`hidden md:inline-flex h-10 px-3 rounded-full border border-[var(--nav-border)] text-[var(--nav-fg)] hover:bg-[var(--nav-hover)] items-center gap-1.5 text-sm font-medium transition-colors cursor-pointer ${controlFocusClass}`}
            >
              <span
                className="w-3.5 h-3.5 rounded-full border border-black/15 dark:border-white/25 shrink-0"
                style={{ backgroundColor: themePrimaryColor }}
                aria-hidden="true"
              />
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--nav-fg-muted)] transition-transform ${
                  openMenu === 'theme' ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                closeMobileDrawer(false);
                onSignIn();
              }}
              className={`hidden min-[340px]:inline-flex min-h-[44px] md:min-h-0 h-10 px-4 rounded-full border border-[var(--nav-border)] text-[var(--nav-fg)] hover:bg-[var(--nav-hover)] text-sm font-semibold items-center justify-center transition-colors cursor-pointer whitespace-nowrap ${controlFocusClass}`}
            >
              {signInLabel}
            </button>

            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                closeMobileDrawer(false);
                onRegisterShop();
              }}
              className={`hidden sm:inline-flex h-10 px-4 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold items-center justify-center transition-colors cursor-pointer whitespace-nowrap ${controlFocusClass}`}
            >
              {registerLabel}
            </button>

            {!embeddedPreview && (
              <button
                ref={menuBtnRef}
                type="button"
                aria-expanded={isMobileMenuOpen}
                aria-controls="mobile-nav"
                aria-label={isMobileMenuOpen ? 'Close menu' : 'Open menu'}
                onClick={() => {
                  setOpenMenu(null);
                  if (isMobileMenuOpen) {
                    closeMobileDrawer(true);
                  } else {
                    setIsMobileMenuOpen(true);
                  }
                }}
                className={`size-11 rounded-full border border-[var(--nav-border)] bg-[var(--surface-2)] text-[var(--nav-fg)] hover:bg-[var(--nav-hover)] inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer ${controlFocusClass}`}
              >
                <span className="relative w-5 h-5 flex items-center justify-center" aria-hidden="true">
                  <span
                    className={`absolute w-[18px] h-0.5 bg-current rounded-full transition-all duration-200 ${
                      isMobileMenuOpen ? 'rotate-45 translate-y-0' : '-translate-y-1.5'
                    }`}
                  />
                  <span
                    className={`absolute w-[18px] h-0.5 bg-current rounded-full transition-all duration-150 ${
                      isMobileMenuOpen ? 'opacity-0 scale-x-0' : 'opacity-100 scale-x-100'
                    }`}
                  />
                  <span
                    className={`absolute w-[18px] h-0.5 bg-current rounded-full transition-all duration-200 ${
                      isMobileMenuOpen ? '-rotate-45 translate-y-0' : 'translate-y-1.5'
                    }`}
                  />
                </span>
              </button>
            )}

            {renderDropdownPopover()}
          </div>
        </div>
      </header>

      {/* MOBILE / TABLET DRAWER (< 1280px) */}
      <AnimatePresence>
        {isMobileMenuOpen && !embeddedPreview && (
          <motion.nav
            ref={mobileDrawerRef}
            id="mobile-nav"
            aria-label="Primary"
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.2, ease: 'easeOut' }}
            className="xl:hidden fixed inset-x-0 mobile-drawer-sheet z-40 overflow-y-auto overscroll-contain bg-[var(--surface-1)] text-[var(--fg)] border-b border-[var(--nav-border)] rounded-b-3xl p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl space-y-3"
          >
            {activeItem && (
              <p className="px-2 text-xs font-medium text-[var(--fg-muted)]">
                Current section: {activeItem.label}
              </p>
            )}

            <div className="space-y-1">
              {items.map((item) => {
                const Icon = item.icon;
                const active = activeId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => {
                      onSelectItem(item.id);
                      closeMobileDrawer(false);
                    }}
                    className={`w-full min-h-12 px-3.5 rounded-xl flex items-center justify-between gap-3 text-base font-medium transition-colors cursor-pointer ${controlFocusClass} ${
                      active
                        ? 'bg-[var(--nav-active-bg)] text-[var(--nav-active-fg)] font-semibold'
                        : 'text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--nav-hover)]'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      {Icon && <Icon className="size-5 shrink-0" aria-hidden="true" />}
                      <span className="truncate">{item.label}</span>
                    </span>
                    {active && <Check className="size-5 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            <div className="h-px bg-[var(--nav-border)] my-2" aria-hidden="true" />

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  closeMobileDrawer(false);
                  onRegisterShop();
                }}
                className={`w-full h-12 min-h-[48px] px-4 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-base font-semibold inline-flex items-center justify-center transition-colors cursor-pointer ${controlFocusClass}`}
              >
                {registerLabel}
              </button>

              <button
                type="button"
                onClick={() => {
                  closeMobileDrawer(false);
                  onSignIn();
                }}
                className={`w-full h-12 min-h-[48px] px-4 rounded-xl border border-[var(--nav-border)] bg-[var(--surface-2)] text-[var(--fg)] hover:bg-[var(--nav-hover)] text-base font-semibold inline-flex items-center justify-center transition-colors cursor-pointer ${controlFocusClass}`}
              >
                {signInLabel}
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                closeMobileDrawer(false);
                onSupport();
              }}
              className={`w-full min-h-12 px-3.5 rounded-xl text-[var(--fg)] hover:bg-[var(--nav-hover)] text-base font-medium flex items-center gap-3 transition-colors cursor-pointer ${controlFocusClass}`}
            >
              <Headset className="size-5 shrink-0 text-[var(--brand-primary)]" aria-hidden="true" />
              <span>{supportLabel}</span>
            </button>

            <div className="pt-2 border-t border-[var(--nav-border)] space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  aria-expanded={drawerUtility === 'lang'}
                  onClick={() => setDrawerUtility((prev) => (prev === 'lang' ? null : 'lang'))}
                  className={`h-11 min-h-[44px] px-3 rounded-xl border flex items-center justify-between gap-2 text-sm font-medium transition-colors cursor-pointer ${controlFocusClass} ${
                    drawerUtility === 'lang'
                      ? 'border-[var(--brand-primary)] bg-[var(--surface-2)] text-[var(--fg)]'
                      : 'border-[var(--nav-border)] bg-[var(--surface-2)]/70 text-[var(--fg)] hover:bg-[var(--nav-hover)]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Globe className="size-4 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span className="truncate">{activeLangMeta?.nativeLabel || 'English'}</span>
                  </span>
                  <ChevronDown
                    className={`size-4 shrink-0 text-[var(--fg-muted)] transition-transform ${
                      drawerUtility === 'lang' ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                <button
                  type="button"
                  aria-expanded={drawerUtility === 'theme'}
                  onClick={() => setDrawerUtility((prev) => (prev === 'theme' ? null : 'theme'))}
                  className={`h-11 min-h-[44px] px-3 rounded-xl border flex items-center justify-between gap-2 text-sm font-medium transition-colors cursor-pointer ${controlFocusClass} ${
                    drawerUtility === 'theme'
                      ? 'border-[var(--brand-primary)] bg-[var(--surface-2)] text-[var(--fg)]'
                      : 'border-[var(--nav-border)] bg-[var(--surface-2)]/70 text-[var(--fg)] hover:bg-[var(--nav-hover)]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Palette className="size-4 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span
                      className="w-3 h-3 rounded-full border border-black/15 dark:border-white/25 shrink-0"
                      style={{ backgroundColor: activeThemeMeta.primary }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{activeThemeMeta.shortLabel}</span>
                  </span>
                  <ChevronDown
                    className={`size-4 shrink-0 text-[var(--fg-muted)] transition-transform ${
                      drawerUtility === 'theme' ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
              </div>

              {drawerUtility === 'lang' && (
                <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--nav-border)] p-1.5 grid grid-cols-3 gap-1.5">
                  {languages.map((lang) => {
                    const active = lang.code === currentLanguage;
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => {
                          onChangeLanguage(lang.code);
                          setDrawerUtility(null);
                        }}
                        className={`min-h-[44px] px-2 rounded-lg text-sm font-semibold inline-flex items-center justify-center transition-colors cursor-pointer ${
                          active
                            ? 'bg-primary text-primary-foreground'
                            : 'text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-1)]'
                        }`}
                      >
                        {lang.nativeLabel}
                      </button>
                    );
                  })}
                </div>
              )}

              {drawerUtility === 'theme' && (
                <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--nav-border)] p-1.5 grid grid-cols-2 gap-1.5">
                  {BRAND_THEMES.map((t) => {
                    const active = brandTheme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setBrandTheme(t.id);
                          setDrawerUtility(null);
                        }}
                        className={`min-h-[44px] px-3 rounded-lg text-sm font-semibold inline-flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          active
                            ? 'bg-primary text-primary-foreground'
                            : 'text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-1)]'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-black/15 dark:border-white/25 shrink-0"
                            style={{ backgroundColor: t.primary }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{t.shortLabel}</span>
                        </span>
                        {active && <Check className="size-4 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </>
  );
};
