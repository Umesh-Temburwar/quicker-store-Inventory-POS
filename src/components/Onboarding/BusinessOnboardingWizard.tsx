import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Edit3,
  FileText,
  Globe,
  Layers,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { Logo } from '../brand/Logo';
import { QLoader } from '../brand/QLoader';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { uploadStoreLogoFile } from '../../services/storeProfileService';
import { PRICING_PLANS, formatPlanPrice } from '../../config/subscriptionPlans';
import {
  BUSINESS_MODULES,
  BUSINESS_TYPES,
  BUSINESS_TYPE_GROUPS,
  COUNTRIES,
  COUNTRY_CODES,
  INDIAN_STATES,
  INVENTORY_MODULES,
  OPERATING_MODELS,
  OWNERSHIP_TYPES,
  PRODUCT_CATEGORIES,
  buildDefaultModules,
  createEmptyOnboardingPayload,
  generateBusinessCode,
  getBusinessTypeByCode,
  getCountryCodeByName,
  suggestStateFromPincode,
} from '../../config/businessCatalog';
import { getLoginLanguagePref, getOnboardingCopy } from '../../i18n/onboardingTranslations';
import type { OnboardingPayload, SelectedCategoryInput, StructureType } from '../../types/workspace';

export interface BusinessOnboardingWizardProps {
  onExit?: () => void;
}

const TOTAL_STEPS = 9;

