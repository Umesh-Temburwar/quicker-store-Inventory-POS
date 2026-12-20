import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { ChevronDown, Globe, Headset, LogIn, Palette, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/brand/Logo';
import { ThemeSwitcher } from '@/components/brand/ThemeSwitcher';
import { BRAND_THEMES, useTheme } from '@/context/ThemeContext';
import type { QuikerAppVariant } from '@/brand/quikerGeometry';

export type NotchPosition = 'top' | 'bottom';

export interface NotchItemData {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export interface NotchLanguageOption {
  code: string;
  shortLabel: string;
  nativeLabel: string;
}

interface WingProps {
  className?: string;
}

/**
 * Concave SVG wing joining the left side of a top-hanging notch cleanly
 * to the top viewport edge without any hairline subpixel gap.
 */
export const LeftWing: React.FC<WingProps> = ({ className }) => (
  <svg
    width="17"
    height="16"
    viewBox="0 0 17 16"
    fill="none"
    aria-hidden="true"
    shapeRendering="geometricPrecision"
    className={cn(
      'w-[17px] h-4 block shrink-0 self-start -mr-px text-[color:var(--notch-bg)] pointer-events-none select-none',
      className
    )}
  >
    <path d="M0 0 H17 V16 H16 A16 16 0 0 0 0 0 Z" fill="currentColor" />
  </svg>
);

/**
 * Concave SVG wing joining the right side of a top-hanging notch cleanly
 * to the top viewport edge without any hairline subpixel gap or step.
 */
export const RightWing: React.FC<WingProps> = ({ className }) => (
  <svg
    width="17"
    height="16"
    viewBox="0 0 17 16"
    fill="none"
    aria-hidden="true"
    shapeRendering="geometricPrecision"
    className={cn(
      'w-[17px] h-4 block shrink-0 self-start -ml-px text-[color:var(--notch-bg)] pointer-events-none select-none',
      className
    )}
  >
    <path d="M0 0 H17 A16 16 0 0 0 1 16 H0 Z" fill="currentColor" />
  </svg>
);

/**
 * Concave corner wing joining the bottom-left edge of the flush-left notch
 * smoothly into the left viewport edge.
 */
export const BottomLeftCornerWing: React.FC<WingProps> = ({ className }) => (
  <svg
    width="16"
    height="17"
    viewBox="0 0 16 17"
    fill="none"
    aria-hidden="true"
    shapeRendering="geometricPrecision"
    className={cn(
      'w-4 h-[17px] block shrink-0 text-[color:var(--notch-bg)] pointer-events-none select-none',
      className
    )}
  >
    <path d="M0 0 H16 V1 H16 A16 16 0 0 0 0 17 Z" fill="currentColor" />
  </svg>
);

/**
 * Concave corner wing joining the bottom-right edge of the flush-right notch
 * smoothly into the right viewport edge.
 */
export const BottomRightCornerWing: React.FC<WingProps> = ({ className }) => (
  <svg
    width="16"
    height="17"
    viewBox="0 0 16 17"
    fill="none"
    aria-hidden="true"
    shapeRendering="geometricPrecision"
    className={cn(
      'w-4 h-[17px] block shrink-0 text-[color:var(--notch-bg)] pointer-events-none select-none',
      className
    )}
  >
    <path d="M0 0 H16 V17 A16 16 0 0 0 0 1 Z" fill="currentColor" />
  </svg>
);

export interface NotchItemProps {
  item: NotchItemData;
  isActive: boolean;
  layoutId: string;
  onSelect: (id: string) => void;
  className?: string;
}

export const NotchItem: React.FC<NotchItemProps> = ({
  item,
  isActive,
  layoutId,
  onSelect,
  className,
}) => {
  const Icon = item.icon;
  const shouldReduceMotion = useReducedMotion();

  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      aria-current={isActive ? 'true' : undefined}
      className={cn(
        'relative h-9 px-4 rounded-full inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer select-none active:scale-[0.98]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-notch',
        isActive ? 'text-notch-active-fg' : 'text-notch-muted hover:text-notch-fg',
        className
      )}
    >
      {isActive && (
        <motion.span
          layoutId={layoutId}
          aria-hidden="true"
          transition={
            shouldReduceMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 400, damping: 30 }
          }
          className="absolute inset-0 rounded-full bg-notch-active"
        />
      )}
      <Icon
        className="relative z-10 hidden min-[1440px]:inline-block size-4 shrink-0"
        aria-hidden="true"
      />
      <span className="relative z-10">{item.label}</span>
    </button>
  );
};

