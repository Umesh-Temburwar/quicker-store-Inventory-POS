import React, { useState } from 'react';
import { Logo } from './Logo';
import { ThemeSwitcher } from './ThemeSwitcher';
import {
  QUIKER_FIVE_CONCEPTS,
  QUIKER_APP_META,
  type QuikerAppVariant,
} from '../../brand/quikerGeometry';
import { BRAND_THEMES, useTheme } from '../../context/ThemeContext';
import { LoginPage } from '../Auth/LoginPage';
import { ArrowLeft } from 'lucide-react';

const APP_VARIANTS: QuikerAppVariant[] = ['store', 'customer', 'rider', 'control'];

export const BrandPreviewPage: React.FC = () => {
  const { brandTheme, setBrandTheme, themeMeta } = useTheme();
  const [loginApp, setLoginApp] = useState<QuikerAppVariant>('store');

  return (
    <div className="min-h-screen h-dvh overflow-y-auto bg-brand-bg text-brand-fg font-sans">
      {/* Top Preview Bar */}
      <header className="sticky top-0 z-40 border-b border-brand-border bg-brand-surface/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <a
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-muted hover:text-brand-fg"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>App</span>
            </a>
            <span className="h-4 w-px bg-brand-border" />
            <Logo variant="full" size={24} mono={brandTheme === 'mono'} />
            <span className="h-4 w-px bg-brand-border hidden sm:inline-block" />
            <span className="hidden sm:inline text-xs font-bold text-brand-fg">
              Inventory ERP &amp; POS Billing
            </span>
          </div>

          <ThemeSwitcher showLabels />
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-14">
        {/* 1. INTEGRATED LOCKUP VS SYMBOL RULE + 4 THEMES REAL SURFACES */}
        <section className="space-y-5">
          <div>
            <p className="text-xs font-mono uppercase tracking-wider text-brand-primary font-bold">
              Integrated Wordmark Rule &amp; Theme-Aware Surfaces
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Single Q Geometry Across All 4 Unified Themes
            </h1>
            <p className="text-sm text-brand-muted mt-1">
              Active Theme: <strong>{themeMeta.label}</strong> ({themeMeta.mode}). Q ring &amp; letters use{' '}
              <code>--logo-fg</code>, forward tail uses <code>--logo-accent</code>; dark brand panels use{' '}
              <code>--logo-on-brand-*</code>.
            </p>
          </div>

          {/* Real Surface Matrix for ALL 4 Themes */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {BRAND_THEMES.map((t) => {
              const isMono = t.id === 'mono';
              const isActive = brandTheme === t.id;
              return (
                <div
                  key={t.id}
                  data-theme={t.id}
                  className={`${
                    t.mode === 'dark' ? 'dark' : ''
                  } rounded-2xl overflow-hidden border transition cursor-pointer ${
                    isActive
                      ? 'border-brand-primary ring-2 ring-brand-primary/40'
                      : 'border-brand-border hover:border-brand-primary/60'
                  } bg-brand-bg text-brand-fg`}
                  onClick={() => setBrandTheme(t.id)}
                >
                  {/* Simulated Navbar Surface */}
                  <div className="px-4 h-12 bg-brand-surface border-b border-brand-border flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Logo variant="full" size={20} mono={isMono} />
                      <span className="h-3.5 w-px bg-brand-border shrink-0" />
                      <span className="text-[11px] font-bold truncate">Inventory ERP &amp; POS Billing</span>
                    </div>
                    <span className="text-[10px] font-mono text-brand-muted shrink-0">Navbar</span>
                  </div>

                  {/* Simulated Login Card + Symbol Tile */}
                  <div className="p-4 space-y-3">
                    <div className="p-3.5 rounded-xl bg-brand-surface border border-brand-border flex items-center justify-between gap-3">
                      <div className="space-y-1">
                        <span className="text-[10px] font-mono uppercase text-brand-muted block">
                          Login Card ({t.mode})
                        </span>
                        <Logo variant="full" size={24} mono={isMono} />
                      </div>
                      <div className="text-right space-y-1">
                        <span className="text-[10px] font-mono text-brand-muted block">Symbol</span>
                        <Logo variant="symbol" size={28} mono={isMono} />
                      </div>
                    </div>

                    {/* Simulated Brand Panel (always dark gradient) */}
                    <div
                      className="p-3.5 rounded-xl flex items-center justify-between gap-3 text-white"
                      style={{
                        background:
                          'linear-gradient(145deg, var(--brand-panel-from) 0%, var(--brand-panel-to) 100%)',
                      }}
                    >
                      <div className="space-y-1">
                        <span className="text-[10px] font-mono uppercase text-white/75 block">
                          Brand Panel
                        </span>
                        <Logo variant="full" size={24} mono={isMono} onBrandPanel />
                      </div>
                      <Logo variant="symbol" size={28} mono={isMono} onBrandPanel />
                    </div>

                    <div className="flex items-center justify-between text-xs pt-0.5">
                      <span className="font-bold">
                        {t.code}. {t.label}
                      </span>
                      <span className="text-[11px] font-mono text-brand-muted">
                        {isActive ? 'Active' : 'Click to apply'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 2. FAVICON SCALES & ASSET VARIANTS */}
        <section className="space-y-5">
          <h2 className="text-xl font-extrabold tracking-tight">
            Symbol-Only Icons: Favicon (16/24/32/48px), App Icon &amp; OAuth
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 p-6 rounded-2xl bg-brand-surface border border-brand-border space-y-5">
              <div className="text-xs font-mono uppercase text-brand-muted">Favicon Sizes (Light &amp; Dark Tab)</div>
              <div className="flex items-end gap-6 flex-wrap">
                {[16, 24, 32, 48].map((sz) => (
                  <div key={sz} className="flex flex-col items-center gap-1.5">
                    <img src="/brand/favicon.svg" width={sz} height={sz} alt={`${sz}px favicon`} />
                    <span className="text-[11px] font-mono text-brand-muted">{sz}px</span>
                  </div>
                ))}
                <div className="flex flex-col items-center gap-1.5">
                  <img src="/brand/favicon-32x32.png" width={32} height={32} alt="32px PNG" />
                  <span className="text-[11px] font-mono text-brand-muted">32px PNG</span>
                </div>
              </div>
              <div className="pt-3 border-t border-brand-border flex items-center gap-5 flex-wrap">
                <div className="flex items-center gap-3">
                  <img
                    src="/brand/icon-192x192.png"
                    width={64}
                    height={64}
                    alt="App Icon 192px"
                    className="rounded-2xl border border-brand-border"
                  />
                  <div className="text-xs space-y-0.5">
                    <div className="font-bold">192px / 512px PWA</div>
                    <div className="text-brand-muted">Maskable safe padding</div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <img
                    src="/brand/google-oauth-logo.png"
                    width={48}
                    height={48}
                    alt="OAuth 120px"
                    className="rounded-xl border border-brand-border"
                  />
                  <div className="text-xs space-y-0.5">
                    <div className="font-bold">120px OAuth</div>
                    <div className="text-brand-muted">Symbol-only Emerald</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 p-6 rounded-2xl bg-brand-surface border border-brand-border space-y-4">
              <div className="text-xs font-mono uppercase text-brand-muted">4 Ecosystem Apps (Single Integrated Q)</div>
              <div className="grid grid-cols-2 gap-3">
                {APP_VARIANTS.map((variant) => (
                  <div
                    key={variant}
                    className="p-4 rounded-xl bg-brand-bg border border-brand-border space-y-1.5"
                  >
                    <span className="text-[10px] font-mono uppercase text-brand-muted block">
                      {QUIKER_APP_META[variant].name}
                    </span>
                    <Logo variant="full" app={variant} size={24} mono={brandTheme === 'mono'} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 3. MATHEMATICAL CONCEPTS & GRID REFERENCE */}
        <section className="space-y-5">
          <div>
            <p className="text-xs font-mono uppercase tracking-wider text-brand-primary font-bold">
              Geometric Construction Grid (64&times;64)
            </p>
            <h2 className="text-xl font-extrabold tracking-tight">
              Five Evaluated Q Concepts
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {QUIKER_FIVE_CONCEPTS.map((c) => (
              <div
                key={c.id}
                className={`rounded-2xl p-5 bg-brand-surface border space-y-3 ${
                  c.isWinner ? 'border-brand-primary ring-2 ring-brand-primary/20' : 'border-brand-border'
                }`}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold">{c.name}</h3>
                  <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-full bg-brand-primary/15 text-brand-fg border border-brand-border">
                    {c.total}/60
                  </span>
                </div>
                <p className="text-xs text-brand-muted">{c.description}</p>
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-brand-border bg-white p-3 flex flex-col items-center justify-center gap-1.5">
                    <svg viewBox="0 0 64 64" width="52" height="52">
                      {[1, 2, 3, 4, 5, 6, 7].map((k) => (
                        <React.Fragment key={k}>
                          <line x1={k * 8} y1="0" x2={k * 8} y2="64" stroke="#CBD5E1" strokeWidth="0.35" />
                          <line x1="0" y1={k * 8} x2="64" y2={k * 8} stroke="#CBD5E1" strokeWidth="0.35" />
                        </React.Fragment>
                      ))}
                      <path fill="#0F172A" d={c.primaryPath} />
                      <path fill="#10B981" d={c.accentPath} />
                    </svg>
                    <span className="text-[10px] font-mono text-slate-500">64px Grid</span>
                  </div>
                  <div className="rounded-xl bg-[#052E16] p-3 flex flex-col items-center justify-center gap-1.5">
                    <svg viewBox="0 0 64 64" width="42" height="42">
                      <path fill="#FFFFFF" d={c.primaryPath} />
                      <path fill="#34D399" d={c.accentPath} />
                    </svg>
                    <span className="text-[10px] font-mono text-emerald-200">Dark</span>
                  </div>
                  <div className="rounded-xl border border-brand-border bg-white p-3 flex flex-col items-center justify-center gap-2">
                    <svg viewBox="0 0 64 64" width="16" height="16">
                      <path fill="#0F172A" d={c.primaryPath} />
                      <path fill="#10B981" d={c.accentPath} />
                    </svg>
                    <span className="text-[10px] font-mono text-slate-500">16px</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 4. FULL INTERACTIVE LOGIN PAGE PREVIEW */}
        <section className="space-y-4 pb-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-extrabold tracking-tight">
              Interactive Login Page Preview (All 6 Themes)
            </h2>
            <div className="flex items-center gap-1.5">
              {APP_VARIANTS.map((variant) => (
                <button
                  key={variant}
                  type="button"
                  onClick={() => setLoginApp(variant)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize border cursor-pointer ${
                    loginApp === variant
                      ? 'border-brand-primary bg-brand-surface text-brand-fg'
                      : 'border-brand-border text-brand-muted'
                  }`}
                >
                  {variant}
                </button>
              ))}
            </div>
          </div>

          <LoginPage app={loginApp} embeddedPreview />
        </section>
      </main>
    </div>
  );
};
