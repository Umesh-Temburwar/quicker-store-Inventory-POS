import React, { useEffect, useRef } from 'react';
import {
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  Bike,
  BookUser,
  CalendarClock,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  FileSpreadsheet,
  Fingerprint,
  Keyboard,
  Headset,
  Mail,
  Phone,
  ReceiptText,
  ScanBarcode,
} from 'lucide-react';
import { Logo } from '../brand/Logo';
import { SupportFormPanel } from '../Common/SupportSection';
import { PricingSection } from './PricingSection';
import { triggerLegalDocModal, triggerPermissionsManagerModal } from '../Legal/legalModalsBridge';
import { useTheme } from '../../context/ThemeContext';
import type { LoginCopy } from './loginTranslations';

interface PreLoginSectionsProps {
  copy: LoginCopy;
  onFocusLogin: () => void;
  onOpenSignUp?: () => void;
  onSelectPlan?: (planSummary: string, isFree: boolean) => void;
  onOpenSupport?: () => void;
  onOpenAppDownload?: () => void;
  onBackToTop?: () => void;
}

const MODULE_ICONS = [
  ReceiptText,
  ScanBarcode,
  CalendarClock,
  Bike,
  BookUser,
  FileSpreadsheet,
] as const;

const SECURITY_ICONS = [
  BadgeCheck,
  Eye,
  Fingerprint,
  Database,
] as const;

const CURRENT_YEAR = new Date().getFullYear();

