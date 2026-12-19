import React, { useState } from 'react';
import { QuickerStoreLogo } from '../Common/QuickerStoreLogo';
import { useActiveStoreProfile } from '../../services/storeProfileService';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { PLATFORM_BRANDING } from '../../config/branding';
import { 
  isRegistrationAllowedSync, 
  syncRegistrationSettingFromCloud, 
  subscribeToRegistrationSetting 
} from '../../lib/registrationConfig';
import {
  Milk,
  Lock,
  Mail,
  User as UserIcon,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  Sun,
  Moon,
  AlertCircle,
  Layers,
  Clock,
  ReceiptIndianRupee,
  Loader2
} from 'lucide-react';

export const LoginPage: React.FC = () => {
  const {
    signInWithEmail,
    signInWithGoogle,
    signUpWithEmail,
    continueAsGuest,
    resetPassword,
    sessionExpiredNotice,
    clearSessionExpiredNotice
  } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const { resolvedTheme, setTheme } = useTheme();
  const activeStore = useActiveStoreProfile();

  // Mode: 'signin' | 'signup' | 'forgot'
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [showPassword, setShowPassword] = useState(false);
  const [isCapsLockOn, setIsCapsLockOn] = useState(false);

  // Form-level alert messages
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  // Registration toggle state (Controlled dynamically by Shop Owner)
  const [isRegistrationEnabled, setIsRegistrationEnabled] = useState<boolean>(() => isRegistrationAllowedSync());

  // Listen to registration toggle changes (real-time & cloud sync)
  React.useEffect(() => {
    // 1. Sync from cloud
    syncRegistrationSettingFromCloud().then((allowed) => {
      setIsRegistrationEnabled(allowed);
      if (!allowed && mode === 'signup') {
        setMode('signin');
      }
    });

    // 2. Subscribe to cross-component and storage events
    const unsubscribe = subscribeToRegistrationSetting((allowed) => {
      setIsRegistrationEnabled(allowed);
      if (!allowed && mode === 'signup') {
        setMode('signin');
      }
    });

    return () => {
      unsubscribe();
    };
  }, [mode]);

  // Zod Schemas based on current mode
  const signInSchema = z.object({
    email: z
      .string()
      .trim()
      .min(2, { message: 'Enter your Email, Username, or Worker ID (min 2 characters)' })
      .refine((val) => !/\s/.test(val), { message: 'Email, Username, or Worker ID cannot contain spaces' }),
    password: z.string().min(1, { message: t('authPasswordRequired') }).min(6, { message: t('authPasswordMinLength') }),
    rememberMe: z.boolean().optional()
  });

  const signUpSchema = z.object({
    fullName: z.string().min(1, { message: t('authFullNameRequired') }),
    email: z.string().min(1, { message: t('authEmailRequired') }).email({ message: t('authEmailInvalid') }),
    password: z.string().min(1, { message: t('authPasswordRequired') }).min(6, { message: t('authPasswordMinLength') }),
    confirmPassword: z.string().min(1, { message: 'Confirm password is required' })
  }).refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword']
  });

  const forgotSchema = z.object({
    email: z.string().min(1, { message: t('authEmailRequired') }).email({ message: t('authEmailInvalid') })
  });

  type SignInFormData = z.infer<typeof signInSchema>;
  type SignUpFormData = z.infer<typeof signUpSchema>;
  type ForgotFormData = z.infer<typeof forgotSchema>;

  // React Hook Form for Sign In
  const {
    register: registerSignIn,
    handleSubmit: handleSignInSubmit,
    formState: { errors: signInErrors },
    reset: resetSignIn
  } = useForm<SignInFormData>({
    resolver: zodResolver(signInSchema),
    defaultValues: {
      email: '',
      password: '',
      rememberMe: false
    }
  });

  // React Hook Form for Sign Up
  const {
    register: registerSignUp,
    handleSubmit: handleSignUpSubmit,
    formState: { errors: signUpErrors },
    reset: resetSignUp
  } = useForm<SignUpFormData>({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      confirmPassword: ''
    }
  });

  // React Hook Form for Forgot Password
  const {
    register: registerForgot,
    handleSubmit: handleForgotSubmit,
    formState: { errors: forgotErrors },
    reset: resetForgot
  } = useForm<ForgotFormData>({
    resolver: zodResolver(forgotSchema),
    defaultValues: {
      email: ''
    }
  });

  // Check Caps Lock on password inputs
  const handleKeyModifier = (e: React.KeyboardEvent<HTMLInputElement>) => {
    setIsCapsLockOn(e.getModifierState('CapsLock'));
  };

  // Sign In Submission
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
          setFormError(t('authInvalidCredentials'));
        } else if (msg.includes('Worker') || msg.includes('Username') || msg.includes('Phase 87') || msg.includes('Multiple shops') || msg.includes('deactivated')) {
          setFormError(msg);
        } else if (msg.includes('too many') || msg.includes('rate limit')) {
          setFormError(t('authTooManyAttempts'));
        } else if (msg.includes('network') || msg.includes('fetch')) {
          setFormError(t('authNetworkError'));
        } else {
          setFormError(t('authInvalidCredentials'));
        }
      } else if (redirectView) {
        const viewLabel = redirectView === 'dashboard' 
          ? ('Dashboard')
          : redirectView === 'pos'
          ? ('Billing Counter')
          : ('Inventory');

        setFormSuccess(
          `Authorized! Redirecting to ${viewLabel}...`
        );
      }
    } catch {
      setFormError(t('authNetworkError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Sign Up Submission
  const onSignUp = async (data: SignUpFormData) => {
    setFormError(null);
    setFormSuccess(null);
    setIsSubmitting(true);
    try {
      const res = await signUpWithEmail(data.email.trim(), data.password, data.fullName.trim());
      if (res.error) {
        const msg = res.error.message || '';
        if (msg.includes('already registered') || msg.includes('user_already_exists')) {
          setFormError(
            'This email is already registered. Please sign in.'
          );
        } else if (msg.includes('Database error') || msg.includes('finding user')) {
          setFormError(
            'Server database error. Please sign in directly from the "Sign In" tab.'
          );
        } else {
          setFormError(msg || t('authInvalidCredentials'));
        }
      } else if (res.redirectView) {
        const viewLabel = res.redirectView === 'dashboard' 
          ? ('Dashboard')
          : res.redirectView === 'pos'
          ? ('Billing Counter')
          : ('Inventory');

        setFormSuccess(
          `Account authorized! Redirecting to ${viewLabel}...`
        );
      } else if (res.needsEmailConfirmation) {
        setFormSuccess(
          'Registration successful! Please sign in with your credentials.'
        );
        resetSignIn({
          email: data.email.trim(),
          password: data.password,
          rememberMe: true
        });
        setMode('signin');
      } else {
        setFormSuccess(t('authAccountCreated'));
        resetSignIn({
          email: data.email.trim(),
          password: data.password,
          rememberMe: true
        });
        setMode('signin');
      }
    } catch {
      setFormError(t('authNetworkError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Forgot Password Submission
  const onForgot = async (data: ForgotFormData) => {
    setFormError(null);
    setFormSuccess(null);
    setIsSubmitting(true);
    try {
      const { error } = await resetPassword(data.email.trim());
      if (error) {
        setFormError(error.message);
      } else {
        setFormSuccess(t('authResetEmailSent'));
        resetForgot();
      }
    } catch {
      setFormError(t('authNetworkError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Google OAuth (Gmail) Sign-In
  const handleGoogleSignIn = async () => {
    setFormError(null);
    setFormSuccess(null);
    setIsGoogleLoading(true);
    try {
      const { error } = await signInWithGoogle();
      if (error) {
        setFormError(error.message || 'Google sign-in could not be initiated.');
        setIsGoogleLoading(false);
      }
    } catch (err: any) {
      setFormError(err?.message || 'Google sign-in failed. Please try again.');
      setIsGoogleLoading(false);
    }
  };

  // Switch modes cleanly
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

  return (
    <div className="min-h-dvh lg:h-dvh lg:max-h-dvh flex flex-col lg:flex-row bg-[#f8fafc] dark:bg-[#0B1210] text-slate-900 dark:text-[#E7F0EC] transition-colors selection:bg-emerald-500 selection:text-white lg:overflow-hidden font-sans relative">
      
      {/* Accessibility Skip-To-Form Link */}
      <a
        href="#auth-form-card"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 z-50 px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold shadow-lg focus:outline-none focus:ring-2 focus:ring-emerald-400"
      >
        {t('authSkipToForm')}
      </a>

      {/* ============================================================ */}
      {/* LEFT BRAND PANEL (Desktop Only, exactly 52% width)           */}
      {/* ============================================================ */}
      <div className="hidden lg:flex lg:w-[52%] relative flex-col justify-between p-8 xl:p-10 text-white overflow-hidden select-none">
        
        {/* Full-bleed Optimized Hero Image Background with Dark Green Gradient Overlay */}
        <div className="absolute inset-0 z-0 bg-[#051710]">
          <picture>
            <source srcSet="/YDP.webp" type="image/webp" />
            <img
              src="/YDP.jpg"
              alt="Quicker Store Platform"
              loading="eager"
              decoding="async"
              className="w-full h-full object-cover object-center"
            />
          </picture>
          {/* Subtle gradient overlay: 40% opacity at top to 90% opacity at bottom */}
          <div className="absolute inset-0 bg-gradient-to-b from-[#051710]/40 via-[#051710]/75 to-[#051710]/95" />
        </div>

        {/* Ambient Glow Accents */}
        <div className="absolute top-0 right-0 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Top Branding (Quicker Store Mark + Active Business Card) */}
        <div className="relative z-10 flex items-center gap-3.5 bg-black/45 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-white/20 w-fit shadow-xl">
          <QuickerStoreLogo size="md" showWordmark={false} />
          <div className="pr-2">
            <div className="flex items-center gap-2">
              <h1 className="text-base xl:text-xl font-black tracking-tight text-white leading-tight">
                {PLATFORM_BRANDING.appName}
              </h1>
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-[10px] font-mono font-bold">
                {activeStore.code}
              </span>
            </div>
            <span className="text-[11px] font-semibold text-emerald-300 block">
              {PLATFORM_BRANDING.appSubtitle} &bull; Active Store: {activeStore.name}
            </span>
          </div>
        </div>

        {/* Bottom Stacked Section: Badge + Headline + Description + Feature Grid + Footer */}
        <div className="relative z-10 mt-auto flex flex-col space-y-3.5 xl:space-y-4 pt-4">
          
          {/* Small Badge */}
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold w-fit backdrop-blur-xs">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t('authErpBadge')}</span>
          </div>

          {/* Headline (Max 2 lines) */}
          <h2 className="text-2xl xl:text-3xl font-black leading-tight tracking-tight text-white line-clamp-2">
            {t('authHeadline')}
          </h2>

          {/* 2-line Description */}
          <p className="text-slate-300 text-xs xl:text-sm leading-relaxed line-clamp-2 max-w-xl">
            {t('authDescription')}
          </p>

          {/* Compact 2x2 Feature Grid */}
          <div className="grid grid-cols-2 gap-2.5 xl:gap-3 pt-1">
            
            {/* Feature 1: Multi-Batch */}
            <div className="p-3 xl:p-3.5 rounded-2xl bg-white/[0.08] border border-white/10 backdrop-blur-md space-y-0.5 hover:bg-white/[0.12] transition-colors">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg bg-emerald-500/20 text-emerald-300 flex items-center justify-center text-xs shrink-0">
                  <Layers className="w-3.5 h-3.5" />
                </div>
                <h4 className="font-bold text-xs xl:text-sm text-white truncate">
                  {t('authFeatureBatchTitle')}
                </h4>
              </div>
              <p className="text-[11px] text-slate-300/85 leading-snug line-clamp-1 pl-8">
                {t('authFeatureBatchDesc')}
              </p>
            </div>

            {/* Feature 2: FEFO Expiry */}
            <div className="p-3 xl:p-3.5 rounded-2xl bg-white/[0.08] border border-white/10 backdrop-blur-md space-y-0.5 hover:bg-white/[0.12] transition-colors">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg bg-orange-500/20 text-orange-300 flex items-center justify-center text-xs shrink-0">
                  <Clock className="w-3.5 h-3.5" />
                </div>
                <h4 className="font-bold text-xs xl:text-sm text-white truncate">
                  {t('authFeatureFefoTitle')}
                </h4>
              </div>
              <p className="text-[11px] text-slate-300/85 leading-snug line-clamp-1 pl-8">
                {t('authFeatureFefoDesc')}
              </p>
            </div>

            {/* Feature 3: Fast Counter POS */}
            <div className="p-3 xl:p-3.5 rounded-2xl bg-white/[0.08] border border-white/10 backdrop-blur-md space-y-0.5 hover:bg-white/[0.12] transition-colors">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg bg-teal-500/20 text-teal-300 flex items-center justify-center text-xs shrink-0">
                  <ReceiptIndianRupee className="w-3.5 h-3.5" />
                </div>
                <h4 className="font-bold text-xs xl:text-sm text-white truncate">
                  {t('authFeatureBillingTitle')}
                </h4>
              </div>
              <p className="text-[11px] text-slate-300/85 leading-snug line-clamp-1 pl-8">
                {t('authFeatureBillingDesc')}
              </p>
            </div>

            {/* Feature 4: Secure Cloud Sync */}
            <div className="p-3 xl:p-3.5 rounded-2xl bg-white/[0.08] border border-white/10 backdrop-blur-md space-y-0.5 hover:bg-white/[0.12] transition-colors">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg bg-amber-500/20 text-amber-300 flex items-center justify-center text-xs shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" />
                </div>
                <h4 className="font-bold text-xs xl:text-sm text-white truncate">
                  {t('authFeatureCloudTitle')}
                </h4>
              </div>
              <p className="text-[11px] text-slate-300/85 leading-snug line-clamp-1 pl-8">
                {t('authFeatureCloudDesc')}
              </p>
            </div>

          </div>

          {/* Footer Row */}
          <div className="pt-2.5 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-400">
            <span>&copy; {new Date().getFullYear()} {t('authCopyright')}</span>
            <span className="flex items-center gap-1.5 text-emerald-400 font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t('authEnterpriseGrade')}</span>
            </span>
          </div>

        </div>

      </div>

      {/* ============================================================ */}
      {/* RIGHT FORM PANEL (Mobile: 100%, Desktop: 48% width)         */}
      {/* ============================================================ */}
      <div className="w-full lg:w-[48%] flex flex-col justify-between h-full bg-[#f8fafc] dark:bg-[#0B1210] relative overflow-y-auto lg:overflow-y-hidden">
        
        {/* Top Controls Bar (Theme Toggle on Right — English-only app) */}
        <div className="p-6 pb-2 sm:pb-4 flex items-center justify-end gap-3 shrink-0">

          {/* Theme Toggle Button */}
          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            className="p-2.5 rounded-xl text-slate-600 dark:text-[#8FA69C] hover:bg-slate-200/70 dark:hover:bg-[#1A2A25] border border-slate-300/60 dark:border-[#24352F] transition-transform active:scale-95 min-h-[40px] min-w-[40px] flex items-center justify-center"
            aria-label={t('authToggleTheme')}
            title={t('authToggleTheme')}
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-slate-700" />
            )}
          </button>
        </div>

        {/* Center Form Card */}
        <div className="flex-1 flex flex-col items-center justify-center px-3.5 sm:px-8 py-3 sm:py-5 my-auto w-full">
          
          {/* Form Card Container with Watermark */}
          <div
            id="auth-form-card"
            className="w-full max-w-[420px] bg-white/95 dark:bg-[#131F1B]/95 backdrop-blur-xl rounded-3xl p-5 sm:p-7 border border-slate-200/90 dark:border-[#24352F] shadow-xl transition-all relative overflow-hidden"
          >
            {/* Subtle Quicker Store Emblem Watermark */}
            <div 
              aria-hidden="true" 
              className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden z-0"
            >
              <img 
                src="/quicker-store-icon.svg" 
                alt="" 
                className="w-64 h-64 sm:w-80 sm:h-80 object-contain opacity-[0.04] dark:opacity-[0.06] grayscale pointer-events-none" 
              />
            </div>

            {/* Foreground Content */}
            <div className="relative z-10">

              {/* Single Professional Quicker Store Crest & Active Store Header */}
              <div className="mb-5 text-center">
                <div className="flex justify-center mb-2.5">
                  <QuickerStoreLogo size="lg" showWordmark={false} />
                </div>
                <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight leading-tight">
                  {PLATFORM_BRANDING.appName}
                </h2>
                <span className="inline-block px-2 py-0.5 mt-0.5 rounded-full bg-emerald-100/70 dark:bg-emerald-950/60 text-[10px] font-extrabold text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40">
                  {PLATFORM_BRANDING.appSubtitle}
                </span>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1.5 font-semibold">
                  Active Store: {activeStore.name} &bull; <span className="font-mono text-emerald-700 dark:text-emerald-400">{activeStore.code}</span>
                </p>
                <p className="text-xs text-slate-500 dark:text-[#8FA69C] mt-0.5 font-medium">
                  {mode === 'signin' && ('Sign in to continue')}
                  {mode === 'signup' && ('Create new operator account')}
                  {mode === 'forgot' && ('Reset your password')}
                </p>
              </div>

              {/* Top Auth Mode Tabs: Sign In vs Register */}
              {isRegistrationEnabled && (
                <div className="flex p-1 mb-4 bg-slate-100 dark:bg-[#1A2A25] rounded-2xl border border-slate-200/80 dark:border-[#24352F]">
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className={`flex-1 py-2 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 ${
                      mode === 'signin'
                        ? 'bg-white dark:bg-[#131F1B] text-emerald-700 dark:text-emerald-400 shadow-xs border border-slate-200/60 dark:border-[#24352F]'
                        : 'text-slate-500 dark:text-[#8FA69C] hover:text-slate-800 dark:hover:text-white'
                    }`}
                  >
                    <span>🔑</span>
                    <span>{'Sign In'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className={`flex-1 py-2 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 ${
                      mode === 'signup'
                        ? 'bg-white dark:bg-[#131F1B] text-emerald-700 dark:text-emerald-400 shadow-xs border border-slate-200/60 dark:border-[#24352F]'
                        : 'text-slate-500 dark:text-[#8FA69C] hover:text-slate-800 dark:hover:text-white'
                    }`}
                  >
                    <span>📝</span>
                    <span>{'Register'}</span>
                  </button>
                </div>
              )}

            {/* Session Expired Recovery Notice */}
            {sessionExpiredNotice && !formError && (
              <div
                role="status"
                aria-live="polite"
                className="mb-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300 font-semibold"
              >
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{sessionExpiredNotice}</span>
              </div>
            )}

            {/* Form-Level Error Banner */}
            {formError && (
              <div
                role="alert"
                aria-live="polite"
                className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300 font-semibold"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            {/* Form-Level Success Banner */}
            {formSuccess && (
              <div
                role="status"
                aria-live="polite"
                className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-300 font-semibold"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{formSuccess}</span>
              </div>
            )}

            {/* ============================================== */}
            {/* 1. SIGN IN FORM FLOW                           */}
            {/* ============================================== */}
            {mode === 'signin' && (
              <div className="space-y-4">
                
                {/* Form */}
                <form onSubmit={handleSignInSubmit(onSignIn)} className="space-y-3.5" noValidate>
                  
                  {/* Email / Username / Worker ID Field */}
                  <div>
                    <label
                      htmlFor="signin-email"
                      className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1.5"
                    >
                      Email, Username, or Worker ID
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-[#8FA69C] pointer-events-none" />
                      <input
                        id="signin-email"
                        type="text"
                        inputMode="email"
                        autoComplete="username"
                        autoFocus
                        placeholder="Email, username (rahul_pos), or Worker ID (WRK-01)"
                        aria-invalid={signInErrors.email ? 'true' : 'false'}
                        aria-describedby={signInErrors.email ? 'signin-email-error' : undefined}
                        {...registerSignIn('email')}
                        className={`w-full min-h-[44px] pl-10 pr-3.5 py-2.5 bg-[#f8fafc] dark:bg-[#1A2A25] rounded-xl text-xs text-slate-900 dark:text-white font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                          signInErrors.email
                            ? 'border-rose-500 dark:border-rose-500 ring-1 ring-rose-500'
                            : 'border-slate-300 dark:border-[#24352F]'
                        }`}
                      />
                    </div>
                    {signInErrors.email && (
                      <p id="signin-email-error" className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{signInErrors.email.message}</span>
                      </p>
                    )}
                  </div>

                  {/* Password Field */}
                  <div>
                    <label
                      htmlFor="signin-password"
                      className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1.5"
                    >
                      {t('authPassword')}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-[#8FA69C] pointer-events-none" />
                      <input
                        id="signin-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder={t('authPasswordPlaceholder')}
                        aria-invalid={signInErrors.password ? 'true' : 'false'}
                        aria-describedby={signInErrors.password ? 'signin-password-error' : undefined}
                        {...registerSignIn('password')}
                        onKeyDown={handleKeyModifier}
                        onKeyUp={handleKeyModifier}
                        className={`w-full min-h-[44px] pl-10 pr-10 py-2.5 bg-[#f8fafc] dark:bg-[#1A2A25] rounded-xl text-xs text-slate-900 dark:text-white font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                          signInErrors.password
                            ? 'border-rose-500 dark:border-rose-500 ring-1 ring-rose-500'
                            : 'border-slate-300 dark:border-[#24352F]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? t('authHidePassword') : t('authShowPassword')}
                        aria-pressed={showPassword}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-[#8FA69C] dark:hover:text-white p-1"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    {/* Caps Lock Indicator */}
                    {isCapsLockOn && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400 font-bold mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{t('authCapsLockOn')}</span>
                      </p>
                    )}

                    {signInErrors.password && (
                      <p id="signin-password-error" className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{signInErrors.password.message}</span>
                      </p>
                    )}
                  </div>

                  {/* Remember Me & Forgot Password Row */}
                  <div className="flex items-center justify-between pt-1">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        {...registerSignIn('rememberMe')}
                        className="w-4 h-4 rounded border-slate-300 dark:border-[#24352F] text-emerald-600 focus:ring-emerald-500 bg-white dark:bg-[#1A2A25]"
                      />
                      <span className="text-xs font-semibold text-slate-600 dark:text-[#8FA69C]">
                        {t('authRememberMe')}
                      </span>
                    </label>

                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      {t('authForgotPassword')}
                    </button>
                  </div>

                  {/* Primary Sign In Button */}
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md shadow-emerald-600/20 active:scale-[0.99] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t('authSigningIn')}</span>
                      </>
                    ) : (
                      <>
                        <span>{t('authSignInButton')}</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>

                  {/* Elegant Subtle Divider */}
                  <div className="relative my-3.5">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-slate-200 dark:border-[#24352F]" />
                    </div>
                    <div className="relative flex justify-center text-[11px] uppercase">
                      <span className="bg-white dark:bg-[#131F1B] px-3 text-slate-400 dark:text-slate-500 font-bold">
                        Or continue with
                      </span>
                    </div>
                  </div>

                  {/* High-Contrast Google OAuth (Gmail) Button */}
                  <button
                    type="button"
                    disabled={isGoogleLoading || isSubmitting}
                    onClick={handleGoogleSignIn}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-white dark:bg-[#1A2A25] hover:bg-slate-50 dark:hover:bg-[#223630] border border-slate-200 dark:border-[#24352F] text-slate-800 dark:text-white font-bold text-xs flex items-center justify-center gap-2.5 transition-all shadow-xs active:scale-[0.99] disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  >
                    {isGoogleLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                        <span>Connecting to Google...</span>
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
                        <span>Continue with Google (Gmail)</span>
                      </>
                    )}
                  </button>

                </form>

                {/* Conditional Registration Link */}
                {isRegistrationEnabled ? (
                  <div className="text-center text-xs text-slate-600 dark:text-[#8FA69C] pt-2">
                    <span>{t('authNewOperator')} </span>
                    <button
                      type="button"
                      onClick={() => switchMode('signup')}
                      className="font-extrabold text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      {t('authRegisterHere')}
                    </button>
                  </div>
                ) : (
                  <div className="text-center text-[11px] text-slate-400 dark:text-[#8FA69C]/80 pt-2 flex items-center justify-center gap-1.5 font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>{'Authorized Personnel Only'}</span>
                  </div>
                )}
              </div>
            )}

            {/* ============================================== */}
            {/* 2. SIGN UP FORM FLOW                           */}
            {/* ============================================== */}
            {mode === 'signup' && (
              <form onSubmit={handleSignUpSubmit(onSignUp)} className="space-y-3.5" noValidate>
                {/* Full Name Field */}
                <div>
                  <label
                    htmlFor="signup-fullname"
                    className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1.5"
                  >
                    {t('authFullName')}
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-[#8FA69C] pointer-events-none" />
                    <input
                      id="signup-fullname"
                      type="text"
                      autoFocus
                      placeholder={t('authFullNamePlaceholder')}
                      aria-invalid={signUpErrors.fullName ? 'true' : 'false'}
                      aria-describedby={signUpErrors.fullName ? 'signup-name-error' : undefined}
                      {...registerSignUp('fullName')}
                      className={`w-full min-h-[44px] pl-10 pr-3.5 py-2.5 bg-[#f8fafc] dark:bg-[#1A2A25] rounded-xl text-xs text-slate-900 dark:text-white font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                        signUpErrors.fullName
                          ? 'border-rose-500 dark:border-rose-500 ring-1 ring-rose-500'
                          : 'border-slate-300 dark:border-[#24352F]'
                      }`}
                    />
                  </div>
                  {signUpErrors.fullName && (
                    <p id="signup-name-error" className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{signUpErrors.fullName.message}</span>
                    </p>
                  )}
                </div>

                {/* Email Field */}
                <div>
                  <label
                    htmlFor="signup-email"
                    className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1.5"
                  >
                    {t('authEmail')}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-[#8FA69C] pointer-events-none" />
                    <input
                      id="signup-email"
                      type="email"
                      inputMode="email"
                      autoComplete="username"
                      placeholder={t('authEmailPlaceholder')}
                      aria-invalid={signUpErrors.email ? 'true' : 'false'}
                      aria-describedby={signUpErrors.email ? 'signup-email-error' : undefined}
                      {...registerSignUp('email')}
                      className={`w-full min-h-[44px] pl-10 pr-3.5 py-2.5 bg-[#f8fafc] dark:bg-[#1A2A25] rounded-xl text-xs text-slate-900 dark:text-white font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                        signUpErrors.email
                          ? 'border-rose-500 dark:border-rose-500 ring-1 ring-rose-500'
                          : 'border-slate-300 dark:border-[#24352F]'
                      }`}
                    />
                  </div>
                  {signUpErrors.email && (
                    <p id="signup-email-error" className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{signUpErrors.email.message}</span>
                    </p>
                  )}
                </div>

                {/* Password Field */}
                <div>
                  <label
                    htmlFor="signup-password"
                    className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1.5"
                  >
                    {t('authPassword')}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-[#8FA69C] pointer-events-none" />
                    <input
                      id="signup-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder={t('authPasswordPlaceholder')}
                      aria-invalid={signUpErrors.password ? 'true' : 'false'}
                      aria-describedby={signUpErrors.password ? 'signup-password-error' : undefined}
                      {...registerSignUp('password')}
                      onKeyDown={handleKeyModifier}
                      onKeyUp={handleKeyModifier}
                      className={`w-full min-h-[44px] pl-10 pr-10 py-2.5 bg-[#f8fafc] dark:bg-[#1A2A25] rounded-xl text-xs text-slate-900 dark:text-white font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                        signUpErrors.password
                          ? 'border-rose-500 dark:border-rose-500 ring-1 ring-rose-500'
                          : 'border-slate-300 dark:border-[#24352F]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? t('authHidePassword') : t('authShowPassword')}
                      aria-pressed={showPassword}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-[#8FA69C] dark:hover:text-white p-1"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {isCapsLockOn && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 font-bold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('authCapsLockOn')}</span>
                    </p>
                  )}
                  {signUpErrors.password && (
                    <p id="signup-password-error" className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{signUpErrors.password.message}</span>
                    </p>
                  )}
                </div>

                {/* Confirm Password Field */}
                <div>
                  <label
                    htmlFor="signup-confirm-password"
                    className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1.5"
                  >
                    {'Confirm Password'}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-[#8FA69C] pointer-events-none" />
                    <input
                      id="signup-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="••••••••"
                      aria-invalid={signUpErrors.confirmPassword ? 'true' : 'false'}
                      aria-describedby={signUpErrors.confirmPassword ? 'signup-confirm-password-error' : undefined}
                      {...registerSignUp('confirmPassword')}
                      className={`w-full min-h-[44px] pl-10 pr-10 py-2.5 bg-[#f8fafc] dark:bg-[#1A2A25] rounded-xl text-xs text-slate-900 dark:text-white font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                        signUpErrors.confirmPassword
                          ? 'border-rose-500 dark:border-rose-500 ring-1 ring-rose-500'
                          : 'border-slate-300 dark:border-[#24352F]'
                      }`}
                    />
                  </div>
                  {signUpErrors.confirmPassword && (
                    <p id="signup-confirm-password-error" className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{signUpErrors.confirmPassword.message}</span>
                    </p>
                  )}
                </div>

                {/* Submit Register Button */}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md shadow-emerald-600/20 active:scale-[0.99] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t('authCreatingAccount')}</span>
                    </>
                  ) : (
                    <>
                      <span>{t('authCreateAccountButton')}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                {/* Back to Sign In Link */}
                <div className="text-center text-xs text-slate-600 dark:text-[#8FA69C] pt-2">
                  <span>{t('authAlreadyHaveAccount')} </span>
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="font-extrabold text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    {t('authBackToSignIn')}
                  </button>
                </div>

              </form>
            )}

            {/* ============================================== */}
            {/* 3. FORGOT PASSWORD FLOW                        */}
            {/* ============================================== */}
            {mode === 'forgot' && (
              <form onSubmit={handleForgotSubmit(onForgot)} className="space-y-3.5" noValidate>
                
                {/* Email Field */}
                <div>
                  <label
                    htmlFor="forgot-email"
                    className="block text-xs font-bold text-slate-700 dark:text-[#E7F0EC] mb-1.5"
                  >
                    {t('authEmail')}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-[#8FA69C] pointer-events-none" />
                    <input
                      id="forgot-email"
                      type="email"
                      inputMode="email"
                      autoFocus
                      placeholder={t('authEmailPlaceholder')}
                      aria-invalid={forgotErrors.email ? 'true' : 'false'}
                      aria-describedby={forgotErrors.email ? 'forgot-email-error' : undefined}
                      {...registerForgot('email')}
                      className={`w-full min-h-[44px] pl-10 pr-3.5 py-2.5 bg-[#f8fafc] dark:bg-[#1A2A25] rounded-xl text-xs text-slate-900 dark:text-white font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                        forgotErrors.email
                          ? 'border-rose-500 dark:border-rose-500 ring-1 ring-rose-500'
                          : 'border-slate-300 dark:border-[#24352F]'
                      }`}
                    />
                  </div>
                  {forgotErrors.email && (
                    <p id="forgot-email-error" className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{forgotErrors.email.message}</span>
                    </p>
                  )}
                </div>

                {/* Send Reset Link Button */}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md shadow-emerald-600/20 active:scale-[0.99] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t('authSendingResetLink')}</span>
                    </>
                  ) : (
                    <>
                      <span>{t('authSendResetLink')}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                {/* Back to Sign In Link */}
                <div className="text-center text-xs text-slate-600 dark:text-[#8FA69C] pt-2">
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="font-extrabold text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    &larr; {t('authBackToSignIn')}
                  </button>
                </div>

              </form>
            )}

            </div>
          </div>

        </div>

        {/* Pinned Bottom Help Footer */}
        <div className="p-6 pt-2 text-center text-xs text-slate-500 dark:text-[#8FA69C] shrink-0">
          <span>{t('authFooterHelp')}</span>
        </div>

      </div>

    </div>
  );
};
