import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { PreLoginSections } from './PreLoginSections';
import { LOGIN_TRANSLATIONS, type LoginLanguage } from './loginTranslations';
import { AppDownloadModal } from '../Common/AppDownloadModal';
import { FloatingSupportButton } from '../Common/FloatingSupportButton';
import { triggerLegalDocModal, triggerPermissionsManagerModal } from '../Legal/legalModalsBridge';
import { QUIKER_APP_META, type QuikerAppVariant } from '../../brand/quikerGeometry';
import {
  LandingNavbar,
  type LandingNavItem,
} from './LandingNavbar';
import { Lock, Mail, User as UserIcon, Store, Eye, EyeOff, ArrowRight, CheckCircle2, AlertCircle, X, Headset, LayoutGrid, ScanBarcode, BookOpen, ShieldCheck, Tag } from 'lucide-react';
import { QLoader } from '../brand/QLoader';
import { setPendingPlanChoice } from '../../services/subscriptionService';
import { useScrollProgress } from '../../hooks/useScrollProgress';

const NAV_ITEMS: LandingNavItem[] = [
  { id: 'modules', label: 'Modules', icon: LayoutGrid },
  { id: 'counter', label: 'On the Counter', icon: ScanBarcode },
  { id: 'inventory-instructions', label: 'Inventory Guide', icon: BookOpen },
  { id: 'security', label: 'Security', icon: ShieldCheck },
  { id: 'pricing', label: 'Pricing', icon: Tag },
];

const LOGIN_LANG_STORAGE_KEY = 'quicker_login_lang';

const LANGUAGE_OPTIONS: Array<{ code: LoginLanguage; shortLabel: string; nativeLabel: string }> = [
  { code: 'en', shortLabel: 'EN', nativeLabel: 'English' },
  { code: 'mr', shortLabel: 'मराठी', nativeLabel: 'मराठी' },
  { code: 'hi', shortLabel: 'हिंदी', nativeLabel: 'हिंदी' },
];

const getInitialLoginLang = (): LoginLanguage => {
  try {
    const saved = localStorage.getItem(LOGIN_LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'mr' || saved === 'hi') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'en';
};

const confirmationInboxUrl = (email: string): string => {
  const domain = email.split('@')[1]?.trim().toLowerCase() || '';
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    return 'https://mail.google.com/mail/u/0/#inbox';
  }
  if (domain === 'yahoo.com' || domain === 'yahoo.co.in' || domain === 'ymail.com') {
    return 'https://mail.yahoo.com';
  }
  if (
    domain === 'outlook.com' ||
    domain === 'hotmail.com' ||
    domain === 'live.com' ||
    domain === 'msn.com'
  ) {
    return 'https://outlook.live.com/mail/0/inbox';
  }
  if (domain === 'icloud.com' || domain === 'me.com' || domain === 'mac.com') {
    return 'https://www.icloud.com/mail';
  }
  if (domain === 'proton.me' || domain === 'protonmail.com') {
    return 'https://mail.proton.me/u/0/inbox';
  }
  if (domain === 'rediffmail.com') {
    return 'https://mail.rediff.com/cgi-bin/login.cgi';
  }
  return `mailto:${email}`;
};

const getScrollBehavior = (): ScrollBehavior =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'auto'
    : 'smooth';

/**
 * Scrolls an element so its top lands just below the sticky navbar.
 *
 * Uses an explicit `window.scrollTo` (instead of `scrollIntoView`) so a single
 * offset is applied: the nav height is read at runtime and `scroll-padding-top`
 * / `scroll-mt-*` are ignored. Native hash-jump offsetting is handled solely by
 * `scroll-padding-top` on `html` (the redundant `scroll-mt-*` utilities were
 * removed to avoid the double-count that used to leave sections ~160px too low).
 */
const scrollElementBelowNav = (el: HTMLElement): void => {
  if (typeof window === 'undefined') return;
  const navEl = document.querySelector<HTMLElement>('[data-flat-nav]');
  const navHeight = navEl?.getBoundingClientRect().height ?? 64;
  const top = window.scrollY + el.getBoundingClientRect().top - navHeight - 12;
  window.scrollTo({ top: Math.max(0, top), behavior: getScrollBehavior() });
};

