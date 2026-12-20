import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';
export type BrandThemeId =
  | 'emerald-dark'
  | 'emerald-light'
  | 'sunset'
  | 'mono';

export interface BrandThemeOption {
  id: BrandThemeId;
  code: 'A' | 'B' | 'C' | 'D';
  label: string;
  shortLabel: string;
  mode: ResolvedTheme;
  primary: string;
  accent: string;
  dark: string;
  recommended?: boolean;
}

export const BRAND_THEMES: readonly BrandThemeOption[] = [
  {
    id: 'emerald-dark',
    code: 'A',
    label: 'Emerald Dark',
    shortLabel: 'Emerald Dark',
    mode: 'dark',
    primary: '#10B981',
    accent: '#34D399',
    dark: '#0B1210',
  },
  {
    id: 'emerald-light',
    code: 'B',
    label: 'Emerald Light',
    shortLabel: 'Emerald Light',
    mode: 'light',
    primary: '#059669',
    accent: '#10B981',
    dark: '#F8FAFC',
  },
  {
    id: 'sunset',
    code: 'C',
    label: 'Sunset Amber Light',
    shortLabel: 'Sunset Light',
    mode: 'light',
    primary: '#B45309',
    accent: '#D97706',
    dark: '#FFFDF9',
    recommended: true,
  },
  {
    id: 'mono',
    code: 'D',
    label: 'Classic Mono Light',
    shortLabel: 'Mono Light',
    mode: 'light',
    primary: '#171717',
    accent: '#404040',
    dark: '#FFFFFF',
  },
] as const;

interface ThemeContextType {
  theme: ThemeMode;
  resolvedTheme: ResolvedTheme;
  brandTheme: BrandThemeId;
  themeMeta: BrandThemeOption;
  setTheme: (theme: ThemeMode) => void;
  setBrandTheme: (brandTheme: BrandThemeId) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const BRAND_THEME_STORAGE_KEY = 'quiker_brand_theme';

const normalizeBrandThemeId = (raw: string | null): BrandThemeId => {
  if (raw === 'growth') return 'emerald-dark';
  if (
    raw === 'emerald-dark' ||
    raw === 'emerald-light' ||
    raw === 'sunset' ||
    raw === 'mono'
  ) {
    return raw;
  }
  return 'sunset';
};

export const ThemeProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [brandTheme, setBrandThemeState] = useState<BrandThemeId>(() => {
    try {
      return normalizeBrandThemeId(localStorage.getItem(BRAND_THEME_STORAGE_KEY));
    } catch {
      return 'sunset';
    }
  });

  const themeMeta = BRAND_THEMES.find((t) => t.id === brandTheme) || BRAND_THEMES[0];
  const resolvedTheme: ResolvedTheme = themeMeta.mode;

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', brandTheme);

    if (themeMeta.mode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    const notchStatusBarColors: Record<BrandThemeId, string> = {
      'emerald-dark': '#16241F',
      'emerald-light': '#052E16',
      sunset: '#1C1206',
      mono: '#111111',
    };

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', notchStatusBarColors[brandTheme] || themeMeta.dark);
    }
  }, [brandTheme, themeMeta]);

  const setBrandTheme = (nextBrand: BrandThemeId) => {
    setBrandThemeState(nextBrand);
    try {
      localStorage.setItem(BRAND_THEME_STORAGE_KEY, nextBrand);
    } catch {}
  };

  // Backwards-compatible helper if any component triggers toggleTheme
  const setTheme = (newTheme: ThemeMode) => {
    if (newTheme === 'light') {
      setBrandTheme('emerald-light');
    } else {
      setBrandTheme('emerald-dark');
    }
  };

  const toggleTheme = () => {
    setBrandTheme(resolvedTheme === 'dark' ? 'emerald-light' : 'emerald-dark');
  };

  return (
    <ThemeContext.Provider
      value={{
        theme: resolvedTheme,
        resolvedTheme,
        brandTheme,
        themeMeta,
        setTheme,
        setBrandTheme,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