export const BusinessOnboardingWizard: React.FC<BusinessOnboardingWizardProps> = ({ onExit }) => {
  const { user, signOut } = useAuth();
  const { draft, saveDraft, completeOnboarding, setScreenMode, workspaces } = useWorkspace();
  const { brandTheme } = useTheme();
  const copy = getOnboardingCopy(getLoginLanguagePref());

  const initialPayload = useMemo<OnboardingPayload>(() => {
    const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
    const base = createEmptyOnboardingPayload(
      typeof meta.phone === 'string' ? meta.phone : '',
      user?.email || '',
      typeof meta.full_name === 'string' ? meta.full_name : '',
      typeof meta.country_code === 'string' ? meta.country_code : '+91'
    );
    if (!draft?.payload) return base;
    const mergedLocation = { ...base.location, ...(draft.payload.location || {}) };
    const rawCc = (mergedLocation.countryCode || '').trim().toUpperCase();
    if (mergedLocation.country === 'India' && (rawCc === '' || rawCc === '+91' || rawCc === '91' || rawCc === 'IND' || rawCc === 'INDIA')) {
      mergedLocation.countryCode = 'IN';
    }
    return {
      ...base,
      ...draft.payload,
      owner: { ...base.owner, ...(draft.payload.owner || {}) },
      location: mergedLocation,
      tax: { ...base.tax, ...(draft.payload.tax || {}) },
      billingPreferences: { ...base.billingPreferences, ...(draft.payload.billingPreferences || {}) },
      regionalSettings: { ...base.regionalSettings, ...(draft.payload.regionalSettings || {}) },
      inventoryModules: { ...base.inventoryModules, ...(draft.payload.inventoryModules || {}) },
      businessModules: { ...base.businessModules, ...(draft.payload.businessModules || {}) },
      activation: { ...base.activation, ...(draft.payload.activation || {}) },
    };
  }, [draft?.payload, user?.email, user?.user_metadata]);

  // PIN-code suggestion banner (India only)
  const [pinSuggestion, setPinSuggestion] = useState<string | null>(null);

  const [form, setForm] = useState<OnboardingPayload>(initialPayload);
  const [currentStep, setCurrentStep] = useState<number>(() =>
    Math.min(TOTAL_STEPS, Math.max(1, draft?.current_step || 1))
  );
  const [completedSteps, setCompletedSteps] = useState<number[]>(() => draft?.completed_steps || []);
  const [draftId, setDraftId] = useState<string | null>(() => draft?.id || null);
  const [idempotencyKey] = useState<string>(
    () => draft?.idempotency_key || `biz_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );
  const [draftStatus, setDraftStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Search / inline creation states
  const [typeSearch, setTypeSearch] = useState('');
  const [catSearch, setCatSearch] = useState('');
  const [customCatName, setCustomCatName] = useState('');
  const [newCounterName, setNewCounterName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'Manager' | 'Cashier' | 'inventory_staff'>('Cashier');
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Debounced auto-save draft (900ms — minimizes Supabase requests on free tier)
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      setDraftStatus('saving');
      void saveDraft({
        draftId,
        currentStep,
        completedSteps,
        payload: form,
        idempotencyKey,
      }).then((saved) => {
        if (saved?.id) setDraftId(saved.id);
        setDraftStatus('saved');
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [form, currentStep, completedSteps, draftId, idempotencyKey, saveDraft]);

  const updateForm = <K extends keyof OnboardingPayload>(key: K, value: OnboardingPayload[K]) => {
    setError(null);
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const selectedBusinessType = useMemo(
    () => getBusinessTypeByCode(form.primaryBusinessType),
    [form.primaryBusinessType]
  );

  const filteredTypeGroups = useMemo(() => {
    const q = typeSearch.trim().toLowerCase();
    return BUSINESS_TYPE_GROUPS.map((group) => ({
      ...group,
      items: BUSINESS_TYPES.filter(
        (bt) => bt.groupKey === group.key && (!q || bt.name.toLowerCase().includes(q) || group.label.toLowerCase().includes(q))
      ),
    })).filter((g) => g.items.length > 0);
  }, [typeSearch]);

  const filteredCategories = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    return PRODUCT_CATEGORIES.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q) ||
        (c.subcategories || []).some((s) => s.toLowerCase().includes(q))
    );
  }, [catSearch]);

  const suggestedCatKeys = useMemo(
    () => new Set(selectedBusinessType?.suggestedCategories || []),
    [selectedBusinessType]
  );

  const selectPrimaryBusinessType = (code: string) => {
    const bt = getBusinessTypeByCode(code);
    const suggested = (bt?.suggestedCategories || [])
      .map((k) => PRODUCT_CATEGORIES.find((c) => c.key === k))
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .map<SelectedCategoryInput>((c) => ({ key: c.key, name: c.name }));

    const nextCats = suggested.length > 0 ? suggested : form.selectedCategories;
    const mods = buildDefaultModules(code, nextCats.map((c) => c.key));

    setForm((prev) => ({
      ...prev,
      primaryBusinessType: code,
      primaryBusinessTypeLabel: bt?.name || code,
      selectedCategories: nextCats,
      inventoryModules: mods.inventoryModules,
      businessModules: mods.businessModules,
    }));
  };

  const toggleCategory = (cat: { key: string; name: string }) => {
    setForm((prev) => {
      const exists = prev.selectedCategories.some((c) => c.key === cat.key);
      const next = exists
        ? prev.selectedCategories.filter((c) => c.key !== cat.key)
        : [...prev.selectedCategories, { key: cat.key, name: cat.name }];
      const mods = buildDefaultModules(prev.primaryBusinessType, next.map((c) => c.key));
      return {
        ...prev,
        selectedCategories: next,
        inventoryModules: { ...mods.inventoryModules, ...prev.inventoryModules },
        businessModules: { ...mods.businessModules, ...prev.businessModules },
      };
    });
  };

  const handleAddCustomCategory = () => {
    const clean = customCatName.trim();
    if (clean.length < 2) return;
    const key = `custom_${clean.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40)}`;
    if (!form.selectedCategories.some((c) => c.key === key)) {
      updateForm('selectedCategories', [
        ...form.selectedCategories,
        { key, name: clean, isCustom: true },
      ]);
    }
    setCustomCatName('');
  };

  const setCategorySubcategory = (key: string, subcategory: string) => {
    updateForm(
      'selectedCategories',
      form.selectedCategories.map((c) =>
        c.key === key ? { ...c, subcategory: subcategory || null } : c
      )
    );
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingLogo(true);
    setError(null);
    const res = await uploadStoreLogoFile(file, form.businessCode || 'onboarding');
    setIsUploadingLogo(false);
    if (res.error || !res.publicUrl) {
      setError(res.error || 'Could not upload business logo.');
      return;
    }
    updateForm('logoUrl', res.publicUrl);
  };

  const validateStep = (step: number): string | null => {
    if (step === 1) {
      if (form.owner.fullName.trim().length < 2) {
        return 'Please enter the owner full name (at least 2 characters).';
      }
      if (form.owner.mobile.trim().length < 6) {
        return 'Please enter a valid owner mobile number.';
      }
    }
    if (step === 2) {
      if (form.businessName.trim().length < 2) {
        return 'Please enter your Shop / Business Name (at least 2 characters).';
      }
      if (form.businessEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.businessEmail.trim())) {
        return 'Please enter a valid business email address.';
      }
    }
    if (step === 3 && form.primaryBusinessType === 'custom' && form.customBusinessType.trim().length < 2) {
      return 'Please name your custom business type.';
    }
    if (step === 4 && form.selectedCategories.length === 0) {
      return 'Select at least one product category for your business.';
    }
    if (step === 5 && form.location.country === 'India' && form.tax.gstRegistered && form.tax.gstin.trim()) {
      if (!/^[0-9A-Za-z]{15}$/.test(form.tax.gstin.trim())) {
        return 'GSTIN must be exactly 15 alphanumeric characters.';
      }
    }
    return null;
  };

  const goNext = () => {
    const msg = validateStep(currentStep);
    if (msg) {
      setError(msg);
      return;
    }
    setError(null);
    setCompletedSteps((prev) => Array.from(new Set([...prev, currentStep])));
    setCurrentStep((s) => Math.min(TOTAL_STEPS, s + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goBack = () => {
    setError(null);
    setCurrentStep((s) => Math.max(1, s - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveAndExit = async () => {
    setDraftStatus('saving');
    await saveDraft({
      draftId,
      currentStep,
      completedSteps,
      payload: form,
      idempotencyKey,
    });
    setDraftStatus('saved');
    if (onExit) {
      onExit();
    } else if (workspaces.length > 0) {
      setScreenMode('workspaces');
    } else {
      setScreenMode('onboarding_welcome');
    }
  };

  const handleFinalCreate = async () => {
    if (isSubmitting || submittingRef.current) return;
    const msg =
      validateStep(1) || validateStep(2) || validateStep(3) || validateStep(4) || validateStep(5);
    if (msg) {
      setError(msg);
      return;
    }
    if (!form.activation.termsAccepted || !form.activation.privacyAccepted) {
      setError('Please accept the Terms & Conditions and Privacy Policy to create your workspace.');
      return;
    }
    submittingRef.current = true;
    setIsSubmitting(true);
    setError(null);
    try {
      const payloadToSend: OnboardingPayload = {
        ...form,
        defaultBranchName: form.defaultBranchName.trim() || `${form.businessName.trim()} — Main`,
        businessCode: form.businessCode.trim() || generateBusinessCode(form.businessName),
      };
      const res = await completeOnboarding(payloadToSend, idempotencyKey, draftId);
      if (!res.success) {
        setError(res.error || 'Could not create your business workspace. Please retry.');
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const progressPct = Math.round((currentStep / TOTAL_STEPS) * 100);

  return (
    <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--fg)] flex flex-col">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 h-16 border-b border-[var(--border)] bg-[var(--surface-1)]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Logo variant="full" app="store" size={24} mono={brandTheme === 'mono'} />
            <span className="hidden sm:inline-block h-4 w-px bg-[var(--border)]" />
            <span className="hidden sm:inline-block text-xs font-semibold text-[var(--fg-muted)] truncate">
              {copy.wizardTitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {draftStatus !== 'idle' && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                {draftStatus === 'saving' ? copy.draftSaving : copy.draftSaved}
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleSaveAndExit()}
              className="min-h-[38px] px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-xs font-semibold text-[var(--fg)] hover:border-[var(--brand-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{copy.saveExitBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              aria-label={copy.signOut}
              className="min-h-[38px] w-9 rounded-xl border border-[var(--border)] flex items-center justify-center text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        <div className="h-0.5 w-full bg-[var(--surface-2)]">
          <div
            className="h-full transition-all duration-300"
            style={{ width: `${progressPct}%`, backgroundColor: 'var(--primary)' }}
          />
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 pb-28">
        {/* Step Progress Strip */}
        <div className="mb-6">
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--brand-primary)] mb-2 sm:hidden">
            {copy.stepOf.replace('{current}', String(currentStep)).replace('{total}', String(TOTAL_STEPS))}
          </p>
          <div className="hidden sm:grid grid-cols-9 gap-1.5">
            {copy.steps.map((label, idx) => {
              const stepNum = idx + 1;
              const isActive = stepNum === currentStep;
              const isDone = completedSteps.includes(stepNum) || stepNum < currentStep;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    if (stepNum <= currentStep || completedSteps.includes(stepNum - 1)) {
                      setError(null);
                      setCurrentStep(stepNum);
                    }
                  }}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                    isActive
                      ? 'border-[var(--brand-primary)] bg-[var(--surface-1)] shadow-2xs'
                      : isDone
                      ? 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg)]'
                      : 'border-[var(--border)] bg-transparent text-[var(--fg-muted)]'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                      isActive || isDone ? 'text-white' : 'bg-[var(--surface-2)] text-[var(--fg-muted)]'
                    }`}
                    style={
                      isActive || isDone
                        ? { backgroundColor: isActive ? 'var(--primary)' : '#059669' }
                        : undefined
                    }
                  >
                    {isDone && !isActive ? <Check className="w-3.5 h-3.5" /> : stepNum}
                  </span>
                  <span className="text-[11px] font-semibold truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Active Step Card */}
          <div className="lg:col-span-8 rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-4 sm:p-6 shadow-sm space-y-5">
            <div className="space-y-1">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--fg)]">
                {copy.stepHeadings[currentStep - 1]}
              </h1>
              <p className="text-xs sm:text-sm text-[var(--fg-muted)]">
                {copy.stepSubheadings[currentStep - 1]}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200 font-medium"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* STEP 1 — OWNER INFORMATION */}
            {currentStep === 1 && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Owner Full Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={form.owner.fullName}
                      onChange={(e) => updateForm('owner', { ...form.owner, fullName: e.target.value })}
                      placeholder="e.g. Ramesh Patil"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Owner Email
                    </label>
                    <input
                      type="email"
                      value={form.owner.email}
                      onChange={(e) => updateForm('owner', { ...form.owner, email: e.target.value })}
                      placeholder={user?.email || 'owner@example.com'}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Mobile Number <span className="text-rose-500">*</span>
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={form.owner.mobileCountryCode}
                        onChange={(e) => updateForm('owner', { ...form.owner, mobileCountryCode: e.target.value })}
                        className="min-h-[44px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                      >
                        {COUNTRY_CODES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        value={form.owner.mobile}
                        onChange={(e) => updateForm('owner', { ...form.owner, mobile: e.target.value.replace(/[^\d]/g, '') })}
                        placeholder="9876543210"
                        className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Preferred Language
                    </label>
                    <select
                      value={form.owner.preferredLanguage}
                      onChange={(e) =>
                        updateForm('owner', {
                          ...form.owner,
                          preferredLanguage: e.target.value as OnboardingPayload['owner']['preferredLanguage'],
                        })
                      }
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                    >
                      <option value="en">English</option>
                      <option value="hi">हिंदी (Hindi)</option>
                      <option value="mr">मराठी (Marathi)</option>
                    </select>
                  </div>
                </div>
                <p className="text-[11px] text-[var(--fg-muted)]">
                  These details identify you as the business owner and are kept private to your account.
                </p>
              </div>
            )}

            {/* STEP 2 — BUSINESS PROFILE */}
            {currentStep === 2 && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Shop / Business Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={form.businessName}
                      onChange={(e) => updateForm('businessName', e.target.value)}
                      placeholder="e.g. Shree Dairy & Supermart"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Legal Business Name <span className="font-normal text-[var(--fg-muted)]">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={form.legalBusinessName}
                      onChange={(e) => updateForm('legalBusinessName', e.target.value)}
                      placeholder="Registered legal name"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Business Phone Number
                    </label>
                    <input
                      type="tel"
                      value={form.businessPhone}
                      onChange={(e) => updateForm('businessPhone', e.target.value)}
                      placeholder="+91 9876543210"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Business Email <span className="font-normal text-[var(--fg-muted)]">(optional)</span>
                    </label>
                    <input
                      type="email"
                      value={form.businessEmail}
                      onChange={(e) => updateForm('businessEmail', e.target.value)}
                      placeholder={user?.email || 'shop@example.com'}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Business Ownership
                    </label>
                    <select
                      value={form.ownershipType}
                      onChange={(e) => updateForm('ownershipType', e.target.value as OnboardingPayload['ownershipType'])}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                    >
                      {OWNERSHIP_TYPES.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Business Operating Model
                    </label>
                    <select
                      value={form.operatingModel}
                      onChange={(e) => updateForm('operatingModel', e.target.value as OnboardingPayload['operatingModel'])}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                    >
                      {OPERATING_MODELS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-center">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Unique Business Code (auto-generated)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        readOnly
                        value={form.businessCode}
                        className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] font-mono text-xs font-bold text-[var(--fg)]"
                      />
                      <button
                        type="button"
                        onClick={() => updateForm('businessCode', generateBusinessCode(form.businessName))}
                        title="Regenerate business code"
                        className="min-h-[44px] px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-1)] hover:border-[var(--brand-primary)] cursor-pointer"
                      >
                        <RefreshCw className="w-4 h-4 text-[var(--fg-muted)]" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Business Logo <span className="font-normal text-[var(--fg-muted)]">(optional)</span>
                    </label>
                    <input ref={logoInputRef} type="file" accept="image/*" onChange={(e) => void handleLogoUpload(e)} className="hidden" />
                    <div className="flex items-center gap-2.5">
                      {form.logoUrl ? (
                        <img src={form.logoUrl} alt="Business logo" className="w-11 h-11 rounded-xl object-cover border border-[var(--border)]" />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center shrink-0">
                          <Store className="w-5 h-5 text-[var(--fg-muted)]" />
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={isUploadingLogo}
                        onClick={() => logoInputRef.current?.click()}
                        className="min-h-[40px] px-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface-1)] text-xs font-semibold text-[var(--fg)] hover:border-[var(--brand-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{isUploadingLogo ? 'Uploading...' : 'Upload Logo'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 3 — BUSINESS TYPE */}
            {currentStep === 3 && (
              <div className="space-y-4">
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--fg-muted)]" />
                  <input
                    type="text"
                    value={typeSearch}
                    onChange={(e) => setTypeSearch(e.target.value)}
                    placeholder="Search business type (e.g. Supermarket, Dairy, Mobile, Hardware)..."
                    className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                  />
                </div>

                {form.primaryBusinessType === 'custom' && (
                  <div className="p-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] space-y-1.5">
                    <label className="block text-xs font-semibold text-[var(--fg)]">
                      Custom Business Type Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={form.customBusinessType}
                      onChange={(e) => updateForm('customBusinessType', e.target.value)}
                      placeholder="e.g. Organic Honey & Spices Outlet"
                      className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--surface-1)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                )}

                <div className="max-h-[430px] overflow-y-auto space-y-5 pr-1">
                  {filteredTypeGroups.map((group) => (
                    <div key={group.key} className="space-y-2">
                      <h3 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--fg-muted)]">
                        {group.label}
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {group.items.map((bt) => {
                          const active = form.primaryBusinessType === bt.code;
                          return (
                            <button
                              key={bt.code}
                              type="button"
                              onClick={() => selectPrimaryBusinessType(bt.code)}
                              className={`text-left p-3 rounded-xl border transition cursor-pointer flex flex-col gap-1.5 ${
                                active
                                  ? 'border-[var(--brand-primary)] shadow-2xs'
                                  : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--brand-primary)]/60'
                              }`}
                              style={active ? { backgroundColor: 'rgb(var(--primary-rgb) / 0.08)' } : undefined}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-bold text-[var(--fg)] leading-snug">{bt.name}</span>
                                {active && <CheckCircle2 className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />}
                              </div>
                              {bt.supportLevel === 'partial' && (
                                <span className="inline-flex w-fit px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                                  Limited support
                                </span>
                              )}
                              {bt.supportLevel === 'coming_soon' && (
                                <span className="inline-flex w-fit px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-semibold">
                                  Specialty modules coming soon
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {selectedBusinessType?.supportNote && (
                  <div className="p-3 rounded-xl border border-amber-300/70 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200">
                    <strong>Note:</strong> {selectedBusinessType.supportNote}
                  </div>
                )}
              </div>
            )}

            {/* STEP 4 — MULTIPLE PRODUCT CATEGORIES */}
            {currentStep === 4 && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--fg-muted)]" />
                    <input
                      type="text"
                      value={catSearch}
                      onChange={(e) => setCatSearch(e.target.value)}
                      placeholder="Search categories (Grocery, Dairy, Cosmetics, Mobile)..."
                      className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customCatName}
                      onChange={(e) => setCustomCatName(e.target.value)}
                      placeholder="Add custom category"
                      className="min-h-[42px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)] focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomCategory}
                      className="min-h-[42px] px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--brand-primary)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                </div>

                {form.selectedCategories.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {form.selectedCategories.map((c) => (
                      <span
                        key={c.key}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border border-[var(--border)]"
                        style={{ backgroundColor: 'rgb(var(--primary-rgb) / 0.10)', color: 'var(--brand-primary)' }}
                      >
                        {c.name}
                        <button
                          type="button"
                          aria-label={`Remove ${c.name}`}
                          onClick={() => toggleCategory(c)}
                          className="ml-0.5 hover:opacity-70 cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {form.selectedCategories.some((c) => {
                  const def = PRODUCT_CATEGORIES.find((p) => p.key === c.key);
                  return Boolean(def?.subcategories?.length);
                }) && (
                  <div className="space-y-2 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg)]">
                    <p className="text-[11px] font-mono uppercase tracking-widest font-semibold text-[var(--fg-muted)]">
                      Refine subcategory (optional)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {form.selectedCategories.map((c) => {
                        const def = PRODUCT_CATEGORIES.find((p) => p.key === c.key);
                        if (!def?.subcategories?.length) return null;
                        return (
                          <div key={c.key} className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[var(--fg)] truncate flex-1 min-w-0">
                              {c.name}
                            </span>
                            <select
                              value={c.subcategory || ''}
                              onChange={(e) => setCategorySubcategory(c.key, e.target.value)}
                              className="min-h-[36px] px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border)] text-xs text-[var(--fg)]"
                            >
                              <option value="">All</option>
                              {def.subcategories.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="max-h-[380px] overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-2 pr-1">
                  {filteredCategories.map((cat) => {
                    const selected = form.selectedCategories.some((c) => c.key === cat.key);
                    const suggested = suggestedCatKeys.has(cat.key);
                    return (
                      <button
                        key={cat.key}
                        type="button"
                        onClick={() => toggleCategory(cat)}
                        className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
                          selected
                            ? 'border-[var(--brand-primary)]'
                            : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--brand-primary)]/60'
                        }`}
                        style={selected ? { backgroundColor: 'rgb(var(--primary-rgb) / 0.08)' } : undefined}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <span className="text-xs font-bold text-[var(--fg)] leading-tight">{cat.name}</span>
                          {selected && <Check className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />}
                        </div>
                        <div className="flex items-center gap-1 mt-1">
                          <span className="text-[10px] text-[var(--fg-muted)] truncate">{cat.group}</span>
                          {suggested && (
                            <span className="text-[9px] font-bold uppercase text-[var(--brand-primary)]">• Suggested</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* STEP 5 — LOCATION AND TAX */}
            {currentStep === 5 && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">Country</label>
                    <select
                      value={form.location.country}
                      onChange={(e) => {
                        const country = e.target.value;
                        updateForm('location', {
                          ...form.location,
                          country,
                          countryCode: getCountryCodeByName(country),
                          state: country === 'India' ? 'Maharashtra' : '',
                        });
                      }}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                    >
                      {COUNTRIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">Country Code</label>
                    <input
                      type="text"
                      value={form.location.countryCode}
                      onChange={(e) =>
                        updateForm('location', { ...form.location, countryCode: e.target.value.toUpperCase() })
                      }
                      placeholder="e.g. IN"
                      maxLength={3}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm font-mono uppercase text-[var(--fg)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">State / Province</label>
                    {form.location.country === 'India' ? (
                      <select
                        value={form.location.state}
                        onChange={(e) => updateForm('location', { ...form.location, state: e.target.value })}
                        className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                      >
                        {INDIAN_STATES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={form.location.state}
                        onChange={(e) => updateForm('location', { ...form.location, state: e.target.value })}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                      />
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <input
                    type="text"
                    placeholder="District"
                    value={form.location.district}
                    onChange={(e) => updateForm('location', { ...form.location, district: e.target.value })}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                  />
                  <input
                    type="text"
                    placeholder="Taluka / Tehsil"
                    value={form.location.taluka}
                    onChange={(e) => updateForm('location', { ...form.location, taluka: e.target.value })}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                  />
                  <input
                    type="text"
                    placeholder="City / Village"
                    value={form.location.city}
                    onChange={(e) => updateForm('location', { ...form.location, city: e.target.value })}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="Postal / PIN Code"
                    value={form.location.pincode}
                    onChange={(e) => {
                      const pincode = e.target.value.replace(/[^\d]/g, '');
                      updateForm('location', { ...form.location, pincode });
                      const hint = suggestStateFromPincode(pincode);
                      setPinSuggestion(
                        hint && form.location.country === 'India' && hint.primaryState !== form.location.state
                          ? hint.primaryState
                          : null
                      );
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                  />
                </div>

                {pinSuggestion && (
                  <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-[var(--brand-primary)]/50 bg-[var(--surface-2)]">
                    <span className="text-[11px] text-[var(--fg)]">
                      PIN code suggests <span className="font-bold">{pinSuggestion}</span>. Apply it?
                    </span>
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          updateForm('location', { ...form.location, state: pinSuggestion });
                          setPinSuggestion(null);
                        }}
                        className="min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold border border-[var(--brand-primary)] text-[var(--brand-primary)] cursor-pointer"
                      >
                        Apply
                      </button>
                      <button
                        type="button"
                        onClick={() => setPinSuggestion(null)}
                        className="min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold text-[var(--fg-muted)] cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}

                <input
                  type="text"
                  placeholder="Shop Address"
                  value={form.location.address}
                  onChange={(e) => updateForm('location', { ...form.location, address: e.target.value })}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <input
                    type="text"
                    placeholder="Address Line 2 (optional)"
                    value={form.location.addressLine2}
                    onChange={(e) => updateForm('location', { ...form.location, addressLine2: e.target.value })}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                  />
                  <input
                    type="text"
                    placeholder="Landmark (optional)"
                    value={form.location.landmark}
                    onChange={(e) => updateForm('location', { ...form.location, landmark: e.target.value })}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Latitude <span className="font-normal text-[var(--fg-muted)]">(optional GPS)</span>
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={form.location.latitude ?? ''}
                      onChange={(e) => updateForm('location', { ...form.location, latitude: e.target.value })}
                      placeholder="e.g. 19.0760"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm font-mono text-[var(--fg)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                      Longitude <span className="font-normal text-[var(--fg-muted)]">(optional GPS)</span>
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={form.location.longitude ?? ''}
                      onChange={(e) => updateForm('location', { ...form.location, longitude: e.target.value })}
                      placeholder="e.g. 72.8777"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm font-mono text-[var(--fg)]"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--border)] space-y-3">
                  <h3 className="text-xs font-mono uppercase tracking-widest font-semibold text-[var(--fg-muted)]">
                    Tax Configuration
                  </h3>
                  {form.location.country === 'India' && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => updateForm('tax', { ...form.tax, gstRegistered: false })}
                        className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                          !form.tax.gstRegistered
                            ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                            : 'border-[var(--border)] text-[var(--fg-muted)]'
                        }`}
                      >
                        Non-GST Registered
                      </button>
                      <button
                        type="button"
                        onClick={() => updateForm('tax', { ...form.tax, gstRegistered: true })}
                        className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                          form.tax.gstRegistered
                            ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                            : 'border-[var(--border)] text-[var(--fg-muted)]'
                        }`}
                      >
                        GST Registered
                      </button>
                    </div>
                  )}

                  {form.location.country === 'India' && form.tax.gstRegistered && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <input
                        type="text"
                        maxLength={15}
                        placeholder="GSTIN (15 characters)"
                        value={form.tax.gstin}
                        onChange={(e) => updateForm('tax', { ...form.tax, gstin: e.target.value.toUpperCase() })}
                        className="min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm font-mono uppercase text-[var(--fg)]"
                      />
                      <input
                        type="text"
                        placeholder="Registered Business Name"
                        value={form.tax.registeredBusinessName}
                        onChange={(e) => updateForm('tax', { ...form.tax, registeredBusinessName: e.target.value })}
                        className="min-h-[44px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {(['inclusive', 'exclusive'] as const).map((pm) => (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => updateForm('tax', { ...form.tax, pricingMode: pm })}
                        className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                          form.tax.pricingMode === pm
                            ? 'border-[var(--brand-primary)] bg-[var(--surface-2)] text-[var(--fg)]'
                            : 'border-[var(--border)] text-[var(--fg-muted)]'
                        }`}
                      >
                        {pm === 'inclusive' ? 'Tax-inclusive pricing' : 'Tax-exclusive pricing'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 6 — INVENTORY, BILLING & REGIONAL PREFERENCES */}
            {currentStep === 6 && (
              <div className="space-y-5 max-h-[520px] overflow-y-auto pr-1">
                <div>
                  <h3 className="text-xs font-mono uppercase tracking-widest font-semibold text-[var(--fg-muted)] mb-2">
                    Inventory Modules
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {INVENTORY_MODULES.map((mod) => {
                      const on = Boolean(form.inventoryModules[mod.key]);
                      return (
                        <label
                          key={mod.key}
                          className="flex items-start gap-2.5 p-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() =>
                              updateForm('inventoryModules', {
                                ...form.inventoryModules,
                                [mod.key]: !on,
                              })
                            }
                            className="mt-0.5 w-4 h-4 accent-brand-primary"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-[var(--fg)]">{mod.label}</span>
                              {!mod.implemented && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--fg-muted)] font-semibold">
                                  Planned
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[var(--fg-muted)]">{mod.description}</p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-mono uppercase tracking-widest font-semibold text-[var(--fg-muted)] mb-2">
                    Business Modules
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {BUSINESS_MODULES.map((mod) => {
                      const on = Boolean(form.businessModules[mod.key]);
                      return (
                        <label
                          key={mod.key}
                          className="flex items-start gap-2.5 p-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() =>
                              updateForm('businessModules', {
                                ...form.businessModules,
                                [mod.key]: !on,
                              })
                            }
                            className="mt-0.5 w-4 h-4 accent-brand-primary"
                          />
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-[var(--fg)] block">{mod.label}</span>
                            <span className="text-[11px] text-[var(--fg-muted)]">{mod.description}</span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--border)]">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">Invoice Format</label>
                    <select
                      value={form.billingPreferences.paperSize}
                      onChange={(e) =>
                        updateForm('billingPreferences', {
                          ...form.billingPreferences,
                          paperSize: e.target.value as OnboardingPayload['billingPreferences']['paperSize'],
                        })
                      }
                      className="w-full min-h-[40px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--fg)]"
                    >
                      <option value="thermal_58mm">Thermal 58mm</option>
                      <option value="thermal_80mm">Thermal 80mm</option>
                      <option value="a4">A4 Invoice</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">Invoice Prefix</label>
                    <input
                      type="text"
                      maxLength={10}
                      value={form.billingPreferences.invoicePrefix}
                      onChange={(e) =>
                        updateForm('billingPreferences', {
                          ...form.billingPreferences,
                          invoicePrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                        })
                      }
                      className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs font-mono text-[var(--fg)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fg)] mb-1">Language</label>
                    <select
                      value={form.regionalSettings.language}
                      onChange={(e) =>
                        updateForm('regionalSettings', {
                          ...form.regionalSettings,
                          language: e.target.value as 'en' | 'hi' | 'mr',
                        })
                      }
                      className="w-full min-h-[40px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--fg)]"
                    >
                      <option value="en">English</option>
                      <option value="hi">Hindi</option>
                      <option value="mr">Marathi</option>
                    </select>
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--border)] space-y-3">
                  <h3 className="text-xs font-mono uppercase tracking-widest font-semibold text-[var(--fg-muted)]">
                    Invoice & Payments
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--fg)] mb-1">Invoice Type</label>
                      <select
                        value={form.billingPreferences.invoiceType}
                        onChange={(e) =>
                          updateForm('billingPreferences', {
                            ...form.billingPreferences,
                            invoiceType: e.target.value as OnboardingPayload['billingPreferences']['invoiceType'],
                          })
                        }
                        className="w-full min-h-[40px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--fg)]"
                      >
                        <option value="gst">GST Invoice</option>
                        <option value="non_gst">Non-GST Receipt</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--fg)] mb-1">Invoice Language</label>
                      <select
                        value={form.billingPreferences.invoiceLanguage}
                        onChange={(e) =>
                          updateForm('billingPreferences', {
                            ...form.billingPreferences,
                            invoiceLanguage: e.target.value as OnboardingPayload['billingPreferences']['invoiceLanguage'],
                          })
                        }
                        className="w-full min-h-[40px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--fg)]"
                      >
                        <option value="en">English</option>
                        <option value="hi">Hindi</option>
                        <option value="mr">Marathi</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                        UPI ID <span className="font-normal text-[var(--fg-muted)]">(optional)</span>
                      </label>
                      <input
                        type="text"
                        value={form.billingPreferences.upiId}
                        onChange={(e) =>
                          updateForm('billingPreferences', {
                            ...form.billingPreferences,
                            upiId: e.target.value.trim(),
                          })
                        }
                        placeholder="shop@upi"
                        className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--fg)]"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--border)] space-y-3">
                  <h3 className="text-xs font-mono uppercase tracking-widest font-semibold text-[var(--fg-muted)]">
                    Currency & Timezone
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--fg)] mb-1">Currency</label>
                      <select
                        value={form.regionalSettings.currency}
                        onChange={(e) =>
                          updateForm('regionalSettings', { ...form.regionalSettings, currency: e.target.value })
                        }
                        className="w-full min-h-[40px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--fg)]"
                      >
                        <option value="INR">INR — Indian Rupee (₹)</option>
                        <option value="USD">USD — US Dollar ($)</option>
                        <option value="EUR">EUR — Euro (€)</option>
                        <option value="GBP">GBP — Pound Sterling (£)</option>
                        <option value="AED">AED — UAE Dirham (د.إ)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--fg)] mb-1">Timezone</label>
                      <select
                        value={form.regionalSettings.timezone}
                        onChange={(e) =>
                          updateForm('regionalSettings', { ...form.regionalSettings, timezone: e.target.value })
                        }
                        className="w-full min-h-[40px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--fg)]"
                      >
                        <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                        <option value="Asia/Dubai">Asia/Dubai (GST)</option>
                        <option value="Europe/London">Europe/London (GMT/BST)</option>
                        <option value="America/New_York">America/New_York (ET)</option>
                        <option value="UTC">UTC</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 7 — BRANCH & SUBSCRIPTION */}
            {currentStep === 7 && (
              <div className="space-y-5">
                <div className="space-y-2">
                  <label className="block text-xs font-mono uppercase tracking-widest font-semibold text-[var(--fg-muted)]">
                    Business Structure
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        { id: 'single_shop', label: 'Single Shop', desc: '1 default branch created automatically' },
                        { id: 'multiple_branches', label: 'Multiple Branches', desc: 'Add more outlets anytime' },
                        { id: 'multiple_warehouses', label: 'Multiple Warehouses', desc: 'Central godown & outlets' },
                      ] as Array<{ id: StructureType; label: string; desc: string }>
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => updateForm('structureType', s.id)}
                        className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                          form.structureType === s.id
                            ? 'border-[var(--brand-primary)]'
                            : 'border-[var(--border)] bg-[var(--bg)]'
                        }`}
                        style={
                          form.structureType === s.id
                            ? { backgroundColor: 'rgb(var(--primary-rgb) / 0.08)' }
                            : undefined
                        }
                      >
                        <span className="text-xs font-bold text-[var(--fg)] block">{s.label}</span>
                        <span className="text-[11px] text-[var(--fg-muted)]">{s.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--fg)] mb-1">
                    Default Branch Name
                  </label>
                  <input
                    type="text"
                    value={form.defaultBranchName}
                    onChange={(e) => updateForm('defaultBranchName', e.target.value)}
                    placeholder={form.businessName ? `${form.businessName} — Main` : 'Main Branch'}
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                  />
                </div>

                {/* Optional Counters */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[var(--fg)]">
                    Billing Counters <span className="font-normal text-[var(--fg-muted)]">(optional)</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newCounterName}
                      onChange={(e) => setNewCounterName(e.target.value)}
                      placeholder="e.g. Counter 2"
                      className="flex-1 min-h-[40px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newCounterName.trim()) return;
                        updateForm('counters', [...form.counters, newCounterName.trim()]);
                        setNewCounterName('');
                      }}
                      className="min-h-[40px] px-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-xs font-bold cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {form.counters.map((ctr, idx) => (
                      <span key={`${ctr}-${idx}`} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-xs font-medium">
                        {ctr}
                        <button
                          type="button"
                          onClick={() => updateForm('counters', form.counters.filter((_, i) => i !== idx))}
                          className="text-[var(--fg-muted)] hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Optional Staff Invite Drafts */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[var(--fg)]">
                    Invite Staff <span className="font-normal text-[var(--fg-muted)]">(optional — can be done later)</span>
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="staff@example.com"
                      className="flex-1 min-h-[40px] px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--fg)]"
                    />
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as 'Manager' | 'Cashier' | 'inventory_staff')}
                      className="min-h-[40px] px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--fg)]"
                    >
                      <option value="Manager">Manager</option>
                      <option value="Cashier">Cashier</option>
                      <option value="inventory_staff">Inventory Worker</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        if (!inviteEmail.includes('@')) return;
                        updateForm('staffInvites', [
                          ...form.staffInvites,
                          { email: inviteEmail.trim(), role: inviteRole },
                        ]);
                        setInviteEmail('');
                      }}
                      className="min-h-[40px] px-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-xs font-bold cursor-pointer"
                    >
                      Queue Invite
                    </button>
                  </div>
                  {form.staffInvites.length > 0 && (
                    <div className="space-y-1">
                      {form.staffInvites.map((inv, idx) => (
                        <div key={`${inv.email}-${idx}`} className="flex items-center justify-between text-xs px-3 py-1.5 rounded-lg bg-[var(--surface-2)]">
                          <span>{inv.email} — {inv.role}</span>
                          <button type="button" onClick={() => updateForm('staffInvites', form.staffInvites.filter((_, i) => i !== idx))} className="text-rose-500 cursor-pointer">
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Plan Selection (uses real configured plans; defaults to Free; zero auto-charge) */}
                <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                  <label className="block text-xs font-mono uppercase tracking-widest font-semibold text-[var(--fg-muted)]">
                    Subscription Plan (No payment required to create workspace)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {PRICING_PLANS.map((plan) => {
                      const active = form.planId === plan.id;
                      return (
                        <button
                          key={plan.id}
                          type="button"
                          onClick={() => updateForm('planId', plan.id)}
                          className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                            active
                              ? 'border-[var(--brand-primary)]'
                              : 'border-[var(--border)] bg-[var(--bg)]'
                          }`}
                          style={active ? { backgroundColor: 'rgb(var(--primary-rgb) / 0.08)' } : undefined}
                        >
                          <div className="text-xs font-bold text-[var(--fg)]">{plan.name}</div>
                          <div className="text-sm font-bold text-[var(--brand-primary)] mt-0.5">
                            {plan.monthlyPriceInr === 0 ? 'Free' : `${formatPlanPrice(plan.monthlyPriceInr)}/mo`}
                          </div>
                          <div className="text-[10px] text-[var(--fg-muted)] mt-1">
                            {plan.id === 'free' ? 'Activated instantly' : 'Activated on Free until payment verified'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 8 — REVIEW */}
            {currentStep === 8 && (
              <div className="space-y-3">
                {[
                  {
                    step: 1,
                    title: 'Owner Information',
                    icon: User,
                    body: `${form.owner.fullName || 'Owner'} • ${form.owner.mobileCountryCode}${form.owner.mobile || '—'} • ${form.owner.preferredLanguage.toUpperCase()}`,
                  },
                  {
                    step: 2,
                    title: 'Business Profile',
                    icon: Building2,
                    body: `${form.businessName} (${form.businessCode}) • ${form.ownershipType.replace(/_/g, ' ')} • ${form.operatingModel.replace(/_/g, ' ')}`,
                  },
                  {
                    step: 3,
                    title: 'Primary Business Type',
                    icon: Store,
                    body:
                      form.primaryBusinessType === 'custom'
                        ? form.customBusinessType
                        : selectedBusinessType?.name || form.primaryBusinessType,
                  },
                  {
                    step: 4,
                    title: 'Product Categories',
                    icon: Layers,
                    body: form.selectedCategories
                      .map((c) => (c.subcategory ? `${c.name} › ${c.subcategory}` : c.name))
                      .join(', '),
                  },
                  {
                    step: 5,
                    title: 'Location & Tax',
                    icon: MapPin,
                    body: `${[form.location.city, form.location.taluka, form.location.district, form.location.state, form.location.country].filter(Boolean).join(', ')} • ${
                      form.tax.gstRegistered ? `GST (${form.tax.gstin || 'pending'})` : 'Non-GST'
                    }`,
                  },
                  {
                    step: 6,
                    title: 'Inventory & Configuration',
                    icon: Settings2,
                    body: `${Object.values(form.inventoryModules).filter(Boolean).length} inventory modules • ${
                      form.billingPreferences.paperSize
                    } • Prefix ${form.billingPreferences.invoicePrefix} • ${form.regionalSettings.currency}`,
                  },
                  {
                    step: 7,
                    title: 'Branch & Plan',
                    icon: CheckCircle2,
                    body: `${form.structureType.replace(/_/g, ' ')} • ${
                      form.defaultBranchName || `${form.businessName} — Main`
                    } • Plan: ${PRICING_PLANS.find((p) => p.id === form.planId)?.name || 'Starter Free'}`,
                  },
                ].map((section) => {
                  const Icon = section.icon;
                  return (
                    <div
                      key={section.step}
                      className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 text-[var(--brand-primary)] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[var(--fg)]">{section.title}</p>
                          <p className="text-xs text-[var(--fg-muted)] mt-0.5 break-words">{section.body}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCurrentStep(section.step)}
                        className="text-xs font-bold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        {copy.editBtn}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* STEP 9 — ACTIVATION & CONSENTS */}
            {currentStep === 9 && (
              <div className="space-y-5">
                <div className="space-y-2">
                  <h3 className="text-xs font-mono uppercase tracking-widest font-semibold text-[var(--fg-muted)] inline-flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5" />
                    State Catalogue Preferences
                  </h3>
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.activation.catalogueEnabled}
                      onChange={() =>
                        updateForm('activation', {
                          ...form.activation,
                          catalogueEnabled: !form.activation.catalogueEnabled,
                        })
                      }
                      className="mt-0.5 w-4 h-4 accent-brand-primary"
                    />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-[var(--fg)] block">
                        Use the state barcode catalogue
                      </span>
                      <span className="text-[11px] text-[var(--fg-muted)]">
                        Look up barcodes shared by authorized businesses in your registered state only. Your
                        private pricing, stock and customer data are never shared.
                      </span>
                    </div>
                  </label>
                </div>

                <div className="space-y-2 pt-3 border-t border-[var(--border)]">
                  <h3 className="text-xs font-mono uppercase tracking-widest font-semibold text-[var(--fg-muted)] inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Contribution Consent
                  </h3>
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.activation.productContributionConsent}
                      onChange={() =>
                        updateForm('activation', {
                          ...form.activation,
                          productContributionConsent: !form.activation.productContributionConsent,
                        })
                      }
                      className="mt-0.5 w-4 h-4 accent-brand-primary"
                    />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-[var(--fg)] block">
                        Share unknown products within your state
                      </span>
                      <span className="text-[11px] text-[var(--fg-muted)]">
                        When you register a barcode we don't know, share only the product metadata (name,
                        brand, category, unit) with authorized businesses in your state. Businesses in other
                        states never see it. If you leave this off, the product stays private to your business.
                      </span>
                    </div>
                  </label>
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.activation.regionalContributionConsent}
                      onChange={() =>
                        updateForm('activation', {
                          ...form.activation,
                          regionalContributionConsent: !form.activation.regionalContributionConsent,
                        })
                      }
                      className="mt-0.5 w-4 h-4 accent-brand-primary"
                    />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-[var(--fg)] block">
                        Tag contributions with my region
                      </span>
                      <span className="text-[11px] text-[var(--fg-muted)]">
                        Attach coarse geography (state / district) so nearby businesses in your own state see
                        relevant results first. Location never grants access to other states. Your exact
                        address and GPS are never published.
                      </span>
                    </div>
                  </label>
                </div>

                <div className="space-y-2 pt-3 border-t border-[var(--border)]">
                  <h3 className="text-xs font-mono uppercase tracking-widest font-semibold text-[var(--fg-muted)] inline-flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    Terms & Privacy
                  </h3>
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.activation.termsAccepted}
                      onChange={() =>
                        updateForm('activation', { ...form.activation, termsAccepted: !form.activation.termsAccepted })
                      }
                      className="mt-0.5 w-4 h-4 accent-brand-primary"
                    />
                    <span className="text-xs text-[var(--fg)]">
                      I accept the <span className="font-bold underline">Terms &amp; Conditions</span>.
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.activation.privacyAccepted}
                      onChange={() =>
                        updateForm('activation', { ...form.activation, privacyAccepted: !form.activation.privacyAccepted })
                      }
                      className="mt-0.5 w-4 h-4 accent-brand-primary"
                    />
                    <span className="text-xs text-[var(--fg)]">
                      I have read and accept the <span className="font-bold underline">Privacy Policy</span>.
                    </span>
                  </label>
                </div>

                {(!form.activation.termsAccepted || !form.activation.privacyAccepted) && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                    Accept the Terms &amp; Conditions and Privacy Policy to create your workspace.
                  </p>
                )}
              </div>
            )}

            {/* Navigation Footer */}
            <div className="pt-4 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={currentStep === 1}
                onClick={goBack}
                className="min-h-[44px] px-4 rounded-xl border border-[var(--border)] bg-[var(--surface-1)] text-sm font-semibold text-[var(--fg)] inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{copy.backBtn}</span>
              </button>

              <div className="flex items-center gap-2">
                {(currentStep === 5 || currentStep === 6) && (
                  <button
                    type="button"
                    onClick={goNext}
                    className="min-h-[44px] px-3.5 rounded-xl text-xs font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
                  >
                    {copy.skipBtn}
                  </button>
                )}

                {currentStep < TOTAL_STEPS ? (
                  <button
                    type="button"
                    onClick={goNext}
                    className="min-h-[44px] px-5 rounded-xl text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-90"
                    style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
                  >
                    <span>{copy.continueBtn}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleFinalCreate()}
                    className="min-h-[44px] px-5 rounded-xl text-sm font-bold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer transition-opacity hover:opacity-90"
                    style={{ backgroundColor: 'var(--brand-btn-bg)', color: 'var(--brand-btn-fg)' }}
                  >
                    {isSubmitting ? (
                      <>
                        <QLoader variant="button" label={copy.creatingWorkspaceBtn} mono={brandTheme === 'mono'} />
                        <span>{copy.creatingWorkspaceBtn}</span>
                      </>
                    ) : (
                      <>
                        <span>{copy.createWorkspaceBtn}</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Contextual Desktop Preview Card */}
          <aside className="hidden lg:block lg:col-span-4 sticky top-24">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-5 space-y-4">
              <div className="flex items-center gap-3">
                {form.logoUrl ? (
                  <img src={form.logoUrl} alt="Preview" className="w-12 h-12 rounded-xl object-cover border border-[var(--border)]" />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-[var(--surface-1)] border border-[var(--border)] flex items-center justify-center">
                    <Store className="w-6 h-6 text-[var(--brand-primary)]" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-[var(--fg-muted)]">
                    {form.businessCode}
                  </p>
                  <p className="text-base font-bold text-[var(--fg)] truncate">
                    {form.businessName || 'Your Business Name'}
                  </p>
                </div>
              </div>

              <div className="space-y-2 text-xs text-[var(--fg-muted)] pt-3 border-t border-[var(--border)]">
                <div className="flex justify-between gap-2">
                  <span>Owner</span>
                  <span className="font-semibold text-[var(--fg)] truncate">
                    {(user?.user_metadata?.full_name as string) || user?.email || 'Owner'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Type</span>
                  <span className="font-semibold text-[var(--fg)] truncate">
                    {form.primaryBusinessType === 'custom'
                      ? form.customBusinessType || 'Custom'
                      : selectedBusinessType?.name || form.primaryBusinessType}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Categories</span>
                  <span className="font-semibold text-[var(--fg)]">{form.selectedCategories.length} selected</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Location</span>
                  <span className="font-semibold text-[var(--fg)] truncate">
                    {form.location.city || form.location.state || form.location.country}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Plan</span>
                  <span className="font-semibold text-[var(--brand-primary)]">
                    {PRICING_PLANS.find((p) => p.id === form.planId)?.name || 'Starter Free'}
                  </span>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
};