export interface LoginPageProps {
  /** Controls app-specific Quiker logo lockup and headline context */
  app?: QuikerAppVariant;
  /** Hides below-the-fold sections & sticky page container when rendered inside /brand/preview */
  embeddedPreview?: boolean;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  app = 'store',
  embeddedPreview = false,
}) => {
  const {
    signInWithEmail,
    signInWithGoogle,
    signUpWithEmail,
    resetPassword,
    sessionExpiredNotice,
    clearSessionExpiredNotice,
  } = useAuth();

  const [loginLang, setLoginLang] = useState<LoginLanguage>(getInitialLoginLang);
  const { brandTheme, themeMeta } = useTheme();
  const isMonoTheme = brandTheme === 'mono';
  const copy = LOGIN_TRANSLATIONS[loginLang];
  const appMeta = QUIKER_APP_META[app];

  // Hero H1 — same sentence, split once into words for the load-time clip-up reveal.
  // The non-breaking hyphen keeps "Quick‑Commerce" as one unbreakable unit, and the
  // words stay real inline-blocks separated by real spaces so `text-wrap: balance`
  // wrapping is identical to the plain text version.
  const heroHeadline = appMeta.tagline.replace(/-/g, '\u2011');
  const heroWords = heroHeadline.split(' ');

  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(() => Boolean(sessionExpiredNotice));
  const [selectedPlanNotice, setSelectedPlanNotice] = useState<string | null>(null);
  const [isAppDownloadOpen, setIsAppDownloadOpen] = useState(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [isScrolledPast80, setIsScrolledPast80] = useState(false);
  const scrollSpyIgnoreUntilRef = useRef<number>(0);

  const progressBarRef = useRef<HTMLDivElement>(null);
  const heroSectionRef = useRef<HTMLElement>(null);
  const [heroNetTotal, setHeroNetTotal] = useState(0);

  // Page progress bar + subtle hero parallax — one shared rAF-throttled listener.
  useScrollProgress(progressBarRef, 'page');
  useScrollProgress(heroSectionRef, 'element');

  // Hero receipt: count NET TOTAL up from 0 once the card has settled (once only).
  useEffect(() => {
    const target = 1010;
    if (typeof window === 'undefined') {
      setHeroNetTotal(target);
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setHeroNetTotal(target);
      return;
    }
    let raf = 0;
    let startTs = 0;
    const step = (ts: number) => {
      if (!startTs) startTs = ts;
      const t = Math.min(1, (ts - startTs) / 700);
      const eased = 1 - Math.pow(1 - t, 3);
      setHeroNetTotal(Math.round(eased * target));
      if (t < 1) raf = window.requestAnimationFrame(step);
    };
    const timer = window.setTimeout(() => {
      raf = window.requestAnimationFrame(step);
    }, 1000);
    return () => {
      window.clearTimeout(timer);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    if (!isAuthModalOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAuthModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isAuthModalOpen]);

  // Document scroll-spy + 80px elevation shadow + initial hash navigation
  useEffect(() => {
    if (embeddedPreview || typeof window === 'undefined') return;

    const sectionIds = NAV_ITEMS.map((item) => item.id);

    const onScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      setIsScrolledPast80(y > 8);
      if (y < 140 && Date.now() >= scrollSpyIgnoreUntilRef.current) {
        setActiveSectionId(null);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    const observer = new IntersectionObserver(
      (entries) => {
        if (Date.now() < scrollSpyIgnoreUntilRef.current) return;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = entry.target.id;
          if (id === 'hero-section') {
            setActiveSectionId(null);
          } else if (sectionIds.includes(id)) {
            setActiveSectionId(id);
          }
        }
      },
      {
        root: null,
        rootMargin: '-40% 0px -55% 0px',
        threshold: 0,
      }
    );

    const heroEl = document.getElementById('hero-section');
    if (heroEl) observer.observe(heroEl);
    sectionIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    // Support direct loading with a hash like /#security
    const initialHash = window.location.hash.replace(/^#/, '');
    if (initialHash && initialHash !== 'top' && !initialHash.startsWith('/')) {
      const target = document.getElementById(initialHash);
      if (target) {
        if (sectionIds.includes(initialHash)) {
          scrollSpyIgnoreUntilRef.current = Date.now() + 900;
          setActiveSectionId(initialHash);
        }
        window.setTimeout(() => {
          scrollElementBelowNav(target);
        }, 80);
      }
    }

    return () => {
      window.removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
  }, [embeddedPreview]);

  const handleLanguageChange = (nextLang: LoginLanguage) => {
    setLoginLang(nextLang);
    try {
      localStorage.setItem(LOGIN_LANG_STORAGE_KEY, nextLang);
    } catch {
      // Ignore storage errors
    }
  };

  // Mode: 'signin' | 'signup' | 'forgot'
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [showPassword, setShowPassword] = useState(false);
  const [isCapsLockOn, setIsCapsLockOn] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const signInSchema = useMemo(
    () =>
      z.object({
        email: z
          .string()
          .trim()
          .min(2, { message: copy.errIdentifierMin })
          .refine((val) => !/\s/.test(val), {
            message: copy.errIdentifierSpaces,
          }),
        password: z
          .string()
          .min(1, { message: copy.errPasswordRequired })
          .min(6, { message: copy.errPasswordMin }),
        rememberMe: z.boolean().optional(),
      }),
    [copy]
  );

  const signUpSchema = useMemo(
    () =>
      z
        .object({
          fullName: z.string().trim().min(2, { message: copy.errFullNameMin }),
          shopName: z.string().trim().optional(),
          email: z
            .string()
            .trim()
            .min(1, { message: copy.errEmailRequired })
            .email({ message: copy.errEmailInvalid }),
          password: z
            .string()
            .min(1, { message: copy.errPasswordRequired })
            .min(6, { message: copy.errPasswordMin }),
          confirmPassword: z.string().min(1, { message: copy.errConfirmRequired }),
        })
        .refine((data) => data.password === data.confirmPassword, {
          message: copy.errPasswordMismatch,
          path: ['confirmPassword'],
        }),
    [copy]
  );

  const forgotSchema = useMemo(
    () =>
      z.object({
        email: z
          .string()
          .min(1, { message: copy.errEmailRequired })
          .email({ message: copy.errEmailInvalid }),
      }),
    [copy]
  );

  type SignInFormData = z.infer<typeof signInSchema>;
  type SignUpFormData = z.infer<typeof signUpSchema>;
  type ForgotFormData = z.infer<typeof forgotSchema>;

  const {
    register: registerSignIn,
    handleSubmit: handleSignInSubmit,
    formState: { errors: signInErrors },
    reset: resetSignIn,
  } = useForm<SignInFormData>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '', rememberMe: false },
  });

  const {
    register: registerSignUp,
    handleSubmit: handleSignUpSubmit,
    formState: { errors: signUpErrors },
    reset: resetSignUp,
  } = useForm<SignUpFormData>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { fullName: '', shopName: '', email: '', password: '', confirmPassword: '' },
  });

  const {
    register: registerForgot,
    handleSubmit: handleForgotSubmit,
    formState: { errors: forgotErrors },
    reset: resetForgot,
  } = useForm<ForgotFormData>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: '' },
  });

  const handleKeyModifier = (e: React.KeyboardEvent<HTMLInputElement>) => {
    setIsCapsLockOn(e.getModifierState('CapsLock'));
  };

  const onSignIn = async (data: SignInFormData) => {
    if (embeddedPreview) return;
    setFormError(null);
    setFormSuccess(null);
    clearSessionExpiredNotice();
    setIsSubmitting(true);
    try {
      const { error, redirectView } = await signInWithEmail(data.email.trim(), data.password);
      if (error) {
        const msg = error.message || '';
        if (msg.includes('Invalid login credentials') || msg.includes('invalid_grant')) {
          setFormError(copy.errInvalidCredentials);
        } else if (
          msg.includes('Worker') ||
          msg.includes('Username') ||
          msg.includes('Phase 87') ||
          msg.includes('Multiple shops') ||
          msg.includes('deactivated')
        ) {
          setFormError(msg);
        } else if (msg.includes('too many') || msg.includes('rate limit')) {
          setFormError(copy.errTooManyAttempts);
        } else if (msg.includes('network') || msg.includes('fetch')) {
          setFormError(copy.errNetwork);
        } else {
          setFormError(copy.errInvalidCredentials);
        }
      } else if (redirectView) {
        const viewLabel =
          redirectView === 'dashboard'
            ? copy.viewDashboard
            : redirectView === 'pos'
            ? copy.viewBillingCounter
            : copy.viewInventory;
        setFormSuccess(`${copy.msgRedirectingTo} ${viewLabel}...`);
      }
    } catch {
      setFormError(copy.errNetwork);
    } finally {
      setIsSubmitting(false);
    }
  };

  const onSignUp = async (data: SignUpFormData) => {
    if (embeddedPreview) return;
    setFormError(null);
    setFormSuccess(null);
    clearSessionExpiredNotice();
    setIsSubmitting(true);
    try {
      const res = await signUpWithEmail(
        data.email.trim(),
        data.password,
        data.fullName.trim(),
        'Owner',
        null,
        data.shopName?.trim() || undefined
      );

      if (res.error) {
        setFormError(res.error.message || copy.errNetwork);
      } else if (res.needsEmailConfirmation) {
        setConfirmEmail(data.email.trim());
        setFormSuccess(copy.msgCheckEmailConfirm);
        setMode('signin');
        resetSignUp();
      } else if (!res.session) {
        setFormSuccess(copy.msgAccountCreated);
        setMode('signin');
        resetSignUp();
      }
    } catch {
      setFormError(copy.errNetwork);
    } finally {
      setIsSubmitting(false);
    }
  };

  const onForgot = async (data: ForgotFormData) => {
    if (embeddedPreview) return;
    setFormError(null);
    setFormSuccess(null);
    setIsSubmitting(true);
    try {
      const { error } = await resetPassword(data.email.trim());
      if (error) {
        setFormError(error.message || copy.errNetwork);
      } else {
        setFormSuccess(copy.msgResetSent);
        resetForgot();
      }
    } catch {
      setFormError(copy.errNetwork);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (embeddedPreview) return;
    setFormError(null);
    setFormSuccess(null);
    clearSessionExpiredNotice();
    setIsGoogleLoading(true);
    try {
      const { error } = await signInWithGoogle();
      if (error) {
        setFormError(copy.errGoogleFailed);
      }
    } catch {
      setFormError(copy.errNetwork);
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const switchMode = (newMode: 'signin' | 'signup' | 'forgot') => {
    setMode(newMode);
    setFormError(null);
    setFormSuccess(null);
    setConfirmEmail(null);
    setShowPassword(false);
    setIsCapsLockOn(false);
    resetSignIn();
    resetSignUp();
    resetForgot();
  };

  const openAuthModal = (targetMode: 'signin' | 'signup' = 'signin') => {
    switchMode(targetMode);
    setIsAuthModalOpen(true);
    if (typeof window !== 'undefined') {
      if (window.innerWidth >= 1024) {
        window.scrollTo({ top: 0, behavior: getScrollBehavior() });
      }
      setTimeout(() => {
        const panel = document.getElementById('auth-form-card');
        if (panel && window.innerWidth < 1024) {
          panel.scrollIntoView({ behavior: getScrollBehavior(), block: 'start' });
        }
        const id = targetMode === 'signup' ? 'signup-fullname' : 'signin-email';
        document.getElementById(id)?.focus({ preventScroll: true });
      }, 140);
    }
  };

  const closeAuthModal = () => {
    setIsAuthModalOpen(false);
    setSelectedPlanNotice(null);
  };

  const scrollToTop = () => {
    if (typeof window === 'undefined') return;
    scrollSpyIgnoreUntilRef.current = Date.now() + 750;
    setActiveSectionId(null);
    window.scrollTo({ top: 0, behavior: getScrollBehavior() });
  };

  const goToLandingHome = () => {
    setIsAuthModalOpen(false);
    scrollToTop();
    if (!embeddedPreview && typeof window !== 'undefined') {
      window.history.replaceState(null, '', '#top');
    }
  };

  const scrollToSection = (sectionId: string) => {
    if (typeof window === 'undefined') return;
    scrollSpyIgnoreUntilRef.current = Date.now() + 900;
    setActiveSectionId(sectionId);
    if (!embeddedPreview) {
      window.history.replaceState(null, '', `#${sectionId}`);
    }
    // Defer one frame: on mobile the drawer's `overflow:hidden` scroll lock is
    // released only after the close state commits, so scrolling immediately
    // would be swallowed. RAF also lets the reveal observer animate the section.
    window.requestAnimationFrame(() => {
      const el = document.getElementById(sectionId);
      if (el) scrollElementBelowNav(el);
    });
  };

  const scrollToSupport = () => {
    if (typeof window === 'undefined') return;
    scrollSpyIgnoreUntilRef.current = Date.now() + 900;
    const supportEl = document.getElementById('landing-support-section');
    if (supportEl) {
      window.history.replaceState(null, '', '#landing-support-section');
      window.requestAnimationFrame(() => {
        scrollElementBelowNav(supportEl);
      });
      setTimeout(() => {
        const firstInput = supportEl.querySelector<HTMLInputElement>('input');
        firstInput?.focus({ preventScroll: true });
      }, 450);
    }
  };

  const focusLoginForm = () => {
    openAuthModal('signin');
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      window.scrollTo({ top: 0, behavior: getScrollBehavior() });
    }
  };

  const BILL_ITEMS = [
    { name: 'A2 Buffalo Milk · 2L', qty: '2 × ₹70', price: '₹140' },
    { name: 'Fresh Paneer · 500g', qty: '1 × ₹190', price: '₹190' },
    { name: 'Desi Cow Ghee · 1L', qty: '1 × ₹680', price: '₹680' },
  ];

  const QR_CELLS = [
    1, 1, 1, 0, 1,
    1, 0, 1, 1, 0,
    1, 1, 1, 0, 1,
    0, 1, 0, 1, 1,
    1, 0, 1, 1, 1,
  ];

  return (
    <div
      id="top"
      className={`${
        embeddedPreview
          ? 'w-full rounded-2xl overflow-hidden border border-[var(--border)]'
          : 'min-h-screen w-full overflow-x-clip'
      } bg-[var(--bg)] text-[var(--fg)] transition-colors font-sans relative`}
    >
      {!embeddedPreview && (
        <div
          ref={progressBarRef}
          aria-hidden="true"
          className="page-scroll-progress fixed top-0 left-0 right-0 h-0.5 z-[70] bg-[var(--primary)] pointer-events-none"
        />
      )}

      {!embeddedPreview && (
        <a
          href="#auth-form-card"
          onClick={(e) => {
            e.preventDefault();
            openAuthModal('signin');
          }}
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-4 z-[60] px-4 py-2 rounded-lg text-xs font-semibold shadow-sm"
          style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
        >
          {copy.skipToLogin}
        </a>
      )}

      {/* CLASSIC STICKY FULL-WIDTH NAVIGATION BAR */}
      <LandingNavbar
        items={NAV_ITEMS}
        activeId={activeSectionId}
        onSelectItem={scrollToSection}
        onLogoClick={goToLandingHome}
        app={app}
        isMonoTheme={isMonoTheme}
        isScrolled={isScrolledPast80}
        embeddedPreview={embeddedPreview}
        onSignIn={() => openAuthModal('signin')}
        onRegisterShop={() => openAuthModal('signup')}
        onSupport={scrollToSupport}
        onMobileMenuOpenChange={setIsMobileNavOpen}
        signInLabel={copy.tabSignIn}
        registerLabel={copy.tabCreateAccount}
        languages={LANGUAGE_OPTIONS}
        currentLanguage={loginLang}
        onChangeLanguage={(code) => handleLanguageChange(code as LoginLanguage)}
      />

      {/* 4.1 FULL-WIDTH HERO SECTION (No boxed card, subtle primary glow + faint dots) */}
      <main>
        <section
          id="hero-section"
          ref={heroSectionRef}
          aria-labelledby="hero-heading"
          style={
            embeddedPreview
              ? undefined
              : { minHeight: 'calc(100dvh - 3.5rem - env(safe-area-inset-top))' }
          }
          className={`relative bg-[var(--surface-1)] border-b border-[var(--border)] overflow-hidden flex items-center ${
            embeddedPreview ? 'py-8 sm:py-10' : 'py-12 lg:py-16'
          }`}
        >
          {/* Subtle decorative radial glow (7% primary) + faint dot pattern */}
          <div
            aria-hidden="true"
            className="hero-parallax-glow pointer-events-none absolute -inset-y-16 inset-x-0"
            style={{
              backgroundImage:
                'radial-gradient(ellipse 60% 55% at 78% 40%, rgb(var(--primary-rgb) / 0.07), transparent 70%), radial-gradient(var(--border) 1px, transparent 1px)',
              backgroundSize: '100% 100%, 24px 24px',
            }}
          />

          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 relative z-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* LEFT: Hero Copy + CTAs (7 cols) — one vertical rhythm only */}
              <div className="lg:col-span-7">
                <div
                  className="hero-rise inline-flex min-h-8 items-center px-3 rounded-full border border-[var(--border)] font-mono text-xs font-semibold uppercase tracking-widest text-[var(--brand-primary)]"
                  style={{ backgroundColor: 'rgb(var(--primary-rgb) / 0.10)', '--i': 0 } as React.CSSProperties}
                >
                  {copy.heroEyebrow}
                </div>

                <h1
                  id="hero-heading"
                  aria-label={heroHeadline}
                  className="hero-rise mt-5 text-[1.85rem] leading-[1.15] sm:text-5xl sm:leading-[1.05] xl:text-6xl font-bold tracking-tight text-balance max-w-none sm:max-w-[20ch] text-[var(--fg)]"
                  style={{ '--i': 1 } as React.CSSProperties}
                >
                  {heroWords.map((word, idx) => (
                    <React.Fragment key={`${word}-${idx}`}>
                      <span className="hero-word-mask" aria-hidden="true">
                        <span
                          className="hero-word"
                          style={{ '--wi': idx } as React.CSSProperties}
                        >
                          {word}
                        </span>
                      </span>
                      {idx < heroWords.length - 1 ? ' ' : null}
                    </React.Fragment>
                  ))}
                </h1>

                <p
                  className="hero-rise mt-5 text-lg text-[var(--fg-muted)] leading-relaxed max-w-[34rem] text-pretty"
                  style={{ '--i': 3 } as React.CSSProperties}
                >
                  {copy.heroSubtitle}
                </p>

                {/* CTA group (2 rows max) */}
                <div className="hero-rise mt-8" style={{ '--i': 4 } as React.CSSProperties}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                    <button
                      type="button"
                      onClick={() => openAuthModal('signin')}
                      className="w-full sm:w-auto h-12 min-h-[48px] px-4 sm:px-6 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 transition-opacity hover:opacity-90 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
                      style={{
                        backgroundColor: 'var(--primary)',
                        color: 'var(--primary-fg)',
                      }}
                    >
                      <span>{copy.tabSignIn}</span>
                      <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => openAuthModal('signup')}
                      className="w-full sm:w-auto h-12 min-h-[48px] px-4 sm:px-6 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg)] hover:border-[var(--brand-primary)] font-semibold text-sm inline-flex items-center justify-center gap-2 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
                    >
                      <span>{copy.tabCreateAccount}</span>
                    </button>
                  </div>

                  {/* Row 2: Full-width Play Store & APK + Support link */}
                  <div className="mt-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setIsAppDownloadOpen(true)}
                      className="w-full sm:w-auto h-12 min-h-[48px] px-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg)] hover:border-[var(--brand-primary)] text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
                        <path fill="#00E676" d="M3.6 2.3L14.2 12 3.6 21.7c-.4-.3-.6-.8-.6-1.4V3.7c0-.6.2-1.1.6-1.4z" />
                        <path fill="#00B0FF" d="M14.2 12l3.4-3.2L5.3 2c-.6-.3-1.2-.3-1.7.3L14.2 12z" />
                        <path fill="#FF3D00" d="M17.6 15.2L14.2 12 3.6 21.7c.5.6 1.1.6 1.7.3l12.3-6.8z" />
                        <path fill="#FFC400" d="M21 12c0 .6-.3 1.1-.9 1.4l-2.5 1.8L14.2 12l3.4-3.2 2.5 1.8c.6.3.9.8.9 1.4z" />
                      </svg>
                      <span>Play Store &amp; APK / Download App</span>
                    </button>

                    <button
                      type="button"
                      onClick={scrollToSupport}
                      className="w-full sm:w-auto h-12 min-h-[48px] px-4 rounded-xl text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)] text-sm font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
                    >
                      <Headset className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Support &amp; Help</span>
                    </button>
                  </div>
                </div>

                {/* Visible "Skip to login form" shortcut (straight to the Sign In form) */}
                <button
                  type="button"
                  onClick={() => openAuthModal('signin')}
                  className="hero-rise mt-4 inline-flex items-center gap-1.5 rounded text-sm font-semibold text-[var(--brand-primary)] hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
                  style={{ '--i': 4 } as React.CSSProperties}
                >
                  <span>{copy.skipToLogin}</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </button>

                {/* Proof line as 3 inline items with dot separators */}
                <div
                  className="hero-rise mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-[var(--fg-muted)]"
                  style={{ '--i': 5 } as React.CSSProperties}
                >
                  {copy.photoFooterRight.split('•').map((part, idx) => (
                    <React.Fragment key={idx}>
                      {idx > 0 && (
                        <span aria-hidden="true" className="text-[var(--border)]">
                          •
                        </span>
                      )}
                      <span>{part.trim()}</span>
                    </React.Fragment>
                  ))}
                </div>
              </div>

              {/* RIGHT: Stylized POS Bill Mock Panel & Zero-Shift GPU-Sliding Auth Stage (5 cols) */}
              <div className="lg:col-span-5 lg:relative lg:h-[632px]">
                <div
                  aria-hidden="true"
                  className={`w-full lg:absolute lg:inset-0 lg:flex lg:items-center transition-all duration-300 ${
                    isAuthModalOpen
                      ? 'hidden lg:flex lg:opacity-0 lg:-translate-x-4 lg:pointer-events-none'
                      : 'opacity-100 translate-x-0'
                  }`}
                >
                  <div className="hero-parallax-card w-full relative py-3">
                    {/* Overlapping Chip 1 (Top-left edge on sm+) */}
                    <div
                      className="hero-chip-pop hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[var(--border)] bg-[var(--surface-1)] text-xs font-semibold text-[var(--fg)] shadow-sm absolute top-0 left-4 z-20"
                      style={{ '--i': 0 } as React.CSSProperties}
                    >
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      />
                      <span>{copy.specStockValue}</span>
                    </div>

                    {/* Overlapping Chip 2 (Top-right edge on sm+) */}
                    <div
                      className="hero-chip-pop hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[var(--border)] bg-[var(--surface-1)] text-xs font-semibold text-[var(--fg)] shadow-sm absolute top-0 right-4 z-20"
                      style={{ '--i': 1 } as React.CSSProperties}
                    >
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      />
                      <span>{copy.specBillingValue}</span>
                    </div>

                    {/* Main POS Bill Mock Card */}
                    <div className="hero-card-in rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-5 md:px-6 pt-7 pb-7 space-y-5 relative z-10">
                      <div className="flex items-start justify-between gap-3 pb-4 border-b border-[var(--border)]">
                        <div>
                          <div className="font-mono text-xs uppercase tracking-widest text-[var(--fg-muted)]">
                            Counter Receipt #POS-042
                          </div>
                          <div className="text-lg font-semibold text-[var(--fg)] mt-0.5">
                            Shree Dairy &amp; Mart
                          </div>
                        </div>
                        <span
                          className="px-2.5 py-1 rounded-lg font-mono text-xs font-semibold uppercase tracking-widest"
                          style={{
                            backgroundColor: 'rgb(var(--primary-rgb) / 0.14)',
                            color: 'var(--brand-primary)',
                          }}
                        >
                          Paid · UPI
                        </span>
                      </div>

                      {/* 3 Bill Line Items */}
                      <div className="space-y-3">
                        {BILL_ITEMS.map((item, idx) => (
                          <div
                            key={item.name}
                            className="hero-line-item flex items-center justify-between gap-3 text-sm"
                            style={{ '--i': idx } as React.CSSProperties}
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[var(--fg)] truncate">
                                {item.name}
                              </div>
                              <div className="text-xs text-[var(--fg-muted)]">
                                {item.qty}
                              </div>
                            </div>
                            <span className="font-semibold text-[var(--fg)] tabular-nums shrink-0">
                              {item.price}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Total + Minimal UPI QR Placeholder */}
                      <div className="pt-4 border-t border-[var(--border)] flex items-center justify-between gap-4">
                        <div>
                          <div className="text-xs font-semibold uppercase tracking-widest font-mono text-[var(--fg-muted)]">
                            Net Total
                          </div>
                          <div className="text-2xl font-bold text-[var(--fg)] tabular-nums">
                            ₹{heroNetTotal.toLocaleString('en-IN')}
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="text-xs text-[var(--fg-muted)] text-right leading-tight">
                            UPI QR
                            <br />
                            Verified
                          </span>
                          <div className="grid grid-cols-5 gap-0.5 w-12 h-12 p-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border)]">
                            {QR_CELLS.map((on, i) => (
                              <span
                                key={i}
                                className="rounded-[1px]"
                                style={{
                                  backgroundColor: on ? 'var(--fg)' : 'transparent',
                                  opacity: on ? 0.85 : 1,
                                }}
                              />
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Mobile inline chips so all 3 facts stay visible on mobile too */}
                      <div className="flex flex-wrap gap-2 pt-2 sm:hidden">
                        <span className="px-2.5 py-1 rounded-full border border-[var(--border)] bg-[var(--surface-1)] text-xs font-semibold text-[var(--fg)]">
                          {copy.specBillingValue}
                        </span>
                        <span className="px-2.5 py-1 rounded-full border border-[var(--border)] bg-[var(--surface-1)] text-xs font-semibold text-[var(--fg)]">
                          {copy.specStockValue}
                        </span>
                        <span className="px-2.5 py-1 rounded-full border border-[var(--border)] bg-[var(--surface-1)] text-xs font-semibold text-[var(--fg)]">
                          {copy.specStaffValue}
                        </span>
                      </div>
                    </div>

                    {/* Overlapping Chip 3 (Bottom-right edge on sm+) */}
                    <div
                      className="hero-chip-pop hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[var(--border)] bg-[var(--surface-1)] text-xs font-semibold text-[var(--fg)] shadow-sm absolute bottom-0 right-4 z-20"
                      style={{ '--i': 2 } as React.CSSProperties}
                    >
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      />
                      <span>{copy.specStaffValue}</span>
                    </div>
                  </div>
                </div>

                {isAuthModalOpen && (
                  <div className="w-full lg:absolute lg:inset-0 lg:flex lg:items-center z-20">
                    <section
                      id="auth-form-card"
                      className="w-full animate-auth-slide-right"
                    >
                      <div className="w-full rounded-2xl bg-[var(--surface-1)] border border-[var(--border)] shadow-sm p-4 sm:p-5 sm:h-[624px] flex flex-col">
                        <div className="shrink-0 space-y-2.5">
                          <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-[var(--border)]">
                            <span className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-widest text-[var(--fg-muted)]">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: 'var(--brand-primary)' }}
                              />
                              <span>{themeMeta.label}</span>
                            </span>
                            <button
                              type="button"
                              onClick={closeAuthModal}
                              aria-label="Close sign in panel"
                              className="min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)] transition cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="space-y-0.5">
                            <h2
                              id="auth-modal-heading"
                              className="text-lg sm:text-xl font-semibold tracking-tight text-[var(--fg)]"
                            >
                              {mode === 'signin' && copy.signInHeading}
                              {mode === 'signup' && copy.signUpHeading}
                              {mode === 'forgot' && copy.forgotHeading}
                            </h2>
                            <p className="text-xs sm:text-[13px] text-[var(--fg-muted)] leading-snug">
                              {mode === 'signin' && copy.signInSubheading}
                              {mode === 'signup' && copy.signUpSubheading}
                              {mode === 'forgot' && copy.forgotSubheading}
                            </p>
                          </div>

                          {/* Segmented Tabs */}
                          {mode !== 'forgot' && (
                            <div className="grid grid-cols-2 p-1 rounded-xl bg-brand-bg border border-brand-border gap-1">
                              <button
                                type="button"
                                onClick={() => switchMode('signin')}
                                className={`min-h-[38px] py-1.5 rounded-lg text-xs sm:text-[13px] font-bold transition-all cursor-pointer ${
                                  mode === 'signin'
                                    ? 'bg-brand-surface text-brand-fg shadow-2xs border border-brand-border'
                                    : 'text-brand-muted hover:text-brand-fg'
                                }`}
                              >
                                {copy.tabSignIn}
                              </button>
                              <button
                                type="button"
                                onClick={() => switchMode('signup')}
                                className={`min-h-[38px] py-1.5 rounded-lg text-xs sm:text-[13px] font-bold transition-all cursor-pointer ${
                                  mode === 'signup'
                                    ? 'bg-brand-surface text-brand-fg shadow-2xs border border-brand-border'
                                    : 'text-brand-muted hover:text-brand-fg'
                                }`}
                              >
                                {copy.tabCreateAccount}
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex-1 min-h-0 overflow-y-auto pt-2.5 flex flex-col justify-between gap-2">
                          <div className="space-y-2.5">

                {/* Alerts */}
                {selectedPlanNotice && !formError && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="p-3 rounded-xl border flex items-start gap-2.5 text-xs font-medium"
                    style={{
                      backgroundColor: 'rgb(var(--primary-rgb) / 0.10)',
                      borderColor: 'rgb(var(--primary-rgb) / 0.35)',
                      color: 'var(--fg)',
                    }}
                  >
                    <CheckCircle2 className="w-4 h-4 text-[var(--brand-primary)] shrink-0 mt-0.5" />
                    <span>{selectedPlanNotice}</span>
                  </div>
                )}

                {sessionExpiredNotice && !formError && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200 font-medium"
                  >
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{sessionExpiredNotice}</span>
                  </div>
                )}

                {formError && (
                  <div
                    role="alert"
                    aria-live="polite"
                    className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200 font-medium"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                {formSuccess && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200 font-medium"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-2">
                      <span className="block">{formSuccess}</span>
                      {confirmEmail && (
                        <a
                          href={confirmationInboxUrl(confirmEmail)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-10 items-center justify-center rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-500"
                        >
                          {copy.openConfirmEmail}
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {/* 1. SIGN IN FORM */}
                {mode === 'signin' && (
                  <div className="space-y-2">
                    <form onSubmit={handleSignInSubmit(onSignIn)} className="space-y-2" noValidate>
                      <div>
                        <label
                          htmlFor="signin-email"
                          className="block text-xs font-semibold text-brand-fg mb-1"
                        >
                          {copy.emailOrWorkerLabel}
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-muted pointer-events-none" />
                          <input
                            id="signin-email"
                            type="text"
                            inputMode="email"
                            autoComplete="username"
                            placeholder={copy.emailOrWorkerPlaceholder}
                            aria-invalid={signInErrors.email ? 'true' : 'false'}
                            aria-describedby={signInErrors.email ? 'signin-email-error' : undefined}
                            {...registerSignIn('email')}
                            className={`w-full min-h-[42px] pl-10 pr-3.5 bg-brand-bg rounded-xl text-base text-brand-fg placeholder:text-brand-muted border transition-colors focus:outline-none ${
                              signInErrors.email
                                ? 'border-rose-500'
                                : 'border-brand-border focus:border-brand-primary'
                            }`}
                          />
                        </div>
                        {signInErrors.email && (
                          <p id="signin-email-error" className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                            {signInErrors.email.message}
                          </p>
                        )}
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label
                            htmlFor="signin-password"
                            className="block text-xs font-semibold text-brand-fg"
                          >
                            {copy.passwordLabel}
                          </label>
                          <button
                            type="button"
                            onClick={() => switchMode('forgot')}
                            className="text-xs font-semibold text-brand-fg underline decoration-brand-primary underline-offset-2 hover:opacity-80 cursor-pointer"
                          >
                            {copy.forgotPasswordLink}
                          </button>
                        </div>
                        <div className="relative">
                          <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-muted pointer-events-none" />
                          <input
                            id="signin-password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            placeholder={copy.passwordPlaceholder}
                            aria-invalid={signInErrors.password ? 'true' : 'false'}
                            aria-describedby={
                              signInErrors.password ? 'signin-password-error' : undefined
                            }
                            {...registerSignIn('password')}
                            onKeyDown={handleKeyModifier}
                            onKeyUp={handleKeyModifier}
                            className={`w-full min-h-[42px] pl-10 pr-11 bg-brand-bg rounded-xl text-base text-brand-fg placeholder:text-brand-muted border transition-colors focus:outline-none [&::-ms-reveal]:hidden [&::-ms-clear]:hidden ${
                              signInErrors.password
                                ? 'border-rose-500'
                                : 'border-brand-border focus:border-brand-primary'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? copy.hidePassword : copy.showPassword}
                            aria-pressed={showPassword}
                            className="absolute inset-y-0 right-1.5 w-9 flex items-center justify-center text-brand-muted hover:text-brand-fg cursor-pointer rounded-lg"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>

                        {isCapsLockOn && (
                          <p className="text-xs text-amber-700 dark:text-amber-400 font-medium mt-1">
                            {copy.capsLockWarning}
                          </p>
                        )}

                        {signInErrors.password && (
                          <p id="signin-password-error" className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                            {signInErrors.password.message}
                          </p>
                        )}
                      </div>

                      <label className="flex items-center gap-2 cursor-pointer select-none min-h-[24px]">
                        <input
                          type="checkbox"
                          {...registerSignIn('rememberMe')}
                          className="w-4 h-4 rounded border-brand-border bg-brand-bg accent-brand-primary"
                        />
                        <span className="text-xs text-brand-muted font-medium">
                          {copy.rememberMe}
                        </span>
                      </label>

                      <button
                        type="submit"
                        disabled={isSubmitting}
                        aria-busy={isSubmitting}
                        className="w-full min-h-[42px] px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-opacity hover:opacity-95 shadow-xs disabled:opacity-60 cursor-pointer"
                        style={{
                          backgroundColor: 'var(--brand-btn-bg)',
                          color: 'var(--brand-btn-fg)',
                        }}
                      >
                        {isSubmitting ? (
                          <>
                            <QLoader variant="button" label={copy.signingInBtn} mono={isMonoTheme} />
                            <span>{copy.signingInBtn}</span>
                          </>
                        ) : (
                          <>
                            <span>{copy.signInBtn}</span>
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                      </button>

                      <div className="relative py-0.5">
                        <div className="absolute inset-0 flex items-center">
                          <div className="w-full border-t border-brand-border" />
                        </div>
                        <div className="relative flex justify-center text-[11px] uppercase">
                          <span className="bg-brand-surface px-2.5 text-brand-muted font-semibold">
                            {copy.orDivider}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isGoogleLoading || isSubmitting}
                        aria-busy={isGoogleLoading}
                        onClick={handleGoogleSignIn}
                        className="w-full min-h-[42px] px-4 rounded-xl bg-brand-bg hover:bg-black/5 dark:hover:bg-white/5 border border-brand-border text-brand-fg font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        {isGoogleLoading ? (
                          <>
                            <QLoader variant="button" label={copy.googleConnecting} mono={isMonoTheme} />
                            <span>{copy.googleConnecting}</span>
                          </>
                        ) : (
                          <>
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 48 48"
                              fill="none"
                              aria-hidden="true"
                              className="w-[18px] h-[18px] shrink-0"
                            >
                              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                              <path fill="#FBBC05" d="M10.53 28.59a14.5 14.5 0 0 1 0-9.18l-7.98-6.19a24.08 24.08 0 0 0 0 21.56l7.98-6.19z" />
                              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                            </svg>
                            <span>{copy.googleBtn}</span>
                          </>
                        )}
                      </button>
                    </form>

                    <p className="text-center text-xs text-brand-muted pt-1">
                      {copy.newStorePrompt}{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('signup')}
                        className="font-bold text-brand-fg underline decoration-brand-primary underline-offset-2 hover:opacity-80 cursor-pointer"
                      >
                        {copy.newStoreAction}
                      </button>
                    </p>
                  </div>
                )}

                {/* 2. CREATE STORE ACCOUNT FORM */}
                {mode === 'signup' && (
                  <div className="space-y-4">
                    <form onSubmit={handleSignUpSubmit(onSignUp)} className="space-y-2.5" noValidate>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                        <div>
                          <label
                            htmlFor="signup-fullname"
                            className="block text-xs font-semibold text-brand-fg mb-1 truncate"
                          >
                            {copy.fullNameLabel}
                          </label>
                          <div className="relative">
                            <UserIcon className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-muted pointer-events-none" />
                            <input
                              id="signup-fullname"
                              type="text"
                              placeholder={copy.fullNamePlaceholder}
                              aria-invalid={signUpErrors.fullName ? 'true' : 'false'}
                              aria-describedby={signUpErrors.fullName ? 'signup-name-error' : undefined}
                              {...registerSignUp('fullName')}
                              className={`w-full min-h-[44px] pl-10 pr-3 bg-brand-bg rounded-xl text-base text-brand-fg placeholder:text-brand-muted border transition-colors focus:outline-none ${
                                signUpErrors.fullName
                                  ? 'border-rose-500'
                                  : 'border-brand-border focus:border-brand-primary'
                              }`}
                            />
                          </div>
                          {signUpErrors.fullName && (
                            <p id="signup-name-error" className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                              {signUpErrors.fullName.message}
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor="signup-shopname"
                            title={`${copy.shopNameLabel} ${copy.shopNameHint}`}
                            className="block text-xs font-semibold text-brand-fg mb-1 truncate"
                          >
                            {copy.shopNameLabel}
                          </label>
                          <div className="relative">
                            <Store className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-muted pointer-events-none" />
                            <input
                              id="signup-shopname"
                              type="text"
                              placeholder={copy.shopNamePlaceholder}
                              {...registerSignUp('shopName')}
                              className="w-full min-h-[44px] pl-10 pr-3 bg-brand-bg rounded-xl text-base text-brand-fg placeholder:text-brand-muted border border-brand-border focus:border-brand-primary focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="signup-email"
                          className="block text-xs font-semibold text-brand-fg mb-1"
                        >
                          {copy.emailLabel}
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-muted pointer-events-none" />
                          <input
                            id="signup-email"
                            type="email"
                            inputMode="email"
                            autoComplete="username"
                            placeholder={copy.emailPlaceholder}
                            aria-invalid={signUpErrors.email ? 'true' : 'false'}
                            aria-describedby={signUpErrors.email ? 'signup-email-error' : undefined}
                            {...registerSignUp('email')}
                            className={`w-full min-h-[44px] pl-10 pr-3.5 bg-brand-bg rounded-xl text-base text-brand-fg placeholder:text-brand-muted border transition-colors focus:outline-none ${
                              signUpErrors.email
                                ? 'border-rose-500'
                                : 'border-brand-border focus:border-brand-primary'
                            }`}
                          />
                        </div>
                        {signUpErrors.email && (
                          <p id="signup-email-error" className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                            {signUpErrors.email.message}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="signup-password"
                            className="block text-xs font-semibold text-brand-fg mb-1"
                          >
                            {copy.passwordLabel}
                          </label>
                          <div className="relative">
                            <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-muted pointer-events-none" />
                            <input
                              id="signup-password"
                              type={showPassword ? 'text' : 'password'}
                              autoComplete="new-password"
                              placeholder={copy.passwordPlaceholder}
                              aria-invalid={signUpErrors.password ? 'true' : 'false'}
                              aria-describedby={
                                signUpErrors.password ? 'signup-password-error' : undefined
                              }
                              {...registerSignUp('password')}
                              onKeyDown={handleKeyModifier}
                              onKeyUp={handleKeyModifier}
                              className={`w-full min-h-[48px] pl-10 pr-10 bg-brand-bg rounded-xl text-base text-brand-fg placeholder:text-brand-muted border transition-colors focus:outline-none [&::-ms-reveal]:hidden [&::-ms-clear]:hidden ${
                                signUpErrors.password
                                  ? 'border-rose-500'
                                  : 'border-brand-border focus:border-brand-primary'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((prev) => !prev)}
                              aria-label={showPassword ? copy.hidePassword : copy.showPassword}
                              aria-pressed={showPassword}
                              className="absolute inset-y-0 right-1.5 w-8 flex items-center justify-center text-brand-muted hover:text-brand-fg cursor-pointer"
                            >
                              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                          {signUpErrors.password && (
                            <p id="signup-password-error" className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                              {signUpErrors.password.message}
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor="signup-confirm-password"
                            className="block text-xs font-semibold text-brand-fg mb-1"
                          >
                            {copy.confirmPasswordLabel}
                          </label>
                          <div className="relative">
                            <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-muted pointer-events-none" />
                            <input
                              id="signup-confirm-password"
                              type={showPassword ? 'text' : 'password'}
                              autoComplete="new-password"
                              placeholder={copy.passwordPlaceholder}
                              aria-invalid={signUpErrors.confirmPassword ? 'true' : 'false'}
                              aria-describedby={
                                signUpErrors.confirmPassword ? 'signup-confirm-password-error' : undefined
                              }
                              {...registerSignUp('confirmPassword')}
                              className={`w-full min-h-[48px] pl-10 pr-3.5 bg-brand-bg rounded-xl text-base text-brand-fg placeholder:text-brand-muted border transition-colors focus:outline-none [&::-ms-reveal]:hidden [&::-ms-clear]:hidden ${
                                signUpErrors.confirmPassword
                                  ? 'border-rose-500'
                                  : 'border-brand-border focus:border-brand-primary'
                              }`}
                            />
                          </div>
                          {signUpErrors.confirmPassword && (
                            <p id="signup-confirm-password-error" className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                              {signUpErrors.confirmPassword.message}
                            </p>
                          )}
                        </div>
                      </div>

                      {isCapsLockOn && (
                        <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                          {copy.capsLockWarning}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={isSubmitting}
                        aria-busy={isSubmitting}
                        className="w-full min-h-[44px] px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-opacity hover:opacity-95 shadow-xs disabled:opacity-60 cursor-pointer"
                        style={{
                          backgroundColor: 'var(--brand-btn-bg)',
                          color: 'var(--brand-btn-fg)',
                        }}
                      >
                        {isSubmitting ? (
                          <>
                            <QLoader variant="button" label={copy.creatingAccountBtn} mono={isMonoTheme} />
                            <span>{copy.creatingAccountBtn}</span>
                          </>
                        ) : (
                          <>
                            <span>{copy.createAccountBtn}</span>
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                      </button>
                    </form>

                    <p className="text-center text-xs text-brand-muted">
                      {copy.alreadyHaveAccount}{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('signin')}
                        className="font-bold text-brand-fg underline decoration-brand-primary underline-offset-2 hover:opacity-80 cursor-pointer"
                      >
                        {copy.backToSignIn}
                      </button>
                    </p>
                  </div>
                )}

                {/* 3. FORGOT PASSWORD FORM */}
                {mode === 'forgot' && (
                  <form onSubmit={handleForgotSubmit(onForgot)} className="space-y-4" noValidate>
                    <div>
                      <label
                        htmlFor="forgot-email"
                        className="block text-xs font-semibold text-brand-fg mb-1.5"
                      >
                        {copy.emailLabel}
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-muted pointer-events-none" />
                        <input
                          id="forgot-email"
                          type="email"
                          inputMode="email"
                          placeholder={copy.emailPlaceholder}
                          aria-invalid={forgotErrors.email ? 'true' : 'false'}
                          aria-describedby={forgotErrors.email ? 'forgot-email-error' : undefined}
                          {...registerForgot('email')}
                          className={`w-full min-h-[48px] pl-10 pr-3.5 bg-brand-bg rounded-xl text-base text-brand-fg placeholder:text-brand-muted border transition-colors focus:outline-none ${
                            forgotErrors.email
                              ? 'border-rose-500'
                              : 'border-brand-border focus:border-brand-primary'
                          }`}
                        />
                      </div>
                      {forgotErrors.email && (
                        <p id="forgot-email-error" className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                          {forgotErrors.email.message}
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      aria-busy={isSubmitting}
                      className="w-full min-h-[48px] px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-opacity hover:opacity-95 shadow-xs disabled:opacity-60 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--brand-btn-bg)',
                        color: 'var(--brand-btn-fg)',
                      }}
                    >
                      {isSubmitting ? (
                        <>
                          <QLoader variant="button" label={copy.sendingResetBtn} mono={isMonoTheme} />
                          <span>{copy.sendingResetBtn}</span>
                        </>
                      ) : (
                        <>
                          <span>{copy.sendResetBtn}</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>

                    <div className="text-center">
                      <button
                        type="button"
                        onClick={() => switchMode('signin')}
                        className="text-xs font-bold text-brand-fg underline decoration-brand-primary underline-offset-2 hover:opacity-80 cursor-pointer"
                      >
                        &larr; {copy.backToSignIn}
                      </button>
                    </div>
                  </form>
                )}

                          </div>
                        </div>

                        <div className="shrink-0 pt-2 mt-1.5 border-t border-[var(--border)] space-y-1 text-[11px] text-[var(--fg-muted)] leading-snug">
                          <p>{copy.footerHelp}</p>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <a
                              href="/privacy"
                              onClick={(e) => {
                                e.preventDefault();
                                triggerLegalDocModal('privacy');
                              }}
                              className="font-semibold text-[var(--brand-primary)] hover:underline"
                            >
                              Privacy Policy
                            </a>
                            <span aria-hidden="true">&bull;</span>
                            <a
                              href="/terms"
                              onClick={(e) => {
                                e.preventDefault();
                                triggerLegalDocModal('terms');
                              }}
                              className="font-semibold text-[var(--brand-primary)] hover:underline"
                            >
                              Terms
                            </a>
                            <span aria-hidden="true">&bull;</span>
                            <a
                              href="/data-deletion"
                              onClick={(e) => {
                                e.preventDefault();
                                triggerLegalDocModal('data-deletion');
                              }}
                              className="font-semibold text-[var(--brand-primary)] hover:underline"
                            >
                              Data Deletion
                            </a>
                            <span aria-hidden="true">&bull;</span>
                            <button
                              type="button"
                              onClick={() => triggerPermissionsManagerModal()}
                              className="font-semibold text-[var(--fg)] hover:text-[var(--brand-primary)] hover:underline cursor-pointer"
                            >
                              Permissions
                            </button>
                          </div>
                        </div>
                      </div>
                    </section>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {!embeddedPreview && (
        <PreLoginSections
          copy={copy}
          onFocusLogin={focusLoginForm}
          onOpenSignUp={() => {
            openAuthModal('signup');
            if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
              window.scrollTo({ top: 0, behavior: getScrollBehavior() });
            }
          }}
          onSelectPlan={(planSummary, isFree, planId, cycle) => {
            setPendingPlanChoice({ planId, cycle });
            setSelectedPlanNotice(
              isFree
                ? `${planSummary} selected — Sign in or create your free store workspace to start.`
                : `${planSummary} — Sign in or register your store workspace to continue.`
            );
            openAuthModal(isFree ? 'signin' : 'signup');
            if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
              window.scrollTo({ top: 0, behavior: getScrollBehavior() });
            }
          }}
          onOpenSupport={scrollToSupport}
          onOpenAppDownload={() => setIsAppDownloadOpen(true)}
          onBackToTop={scrollToTop}
        />
      )}

      <AppDownloadModal
        isOpen={isAppDownloadOpen}
        onClose={() => setIsAppDownloadOpen(false)}
      />

      {!embeddedPreview && <FloatingSupportButton hidden={isMobileNavOpen} />}
    </div>
  );
};
