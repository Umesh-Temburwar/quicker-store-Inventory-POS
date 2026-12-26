import React, { useEffect, useRef, useState } from 'react';
import { QLoader } from '../brand/QLoader';
import { useTheme } from '../../context/ThemeContext';

const WARM_START_KEY = 'quiker_warm_start_ts';
const WARM_START_WINDOW_MS = 30 * 60 * 1000;

const isWarmSessionStart = (): boolean => {
  try {
    const raw = sessionStorage.getItem(WARM_START_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < WARM_START_WINDOW_MS;
  } catch {
    return false;
  }
};

const markSessionLoaded = (): void => {
  try {
    sessionStorage.setItem(WARM_START_KEY, String(Date.now()));
  } catch {
    // Ignore storage errors
  }
};

interface SplashScreenProps {
  isAppReady: boolean;
  onFinished?: () => void;
  minDurationMs?: number;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  isAppReady,
  onFinished,
  minDurationMs = 220,
}) => {
  const { brandTheme } = useTheme();
  const [warmStart] = useState<boolean>(() => isWarmSessionStart());
  // On warm reload within the same session, skip artificial intro wait entirely.
  const [minIntroElapsed, setMinIntroElapsed] = useState<boolean>(() => warmStart || minDurationMs <= 0);
  const [forceReady, setForceReady] = useState<boolean>(false);
  const [isExiting, setIsExiting] = useState(false);
  const [isUnmounted, setIsUnmounted] = useState<boolean>(false);
  const finishedRef = useRef(false);

  useEffect(() => {
    if (minIntroElapsed) return;
    const introDelay = Math.max(0, Math.min(minDurationMs, 350));
    const timer = window.setTimeout(() => {
      setMinIntroElapsed(true);
    }, introDelay);
    return () => window.clearTimeout(timer);
  }, [minIntroElapsed, minDurationMs]);

  // Hard ceiling so splash can never lock the screen indefinitely if auth stalls
  useEffect(() => {
    const safetyTimer = window.setTimeout(() => {
      setMinIntroElapsed(true);
      setForceReady(true);
    }, 4500);
    return () => window.clearTimeout(safetyTimer);
  }, []);

  useEffect(() => {
    if ((!isAppReady && !forceReady) || !minIntroElapsed || finishedRef.current) return;
    finishedRef.current = true;
    markSessionLoaded();

    setIsExiting(true);
    const exitDelay = warmStart ? 80 : 120;
    const exitTimer = window.setTimeout(() => {
      setIsUnmounted(true);
      onFinished?.();
    }, exitDelay);

    return () => window.clearTimeout(exitTimer);
  }, [isAppReady, forceReady, minIntroElapsed, warmStart, onFinished]);

  if (isUnmounted) return null;

  return (
    <div
      aria-label="Loading Application"
      role="status"
      aria-live="polite"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 select-none overflow-hidden bg-[var(--bg)] text-[var(--fg)] transition-opacity duration-150 ${
        isExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <QLoader
        variant="splash"
        size="lg"
        showWordmark
        mono={brandTheme === 'mono'}
        label="Starting Quiker ERP"
      />
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--fg-muted)]">
        QUIKER ERP
      </p>
    </div>
  );
};
