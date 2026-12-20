import React, { useEffect, useId, useState } from 'react';
import {
  Q_SYMBOL_VIEWBOX,
  Q_SYMBOL_CENTER,
  Q_RING_PATH,
  Q_TAIL_PATH,
  Q_SYMBOL_TAIL_REVEAL_CLIP,
  Q_LOCKUP_VIEWBOX,
  Q_LOCKUP_WIDTH,
  Q_LOCKUP_HEIGHT,
  Q_LOCKUP_CENTER,
  Q_LOCKUP_RING_PATH,
  Q_LOCKUP_TAIL_PATH,
  Q_LOCKUP_TAIL_REVEAL_CLIP,
  Q_WORDMARK_REST_PATHS,
} from './qGeometry';

export type QLoaderVariant = 'inline' | 'page' | 'splash' | 'button';
export type QLoaderSizeToken = 'xs' | 'sm' | 'md' | 'lg';

const SIZE_MAP: Record<QLoaderSizeToken, number> = {
  xs: 16,
  sm: 24,
  md: 40,
  lg: 64,
};

export interface QLoaderProps {
  variant?: QLoaderVariant;
  size?: QLoaderSizeToken | number;
  label?: string;
  /** Splash only: reveals "uiker" after the Q ring draws as an integrated lockup. */
  showWordmark?: boolean;
  /** Use on dark/colored brand surfaces (`--logo-on-brand-fg` / `--logo-on-brand-accent`). */
  onBrand?: boolean;
  /** Set true on splash replay demo to run the intro-only settle once without loop. */
  introOnly?: boolean;
  /** Set true to render monochrome white/black fallback cleanly. */
  mono?: boolean;
  className?: string;
}

