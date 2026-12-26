import React, { useRef } from 'react';
import { ArrowLeft, ChevronRight, RefreshCw, ShieldCheck } from 'lucide-react';
import type {
  SettingsGroupDefinition,
  SettingsGroupId,
  SettingsSectionRef,
} from '../settingsRegistry';
import type { SettingsSearchResult } from '../hooks/useSettingsSearch';
import { SettingsSearchBar } from './SettingsSearchBar';

interface SettingsShellProps {
  groups: readonly SettingsGroupDefinition[];
  activeGroupId: SettingsGroupId;
  activeSectionId: string | null;
  highlightedAnchorId: string | null;
  mobileView: 'list' | 'detail';
  onSelectGroup: (groupId: SettingsGroupId, openMobileDetail?: boolean) => void;
  onSelectSection: (groupId: SettingsGroupId, section: SettingsSectionRef) => void;
  onMobileBack: () => void;
  searchQuery: string;
  onSearchQueryChange: (next: string) => void;
  searchResults: SettingsSearchResult[];
  onSelectSearchResult: (result: SettingsSearchResult) => void;
  totalSearchableCount: number;
  isSyncing: boolean;
  onSync: () => void;
  roleBadgeLabel: string;
  children: React.ReactNode;
}

export const SettingsShell: React.FC<SettingsShellProps> = ({
  groups,
  activeGroupId,
  activeSectionId,
  highlightedAnchorId,
  mobileView,
  onSelectGroup,
  onSelectSection,
  onMobileBack,
  searchQuery,
  onSearchQueryChange,
  searchResults,
  onSelectSearchResult,
  totalSearchableCount,
  isSyncing,
  onSync,
  roleBadgeLabel,
  children,
}) => {
  const navButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeGroup = groups.find((g) => g.id === activeGroupId) || groups[0];

  const handleRailKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowDown') nextIdx = (idx + 1) % groups.length;
    else if (e.key === 'ArrowUp') nextIdx = (idx - 1 + groups.length) % groups.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = groups.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      navButtonRefs.current[nextIdx]?.focus();
      onSelectGroup(groups[nextIdx].id, false);
    }
  };

  // Dynamic highlight pulse CSS using active theme primary variable
  const highlightCss = [
    highlightedAnchorId
      ? `#${highlightedAnchorId} {
          outline: 2px solid var(--brand-primary);
          outline-offset: 4px;
          border-radius: 1rem;
        }
        @media (prefers-reduced-motion: no-preference) {
          #${highlightedAnchorId} {
            transition: outline-color 250ms ease, box-shadow 250ms ease;
            box-shadow: 0 0 0 6px rgb(var(--primary-rgb) / 0.16);
          }
        }`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <div
      className="-mx-2.5 -mt-2.5 sm:-mx-6 sm:-mt-6 min-h-full"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--fg)' }}
    >
      {highlightCss && <style>{highlightCss}</style>}

      {/* Sticky Header Bar with Search & Sync */}
      <header
        className="sticky top-0 z-20 backdrop-blur-md border-b"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--surface-1) 94%, transparent)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="max-w-6xl mx-auto px-4 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {mobileView === 'detail' ? (
                <button
                  type="button"
                  onClick={onMobileBack}
                  aria-label="Back to all settings categories"
                  className="lg:hidden min-h-[40px] px-2.5 -ml-1 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold border transition cursor-pointer shrink-0"
                  style={{
                    borderColor: 'var(--border)',
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--fg)',
                  }}
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  <span>Back</span>
                </button>
              ) : (
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'rgb(var(--primary-rgb) / 0.12)',
                    color: 'var(--brand-primary)',
                  }}
                  aria-hidden="true"
                >
                  <ShieldCheck className="w-4 h-4" />
                </div>
              )}

              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h1 className="text-base sm:text-lg font-bold tracking-tight truncate">
                    <span className="hidden lg:inline">Settings &amp; Security</span>
                    <span className="lg:hidden">
                      {mobileView === 'detail' && activeGroup
                        ? activeGroup.title
                        : 'Settings & Security'}
                    </span>
                  </h1>
                  <span
                    className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide shrink-0"
                    style={{
                      backgroundColor: 'rgb(var(--primary-rgb) / 0.12)',
                      color: 'var(--brand-primary)',
                    }}
                  >
                    {roleBadgeLabel}
                  </span>
                </div>
                {mobileView === 'detail' && activeGroup && (
                  <p
                    className="lg:hidden text-xs truncate"
                    style={{ color: 'var(--fg-muted)' }}
                  >
                    {activeGroup.description}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={isSyncing}
              onClick={() => {
                if (!isSyncing) onSync();
              }}
              aria-label="Sync Database"
              className="min-h-[38px] px-3.5 rounded-full text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition active:scale-95 shrink-0 cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isSyncing ? 'Syncing...' : 'Sync'}</span>
            </button>
          </div>

          <SettingsSearchBar
            query={searchQuery}
            onQueryChange={onSearchQueryChange}
            results={searchResults}
            onSelectResult={onSelectSearchResult}
            totalSearchableCount={totalSearchableCount}
          />
        </div>
      </header>

      {/* Main Responsive Layout */}
      <div className="max-w-6xl mx-auto px-4 pt-4 pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-12 lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-6 lg:items-start">
        {/* Desktop Sidebar Navigation (7 Groups + active sub-sections) */}
        <aside className="hidden lg:block sticky top-[7.75rem] self-start">
          <nav
            aria-label="Settings categories"
            className="rounded-2xl border p-2 space-y-1 shadow-xs"
            style={{
              backgroundColor: 'var(--surface-1)',
              borderColor: 'var(--border)',
            }}
          >
            {groups.map((group, idx) => {
              const Icon = group.icon;
              const isActive = group.id === activeGroup?.id;
              return (
                <div key={group.id}>
                  <button
                    ref={(el) => {
                      navButtonRefs.current[idx] = el;
                    }}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => onSelectGroup(group.id, false)}
                    onKeyDown={(e) => handleRailKeyDown(e, idx)}
                    className="w-full min-h-[48px] px-3 py-2.5 rounded-xl flex items-start gap-3 text-left transition-colors cursor-pointer focus:outline-none focus:ring-2"
                    style={{
                      backgroundColor: isActive ? 'var(--nav-active-bg)' : 'transparent',
                      color: isActive ? 'var(--brand-primary)' : 'var(--fg)',
                      ['--tw-ring-color' as string]: 'rgb(var(--primary-rgb) / 0.4)',
                    }}
                  >
                    <Icon className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-bold leading-snug truncate">
                        {group.title}
                      </span>
                      <span
                        className="block text-[11px] leading-snug line-clamp-1 mt-0.5"
                        style={{ color: 'var(--fg-muted)' }}
                      >
                        {group.description}
                      </span>
                    </span>
                  </button>

                  {isActive && group.sections.length > 1 && (
                    <ul
                      aria-label={`${group.title} sections`}
                      className="ml-6 pl-3 mt-1 mb-1.5 border-l space-y-0.5"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      {group.sections.map((section) => {
                        const secActive = activeSectionId === section.sectionId;
                        return (
                          <li key={section.sectionId}>
                            <button
                              type="button"
                              aria-current={secActive ? 'location' : undefined}
                              onClick={() => onSelectSection(group.id, section)}
                              className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer focus:outline-none focus:ring-2"
                              style={{
                                color: secActive ? 'var(--brand-primary)' : 'var(--fg-muted)',
                                backgroundColor: secActive
                                  ? 'rgb(var(--primary-rgb) / 0.08)'
                                  : 'transparent',
                                ['--tw-ring-color' as string]: 'rgb(var(--primary-rgb) / 0.4)',
                              }}
                            >
                              {section.label}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </nav>
        </aside>

        {/* Mobile Group List View (< lg when mobileView === 'list') */}
        <section
          aria-label="Settings groups"
          className={`lg:hidden space-y-2.5 ${mobileView === 'detail' ? 'hidden' : 'block'}`}
        >
          {groups.map((group) => {
            const Icon = group.icon;
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => onSelectGroup(group.id, true)}
                className="w-full min-h-[68px] px-4 py-3.5 rounded-2xl border flex items-center gap-3.5 text-left shadow-xs active:scale-[0.99] transition cursor-pointer focus:outline-none focus:ring-2"
                style={{
                  backgroundColor: 'var(--surface-1)',
                  borderColor: 'var(--border)',
                  ['--tw-ring-color' as string]: 'rgb(var(--primary-rgb) / 0.4)',
                }}
              >
                <span
                  className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'rgb(var(--primary-rgb) / 0.12)',
                    color: 'var(--brand-primary)',
                  }}
                  aria-hidden="true"
                >
                  <Icon className="w-5 h-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span
                      className="text-[15px] font-bold truncate"
                      style={{ color: 'var(--fg)' }}
                    >
                      {group.title}
                    </span>
                    {group.sections.length > 1 && (
                      <span
                        className="px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0"
                        style={{
                          backgroundColor: 'var(--surface-2)',
                          color: 'var(--fg-muted)',
                        }}
                      >
                        {group.sections.length}
                      </span>
                    )}
                  </span>
                  <span
                    className="block text-xs mt-0.5 truncate"
                    style={{ color: 'var(--fg-muted)' }}
                  >
                    {group.description}
                  </span>
                </span>
                <ChevronRight
                  className="w-4 h-4 shrink-0"
                  style={{ color: 'var(--fg-muted)' }}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </section>

        {/* Active Group Content Panel (always shown on desktop; shown in detail view on mobile) */}
        <main
          className={`min-w-0 space-y-5 ${
            mobileView === 'list' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* Desktop Group Title Header */}
          {activeGroup && (
            <div className="hidden lg:flex items-center justify-between gap-4 pb-1">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'rgb(var(--primary-rgb) / 0.12)',
                    color: 'var(--brand-primary)',
                  }}
                  aria-hidden="true"
                >
                  <activeGroup.icon className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h2
                    className="text-lg font-bold tracking-tight truncate"
                    style={{ color: 'var(--fg)' }}
                  >
                    {activeGroup.title}
                  </h2>
                  <p className="text-xs truncate" style={{ color: 'var(--fg-muted)' }}>
                    {activeGroup.description}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Mobile Quick Jump Chips when active group has > 1 section */}
          {activeGroup && activeGroup.sections.length > 1 && (
            <div className="lg:hidden overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-4 px-4">
              <div className="flex w-max gap-2 pb-1">
                {activeGroup.sections.map((section) => {
                  const secActive = activeSectionId === section.sectionId;
                  return (
                    <button
                      key={section.sectionId}
                      type="button"
                      onClick={() => onSelectSection(activeGroup.id, section)}
                      aria-current={secActive ? 'location' : undefined}
                      className="min-h-[34px] px-3 rounded-full text-xs font-semibold whitespace-nowrap border transition cursor-pointer"
                      style={{
                        backgroundColor: secActive
                          ? 'var(--brand-primary)'
                          : 'var(--surface-1)',
                        borderColor: secActive ? 'var(--brand-primary)' : 'var(--border)',
                        color: secActive ? '#FFFFFF' : 'var(--fg-muted)',
                      }}
                    >
                      {section.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
};
