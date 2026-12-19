import React, { useMemo, useState } from 'react';
import { QuickerStoreLogo } from '../Common/QuickerStoreLogo';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { PLATFORM_BRANDING } from '../../config/branding';
import { PreLoginSections } from './PreLoginSections';
import { LOGIN_TRANSLATIONS, type LoginLanguage } from './loginTranslations';
import {
  Lock,
  Mail,
  User as UserIcon,
  Store,
  Eye,
  EyeOff,
  ArrowRight,
  CheckCircle2,
  Sun,
  Moon,
  AlertCircle,
  Loader2,
  Globe,
} from 'lucide-react';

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

export const LoginPage: React.FC = () => {
  const {
    signInWithEmail,
    signInWithGoogle,
    signUpWithEmail,
    resetPassword,
    sessionExpiredNotice,
    clearSessionExpiredNotice,
  } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();

  const [loginLang, setLoginLang] = useState<LoginLanguage>(getInitialLoginLang);
  const copy = LOGIN_TRANSLATIONS[loginLang];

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

  // Form-level alert messages
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  // Dynamic localized Zod schemas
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
    defaultValues: {
      email: '',
      password: '',
      rememberMe: false,
    },
  });

  const {
    register: registerSignUp,
    handleSubmit: handleSignUpSubmit,
    formState: { errors: signUpErrors },
    reset: resetSignUp,
  } = useForm<SignUpFormData>({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      fullName: '',
      shopName: '',
      email: '',
      password: '',
      confirmPassword: '',
    },
  });

  const {
    register: registerForgot,
    handleSubmit: handleForgotSubmit,
    formState: { errors: forgotErrors },
    reset: resetForgot,
  } = useForm<ForgotFormData>({
    resolver: zodResolver(forgotSchema),
    defaultValues: {
      email: '',
    },
  });

  const handleKeyModifier = (e: React.KeyboardEvent<HTMLInputElement>) => {
    setIsCapsLockOn(e.getModifierState('CapsLock'));
  };

  const onSignIn = async (data: SignInFormData) => {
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
    setShowPassword(false);
    setIsCapsLockOn(false);
    resetSignIn();
    resetSignUp();
    resetForgot();
  };

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const focusLoginForm = () => {
    setMode('signin');
    const card = document.getElementById('auth-form-card');
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setTimeout(() => {
      document.getElementById('signin-email')?.focus();
    }, 220);
  };

  return (
    <div className="h-full h-dvh w-full overflow-y-auto overflow-x-hidden overscroll-y-contain bg-[#FAF9F6] dark:bg-[#0D1110] text-stone-900 dark:text-stone-100 transition-colors selection:bg-emerald-700 selection:text-white font-sans relative">
      {/* Accessibility Skip-To-Form Link */}
      <a
        href="#auth-form-card"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 z-50 px-4 py-2 bg-emerald-800 text-white rounded-md text-xs font-semibold"
      >
        {copy.skipToLogin}
      </a>

      {/* ============================================================ */}
      {/* CLEAN TOP NAVIGATION BAR WITH LANGUAGE & THEME CONTROLS      */}
      {/* ============================================================ */}
      <header className="sticky top-0 z-30 min-h-14 w-full bg-[#FAF9F6]/95 dark:bg-[#0D1110]/95 backdrop-blur-md border-b border-stone-200 dark:border-emerald-950/60">
        <div className="max-w-7xl mx-auto min-h-14 px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-3">
          {/* Brand Title */}
          <div className="flex items-center gap-2.5 min-w-0">
            <QuickerStoreLogo size="sm" showWordmark={false} />
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="font-extrabold text-sm sm:text-base text-stone-900 dark:text-stone-100 tracking-tight truncate">
                {PLATFORM_BRANDING.ecosystemName} {PLATFORM_BRANDING.apps.store.role}
              </span>
              <span className="hidden sm:inline text-xs font-medium text-emerald-700 dark:text-emerald-400">
                / {copy.navPlatformSub}
              </span>
            </div>
          </div>

          {/* Nav Links + Language Switcher + Theme Toggle */}
          <nav className="flex items-center gap-2 shrink-0" aria-label="Pre-login navigation">
            <div className="hidden xl:flex items-center gap-1 mr-1">
              {[
                { id: 'features', label: copy.navModules },
                { id: 'showcase', label: copy.navCounterPhotos },
                { id: 'workflow', label: copy.navWorkflow },
                { id: 'security', label: copy.navSecurity },
              ].map((nav) => (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => scrollToSection(nav.id)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200/60 dark:hover:bg-emerald-950/50 transition-colors cursor-pointer"
                >
                  {nav.label}
                </button>
              ))}
            </div>

            {/* Trilingual Segmented Switcher: EN / मराठी / हिंदी */}
            <div
              role="group"
              aria-label={copy.langLabel}
              className="inline-flex items-center p-0.5 rounded-xl bg-stone-200/80 dark:bg-[#151D1A] border border-stone-300/70 dark:border-emerald-900/60"
            >
              <Globe className="w-3.5 h-3.5 text-stone-500 dark:text-emerald-400 ml-2 mr-1 hidden sm:block shrink-0" />
              {LANGUAGE_OPTIONS.map((opt) => {
                const isActive = loginLang === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => handleLanguageChange(opt.code)}
                    aria-pressed={isActive}
                    title={opt.nativeLabel}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      isActive
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              className="w-9 h-9 rounded-xl text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-[#151D1A] border border-stone-300/70 dark:border-emerald-900/60 transition-colors flex items-center justify-center cursor-pointer"
              aria-label={copy.toggleTheme}
              title={copy.toggleTheme}
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-stone-700" />
              )}
            </button>
          </nav>
        </div>
      </header>

      {/* ============================================================ */}
      {/* REDESIGNED SPLIT HERO & AUTH WORKSPACE                       */}
      {/* ============================================================ */}
      <main className="border-b border-stone-200 dark:border-emerald-950/60 bg-gradient-to-b from-[#F3F5F2] to-[#FAF9F6] dark:from-[#0E1513] dark:to-[#0D1110]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* LEFT SHOWCASE COLUMN (desktop left, mobile second) */}
          <div className="order-2 lg:order-1 lg:col-span-6 space-y-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-100/90 dark:bg-emerald-950/80 border border-emerald-300/70 dark:border-emerald-800/70 text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                <span>{copy.heroEyebrow}</span>
              </div>

              <h1 className="text-2xl sm:text-3xl lg:text-[2.15rem] font-extrabold tracking-tight text-stone-900 dark:text-white leading-[1.2]">
                {copy.heroTitle}
              </h1>

              <p className="text-sm sm:text-[15px] text-stone-600 dark:text-stone-300 leading-relaxed max-w-xl">
                {copy.heroSubtitle}
              </p>
            </div>

            {/* Clean Framed Counter Product Photograph */}
            <div className="rounded-2xl overflow-hidden border border-stone-300/80 dark:border-emerald-900/60 bg-white dark:bg-[#131917] shadow-md">
              <div className="aspect-[16/9] w-full overflow-hidden bg-stone-200 dark:bg-stone-900">
                <img
                  src="/prelogin/hero-counter.jpg"
                  alt="Retail checkout counter with tablet billing terminal, barcode scanner and dairy refrigerator"
                  className="w-full h-full object-cover object-center"
                />
              </div>
              <div className="px-4 py-3 border-t border-stone-200 dark:border-emerald-950/70 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600 dark:text-stone-400">
                <span className="font-semibold text-stone-800 dark:text-stone-200">
                  {copy.photoFooterLeft}
                </span>
                <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                  {copy.photoFooterRight}
                </span>
              </div>
            </div>

            {/* 4-Card Capability Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: copy.specBillingLabel, value: copy.specBillingValue },
                { label: copy.specStockLabel, value: copy.specStockValue },
                { label: copy.specStaffLabel, value: copy.specStaffValue },
                { label: copy.specOrdersLabel, value: copy.specOrdersValue },
              ].map((spec) => (
                <div
                  key={spec.label}
                  className="p-3 rounded-xl bg-white dark:bg-[#131917] border border-stone-200 dark:border-emerald-950/70 shadow-2xs space-y-0.5"
                >
                  <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 truncate">
                    {spec.label}
                  </div>
                  <div className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                    {spec.value}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* RIGHT ELEVATED AUTH CARD (mobile first, desktop right) */}
          <div id="auth-form-card" className="order-1 lg:order-2 lg:col-span-6">
            <div className="w-full max-w-[440px] mx-auto rounded-2xl bg-white dark:bg-[#141B18] border border-stone-200/90 dark:border-emerald-900/60 shadow-xl p-5 sm:p-8 space-y-5">
              {/* Terminal Heading */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    {copy.terminalEyebrow}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-stone-500 dark:text-stone-400">
                    {LANGUAGE_OPTIONS.find((l) => l.code === loginLang)?.nativeLabel}
                  </span>
                </div>
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-stone-900 dark:text-white">
                  {mode === 'signin' && copy.signInHeading}
                  {mode === 'signup' && copy.signUpHeading}
                  {mode === 'forgot' && copy.forgotHeading}
                </h2>
                <p className="text-xs sm:text-[13px] text-stone-600 dark:text-stone-400 leading-relaxed">
                  {mode === 'signin' && copy.signInSubheading}
                  {mode === 'signup' && copy.signUpSubheading}
                  {mode === 'forgot' && copy.forgotSubheading}
                </p>
              </div>

              {/* Segmented Pill Mode Tabs */}
              {mode !== 'forgot' && (
                <div className="grid grid-cols-2 p-1 rounded-xl bg-stone-100 dark:bg-[#0D1210] border border-stone-200 dark:border-emerald-950/80 gap-1">
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className={`py-2 rounded-lg text-xs sm:text-[13px] font-bold transition-all cursor-pointer ${
                      mode === 'signin'
                        ? 'bg-white dark:bg-[#19231F] text-emerald-800 dark:text-emerald-300 shadow-xs border border-stone-200/80 dark:border-emerald-800/60'
                        : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                    }`}
                  >
                    {copy.tabSignIn}
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className={`py-2 rounded-lg text-xs sm:text-[13px] font-bold transition-all cursor-pointer ${
                      mode === 'signup'
                        ? 'bg-white dark:bg-[#19231F] text-emerald-800 dark:text-emerald-300 shadow-xs border border-stone-200/80 dark:border-emerald-800/60'
                        : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                    }`}
                  >
                    {copy.tabCreateAccount}
                  </button>
                </div>
              )}

              {/* Alerts */}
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
                  <span>{formSuccess}</span>
                </div>
              )}

              {/* 1. SIGN IN FORM */}
              {mode === 'signin' && (
                <div className="space-y-4">
                  <form onSubmit={handleSignInSubmit(onSignIn)} className="space-y-3.5" noValidate>
                    <div>
                      <label
                        htmlFor="signin-email"
                        className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
                      >
                        {copy.emailOrWorkerLabel}
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                        <input
                          id="signin-email"
                          type="text"
                          inputMode="email"
                          autoComplete="username"
                          placeholder={copy.emailOrWorkerPlaceholder}
                          aria-invalid={signInErrors.email ? 'true' : 'false'}
                          aria-describedby={signInErrors.email ? 'signin-email-error' : undefined}
                          {...registerSignIn('email')}
                          className={`w-full h-11 pl-9 pr-3 bg-[#FAF9F6] dark:bg-[#0D1210] rounded-xl text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none ${
                            signInErrors.email
                              ? 'border-rose-500'
                              : 'border-stone-300 dark:border-emerald-900/70 focus:border-emerald-600 dark:focus:border-emerald-500'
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
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="signin-password"
                          className="block text-xs font-semibold text-stone-700 dark:text-stone-300"
                        >
                          {copy.passwordLabel}
                        </label>
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          {copy.forgotPasswordLink}
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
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
                          className={`w-full h-11 pl-9 pr-10 bg-[#FAF9F6] dark:bg-[#0D1210] rounded-xl text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none [&::-ms-reveal]:hidden [&::-ms-clear]:hidden ${
                            signInErrors.password
                              ? 'border-rose-500'
                              : 'border-stone-300 dark:border-emerald-900/70 focus:border-emerald-600 dark:focus:border-emerald-500'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? copy.hidePassword : copy.showPassword}
                          aria-pressed={showPassword}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 p-1 cursor-pointer"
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

                    <label className="flex items-center gap-2 cursor-pointer select-none pt-0.5">
                      <input
                        type="checkbox"
                        {...registerSignIn('rememberMe')}
                        className="w-4 h-4 rounded border-stone-300 dark:border-emerald-800 text-emerald-700 focus:ring-0 bg-white dark:bg-[#0D1210]"
                      />
                      <span className="text-xs text-stone-600 dark:text-stone-400">
                        {copy.rememberMe}
                      </span>
                    </label>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm disabled:opacity-60 cursor-pointer"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{copy.signingInBtn}</span>
                        </>
                      ) : (
                        <>
                          <span>{copy.signInBtn}</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>

                    <div className="relative py-1">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-stone-200 dark:border-emerald-950/70" />
                      </div>
                      <div className="relative flex justify-center text-[11px] uppercase">
                        <span className="bg-white dark:bg-[#141B18] px-2.5 text-stone-400 font-semibold">
                          {copy.orDivider}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isGoogleLoading || isSubmitting}
                      onClick={handleGoogleSignIn}
                      className="w-full h-11 px-4 rounded-xl bg-[#FAF9F6] dark:bg-[#0D1210] hover:bg-stone-100 dark:hover:bg-[#19231F] border border-stone-300 dark:border-emerald-900/70 text-stone-800 dark:text-stone-100 font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {isGoogleLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                          <span>{copy.googleConnecting}</span>
                        </>
                      ) : (
                        <>
                          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                            <path
                              fill="#4285F4"
                              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
                            />
                            <path
                              fill="#34A853"
                              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                            />
                            <path
                              fill="#EA4335"
                              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                            />
                          </svg>
                          <span>{copy.googleBtn}</span>
                        </>
                      )}
                    </button>
                  </form>

                  <p className="text-center text-xs text-stone-500 dark:text-stone-400 pt-1">
                    {copy.newStorePrompt}{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('signup')}
                      className="font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      {copy.newStoreAction}
                    </button>
                  </p>
                </div>
              )}

              {/* 2. CREATE STORE ACCOUNT FORM */}
              {mode === 'signup' && (
                <div className="space-y-4">
                  <form onSubmit={handleSignUpSubmit(onSignUp)} className="space-y-3" noValidate>
                    <div>
                      <label
                        htmlFor="signup-fullname"
                        className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                      >
                        {copy.fullNameLabel}
                      </label>
                      <div className="relative">
                        <UserIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                        <input
                          id="signup-fullname"
                          type="text"
                          placeholder={copy.fullNamePlaceholder}
                          aria-invalid={signUpErrors.fullName ? 'true' : 'false'}
                          aria-describedby={signUpErrors.fullName ? 'signup-name-error' : undefined}
                          {...registerSignUp('fullName')}
                          className={`w-full h-11 pl-9 pr-3 bg-[#FAF9F6] dark:bg-[#0D1210] rounded-xl text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none ${
                            signUpErrors.fullName
                              ? 'border-rose-500'
                              : 'border-stone-300 dark:border-emerald-900/70 focus:border-emerald-600 dark:focus:border-emerald-500'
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
                        className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                      >
                        {copy.shopNameLabel}{' '}
                        <span className="font-normal text-stone-400">{copy.shopNameHint}</span>
                      </label>
                      <div className="relative">
                        <Store className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                        <input
                          id="signup-shopname"
                          type="text"
                          placeholder={copy.shopNamePlaceholder}
                          {...registerSignUp('shopName')}
                          className="w-full h-11 pl-9 pr-3 bg-[#FAF9F6] dark:bg-[#0D1210] rounded-xl text-sm text-stone-900 dark:text-white border border-stone-300 dark:border-emerald-900/70 focus:border-emerald-600 dark:focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="signup-email"
                        className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                      >
                        {copy.emailLabel}
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                        <input
                          id="signup-email"
                          type="email"
                          inputMode="email"
                          autoComplete="username"
                          placeholder={copy.emailPlaceholder}
                          aria-invalid={signUpErrors.email ? 'true' : 'false'}
                          aria-describedby={signUpErrors.email ? 'signup-email-error' : undefined}
                          {...registerSignUp('email')}
                          className={`w-full h-11 pl-9 pr-3 bg-[#FAF9F6] dark:bg-[#0D1210] rounded-xl text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none ${
                            signUpErrors.email
                              ? 'border-rose-500'
                              : 'border-stone-300 dark:border-emerald-900/70 focus:border-emerald-600 dark:focus:border-emerald-500'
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
                          className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                        >
                          {copy.passwordLabel}
                        </label>
                        <div className="relative">
                          <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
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
                            className={`w-full h-11 pl-9 pr-9 bg-[#FAF9F6] dark:bg-[#0D1210] rounded-xl text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none [&::-ms-reveal]:hidden [&::-ms-clear]:hidden ${
                              signUpErrors.password
                                ? 'border-rose-500'
                                : 'border-stone-300 dark:border-emerald-900/70 focus:border-emerald-600 dark:focus:border-emerald-500'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? copy.hidePassword : copy.showPassword}
                            aria-pressed={showPassword}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 p-1 cursor-pointer"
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
                          className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                        >
                          {copy.confirmPasswordLabel}
                        </label>
                        <div className="relative">
                          <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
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
                            className={`w-full h-11 pl-9 pr-3 bg-[#FAF9F6] dark:bg-[#0D1210] rounded-xl text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none [&::-ms-reveal]:hidden [&::-ms-clear]:hidden ${
                              signUpErrors.confirmPassword
                                ? 'border-rose-500'
                                : 'border-stone-300 dark:border-emerald-900/70 focus:border-emerald-600 dark:focus:border-emerald-500'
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
                      className="w-full h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm disabled:opacity-60 cursor-pointer"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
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

                  <p className="text-center text-xs text-stone-500 dark:text-stone-400">
                    {copy.alreadyHaveAccount}{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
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
                      className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
                    >
                      {copy.emailLabel}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                      <input
                        id="forgot-email"
                        type="email"
                        inputMode="email"
                        placeholder={copy.emailPlaceholder}
                        aria-invalid={forgotErrors.email ? 'true' : 'false'}
                        aria-describedby={forgotErrors.email ? 'forgot-email-error' : undefined}
                        {...registerForgot('email')}
                        className={`w-full h-11 pl-9 pr-3 bg-[#FAF9F6] dark:bg-[#0D1210] rounded-xl text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none ${
                          forgotErrors.email
                            ? 'border-rose-500'
                            : 'border-stone-300 dark:border-emerald-900/70 focus:border-emerald-600 dark:focus:border-emerald-500'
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
                    className="w-full h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm disabled:opacity-60 cursor-pointer"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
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
                      className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      &larr; {copy.backToSignIn}
                    </button>
                  </div>
                </form>
              )}

              <p className="pt-3 border-t border-stone-200 dark:border-emerald-950/70 text-[11px] sm:text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
                {copy.footerHelp}
              </p>
            </div>
          </div>
        </div>
      </main>

      {/* ============================================================ */}
      {/* TRILINGUAL MODULES, PHOTOS & ACCESS OVERVIEW                 */}
      {/* ============================================================ */}
      <PreLoginSections
        copy={copy}
        onFocusLogin={focusLoginForm}
      />
    </div>
  );
};
