import React from 'react';
import {
  QUIKER_SYMBOL_RING,
  QUIKER_SYMBOL_TAIL,
  QUIKER_LOCKUP_VIEWBOX,
  QUIKER_LOCKUP_WIDTH,
  QUIKER_LOCKUP_HEIGHT,
  QUIKER_LOCKUP_FG_PATHS,
  QUIKER_LOCKUP_ACCENT_PATH,
  QUIKER_APP_META,
  type QuikerAppVariant,
} from '../../brand/quikerGeometry';

export interface LogoProps {
  /** 'full' = integrated Quiker lockup (Q IS the symbol). 'symbol' = Q only. */
  variant?: 'full' | 'symbol';
  /** Rendered height in pixels; width scales proportionally to viewBox. */
  size?: number;
  app?: QuikerAppVariant;
  mono?: boolean;
  /** Use on always-dark colored brand panels so light themes stay high contrast. */
  onBrandPanel?: boolean;
  /** Use inside the top Adaptive Notch so logo colors use --logo-on-notch-* tokens. */
  onNotch?: boolean;
  /** Alias for onBrandPanel (backwards compatibility). */
  inverted?: boolean;
  className?: string;
}

export const Logo: React.FC<LogoProps> = ({
  variant = 'full',
  size = 32,
  app = 'store',
  mono = false,
  onBrandPanel = false,
  onNotch = false,
  inverted = false,
  className = '',
}) => {
  const appMeta = QUIKER_APP_META[app];
  const useBrandPanelTokens = onBrandPanel || inverted;

  const fgFill = onNotch
    ? 'var(--logo-on-notch-fg, var(--notch-fg, currentColor))'
    : useBrandPanelTokens
    ? 'var(--logo-on-brand-fg, #FFFFFF)'
    : 'var(--logo-fg, currentColor)';

  const accentFill = mono
    ? fgFill
    : onNotch
    ? 'var(--logo-on-notch-accent, var(--brand-accent, currentColor))'
    : useBrandPanelTokens
    ? 'var(--logo-on-brand-accent, var(--brand-accent, #34D399))'
    : 'var(--logo-accent, var(--brand-primary, currentColor))';

  const titleText = appMeta ? `${appMeta.name} — Quiker` : 'Quiker';

  if (variant === 'symbol') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`shrink-0 ${className}`}
        role="img"
        aria-label={titleText}
      >
        <title>{titleText}</title>
        <path fill={fgFill} d={QUIKER_SYMBOL_RING} />
        <path fill={accentFill} d={QUIKER_SYMBOL_TAIL} />
      </svg>
    );
  }

  // Integrated Lockup: first Q IS the brand symbol, followed by outlined geometric sans "uiker"
  const width = Math.round((QUIKER_LOCKUP_WIDTH / QUIKER_LOCKUP_HEIGHT) * size);

  return (
    <svg
      width={width}
      height={size}
      viewBox={QUIKER_LOCKUP_VIEWBOX}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      role="img"
      aria-label={titleText}
    >
      <title>{titleText}</title>
      {QUIKER_LOCKUP_FG_PATHS.map((d, idx) => (
        <path key={idx} fill={fgFill} d={d} />
      ))}
      <path fill={accentFill} d={QUIKER_LOCKUP_ACCENT_PATH} />
    </svg>
  );
};
