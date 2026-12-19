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
import { PreLoginSections } from './PreLoginSections';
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
  Loader2
} from 'lucide-react';

export const LoginPage: React.FC = () => {
  const {
    signInWithEmail,
    signInWithGoogle,
    signUpWithEmail,
    resetPassword,
    sessionExpiredNotice,
    clearSessionExpiredNotice
  } = useAuth();
  const { t } = useLanguage();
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

  // Zod Schemas based on current mode
  const signInSchema = z.object({
    email: z
      .string()
      .trim()
      .min(2, { message: 'Enter your Email, Username, or Worker ID (min 2 characters)' })
      .refine((val) => !/\s/.test(val), {
        message: 'Email, Username, or Worker ID cannot contain spaces'
      }),
    password: z
      .string()
      .min(1, { message: t('authPasswordRequired') })
      .min(6, { message: t('authPasswordMinLength') }),
    rememberMe: z.boolean().optional()
  });

  const signUpSchema = z
    .object({
      fullName: z.string().trim().min(2, { message: 'Full name is required (min 2 characters)' }),
      shopName: z.string().trim().optional(),
      email: z
        .string()
        .trim()
        .min(1, { message: t('authEmailRequired') })
        .email({ message: t('authEmailInvalid') }),
      password: z
        .string()
        .min(1, { message: t('authPasswordRequired') })
        .min(6, { message: t('authPasswordMinLength') }),
      confirmPassword: z.string().min(1, { message: 'Confirm password is required' })
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: 'Passwords do not match',
      path: ['confirmPassword']
    });

  const forgotSchema = z.object({
    email: z
      .string()
      .min(1, { message: t('authEmailRequired') })
      .email({ message: t('authEmailInvalid') })
  });

  type SignInFormData = z.infer<typeof signInSchema>;
  type SignUpFormData = z.infer<typeof signUpSchema>;
  type ForgotFormData = z.infer<typeof forgotSchema>;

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

  const {
    register: registerSignUp,
    handleSubmit: handleSignUpSubmit,
    formState: { errors: signUpErrors },
    reset: resetSignUp
  } = useForm<SignUpFormData>({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      fullName: '',
      shopName: '',
      email: '',
      password: '',
      confirmPassword: ''
    }
  });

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
        } else if (
          msg.includes('Worker') ||
          msg.includes('Username') ||
          msg.includes('Phase 87') ||
          msg.includes('Multiple shops') ||
          msg.includes('deactivated')
        ) {
          setFormError(msg);
        } else if (msg.includes('too many') || msg.includes('rate limit')) {
          setFormError(t('authTooManyAttempts'));
        } else if (msg.includes('network') || msg.includes('fetch')) {
          setFormError(t('authNetworkError'));
        } else {
          setFormError(t('authInvalidCredentials'));
        }
      } else if (redirectView) {
        const viewLabel =
          redirectView === 'dashboard'
            ? 'Dashboard'
            : redirectView === 'pos'
            ? 'Billing Counter'
            : 'Inventory';

        setFormSuccess(`Authorized! Redirecting to ${viewLabel}...`);
      }
    } catch {
      setFormError(t('authNetworkError'));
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
        const msg = res.error.message || '';
        if (msg.includes('already registered') || msg.includes('user_already_exists')) {
          setFormError('This email is already registered. Please sign in.');
        } else if (msg.includes('rate limit') || msg.includes('too many')) {
          setFormError(t('authTooManyAttempts'));
        } else {
          setFormError(msg || 'Could not create account. Please try again.');
        }
      } else if (res.needsEmailConfirmation) {
        setFormSuccess('Account created! Please check your email to confirm, then sign in.');
        resetSignIn({
          email: data.email.trim(),
          password: data.password,
          rememberMe: false
        });
        setMode('signin');
      } else {
        setFormSuccess('Account created! Opening your Store Partner workspace...');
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

  // Google OAuth Sign-In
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
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Google sign-in failed. Please try again.'
      );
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
    <div className="h-full h-dvh w-full overflow-y-auto overflow-x-hidden overscroll-y-contain bg-[#F7F6F2] dark:bg-[#101214] text-stone-900 dark:text-stone-100 transition-colors selection:bg-emerald-700 selection:text-white font-sans relative">
      {/* Accessibility Skip-To-Form Link */}
      <a
        href="#auth-form-card"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 z-50 px-4 py-2 bg-stone-900 text-white rounded-md text-xs font-semibold"
      >
        {t('authSkipToForm')}
      </a>

      {/* ============================================================ */}
      {/* MINIMAL UTILITY TOP BAR                                      */}
      {/* ============================================================ */}
      <header className="sticky top-0 z-30 h-14 w-full bg-[#F7F6F2]/95 dark:bg-[#101214]/95 backdrop-blur-sm border-b border-stone-200 dark:border-stone-800">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <QuickerStoreLogo size="sm" showWordmark={false} />
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="font-bold text-base text-stone-900 dark:text-stone-100 tracking-tight truncate">
                {PLATFORM_BRANDING.appName}
              </span>
              <span className="hidden sm:inline text-xs text-stone-500 dark:text-stone-400">
                / Retail POS &amp; Inventory
              </span>
            </div>
          </div>

          <nav className="flex items-center gap-1 sm:gap-2 shrink-0" aria-label="Pre-login navigation">
            <div className="hidden md:flex items-center gap-1 mr-1">
              {[
                { id: 'features', label: 'Modules' },
                { id: 'showcase', label: 'Counter Setup' },
                { id: 'workflow', label: 'Workflow' },
                { id: 'security', label: 'Access Control' }
              ].map((nav) => (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => scrollToSection(nav.id)}
                  className="px-3 py-1.5 rounded-md text-xs font-medium text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200/60 dark:hover:bg-stone-800/70 transition-colors cursor-pointer"
                >
                  {nav.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              className="w-9 h-9 rounded-md text-stone-600 dark:text-stone-400 hover:bg-stone-200/70 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-800 transition-colors flex items-center justify-center cursor-pointer"
              aria-label={t('authToggleTheme')}
              title={t('authToggleTheme')}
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
      {/* ARCHITECTURAL SPLIT AUTH + STORE WORKSPACE                   */}
      {/* ============================================================ */}
      <main className="border-b border-stone-200 dark:border-stone-800">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12">
          {/* LEFT PANE: Direct Authentication Form */}
          <div
            id="auth-form-card"
            className="lg:col-span-5 bg-white dark:bg-[#16191D] px-5 py-7 sm:p-9 lg:border-r border-stone-200 dark:border-stone-800 flex flex-col justify-center"
          >
            <div className="w-full max-w-[380px] mx-auto space-y-5">
              {/* Store Context & Heading */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 font-mono">
                  <span>STORE TERMINAL</span>
                  <span className="text-stone-700 dark:text-stone-300 font-semibold">
                    {activeStore.name} ({activeStore.code})
                  </span>
                </div>
                <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-white">
                  {mode === 'signin' && 'Sign in to counter'}
                  {mode === 'signup' && 'Register your store'}
                  {mode === 'forgot' && 'Reset password'}
                </h1>
                <p className="text-[13px] text-stone-600 dark:text-stone-400">
                  {mode === 'signin' && 'Use Shop Owner Email, Google account, or assigned Worker ID.'}
                  {mode === 'signup' && 'Create an independent store workspace with custom bill branding.'}
                  {mode === 'forgot' && 'Enter your registered email address to receive a reset link.'}
                </p>
              </div>

              {/* Flat Underline Tabs: Sign In / Create Account */}
              <div className="flex border-b border-stone-200 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className={`flex-1 pb-2.5 text-[13px] font-semibold border-b-2 transition-colors cursor-pointer ${
                    mode === 'signin'
                      ? 'border-emerald-700 dark:border-emerald-500 text-stone-900 dark:text-white'
                      : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className={`flex-1 pb-2.5 text-[13px] font-semibold border-b-2 transition-colors cursor-pointer ${
                    mode === 'signup'
                      ? 'border-emerald-700 dark:border-emerald-500 text-stone-900 dark:text-white'
                      : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
                  }`}
                >
                  Create Account
                </button>
              </div>

              {/* Alerts */}
              {sessionExpiredNotice && !formError && (
                <div
                  role="status"
                  aria-live="polite"
                  className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200 font-medium"
                >
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{sessionExpiredNotice}</span>
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200 font-medium"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {formSuccess && (
                <div
                  role="status"
                  aria-live="polite"
                  className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200 font-medium"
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
                        Email, Username, or Worker ID
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                        <input
                          id="signin-email"
                          type="text"
                          inputMode="email"
                          autoComplete="username"
                          placeholder="owner@shop.com or WRK-01"
                          aria-invalid={signInErrors.email ? 'true' : 'false'}
                          aria-describedby={signInErrors.email ? 'signin-email-error' : undefined}
                          {...registerSignIn('email')}
                          className={`w-full h-11 pl-9 pr-3 bg-[#FAF9F6] dark:bg-[#1E2228] rounded-lg text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none ${
                            signInErrors.email
                              ? 'border-rose-500'
                              : 'border-stone-300 dark:border-stone-700 focus:border-stone-900 dark:focus:border-stone-400'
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
                          {t('authPassword')}
                        </label>
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          {t('authForgotPassword')}
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                        <input
                          id="signin-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          placeholder={t('authPasswordPlaceholder')}
                          aria-invalid={signInErrors.password ? 'true' : 'false'}
                          aria-describedby={
                            signInErrors.password ? 'signin-password-error' : undefined
                          }
                          {...registerSignIn('password')}
                          onKeyDown={handleKeyModifier}
                          onKeyUp={handleKeyModifier}
                          className={`w-full h-11 pl-9 pr-10 bg-[#FAF9F6] dark:bg-[#1E2228] rounded-lg text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none ${
                            signInErrors.password
                              ? 'border-rose-500'
                              : 'border-stone-300 dark:border-stone-700 focus:border-stone-900 dark:focus:border-stone-400'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          aria-label={showPassword ? t('authHidePassword') : t('authShowPassword')}
                          aria-pressed={showPassword}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 p-1 cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>

                      {isCapsLockOn && (
                        <p className="text-xs text-amber-700 dark:text-amber-400 font-medium mt-1">
                          {t('authCapsLockOn')}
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
                        className="w-4 h-4 rounded border-stone-300 dark:border-stone-700 text-emerald-700 focus:ring-0 bg-white dark:bg-[#1E2228]"
                      />
                      <span className="text-xs text-stone-600 dark:text-stone-400">
                        {t('authRememberMe')}
                      </span>
                    </label>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full h-11 px-4 rounded-lg bg-stone-900 hover:bg-stone-800 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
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

                    <div className="relative py-1">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-stone-200 dark:border-stone-800" />
                      </div>
                      <div className="relative flex justify-center text-[11px] uppercase">
                        <span className="bg-white dark:bg-[#16191D] px-2.5 text-stone-400 font-medium">
                          or
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isGoogleLoading || isSubmitting}
                      onClick={handleGoogleSignIn}
                      className="w-full h-11 px-4 rounded-lg bg-white dark:bg-[#1E2228] hover:bg-stone-50 dark:hover:bg-stone-800 border border-stone-300 dark:border-stone-700 text-stone-800 dark:text-stone-100 font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {isGoogleLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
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
                          <span>Continue with Google</span>
                        </>
                      )}
                    </button>
                  </form>

                  <p className="text-center text-xs text-stone-500 dark:text-stone-400 pt-1">
                    New store owner?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('signup')}
                      className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Register a new shop
                    </button>
                  </p>
                </div>
              )}

              {/* 2. CREATE ACCOUNT FORM */}
              {mode === 'signup' && (
                <div className="space-y-4">
                  <form onSubmit={handleSignUpSubmit(onSignUp)} className="space-y-3" noValidate>
                    <div>
                      <label
                        htmlFor="signup-fullname"
                        className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                      >
                        {t('authFullName')}
                      </label>
                      <div className="relative">
                        <UserIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                        <input
                          id="signup-fullname"
                          type="text"
                          placeholder={t('authFullNamePlaceholder')}
                          aria-invalid={signUpErrors.fullName ? 'true' : 'false'}
                          aria-describedby={signUpErrors.fullName ? 'signup-name-error' : undefined}
                          {...registerSignUp('fullName')}
                          className={`w-full h-11 pl-9 pr-3 bg-[#FAF9F6] dark:bg-[#1E2228] rounded-lg text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none ${
                            signUpErrors.fullName
                              ? 'border-rose-500'
                              : 'border-stone-300 dark:border-stone-700 focus:border-stone-900 dark:focus:border-stone-400'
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
                        Shop Name <span className="font-normal text-stone-400">(Shown on customer bills)</span>
                      </label>
                      <div className="relative">
                        <Store className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                        <input
                          id="signup-shopname"
                          type="text"
                          placeholder="e.g. Sharma Dairy & Kirana"
                          {...registerSignUp('shopName')}
                          className="w-full h-11 pl-9 pr-3 bg-[#FAF9F6] dark:bg-[#1E2228] rounded-lg text-sm text-stone-900 dark:text-white border border-stone-300 dark:border-stone-700 focus:border-stone-900 dark:focus:border-stone-400 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="signup-email"
                        className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                      >
                        {t('authEmail')}
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                        <input
                          id="signup-email"
                          type="email"
                          inputMode="email"
                          autoComplete="username"
                          placeholder={t('authEmailPlaceholder')}
                          aria-invalid={signUpErrors.email ? 'true' : 'false'}
                          aria-describedby={signUpErrors.email ? 'signup-email-error' : undefined}
                          {...registerSignUp('email')}
                          className={`w-full h-11 pl-9 pr-3 bg-[#FAF9F6] dark:bg-[#1E2228] rounded-lg text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none ${
                            signUpErrors.email
                              ? 'border-rose-500'
                              : 'border-stone-300 dark:border-stone-700 focus:border-stone-900 dark:focus:border-stone-400'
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
                          {t('authPassword')}
                        </label>
                        <div className="relative">
                          <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                          <input
                            id="signup-password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            placeholder={t('authPasswordPlaceholder')}
                            aria-invalid={signUpErrors.password ? 'true' : 'false'}
                            aria-describedby={
                              signUpErrors.password ? 'signup-password-error' : undefined
                            }
                            {...registerSignUp('password')}
                            onKeyDown={handleKeyModifier}
                            onKeyUp={handleKeyModifier}
                            className={`w-full h-11 pl-9 pr-9 bg-[#FAF9F6] dark:bg-[#1E2228] rounded-lg text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none ${
                              signUpErrors.password
                                ? 'border-rose-500'
                                : 'border-stone-300 dark:border-stone-700 focus:border-stone-900 dark:focus:border-stone-400'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            aria-label={showPassword ? t('authHidePassword') : t('authShowPassword')}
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
                          Confirm Password
                        </label>
                        <div className="relative">
                          <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                          <input
                            id="signup-confirm-password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            placeholder="••••••••"
                            aria-invalid={signUpErrors.confirmPassword ? 'true' : 'false'}
                            aria-describedby={
                              signUpErrors.confirmPassword ? 'signup-confirm-password-error' : undefined
                            }
                            {...registerSignUp('confirmPassword')}
                            className={`w-full h-11 pl-9 pr-3 bg-[#FAF9F6] dark:bg-[#1E2228] rounded-lg text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none ${
                              signUpErrors.confirmPassword
                                ? 'border-rose-500'
                                : 'border-stone-300 dark:border-stone-700 focus:border-stone-900 dark:focus:border-stone-400'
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
                        {t('authCapsLockOn')}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full h-11 px-4 rounded-lg bg-stone-900 hover:bg-stone-800 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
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
                  </form>

                  <p className="text-center text-xs text-stone-500 dark:text-stone-400">
                    {t('authAlreadyHaveAccount')}{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      {t('authBackToSignIn')}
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
                      {t('authEmail')}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                      <input
                        id="forgot-email"
                        type="email"
                        inputMode="email"
                        placeholder={t('authEmailPlaceholder')}
                        aria-invalid={forgotErrors.email ? 'true' : 'false'}
                        aria-describedby={forgotErrors.email ? 'forgot-email-error' : undefined}
                        {...registerForgot('email')}
                        className={`w-full h-11 pl-9 pr-3 bg-[#FAF9F6] dark:bg-[#1E2228] rounded-lg text-sm text-stone-900 dark:text-white border transition-colors focus:outline-none ${
                          forgotErrors.email
                            ? 'border-rose-500'
                            : 'border-stone-300 dark:border-stone-700 focus:border-stone-900 dark:focus:border-stone-400'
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
                    className="w-full h-11 px-4 rounded-lg bg-stone-900 hover:bg-stone-800 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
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

                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      &larr; {t('authBackToSignIn')}
                    </button>
                  </div>
                </form>
              )}

              <p className="pt-3 border-t border-stone-200 dark:border-stone-800 text-xs text-stone-500 dark:text-stone-400">
                {t('authFooterHelp')}
              </p>
            </div>
          </div>

          {/* RIGHT PANE: Clean Editorial Retail Counter Frame & System Specs */}
          <div className="lg:col-span-7 bg-[#F1EFEA] dark:bg-[#121519] px-5 py-7 sm:p-10 flex flex-col justify-between gap-6">
            <div className="space-y-3 max-w-xl">
              <p className="text-xs font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                Store Operations &amp; Counter Billing Software
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900 dark:text-white leading-snug">
                Built for daily retail billing, batch stock control, and online order fulfillment.
              </h2>
              <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                Manage multiple counters, print bills with your own shop name and logo, prevent expiry losses with FEFO deductions, and dispatch customer orders from one terminal.
              </p>
            </div>

            {/* Clean Uncluttered Product Photograph Frame */}
            <div className="rounded-xl overflow-hidden border border-stone-300/80 dark:border-stone-800 bg-white dark:bg-[#16191D]">
              <div className="aspect-[16/9] w-full overflow-hidden">
                <img
                  src="/prelogin/hero-counter.jpg"
                  alt="Retail checkout counter with tablet billing terminal, barcode scanner and dairy refrigerator"
                  className="w-full h-full object-cover object-center"
                />
              </div>
              <div className="px-4 py-2.5 border-t border-stone-200 dark:border-stone-800 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600 dark:text-stone-400">
                <span className="font-medium text-stone-800 dark:text-stone-200">
                  Counter POS Terminal + Stock Ledger
                </span>
                <span className="font-mono text-stone-500 dark:text-stone-400">
                  Web PWA &bull; Android APK &bull; Offline Queue
                </span>
              </div>
            </div>

            {/* Clean 2x2 Architectural Spec Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 border border-stone-300/80 dark:border-stone-800 rounded-xl overflow-hidden bg-white dark:bg-[#16191D] divide-y sm:divide-y-0 sm:divide-x divide-stone-200 dark:divide-stone-800">
              {[
                { label: 'Billing', value: 'Thermal & A4 PDF' },
                { label: 'Stock Rule', value: 'FEFO Batch Control' },
                { label: 'Accounts', value: 'Owner + Worker IDs' },
                { label: 'Orders', value: 'Alarm & Rider Map' }
              ].map((spec) => (
                <div key={spec.label} className="p-3.5 space-y-0.5">
                  <div className="text-[11px] font-mono uppercase text-stone-500 dark:text-stone-400">
                    {spec.label}
                  </div>
                  <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                    {spec.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>

      {/* ============================================================ */}
      {/* EDITORIAL MODULES, PHOTOS & ACCESS OVERVIEW                  */}
      {/* ============================================================ */}
      <PreLoginSections
        activeStoreName={activeStore.name}
        activeStoreCode={activeStore.code}
        onFocusLogin={focusLoginForm}
      />
    </div>
  );
};
