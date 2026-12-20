import React, { useState } from 'react';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { Logo } from './Logo';
import { QLoader, type QLoaderSizeToken } from './QLoader';
import { ThemeSwitcher } from './ThemeSwitcher';
import { BRAND_THEMES, useTheme } from '../../context/ThemeContext';

const ALL_SIZES: readonly QLoaderSizeToken[] = ['xs', 'sm', 'md', 'lg'];

export const LoaderPreviewPage: React.FC = () => {
  const { brandTheme, setBrandTheme, themeMeta } = useTheme();
  const [replayNonce, setReplayNonce] = useState(0);
  const [isButtonBusy, setIsButtonBusy] = useState(true);

  const isMono = brandTheme === 'mono';

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[var(--bg)] text-[var(--fg)] font-sans transition-colors">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface-1)]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-16 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <a
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)] transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>App</span>
            </a>
            <span className="h-4 w-px bg-[var(--border)]" aria-hidden="true" />
            <Logo variant="full" size={24} mono={isMono} />
            <span className="hidden sm:inline font-mono text-xs uppercase tracking-widest text-[var(--fg-muted)]">
              /brand/loader
            </span>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => setReplayNonce((n) => n + 1)}
              className="min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition hover:opacity-90"
              style={{
                backgroundColor: 'var(--primary)',
                color: 'var(--primary-fg)',
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Replay Intro</span>
            </button>
            <ThemeSwitcher showLabels />
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 md:py-12 space-y-12">
        {/* Intro & Geometry Parity Header */}
        <section className="space-y-2">
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--brand-primary)]">
            Pure CSS / Inline SVG Loader System
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            Quiker Q-Logo Loader Matrix
          </h1>
          <p className="text-sm sm:text-base text-[var(--fg-muted)] max-w-2xl">
            Active Theme: <strong>{themeMeta.label}</strong> ({themeMeta.mode}). Uses shared paths from{' '}
            <code>qGeometry.ts</code>, GPU-only keyframes, tab visibility pause, and{' '}
            <code>prefers-reduced-motion</code> fallback.
          </p>
        </section>

        {/* 1. Geometry Parity: Static Logo Symbol vs QLoader */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 md:p-6 space-y-4">
          <h2 className="text-lg font-semibold">1. Exact Geometry Parity (Logo vs QLoader)</h2>
          <div className="flex flex-wrap items-center gap-8">
            <div className="flex items-center gap-3">
              <Logo variant="symbol" size={48} mono={isMono} />
              <span className="text-xs font-mono text-[var(--fg-muted)]">Static Logo (48px)</span>
            </div>
            <div className="flex items-center gap-3">
              <QLoader key={`parity-inline-${replayNonce}`} variant="inline" size={48} mono={isMono} />
              <span className="text-xs font-mono text-[var(--fg-muted)]">Inline Loader (48px)</span>
            </div>
            <div className="flex items-center gap-3">
              <Logo variant="full" size={32} mono={isMono} />
              <span className="text-xs font-mono text-[var(--fg-muted)]">Integrated Wordmark</span>
            </div>
            <div className="flex items-center gap-3">
              <QLoader
                key={`parity-splash-${replayNonce}`}
                variant="splash"
                size={32}
                showWordmark
                mono={isMono}
              />
              <span className="text-xs font-mono text-[var(--fg-muted)]">Splash Lockup Intro</span>
            </div>
          </div>
        </section>

        {/* 2. Variants x Sizes Matrix */}
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">2. Variants &times; Sizes</h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Inline Sizes */}
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 space-y-4">
              <div className="font-mono text-xs uppercase tracking-widest text-[var(--fg-muted)]">
                variant=&quot;inline&quot; (xs=16, sm=24, md=40, lg=64)
              </div>
              <div className="grid grid-cols-4 gap-4 items-end">
                {ALL_SIZES.map((sz) => (
                  <div
                    key={sz}
                    className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex flex-col items-center gap-2"
                  >
                    <QLoader variant="inline" size={sz} mono={isMono} label={`Loading ${sz}`} />
                    <span className="font-mono text-xs text-[var(--fg-muted)]">{sz}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Button Variant */}
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs uppercase tracking-widest text-[var(--fg-muted)]">
                  variant=&quot;button&quot; (16px, currentColor, aria-busy)
                </span>
                <button
                  type="button"
                  onClick={() => setIsButtonBusy((b) => !b)}
                  className="text-xs font-semibold text-[var(--brand-primary)] underline cursor-pointer"
                >
                  Toggle Busy ({isButtonBusy ? 'ON' : 'OFF'})
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={isButtonBusy}
                  aria-busy={isButtonBusy}
                  className="min-h-[44px] px-5 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2"
                  style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
                >
                  {isButtonBusy && <QLoader variant="button" label="Signing in" mono={isMono} />}
                  <span>{isButtonBusy ? 'Signing in...' : 'Sign In'}</span>
                </button>

                <button
                  type="button"
                  disabled={isButtonBusy}
                  aria-busy={isButtonBusy}
                  className="min-h-[44px] px-5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg)] font-semibold text-sm inline-flex items-center justify-center gap-2"
                >
                  {isButtonBusy && <QLoader variant="button" label="Exporting PDF" mono={isMono} />}
                  <span>{isButtonBusy ? 'Exporting PDF...' : 'Export PDF'}</span>
                </button>
              </div>
            </div>

            {/* Page Variant */}
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 space-y-3">
              <div className="font-mono text-xs uppercase tracking-widest text-[var(--fg-muted)]">
                variant=&quot;page&quot; (lg=64 + muted label)
              </div>
              <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] overflow-hidden">
                <QLoader
                  variant="page"
                  size="lg"
                  mono={isMono}
                  label="Loading workspace"
                  className="!min-h-[200px]"
                />
              </div>
            </div>

            {/* Splash Variant (Light/Dark + Brand Panel) */}
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-1)] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs uppercase tracking-widest text-[var(--fg-muted)]">
                  variant=&quot;splash&quot; (showWordmark &amp; onBrand)
                </span>
                <button
                  type="button"
                  onClick={() => setReplayNonce((n) => n + 1)}
                  className="text-xs font-semibold text-[var(--brand-primary)] underline cursor-pointer"
                >
                  Replay Intro
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="min-h-[200px] rounded-xl bg-[var(--bg)] border border-[var(--border)] flex flex-col items-center justify-center gap-2 p-4">
                  <QLoader
                    key={`splash-surface-${replayNonce}`}
                    variant="splash"
                    size="md"
                    showWordmark
                    mono={isMono}
                    label="Starting Quiker"
                  />
                  <span className="text-xs text-[var(--fg-muted)]">Page Surface</span>
                </div>

                <div
                  className="min-h-[200px] rounded-xl flex flex-col items-center justify-center gap-2 p-4 text-white"
                  style={{
                    background:
                      'linear-gradient(145deg, var(--brand-panel-from) 0%, var(--brand-panel-to) 100%)',
                  }}
                >
                  <QLoader
                    key={`splash-brand-${replayNonce}`}
                    variant="splash"
                    size="md"
                    showWordmark
                    onBrand
                    mono={isMono}
                    label="Starting Quiker"
                  />
                  <span className="text-xs text-white/75">Brand Panel (onBrand)</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. All Themes Contrast Matrix */}
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">3. Theme Surface Verification (All Active Themes)</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {BRAND_THEMES.map((t) => {
              const tMono = t.id === 'mono';
              return (
                <div
                  key={t.id}
                  data-theme={t.id}
                  onClick={() => setBrandTheme(t.id)}
                  className={`${
                    t.mode === 'dark' ? 'dark' : ''
                  } rounded-2xl border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] p-4 space-y-4 cursor-pointer hover:border-[var(--brand-primary)] transition`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">{t.label}</span>
                    <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded bg-[var(--surface-2)] text-[var(--fg-muted)]">
                      {t.mode}
                    </span>
                  </div>

                  <div className="p-4 rounded-xl bg-[var(--surface-1)] border border-[var(--border)] flex items-center justify-around">
                    <QLoader
                      key={`theme-${t.id}-inline-${replayNonce}`}
                      variant="inline"
                      size="md"
                      mono={tMono}
                    />
                    <QLoader
                      key={`theme-${t.id}-splash-${replayNonce}`}
                      variant="splash"
                      size="sm"
                      showWordmark
                      mono={tMono}
                    />
                  </div>

                  <div
                    className="p-4 rounded-xl flex items-center justify-around text-white"
                    style={{
                      background:
                        'linear-gradient(145deg, var(--brand-panel-from) 0%, var(--brand-panel-to) 100%)',
                    }}
                  >
                    <QLoader
                      key={`theme-${t.id}-brand-${replayNonce}`}
                      variant="inline"
                      size="sm"
                      onBrand
                      mono={tMono}
                    />
                    <button
                      type="button"
                      aria-busy="true"
                      className="h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                      style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
                    >
                      <QLoader variant="button" mono={tMono} />
                      <span>Saving</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
};