export const PreLoginSections: React.FC<PreLoginSectionsProps> = ({
  copy,
  onFocusLogin,
  onOpenSignUp,
  onSelectPlan,
  onOpenSupport,
  onOpenAppDownload,
  onBackToTop,
}) => {
  const { brandTheme } = useTheme();
  const isMonoTheme = brandTheme === 'mono';
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const sectionTargets = Array.from(root.querySelectorAll<HTMLElement>('[data-section-reveal]'));
    const cardTargets = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'));
    const allTargets = [...sectionTargets, ...cardTargets];
    if (allTargets.length === 0) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      allTargets.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    const scrollParent = root.closest('[class*="overflow-y-auto"]') as HTMLElement | null;

    const revealSectionWithChildren = (sectionEl: HTMLElement) => {
      sectionEl.classList.add('is-visible');
      sectionEl.querySelectorAll<HTMLElement>('[data-reveal]').forEach((child) => {
        child.classList.add('is-visible');
      });
    };

    const revealVisibleInViewport = () => {
      const vh = window.innerHeight || document.documentElement.clientHeight;
      sectionTargets.forEach((sec) => {
        if (sec.classList.contains('is-visible')) return;
        const rect = sec.getBoundingClientRect();
        if (rect.top <= vh - 24 && rect.bottom >= 0) {
          revealSectionWithChildren(sec);
        }
      });
      cardTargets.forEach((el) => {
        if (el.classList.contains('is-visible')) return;
        const rect = el.getBoundingClientRect();
        if (rect.top <= vh + 20 && rect.bottom >= 0) {
          el.classList.add('is-visible');
        }
      });
    };

    const sectionObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            revealSectionWithChildren(entry.target as HTMLElement);
            sectionObserver.unobserve(entry.target);
          }
        });
      },
      {
        root: scrollParent,
        rootMargin: '0px 0px -48px 0px',
        threshold: 0.04,
      }
    );

    const cardObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            cardObserver.unobserve(entry.target);
          }
        });
      },
      {
        root: scrollParent,
        rootMargin: '0px 0px -30px 0px',
        threshold: 0.04,
      }
    );

    sectionTargets.forEach((sec) => sectionObserver.observe(sec));
    cardTargets.forEach((el) => cardObserver.observe(el));
    revealVisibleInViewport();

    const onScroll = () => revealVisibleInViewport();
    const targetScroller: EventTarget = scrollParent || window;
    targetScroller.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      sectionObserver.disconnect();
      cardObserver.disconnect();
      targetScroller.removeEventListener('scroll', onScroll);
    };
  }, []);

  const handleSignUpClick = () => {
    if (onOpenSignUp) {
      onOpenSignUp();
    } else {
      onFocusLogin();
    }
  };

  const handleTop = () => {
    if (onBackToTop) {
      onBackToTop();
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div ref={containerRef} className="text-[var(--fg)] transition-colors">
      {/* 4.2 CORE MODULES (6 Equal-Height Cards) */}
      <section
        id="modules"
        data-section-reveal=""
        aria-labelledby="heading-modules"
        className="section-reveal scroll-mt-20 bg-[var(--surface-2)] border-b border-[var(--border)] py-16 md:py-24"
      >
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div data-reveal="" className="reveal-on-scroll mb-10 md:mb-14 space-y-3 max-w-2xl">
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--brand-primary)]">
              {copy.modulesEyebrow}
            </p>
            <h2
              id="heading-modules"
              className="text-2xl md:text-4xl font-semibold tracking-tight text-[var(--fg)]"
            >
              {copy.modulesHeading}
            </h2>
            <p className="text-base text-[var(--fg-muted)] leading-relaxed">
              {copy.modulesSubtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
            {copy.modules.map((mod, idx) => {
              const Icon = MODULE_ICONS[idx % MODULE_ICONS.length];
              return (
                <article
                  key={mod.code}
                  data-reveal=""
                  style={{ '--reveal-delay': `${idx * 55}ms` } as React.CSSProperties}
                  className="reveal-on-scroll rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 md:p-6 transition duration-150 hover:border-[var(--brand-primary)] hover:-translate-y-0.5 flex flex-col h-full"
                >
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: 'rgb(var(--primary-rgb) / 0.12)',
                        color: 'var(--brand-primary)',
                      }}
                    >
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <span className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--fg-muted)]">
                      {mod.code}
                    </span>
                  </div>
                  <h3 className="text-lg font-semibold text-[var(--fg)] leading-snug mb-2">
                    {mod.title}
                  </h3>
                  <p className="text-sm md:text-base text-[var(--fg-muted)] leading-relaxed">
                    {mod.description}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4.3 ON THE COUNTER (3 Image Cards) */}
      <section
        id="counter"
        data-section-reveal=""
        aria-labelledby="heading-counter"
        className="section-reveal scroll-mt-20 bg-[var(--surface-1)] border-b border-[var(--border)] py-16 md:py-24"
      >
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div data-reveal="" className="reveal-on-scroll mb-10 md:mb-14 space-y-3 max-w-2xl">
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--brand-primary)]">
              {copy.photosEyebrow}
            </p>
            <h2
              id="heading-counter"
              className="text-2xl md:text-4xl font-semibold tracking-tight text-[var(--fg)]"
            >
              {copy.photosHeading}
            </h2>
            <p className="text-base text-[var(--fg-muted)] leading-relaxed">
              {copy.photosSubtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
            {copy.photos.map((item, idx) => (
              <article
                key={item.caption}
                data-reveal=""
                style={{ '--reveal-delay': `${idx * 70}ms` } as React.CSSProperties}
                className="reveal-on-scroll rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] overflow-hidden transition duration-150 hover:border-[var(--brand-primary)] hover:-translate-y-0.5 flex flex-col h-full"
              >
                <div className="aspect-[4/3] w-full overflow-hidden rounded-t-2xl relative bg-[var(--surface-2)]">
                  <img
                    src={item.image}
                    alt={item.title}
                    loading="lazy"
                    className="w-full h-full object-cover object-center dark:brightness-90"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent"
                  />
                  <span className="absolute bottom-3 left-4 font-mono text-xs font-semibold uppercase tracking-widest text-white">
                    {item.caption}
                  </span>
                </div>
                <div className="p-5 flex-1 flex flex-col space-y-2">
                  <h3 className="text-lg font-semibold text-[var(--fg)] leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-sm md:text-base text-[var(--fg-muted)] leading-relaxed">
                    {item.detail}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 4.3B INVENTORY GUIDE, INSTRUCTIONS & STORE IMAGES */}
      <section
        id="inventory-instructions"
        data-section-reveal=""
        aria-labelledby="heading-inventory-guide"
        className="section-reveal scroll-mt-20 bg-[var(--surface-2)] border-b border-[var(--border)] py-16 md:py-24"
      >
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 space-y-10">
          <div data-reveal="" className="reveal-on-scroll space-y-3 max-w-2xl">
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--brand-primary)]">
              {copy.inventoryGuide.eyebrow}
            </p>
            <h2
              id="heading-inventory-guide"
              className="text-2xl md:text-4xl font-semibold tracking-tight text-[var(--fg)]"
            >
              {copy.inventoryGuide.heading}
            </h2>
            <p className="text-base text-[var(--fg-muted)] leading-relaxed">
              {copy.inventoryGuide.subtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6">
            {copy.inventoryGuide.cards.map((card, idx) => (
              <article
                key={card.title}
                data-reveal=""
                style={{ '--reveal-delay': `${idx * 65}ms` } as React.CSSProperties}
                className="reveal-on-scroll rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] overflow-hidden flex flex-col h-full transition duration-150 hover:border-[var(--brand-primary)] hover:-translate-y-0.5"
              >
                <div className="aspect-[16/10] w-full overflow-hidden relative bg-[var(--surface-2)]">
                  <img
                    src={card.image}
                    alt={card.title}
                    loading="lazy"
                    className="w-full h-full object-cover object-center dark:brightness-90"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent"
                  />
                  <span className="absolute bottom-3 left-4 px-2.5 py-1 rounded-md bg-black/55 backdrop-blur-xs font-mono text-[11px] font-semibold uppercase tracking-wider text-white">
                    {card.badge}
                  </span>
                </div>

                <div className="p-5 md:p-6 flex-1 flex flex-col space-y-4">
                  <h3 className="text-lg font-semibold text-[var(--fg)] leading-snug">
                    {card.title}
                  </h3>
                  <ul className="space-y-2.5 text-sm text-[var(--fg-muted)] leading-relaxed">
                    {card.steps.map((stepText, stepIdx) => (
                      <li key={stepIdx} className="flex items-start gap-2.5">
                        <CheckCircle2
                          className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-primary)]"
                          aria-hidden="true"
                        />
                        <span>{stepText}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            ))}
          </div>

          {/* Quick Shortcuts & Daily Checklist Strip */}
          <div
            data-reveal=""
            className="reveal-on-scroll rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 md:p-6 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'rgb(var(--primary-rgb) / 0.12)',
                    color: 'var(--brand-primary)',
                  }}
                >
                  <Keyboard className="w-4 h-4" aria-hidden="true" />
                </span>
                <h3 className="text-base md:text-lg font-semibold text-[var(--fg)]">
                  {copy.inventoryGuide.checklistTitle}
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onFocusLogin}
                  className="min-h-[40px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-opacity hover:opacity-90 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--primary)',
                    color: 'var(--primary-fg)',
                  }}
                >
                  <span>{copy.tabSignIn}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleSignUpClick}
                  className="min-h-[40px] px-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg)] hover:border-[var(--brand-primary)] text-xs font-semibold inline-flex items-center transition cursor-pointer"
                >
                  <span>{copy.tabCreateAccount}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {copy.inventoryGuide.checklist.map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 space-y-1"
                >
                  <div className="font-mono text-xs font-bold text-[var(--brand-primary)]">
                    {item.label}
                  </div>
                  <div className="text-sm text-[var(--fg-muted)] leading-snug">
                    {item.detail}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 4.4 DAILY SEQUENCE (4-Step Timeline) */}
      <section
        id="how-it-works"
        data-section-reveal=""
        aria-labelledby="heading-workflow"
        className="section-reveal scroll-mt-20 bg-[var(--surface-1)] border-b border-[var(--border)] py-16 md:py-24"
      >
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div data-reveal="" className="reveal-on-scroll mb-10 md:mb-14 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-3 max-w-2xl">
              <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--brand-primary)]">
                {copy.workflowEyebrow}
              </p>
              <h2
                id="heading-workflow"
                className="text-2xl md:text-4xl font-semibold tracking-tight text-[var(--fg)]"
              >
                {copy.workflowHeading}
              </h2>
            </div>

            <button
              type="button"
              onClick={onFocusLogin}
              className="self-start sm:self-auto min-h-[44px] px-5 rounded-xl font-semibold text-sm inline-flex items-center gap-2 transition-opacity hover:opacity-90 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
              style={{
                backgroundColor: 'var(--primary)',
                color: 'var(--primary-fg)',
              }}
            >
              <span>{copy.goToSignInBtn}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Desktop Horizontal Timeline (lg+) */}
          <div className="hidden lg:block relative">
            <div
              aria-hidden="true"
              className="absolute top-5 left-[12%] right-[12%] h-px bg-[var(--border)]"
            />
            <ol className="grid grid-cols-4 gap-6 relative">
              {copy.workflowSteps.map((step, idx) => (
                <li
                  key={step.step}
                  data-reveal=""
                  style={{ '--reveal-delay': `${idx * 65}ms` } as React.CSSProperties}
                  className="reveal-on-scroll space-y-4"
                >
                  <div className="flex justify-start">
                    <span className="relative z-10 w-10 h-10 rounded-full border border-[var(--brand-primary)] bg-[var(--surface-1)] font-mono text-xs font-bold uppercase tracking-widest text-[var(--brand-primary)] flex items-center justify-center">
                      {step.step}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-lg font-semibold text-[var(--fg)]">
                      {step.title}
                    </h3>
                    <p className="text-sm md:text-base text-[var(--fg-muted)] leading-relaxed">
                      {step.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {/* Tablet 2x2 Step Grid (sm to lg-1) */}
          <ol className="hidden sm:grid lg:hidden grid-cols-2 gap-4 md:gap-6">
            {copy.workflowSteps.map((step, idx) => (
              <li
                key={step.step}
                data-reveal=""
                style={{ '--reveal-delay': `${idx * 55}ms` } as React.CSSProperties}
                className="reveal-on-scroll rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 space-y-3"
              >
                <span className="w-10 h-10 rounded-full border border-[var(--brand-primary)] bg-[var(--surface-2)] font-mono text-xs font-bold uppercase tracking-widest text-[var(--brand-primary)] flex items-center justify-center">
                  {step.step}
                </span>
                <div className="space-y-1.5">
                  <h3 className="text-lg font-semibold text-[var(--fg)]">
                    {step.title}
                  </h3>
                  <p className="text-sm text-[var(--fg-muted)] leading-relaxed">
                    {step.detail}
                  </p>
                </div>
              </li>
            ))}
          </ol>

          {/* Mobile Vertical Timeline (< sm) */}
          <ol className="sm:hidden relative pl-12 space-y-8">
            <span
              aria-hidden="true"
              className="absolute left-5 top-2 bottom-2 w-px bg-[var(--border)]"
            />
            {copy.workflowSteps.map((step, idx) => (
              <li
                key={step.step}
                data-reveal=""
                style={{ '--reveal-delay': `${idx * 55}ms` } as React.CSSProperties}
                className="reveal-on-scroll relative space-y-1.5"
              >
                <span className="absolute -left-12 top-0 w-10 h-10 rounded-full border border-[var(--brand-primary)] bg-[var(--surface-1)] font-mono text-xs font-bold uppercase tracking-widest text-[var(--brand-primary)] flex items-center justify-center">
                  {step.step}
                </span>
                <h3 className="text-lg font-semibold text-[var(--fg)]">
                  {step.title}
                </h3>
                <p className="text-sm text-[var(--fg-muted)] leading-relaxed">
                  {step.detail}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 4.5 PERMISSIONS & SECURITY */}
      <section
        id="security"
        data-section-reveal=""
        aria-labelledby="heading-security"
        className="section-reveal scroll-mt-20 bg-[var(--surface-1)] border-b border-[var(--border)] py-16 md:py-24"
      >
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            <div data-reveal="" className="reveal-on-scroll lg:col-span-4 lg:sticky lg:top-24 space-y-4">
              <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--brand-primary)]">
                {copy.securityEyebrow}
              </p>
              <h2
                id="heading-security"
                className="text-2xl md:text-4xl font-semibold tracking-tight text-[var(--fg)]"
              >
                {copy.securityHeading}
              </h2>
              <p className="text-base text-[var(--fg-muted)] leading-relaxed max-w-2xl">
                {copy.securitySubtitle}
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleSignUpClick}
                  className="min-h-[44px] px-5 rounded-xl font-semibold text-sm inline-flex items-center gap-2 transition-opacity hover:opacity-90 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
                  style={{
                    backgroundColor: 'var(--primary)',
                    color: 'var(--primary-fg)',
                  }}
                >
                  <span>{copy.tabCreateAccount}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4 md:gap-6">
              {copy.securityRules.map((rule, idx) => {
                const Icon = SECURITY_ICONS[idx % SECURITY_ICONS.length];
                return (
                  <article
                    key={rule.title}
                    data-reveal=""
                    style={{ '--reveal-delay': `${idx * 60}ms` } as React.CSSProperties}
                    className="reveal-on-scroll rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-5 md:p-6 transition duration-150 hover:border-[var(--brand-primary)] hover:-translate-y-0.5 flex flex-col h-full space-y-3"
                  >
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: 'rgb(var(--primary-rgb) / 0.12)',
                        color: 'var(--brand-primary)',
                      }}
                    >
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <h3 className="text-lg font-semibold text-[var(--fg)]">
                      {rule.title}
                    </h3>
                    <p className="text-sm md:text-base text-[var(--fg-muted)] leading-relaxed">
                      {rule.detail}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 4.6 FINAL CTA BAND */}
      <section
        data-section-reveal=""
        aria-labelledby="heading-final-cta"
        className="section-reveal border-b border-[var(--border)] py-16 md:py-24"
        style={{
          backgroundColor: 'rgb(var(--primary-rgb) / 0.08)',
        }}
      >
        <div data-reveal="" className="reveal-on-scroll mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 text-center space-y-6">
          <h2
            id="heading-final-cta"
            className="text-2xl md:text-4xl font-semibold tracking-tight text-[var(--fg)]"
          >
            Ready to run your counter faster?
          </h2>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onFocusLogin}
              className="min-h-[44px] px-6 rounded-xl font-semibold text-sm inline-flex items-center gap-2 transition-opacity hover:opacity-90 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
              style={{
                backgroundColor: 'var(--primary)',
                color: 'var(--primary-fg)',
              }}
            >
              <span>{copy.tabSignIn}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleSignUpClick}
              className="min-h-[44px] px-6 rounded-xl border border-[var(--border)] bg-[var(--surface-1)] text-[var(--fg)] hover:border-[var(--brand-primary)] font-semibold text-sm inline-flex items-center gap-2 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
            >
              <span>{copy.tabCreateAccount}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4.6A PLANS & DEMO INR PRICING (₹0 Free instant login + Paid Demo Checkout) */}
      <PricingSection
        onSelectFreePlan={(planLabel) => {
          if (onSelectPlan) {
            onSelectPlan(planLabel, true);
          } else {
            onFocusLogin();
          }
        }}
        onCompleteDemoPayment={(planLabel) => {
          if (onSelectPlan) {
            onSelectPlan(planLabel, false);
          } else {
            onFocusLogin();
          }
        }}
      />

      {/* 4.6B EMBEDDED STORE HELPDESK & SUPPORT FORM */}
      <section
        id="landing-support-section"
        data-section-reveal=""
        aria-labelledby="heading-support"
        className="section-reveal scroll-mt-20 bg-[var(--surface-2)] border-b border-[var(--border)] py-16 md:py-24"
      >
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            <div data-reveal="" className="reveal-on-scroll lg:col-span-5 space-y-5">
              <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--brand-primary)]">
                Store Helpdesk &amp; Support
              </p>
              <h2
                id="heading-support"
                className="text-2xl md:text-4xl font-semibold tracking-tight text-[var(--fg)]"
              >
                Need help setting up your counter?
              </h2>
              <p className="text-base text-[var(--fg-muted)] leading-relaxed max-w-2xl">
                Questions about store registration, Worker IDs, thermal printers, or POS migration? Send us a message below and connect directly via WhatsApp or Email.
              </p>

              <div className="space-y-3 pt-1">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-4 flex items-start gap-3">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: 'rgb(var(--primary-rgb) / 0.12)',
                      color: 'var(--brand-primary)',
                    }}
                  >
                    <Clock className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[var(--fg)]">
                      Counter Support Hours
                    </div>
                    <div className="text-sm text-[var(--fg-muted)]">
                      Daily 8:00 AM – 10:00 PM IST for live billing &amp; onboarding issues
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-4 flex items-start gap-3">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: 'rgb(var(--primary-rgb) / 0.12)',
                      color: 'var(--brand-primary)',
                    }}
                  >
                    <Headset className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-sm font-semibold text-[var(--fg)]">
                      Direct Contact Channels
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-sm">
                      <a
                        href="https://wa.me/918856087984"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-semibold text-[var(--brand-primary)] hover:underline"
                      >
                        <Phone className="w-4 h-4" aria-hidden="true" />
                        <span>+91 88560 87984 (WhatsApp)</span>
                      </a>
                      <a
                        href="mailto:yogeshwaridairy9896@gmail.com"
                        className="inline-flex items-center gap-1.5 font-semibold text-[var(--fg)] hover:text-[var(--brand-primary)] hover:underline"
                      >
                        <Mail className="w-4 h-4" aria-hidden="true" />
                        <span>yogeshwaridairy9896@gmail.com</span>
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div
              data-reveal=""
              style={{ '--reveal-delay': '80ms' } as React.CSSProperties}
              className="reveal-on-scroll lg:col-span-7 rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 md:p-6"
            >
              <SupportFormPanel contextMode="pre-login" compact />
            </div>
          </div>
        </div>
      </section>

      {/* 4.7 FOOTER (3 Columns + Bottom Bar, extra bottom clearance for mobile Support FAB) */}
      <footer
        data-section-reveal=""
        className="section-reveal bg-[var(--surface-1)] pt-12 pb-24 sm:py-16"
      >
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-10 border-b border-[var(--border)]">
            <div className="md:col-span-6 space-y-3">
              <button
                type="button"
                onClick={handleTop}
                aria-label="Go to Quicker Home"
                className="inline-flex items-center rounded-lg py-0.5 hover:opacity-85 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
              >
                <Logo variant="full" app="store" size={26} mono={isMonoTheme} />
              </button>
              <p className="text-sm md:text-base text-[var(--fg-muted)] leading-relaxed max-w-md">
                Inventory ERP &amp; POS Billing for dairy, kirana, and quick-commerce stores.
              </p>
            </div>

            <div className="md:col-span-3 space-y-3">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--fg)]">
                Product
              </h3>
              <ul className="space-y-2 text-sm text-[var(--fg-muted)]">
                <li>
                  <button
                    type="button"
                    onClick={onFocusLogin}
                    className="min-h-[36px] hover:text-[var(--fg)] transition cursor-pointer"
                  >
                    {copy.tabSignIn}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={handleSignUpClick}
                    className="min-h-[36px] hover:text-[var(--fg)] transition cursor-pointer"
                  >
                    {copy.tabCreateAccount}
                  </button>
                </li>
                {onOpenAppDownload && (
                  <li>
                    <button
                      type="button"
                      onClick={onOpenAppDownload}
                      className="min-h-[36px] hover:text-[var(--fg)] transition cursor-pointer"
                    >
                      Download App
                    </button>
                  </li>
                )}
              </ul>
            </div>

            <div className="md:col-span-3 space-y-3">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--fg)]">
                Help &amp; Legal
              </h3>
              <ul className="space-y-1.5 text-sm text-[var(--fg-muted)]">
                {onOpenSupport && (
                  <li>
                    <button
                      type="button"
                      onClick={onOpenSupport}
                      className="min-h-[32px] hover:text-[var(--fg)] transition cursor-pointer"
                    >
                      Support
                    </button>
                  </li>
                )}
                <li>
                  <a
                    href="/privacy"
                    onClick={(e) => {
                      e.preventDefault();
                      triggerLegalDocModal('privacy');
                    }}
                    className="inline-flex items-center min-h-[32px] hover:text-[var(--fg)] transition cursor-pointer"
                  >
                    Privacy Policy
                  </a>
                </li>
                <li>
                  <a
                    href="/terms"
                    onClick={(e) => {
                      e.preventDefault();
                      triggerLegalDocModal('terms');
                    }}
                    className="inline-flex items-center min-h-[32px] hover:text-[var(--fg)] transition cursor-pointer"
                  >
                    Terms &amp; Conditions
                  </a>
                </li>
                <li>
                  <a
                    href="/data-deletion"
                    onClick={(e) => {
                      e.preventDefault();
                      triggerLegalDocModal('data-deletion');
                    }}
                    className="inline-flex items-center min-h-[32px] hover:text-[var(--fg)] transition cursor-pointer"
                  >
                    Data Deletion
                  </a>
                </li>
                <li>
                  <a
                    href="/about"
                    onClick={(e) => {
                      e.preventDefault();
                      triggerLegalDocModal('about');
                    }}
                    className="inline-flex items-center min-h-[32px] hover:text-[var(--fg)] transition cursor-pointer"
                  >
                    About &amp; Permissions
                  </a>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => triggerPermissionsManagerModal()}
                    className="min-h-[32px] hover:text-[var(--fg)] transition cursor-pointer text-left"
                  >
                    Manage Permissions
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-[var(--fg-muted)]">
            <span>
              &copy; {CURRENT_YEAR} Quiker. {copy.footerRights}
            </span>
            <button
              type="button"
              onClick={handleTop}
              className="min-h-[44px] px-2 font-semibold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>{copy.backToTop}</span>
              <ArrowUp className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