export const QLoader: React.FC<QLoaderProps> = ({
  variant = 'inline',
  size,
  label = 'Loading',
  showWordmark = false,
  onBrand = false,
  introOnly = false,
  mono = false,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const ringClipId = `q-ring-clip-${uid}`;
  const tailClipId = `q-tail-clip-${uid}`;

  const [isTabHidden, setIsTabHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      setIsTabHidden(document.visibilityState === 'hidden');
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  const defaultPx =
    variant === 'button'
      ? 16
      : variant === 'page' || variant === 'splash'
        ? SIZE_MAP.lg
        : SIZE_MAP.md;

  const pxSize =
    typeof size === 'number'
      ? size
      : size
        ? SIZE_MAP[size]
        : defaultPx;

  const isButton = variant === 'button';
  const isSplash = variant === 'splash';
  const useLockup = isSplash && showWordmark;

  const fgColor = isButton
    ? 'currentColor'
    : onBrand
      ? 'var(--logo-on-brand-fg, #FFFFFF)'
      : 'var(--logo-fg, currentColor)';

  const accentColor = mono
    ? fgColor
    : onBrand
      ? 'var(--logo-on-brand-accent, var(--brand-accent, #34D399))'
      : 'var(--logo-accent, var(--brand-primary, currentColor))';

  const center = useLockup ? Q_LOCKUP_CENTER : Q_SYMBOL_CENTER;
  const ringPath = useLockup ? Q_LOCKUP_RING_PATH : Q_RING_PATH;
  const tailPath = useLockup ? Q_LOCKUP_TAIL_PATH : Q_TAIL_PATH;
  const tailRevealClipPath = useLockup ? Q_LOCKUP_TAIL_REVEAL_CLIP : Q_SYMBOL_TAIL_REVEAL_CLIP;

  // Starts at 12 o'clock (top) and rotates clockwise
  const twelveOClockTransform = `rotate(-90 ${center.cx} ${center.cy})`;

  const svgWidth = useLockup
    ? Math.round((Q_LOCKUP_WIDTH / Q_LOCKUP_HEIGHT) * pxSize)
    : pxSize;
  const svgHeight = pxSize;
  const viewBox = useLockup ? Q_LOCKUP_VIEWBOX : Q_SYMBOL_VIEWBOX;

  const isIntroMode = isSplash;

  const svgMark = (
    <svg
      width={svgWidth}
      height={svgHeight}
      viewBox={viewBox}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
      className="shrink-0 overflow-visible"
    >
      <defs>
        <clipPath id={ringClipId}>
          <path d={ringPath} />
        </clipPath>
        <clipPath id={tailClipId}>
          <path d={tailRevealClipPath} clipRule="evenodd" />
        </clipPath>
      </defs>

      {/* Clipped to EXACT brand Q ring geometry */}
      <g clipPath={`url(#${ringClipId})`}>
        {isIntroMode ? (
          <>
            {/* Intro draws full ring clockwise from 12 o'clock, then settles to 25% track opacity */}
            <circle
              cx={center.cx}
              cy={center.cy}
              r={center.midR}
              fill="none"
              stroke={fgColor}
              strokeWidth={center.strokeWidth + 1.2}
              strokeLinecap="round"
              pathLength={100}
              transform={twelveOClockTransform}
              className={introOnly ? 'q-loader-ring-intro' : 'q-loader-track-intro'}
            />
            {/* Seamless 25% clockwise accent arc loop after intro settles (GPU transform rotation) */}
            {!introOnly && (
              <g
                style={{ transformOrigin: `${center.cx}px ${center.cy}px` }}
                className="q-loader-arc-spin-after-intro"
              >
                <circle
                  cx={center.cx}
                  cy={center.cy}
                  r={center.midR}
                  fill="none"
                  stroke={isButton ? 'currentColor' : accentColor}
                  strokeWidth={center.strokeWidth + 1.2}
                  strokeLinecap="round"
                  pathLength={100}
                  className="q-loader-arc-after-intro"
                />
              </g>
            )}
          </>
        ) : (
          <>
            {/* Base ring track (~25% opacity) */}
            <circle
              cx={center.cx}
              cy={center.cy}
              r={center.midR}
              fill="none"
              stroke={fgColor}
              strokeOpacity={0.25}
              strokeWidth={center.strokeWidth + 1.2}
            />
            {/* Bright clockwise arc (~25% circumference, GPU transform rotation) */}
            <g
              style={{ transformOrigin: `${center.cx}px ${center.cy}px` }}
              className="q-loader-arc-spin"
            >
              <circle
                cx={center.cx}
                cy={center.cy}
                r={center.midR}
                fill="none"
                stroke={isButton ? 'currentColor' : accentColor}
                strokeWidth={center.strokeWidth + 1.2}
                strokeLinecap="round"
                pathLength={100}
                className="q-loader-arc-loop"
              />
            </g>
          </>
        )}
      </g>

      {/* Clipped behind ring gate during intro so the tail never bleeds inside the Q */}
      <g clipPath={`url(#${tailClipId})`}>
        <path
          d={tailPath}
          fill={accentColor}
          className={
            isIntroMode
              ? introOnly
                ? 'q-loader-tail-intro'
                : 'q-loader-tail-intro-then-loop'
              : 'q-loader-tail-loop'
          }
        />
      </g>

      {/* Integrated Wordmark: Q IS the first symbol, "uiker" slides in after the ring draws */}
      {useLockup && (
        <g className="q-loader-wordmark-reveal">
          {Q_WORDMARK_REST_PATHS.map((d, idx) => (
            <path key={idx} d={d} fill={fgColor} />
          ))}
        </g>
      )}
    </svg>
  );

  if (variant === 'page') {
    return (
      <div
        role="status"
        aria-live="polite"
        data-paused={isTabHidden ? 'true' : 'false'}
        className={`q-loader min-h-[65vh] w-full flex flex-col items-center justify-center gap-3 px-4 py-10 select-none ${className}`}
      >
        {svgMark}
        <p className="text-sm font-medium text-[var(--fg-muted)] tracking-tight">
          {label.endsWith('...') ? label : `${label}...`}
        </p>
      </div>
    );
  }

  if (variant === 'button') {
    return (
      <span
        role="status"
        aria-live="polite"
        aria-busy="true"
        data-paused={isTabHidden ? 'true' : 'false'}
        className={`q-loader inline-flex items-center justify-center shrink-0 select-none ${className}`}
      >
        {svgMark}
        <span className="sr-only">{label}</span>
      </span>
    );
  }

  return (
    <span
      role="status"
      aria-live="polite"
      data-paused={isTabHidden ? 'true' : 'false'}
      className={`q-loader inline-flex items-center justify-center select-none ${className}`}
    >
      {svgMark}
      <span className="sr-only">{label}</span>
    </span>
  );
};
