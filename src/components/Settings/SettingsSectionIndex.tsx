import React, { useCallback, useEffect, useState } from 'react';

export interface SettingsSectionMeta {
  id: string;
  label: string;
}

/**
 * Collects every `[data-settings-section]` node inside `containerRef` and keeps
 * track of the selected one. The Settings page then shows ONLY the selected
 * section (rail navigator on desktop, chip strip on mobile/tablet).
 */
export const useSettingsSectionNav = (
  containerRef: React.RefObject<HTMLElement | null>,
  deps: React.DependencyList = []
) => {
  const [sections, setSections] = useState<SettingsSectionMeta[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  // (Re)collect sections whenever the rendered set of sections can change.
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const nodes = Array.from(root.querySelectorAll<HTMLElement>('[data-settings-section]'));
    const next: SettingsSectionMeta[] = nodes
      .map((node) => ({
        id: node.dataset.settingsSection ?? '',
        label: node.dataset.settingsLabel ?? node.dataset.settingsSection ?? '',
      }))
      .filter((section) => section.id);

    setSections(next);
    setActiveId((prev) => (prev && next.some((s) => s.id === prev) ? prev : next[0]?.id ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const selectSection = useCallback((id: string) => setActiveId(id), []);

  return { sections, activeId, selectSection };
};

/**
 * Builds the CSS that hides every section except the active one and slides the
 * active section in from the side. The animation restarts automatically because
 * the section goes from `display: none` to `display: block`.
 */
export const buildSettingsPanelStyles = (sections: SettingsSectionMeta[]): string => {
  const showRules = sections
    .map((s) => `[data-settings-viewport][data-active="${s.id}"] [data-settings-section="${s.id}"]`)
    .join(',\n');

  return [
    '[data-settings-viewport] [data-settings-section] { display: none; }',
    // First paint (before the section list is collected) keeps Profile visible.
    '[data-settings-viewport][data-active=""] [data-settings-section="profile"] { display: block; }',
    showRules ? `${showRules} { display: block; }` : '',
    '@keyframes settings-panel-in { from { opacity: 0; transform: translateX(20px); } to { opacity: 1; transform: translateX(0); } }',
    showRules
      ? `@media (prefers-reduced-motion: no-preference) {
  ${showRules} { animation: settings-panel-in 240ms cubic-bezier(0.22, 1, 0.36, 1); }
}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
};

interface SettingsSectionIndexProps {
  sections: SettingsSectionMeta[];
  activeId: string | null;
  onSelect: (id: string) => void;
  /** 'strip' = horizontal chips (mobile/tablet), 'rail' = vertical list (desktop). */
  variant: 'strip' | 'rail';
}

export const SettingsSectionIndex: React.FC<SettingsSectionIndexProps> = ({
  sections,
  activeId,
  onSelect,
  variant,
}) => {
  if (sections.length === 0) return null;

  if (variant === 'strip') {
    return (
      <div className="lg:hidden -mx-4 px-4 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex w-max gap-2 py-2">
          {sections.map((section) => {
            const active = section.id === activeId;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => onSelect(section.id)}
                aria-current={active ? 'page' : undefined}
                className={`h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white dark:bg-[#131F1B] border-slate-200 dark:border-[#24352F] text-slate-600 dark:text-[#8FA69C] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {section.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <nav aria-label="Settings sections" className="w-full">
      <ul className="space-y-0.5">
        {sections.map((section) => {
          const active = section.id === activeId;
          return (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => onSelect(section.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full text-left px-3 py-2 rounded-lg border-l-2 text-[13px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                    : 'border-transparent text-slate-600 dark:text-[#8FA69C] hover:bg-slate-100/70 dark:hover:bg-[#1A2A25] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {section.label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};

export default SettingsSectionIndex;