export interface NotchNavbarProps {
  items: NotchItemData[];
  activeId: string | null;
  onSelectItem: (id: string) => void;
  onLogoClick: () => void;
  app?: QuikerAppVariant;
  isMonoTheme?: boolean;
  isScrolled?: boolean;
  embeddedPreview?: boolean;
  // Actions
  onSignIn: () => void;
  onRegisterShop: () => void;
  onSupport: () => void;
  signInLabel?: string;
  registerLabel?: string;
  supportLabel?: string;
  // Language switcher
  languages: NotchLanguageOption[];
  currentLanguage: string;
  onChangeLanguage: (code: string) => void;
  // Theme label
  themeLabel: string;
  themePrimaryColor: string;
}

export const NotchNavbar: React.FC<NotchNavbarProps> = ({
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
  const uniqueId = useId();
  const pillLayoutId = `quiker-notch-pill-${uniqueId}`;

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [drawerUtility, setDrawerUtility] = useState<'lang' | 'theme' | null>(null);
  const [openPopover, setOpenPopover] = useState<'lang' | 'theme' | null>(null);
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; right: number }>({
    top: 64,
    right: 16,
  });
  const [sideNotchWidth, setSideNotchWidth] = useState<number>(160);

  const leftContentRef = useRef<HTMLAnchorElement | null>(null);
  const rightContentRef = useRef<HTMLDivElement | null>(null);
  const langBtnRef = useRef<HTMLButtonElement | null>(null);
  const themeBtnRef = useRef<HTMLButtonElement | null>(null);
  const popoverElRef = useRef<HTMLDivElement | null>(null);
  const mobileIslandRef = useRef<HTMLDivElement | null>(null);

  const activeItem = items.find((item) => item.id === activeId) || null;
  const activeLangMeta =
    languages.find((l) => l.code === currentLanguage) || languages[0];
  const activeThemeMeta =
    BRAND_THEMES.find((t) => t.id === brandTheme) || BRAND_THEMES[0];

  // Keep Left & Right notch widths identical (min-w >= 160px) across languages and 1280/1440+ breakpoints
  useLayoutEffect(() => {
    const syncSideNotchWidth = () => {
      const rightEl = rightContentRef.current;
      const leftEl = leftContentRef.current;
      if (!rightEl) return;
      // px-5 = 20px left + 20px right = 40px horizontal inner padding on both side notches
      const rightIntrinsic = Math.ceil(rightEl.getBoundingClientRect().width) + 40;
      const leftIntrinsic = leftEl
        ? Math.ceil(leftEl.getBoundingClientRect().width) + 40
        : 160;
      const target = Math.max(160, leftIntrinsic, rightIntrinsic);
      setSideNotchWidth((prev) => (prev === target ? prev : target));
    };

    syncSideNotchWidth();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncSideNotchWidth);
      if (rightContentRef.current) ro.observe(rightContentRef.current);
      if (leftContentRef.current) ro.observe(leftContentRef.current);
    }

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(syncSideNotchWidth).catch(() => {});
    }

    window.addEventListener('resize', syncSideNotchWidth);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncSideNotchWidth);
    };
  }, [signInLabel, registerLabel, currentLanguage, app]);

  const openAnchoredPopover = (kind: 'lang' | 'theme') => {
    if (openPopover === kind) {
      setOpenPopover(null);
      return;
    }
    const trigger = kind === 'lang' ? langBtnRef.current : themeBtnRef.current;
    if (trigger && typeof window !== 'undefined') {
      const rect = trigger.getBoundingClientRect();
      setPopoverCoords({
        top: Math.round(rect.bottom + 10),
        right: Math.max(12, Math.round(window.innerWidth - rect.right)),
      });
    }
    setOpenPopover(kind);
  };

  // Close drawer / popovers on Escape, outside click, or hash/route change
  useEffect(() => {
    const closeAll = () => {
      setIsDrawerOpen(false);
      setOpenPopover(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAll();
      }
    };

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        openPopover &&
        popoverElRef.current &&
        !popoverElRef.current.contains(target) &&
        !(langBtnRef.current && langBtnRef.current.contains(target)) &&
        !(themeBtnRef.current && themeBtnRef.current.contains(target))
      ) {
        setOpenPopover(null);
      }
      if (
        isDrawerOpen &&
        mobileIslandRef.current &&
        !mobileIslandRef.current.contains(target)
      ) {
        setIsDrawerOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('hashchange', closeAll);
    window.addEventListener('popstate', closeAll);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('hashchange', closeAll);
      window.removeEventListener('popstate', closeAll);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [openPopover, isDrawerOpen]);

  // Unified 1px bottom perimeter border shared across notch + wings (transparent in light themes)
  const notchSurfaceStyle: React.CSSProperties = {
    filter: 'drop-shadow(0 1px 0 var(--notch-border))',
  };

  const scrolledShadowClass = isScrolled
    ? 'shadow-[0_10px_24px_-14px_rgb(0_0_0_/_0.35)]'
    : '';

  return (
    <>
      {/* Mobile / Tablet backdrop blur overlay when compact drawer is open */}
      <AnimatePresence>
        {isDrawerOpen && (
          <motion.div
            aria-hidden="true"
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.16 }}
            onClick={() => setIsDrawerOpen(false)}
            className="xl:hidden fixed inset-0 z-40 bg-black/45 backdrop-blur-xs pointer-events-auto"
          />
        )}
      </AnimatePresence>

      <header
        className={cn(
          embeddedPreview
            ? 'sticky inset-x-0 top-0 z-50 pointer-events-none select-none'
            : 'fixed inset-x-0 top-0 z-50 pointer-events-none select-none'
        )}
      >
        {/* DESKTOP (>= 1280px): Symmetric 3-column grid keeping center locked to viewport midpoint */}
        <div
          style={{ '--notch-side-w': `${sideNotchWidth}px` } as React.CSSProperties}
          className="hidden xl:grid w-full grid-cols-[1fr_auto_1fr] items-start px-0"
        >
          {/* LEFT NOTCH: Flush left:0, corner wing on outer left edge, right wing toward center */}
          <div
            className="justify-self-start pointer-events-auto relative flex items-start"
            style={notchSurfaceStyle}
          >
            <div
              data-notch-part="left"
              style={{ minWidth: 'var(--notch-side-w, 160px)' }}
              className={cn(
                'h-14 px-5 rounded-br-[24px] bg-notch text-notch-fg flex items-center justify-start transition-shadow duration-200',
                scrolledShadowClass
              )}
            >
              <a
                ref={leftContentRef}
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  onLogoClick();
                }}
                aria-label="Quiker Home"
                className="inline-flex items-center rounded-lg py-1 hover:opacity-90 transition-opacity cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)]"
              >
                <Logo variant="full" app={app} size={24} mono={isMonoTheme} onNotch />
              </a>
            </div>
            <RightWing />
            <BottomLeftCornerWing className="absolute left-0 top-full -mt-px" />
          </div>

          {/* CENTER NOTCH: True viewport center, Left + Right concave wings */}
          <div
            className="justify-self-center pointer-events-auto flex items-start"
            style={notchSurfaceStyle}
          >
            <LeftWing />
            <nav
              aria-label="Primary"
              data-notch-part="center"
              className={cn(
                'h-14 px-4 rounded-b-[24px] bg-notch text-notch-fg flex items-center max-w-[min(720px,calc(100vw-640px))] transition-shadow duration-200',
                scrolledShadowClass
              )}
            >
              <LayoutGroup id={pillLayoutId}>
                <div className="flex items-center gap-1 min-w-0">
                  {items.map((item) => (
                    <NotchItem
                      key={item.id}
                      item={item}
                      isActive={activeId === item.id}
                      layoutId={`${pillLayoutId}-active`}
                      onSelect={(id) => {
                        setOpenPopover(null);
                        onSelectItem(id);
                      }}
                    />
                  ))}
                </div>
              </LayoutGroup>
            </nav>
            <RightWing />
          </div>

          {/* RIGHT NOTCH: Flush right:0, symmetric min-width, [Lang] [Theme] | [Sign In] [Register Shop] */}
          <div
            className="justify-self-end pointer-events-auto relative flex items-start"
            style={notchSurfaceStyle}
          >
            <LeftWing />
            <div
              data-notch-part="right"
              style={{ minWidth: 'var(--notch-side-w, 160px)' }}
              className={cn(
                'h-14 px-5 rounded-bl-[24px] bg-notch text-notch-fg flex items-center justify-end overflow-visible transition-shadow duration-200',
                scrolledShadowClass
              )}
            >
              <div ref={rightContentRef} className="inline-flex items-center gap-2 shrink-0">
                {/* Language Switcher: 36px button with clear Globe logo */}
                <button
                  ref={langBtnRef}
                  type="button"
                  onClick={() => openAnchoredPopover('lang')}
                  aria-expanded={openPopover === 'lang'}
                  aria-haspopup="menu"
                  aria-label={`Change language (${activeLangMeta?.nativeLabel || 'English'})`}
                  title={`Language: ${activeLangMeta?.nativeLabel || 'English'}`}
                  className="size-9 rounded-full text-notch-muted hover:text-notch-fg hover:bg-white/10 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)]"
                >
                  <Globe className="size-4 shrink-0" aria-hidden="true" />
                </button>

                {/* Theme Switcher: 36px button with Palette logo + active theme dot */}
                <button
                  ref={themeBtnRef}
                  type="button"
                  onClick={() => openAnchoredPopover('theme')}
                  aria-expanded={openPopover === 'theme'}
                  aria-haspopup="dialog"
                  aria-label={`Change theme (${themeLabel})`}
                  title={`Theme: ${themeLabel}`}
                  className="relative size-9 rounded-full text-notch-muted hover:text-notch-fg hover:bg-white/10 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)]"
                >
                  <Palette className="size-4 shrink-0" aria-hidden="true" />
                  <span
                    className="w-2.5 h-2.5 rounded-full ring-1 ring-[color:var(--notch-bg)] absolute bottom-1 right-1"
                    style={{ backgroundColor: themePrimaryColor }}
                    aria-hidden="true"
                  />
                </button>

                {/* 1px Vertical Divider */}
                <span className="h-5 w-px bg-[var(--notch-divider)] shrink-0" aria-hidden="true" />

                {/* Outline Sign In Button (icon hidden between 1280px and 1439px) */}
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopover(null);
                    onSignIn();
                  }}
                  className="h-9 px-3.5 rounded-full border border-white/25 text-notch-fg hover:border-white/50 hover:bg-white/10 text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)]"
                >
                  <LogIn
                    className="hidden min-[1440px]:inline-block size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{signInLabel}</span>
                </button>

                {/* Primary Register Shop Button */}
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopover(null);
                    onRegisterShop();
                  }}
                  className="h-9 px-4 rounded-full bg-notch-active text-notch-active-fg text-sm font-semibold inline-flex items-center justify-center transition-opacity hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)]"
                >
                  {registerLabel}
                </button>
              </div>
            </div>
            <BottomRightCornerWing className="absolute right-0 top-full -mt-px" />
          </div>
        </div>

        {/* MOBILE / TABLET (< 1280px): Full-width fixed top bar (56px + safe-area) & drawer sheet */}
        <div
          ref={mobileIslandRef}
          className="xl:hidden w-full pointer-events-auto"
        >
          <div
            data-notch-part="mobile"
            style={{
              boxShadow: isScrolled
                ? 'inset 0 -1px 0 var(--notch-border), 0 10px 24px -14px rgb(0 0 0 / 0.35)'
                : 'inset 0 -1px 0 var(--notch-border)',
            }}
            className="w-full bg-notch text-notch-fg rounded-b-[20px] pt-[env(safe-area-inset-top)] transition-shadow duration-200"
          >
            <div className="mobile-notch-bar-row flex items-center justify-between px-4 gap-2 sm:gap-3">
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  setIsDrawerOpen(false);
                  setDrawerUtility(null);
                  onLogoClick();
                }}
                aria-label="Quiker — Inventory ERP & POS Billing Home"
                className="min-h-[44px] min-w-[44px] inline-flex items-center gap-2 min-w-0 py-1 rounded-lg hover:opacity-90 transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)]"
              >
                <Logo variant="full" app={app} size={24} mono={isMonoTheme} onNotch />
                <span className="h-4 w-px bg-[var(--notch-divider)] shrink-0" aria-hidden="true" />
                <span className="text-[11px] sm:text-xs font-semibold tracking-tight text-notch-fg truncate">
                  Inventory ERP &amp; POS Billing
                </span>
              </a>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsDrawerOpen(false);
                    setDrawerUtility(null);
                    onSignIn();
                  }}
                  className="hidden min-[340px]:inline-flex min-h-[44px] h-11 px-3.5 sm:px-4 rounded-full border border-white/25 text-notch-fg hover:bg-white/10 text-sm font-semibold whitespace-nowrap shrink-0 items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)]"
                >
                  {signInLabel}
                </button>

                <button
                  type="button"
                  aria-expanded={isDrawerOpen}
                  aria-controls="mobile-nav"
                  aria-label={isDrawerOpen ? 'Close menu' : 'Open menu'}
                  onClick={() => {
                    setIsDrawerOpen((prev) => !prev);
                    setDrawerUtility(null);
                  }}
                  className="size-11 rounded-full bg-white/10 hover:bg-white/15 text-notch-fg inline-flex items-center justify-center shrink-0 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)]"
                >
                  <span className="relative w-5 h-5 flex items-center justify-center" aria-hidden="true">
                    <span
                      className={cn(
                        'absolute w-[18px] h-0.5 bg-current rounded-full transition-all duration-200',
                        isDrawerOpen ? 'rotate-45 translate-y-0' : '-translate-y-1.5'
                      )}
                    />
                    <span
                      className={cn(
                        'absolute w-[18px] h-0.5 bg-current rounded-full transition-all duration-150',
                        isDrawerOpen ? 'opacity-0 scale-x-0' : 'opacity-100 scale-x-100'
                      )}
                    />
                    <span
                      className={cn(
                        'absolute w-[18px] h-0.5 bg-current rounded-full transition-all duration-200',
                        isDrawerOpen ? '-rotate-45 translate-y-0' : 'translate-y-1.5'
                      )}
                    />
                  </span>
                </button>
              </div>
            </div>
          </div>

          <AnimatePresence>
            {isDrawerOpen && (
              <motion.nav
                id="mobile-nav"
                aria-label="Primary"
                initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                transition={{ duration: shouldReduceMotion ? 0 : 0.2, ease: 'easeOut' }}
                className="pointer-events-auto fixed inset-x-0 mobile-drawer-sheet z-40 overflow-y-auto overscroll-contain bg-notch text-notch-fg rounded-b-[24px] border-b border-[var(--notch-border)] p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl space-y-3"
              >
                {activeItem && (
                  <p className="px-2 text-xs font-medium text-notch-muted">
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
                          setIsDrawerOpen(false);
                          onSelectItem(item.id);
                        }}
                        className={cn(
                          'w-full min-h-12 px-3.5 rounded-xl flex items-center justify-between gap-3 text-base font-medium transition-colors cursor-pointer',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)]',
                          active
                            ? 'bg-notch-active text-notch-active-fg font-semibold'
                            : 'text-notch-muted hover:text-notch-fg hover:bg-white/10'
                        )}
                      >
                        <span className="flex items-center gap-3">
                          <Icon className="size-5 shrink-0" aria-hidden="true" />
                          <span>{item.label}</span>
                        </span>
                        {active && <Check className="size-5 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>

                <div className="h-px bg-[var(--notch-divider)] my-2" aria-hidden="true" />

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsDrawerOpen(false);
                      onRegisterShop();
                    }}
                    className="w-full h-12 min-h-[48px] px-4 rounded-xl bg-notch-active text-notch-active-fg text-base font-semibold inline-flex items-center justify-center transition-opacity hover:opacity-90 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)]"
                  >
                    {registerLabel}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsDrawerOpen(false);
                      onSignIn();
                    }}
                    className="w-full h-12 min-h-[48px] px-4 rounded-xl border border-white/25 text-notch-fg hover:bg-white/10 text-base font-semibold inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)]"
                  >
                    {signInLabel}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsDrawerOpen(false);
                    onSupport();
                  }}
                  className="w-full min-h-12 px-3.5 rounded-xl text-notch-fg hover:bg-white/10 text-base font-medium flex items-center gap-3 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--notch-ring)]"
                >
                  <Headset className="size-5 shrink-0" aria-hidden="true" />
                  <span>{supportLabel}</span>
                </button>

                <div className="pt-2 border-t border-[var(--notch-divider)] space-y-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setDrawerUtility((p) => (p === 'lang' ? null : 'lang'))}
                      className="h-11 min-h-[44px] px-3 rounded-xl border border-white/20 bg-white/5 flex items-center justify-between gap-2 text-sm font-medium text-notch-fg cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Globe className="size-4 shrink-0 text-notch-muted" aria-hidden="true" />
                        <span className="truncate">{activeLangMeta?.nativeLabel || 'English'}</span>
                      </span>
                      <ChevronDown className="size-4 shrink-0 text-notch-muted" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setDrawerUtility((p) => (p === 'theme' ? null : 'theme'))}
                      className="h-11 min-h-[44px] px-3 rounded-xl border border-white/20 bg-white/5 flex items-center justify-between gap-2 text-sm font-medium text-notch-fg cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Palette className="size-4 shrink-0 text-notch-muted" aria-hidden="true" />
                        <span
                          className="w-3 h-3 rounded-full ring-1 ring-white/40 shrink-0"
                          style={{ backgroundColor: activeThemeMeta.primary }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{activeThemeMeta.shortLabel}</span>
                      </span>
                      <ChevronDown className="size-4 shrink-0 text-notch-muted" aria-hidden="true" />
                    </button>
                  </div>

                  {drawerUtility === 'lang' && (
                    <div className="rounded-xl bg-white/5 border border-white/15 p-1.5 grid grid-cols-3 gap-1.5">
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
                            className={cn(
                              'min-h-[44px] px-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer',
                              active ? 'bg-notch-active text-notch-active-fg' : 'text-notch-muted hover:text-notch-fg'
                            )}
                          >
                            {lang.nativeLabel}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {drawerUtility === 'theme' && (
                    <div className="rounded-xl bg-white/5 border border-white/15 p-1.5 grid grid-cols-2 gap-1.5">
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
                            className={cn(
                              'min-h-[44px] px-3 rounded-lg text-sm font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer',
                              active ? 'bg-notch-active text-notch-active-fg' : 'text-notch-muted hover:text-notch-fg'
                            )}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="w-3.5 h-3.5 rounded-full border border-white/30 shrink-0" style={{ backgroundColor: t.primary }} />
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
        </div>
      </header>

      {/* Portal Popovers for Desktop Language & Theme Switchers (never clipped by notch) */}
      {openPopover &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverElRef}
            role={openPopover === 'lang' ? 'menu' : 'dialog'}
            aria-label={openPopover === 'lang' ? 'Select Language' : 'Select Theme'}
            style={{
              position: 'fixed',
              top: popoverCoords.top,
              right: popoverCoords.right,
              zIndex: 80,
            }}
            className="max-w-[calc(100vw-24px)] rounded-2xl bg-[var(--surface-1)] text-[var(--fg)] border border-[var(--border)] shadow-2xl p-2"
          >
            {openPopover === 'lang' ? (
              <div className="w-44 space-y-0.5">
                <div className="px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--fg-muted)]">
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
                        setOpenPopover(null);
                      }}
                      className={cn(
                        'w-full min-h-[38px] flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-ring',
                        isActive
                          ? 'bg-[var(--surface-2)] text-[var(--fg)]'
                          : 'text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)]'
                      )}
                    >
                      <span>{opt.nativeLabel}</span>
                      {isActive && (
                        <Check
                          className="w-3.5 h-3.5 text-[var(--brand-primary)]"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2 p-1">
                <div className="px-1 font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--fg-muted)]">
                  Select Theme (4)
                </div>
                <ThemeSwitcher showLabels className="border-0 bg-transparent p-0" />
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
};

export interface NotchNavProps {
  items: NotchItemData[];
  activeId?: string | null;
  defaultActiveId?: string;
  position?: NotchPosition;
  onChange?: (id: string) => void;
  logo?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

/**
 * Preserved standalone NotchNav export matching the adaptive notch navigation API.
 * For normal scrolling pages, prefer `NotchNavbar`.
 */
export const NotchNav: React.FC<NotchNavProps> = ({
  items,
  activeId: controlledActiveId,
  defaultActiveId,
  position = 'top',
  onChange,
  logo,
  actions,
  className,
}) => {
  const [internalActiveId, setInternalActiveId] = useState<string | null>(
    defaultActiveId ?? items[0]?.id ?? null
  );
  const currentActiveId =
    controlledActiveId !== undefined ? controlledActiveId : internalActiveId;
  const uid = useId();

  const handleSelect = (id: string) => {
    if (controlledActiveId === undefined) {
      setInternalActiveId(id);
    }
    onChange?.(id);
  };

  return (
    <div
      className={cn(
        'w-full grid grid-cols-[1fr_auto_1fr] items-start px-0',
        position === 'bottom' && 'items-end',
        className
      )}
    >
      {logo ? (
        <div className="justify-self-start relative flex items-start">
          <div className="h-14 px-5 min-w-[160px] rounded-br-[24px] bg-notch text-notch-fg flex items-center justify-start">
            {logo}
          </div>
          <RightWing />
          <BottomLeftCornerWing className="absolute left-0 top-full -mt-px" />
        </div>
      ) : (
        <div />
      )}

      <div className="justify-self-center flex items-start">
        <LeftWing />
        <nav
          aria-label="Primary"
          className="h-14 px-4 rounded-b-[24px] bg-notch text-notch-fg flex items-center"
        >
          <LayoutGroup id={`notch-nav-${uid}`}>
            <div className="flex items-center gap-1">
              {items.map((item) => (
                <NotchItem
                  key={item.id}
                  item={item}
                  isActive={currentActiveId === item.id}
                  layoutId={`notch-pill-${uid}`}
                  onSelect={handleSelect}
                />
              ))}
            </div>
          </LayoutGroup>
        </nav>
        <RightWing />
      </div>

      {actions ? (
        <div className="justify-self-end relative flex items-start">
          <LeftWing />
          <div className="h-14 px-5 min-w-[160px] rounded-bl-[24px] bg-notch text-notch-fg flex items-center justify-end gap-2">
            {actions}
          </div>
          <BottomRightCornerWing className="absolute right-0 top-full -mt-px" />
        </div>
      ) : (
        <div />
      )}
    </div>
  );
};
