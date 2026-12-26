import React, { useEffect, useId, useRef, useState } from 'react';
import { Search, X, ArrowRight } from 'lucide-react';
import type { SettingsSearchResult } from '../hooks/useSettingsSearch';

interface SettingsSearchBarProps {
  query: string;
  onQueryChange: (next: string) => void;
  results: SettingsSearchResult[];
  onSelectResult: (result: SettingsSearchResult) => void;
  totalSearchableCount: number;
}

export const SettingsSearchBar: React.FC<SettingsSearchBarProps> = ({
  query,
  onQueryChange,
  results,
  onSelectResult,
  totalSearchableCount,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const hasQuery = query.trim().length > 0;
  const showDropdown = isOpen && hasQuery;

  useEffect(() => {
    setActiveIndex(0);
  }, [query, results.length]);

  // Global keyboard shortcut: Ctrl/Cmd+K or "/" focuses Settings search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTypingTarget =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      } else if (e.key === '/' && !isTypingTarget) {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const commitSelection = (result: SettingsSearchResult) => {
    onSelectResult(result);
    setIsOpen(false);
  };

  const handleKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (e) => {
    if (e.key === 'Escape') {
      if (hasQuery) {
        onQueryChange('');
      }
      setIsOpen(false);
      inputRef.current?.blur();
      return;
    }

    if (!showDropdown || results.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = results[activeIndex] ?? results[0];
      if (chosen) commitSelection(chosen);
    }
  };

  const activeOptionId =
    showDropdown && results[activeIndex]
      ? `${listboxId}-opt-${results[activeIndex].item.id}`
      : undefined;

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search
          className="w-4 h-4 absolute left-3.5 pointer-events-none"
          style={{ color: 'var(--fg-muted)' }}
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-label="Search settings"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            onQueryChange(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={`Search ${totalSearchableCount} settings (e.g. lock, GST, theme, sync)...`}
          className="w-full h-10 pl-10 pr-20 rounded-xl border text-sm transition-colors focus:outline-none focus:ring-2"
          style={{
            backgroundColor: 'var(--surface-2)',
            borderColor: 'var(--border)',
            color: 'var(--fg)',
            ['--tw-ring-color' as string]: 'rgb(var(--primary-rgb) / 0.35)',
          }}
        />
        <div className="absolute right-2.5 flex items-center gap-1.5">
          {!hasQuery && (
            <kbd
              className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md border text-[10px] font-mono font-semibold"
              style={{
                borderColor: 'var(--border)',
                color: 'var(--fg-muted)',
                backgroundColor: 'var(--surface-1)',
              }}
            >
              Ctrl+K
            </kbd>
          )}
          {hasQuery && (
            <button
              type="button"
              onClick={() => {
                onQueryChange('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="p-1 rounded-lg hover:opacity-80 cursor-pointer"
              style={{ color: 'var(--fg-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Screen-reader live result announcement */}
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {hasQuery
          ? results.length === 0
            ? 'No matching settings found.'
            : `${results.length} matching setting${results.length === 1 ? '' : 's'} found.`
          : ''}
      </span>

      {showDropdown && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Settings search results"
          className="absolute left-0 right-0 mt-2 z-40 rounded-2xl border shadow-xl max-h-80 overflow-y-auto overscroll-contain"
          style={{
            backgroundColor: 'var(--surface-1)',
            borderColor: 'var(--border)',
          }}
        >
          {results.length === 0 ? (
            <div className="px-4 py-6 text-center space-y-1">
              <p className="text-sm font-semibold" style={{ color: 'var(--fg)' }}>
                No matching settings found
              </p>
              <p className="text-xs" style={{ color: 'var(--fg-muted)' }}>
                Try searching for theme, password, sync, permissions, or privacy.
              </p>
            </div>
          ) : (
            <ul className="py-1.5 divide-y" style={{ borderColor: 'var(--border)' }}>
              {results.map((result, idx) => {
                const isActive = idx === activeIndex;
                const GroupIcon = result.group.icon;
                return (
                  <li
                    key={result.item.id}
                    id={`${listboxId}-opt-${result.item.id}`}
                    role="option"
                    aria-selected={isActive}
                  >
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => commitSelection(result)}
                      className="w-full px-3.5 py-2.5 flex items-start gap-3 text-left transition-colors cursor-pointer"
                      style={{
                        backgroundColor: isActive ? 'var(--nav-hover)' : 'transparent',
                      }}
                    >
                      <span
                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                        style={{
                          backgroundColor: 'rgb(var(--primary-rgb) / 0.12)',
                          color: 'var(--brand-primary)',
                        }}
                        aria-hidden="true"
                      >
                        <GroupIcon className="w-4 h-4" />
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="flex items-center gap-2 flex-wrap">
                          <span
                            className="text-sm font-semibold truncate"
                            style={{ color: 'var(--fg)' }}
                          >
                            {result.item.title}
                          </span>
                          <span
                            className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0"
                            style={{
                              backgroundColor: 'var(--surface-2)',
                              color: 'var(--fg-muted)',
                            }}
                          >
                            {result.group.shortTitle}
                          </span>
                        </span>
                        <span
                          className="block text-xs line-clamp-1 mt-0.5"
                          style={{ color: 'var(--fg-muted)' }}
                        >
                          {result.item.description}
                        </span>
                      </span>
                      <ArrowRight
                        className="w-4 h-4 shrink-0 mt-2 opacity-60"
                        style={{ color: 'var(--fg-muted)' }}
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
