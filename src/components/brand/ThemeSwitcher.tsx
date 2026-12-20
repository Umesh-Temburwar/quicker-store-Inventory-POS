import React from 'react';
import { Check } from 'lucide-react';
import { BRAND_THEMES, useTheme, type BrandThemeId } from '../../context/ThemeContext';

interface ThemeSwitcherProps {
  compact?: boolean;
  showLabels?: boolean;
  className?: string;
}

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  compact = false,
  showLabels = false,
  className = '',
}) => {
  const { brandTheme, setBrandTheme } = useTheme();

  const handleSelectTheme = (id: BrandThemeId) => {
    setBrandTheme(id);
  };

  return (
    <div
      className={`inline-flex items-center gap-1 rounded-xl border border-brand-border bg-brand-surface px-1.5 py-1 transition-colors flex-wrap ${className}`}
      role="radiogroup"
      aria-label="App themes"
    >
      {BRAND_THEMES.map((t) => {
        const isSelected = brandTheme === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            title={`Theme ${t.code}: ${t.label}${t.recommended ? ' (Default)' : ''}`}
            aria-label={`Select ${t.label} theme`}
            onClick={() => handleSelectTheme(t.id)}
            className={`relative flex items-center justify-center rounded-lg transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${
              showLabels ? 'gap-1.5 px-2.5 py-1' : compact ? 'w-6 h-6' : 'w-7 h-7'
            } ${
              isSelected
                ? 'ring-2 ring-brand-fg ring-offset-1 ring-offset-brand-surface bg-black/5 dark:bg-white/10'
                : 'hover:bg-black/5 dark:hover:bg-white/10 opacity-85 hover:opacity-100'
            }`}
          >
            <span
              className="w-3.5 h-3.5 rounded-full border border-black/15 dark:border-white/25 flex items-center justify-center shrink-0"
              style={{ backgroundColor: t.primary }}
            >
              {isSelected && !showLabels && (
                <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
              )}
            </span>
            {showLabels && (
              <span className="text-[11px] font-semibold text-brand-fg whitespace-nowrap">
                {t.shortLabel}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
