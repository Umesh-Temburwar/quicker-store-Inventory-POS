import React, { useEffect, useRef, useState } from 'react';
import { QLoader } from '../brand/QLoader';
import { useTheme } from '../../context/ThemeContext';
import { useActiveStoreProfile } from '../../services/storeProfileService';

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
  minDurationMs = 800,
}) => {
  const { brandTheme } = useTheme();
  const activeStore = useActiveStoreProfile();
  const [warmStart] = useState<boolean>(() => isWarmSessionStart());
  const [minIntroElapsed, setMinIntroElapsed] = useState<boolean>(false);
  const [isExiting, setIsExiting] = useState(false);
  const [isUnmounted, setIsUnmounted] = useState<boolean>(false);
  const finishedRef = useRef(false);

  useEffect(() => {
    // Always display full Q logo + "uiker" wordmark intro briefly even on reload
    const introDelay = warmStart ? Math.max(700, minDurationMs - 100) : Math.max(900, minDurationMs);
    const timer = window.setTimeout(() => {
      setMinIntroElapsed(true);
    }, introDelay);
    return () => window.clearTimeout(timer);
  }, [warmStart, minDurationMs]);

  useEffect(() => {
    if (!isAppReady || !minIntroElapsed || finishedRef.current) return;
    finishedRef.current = true;
    markSessionLoaded();

    setIsExiting(true);
    const exitTimer = window.setTimeout(() => {
      setIsUnmounted(true);
      onFinished?.();
    }, 180);

    return () => window.clearTimeout(exitTimer);
  }, [isAppReady, minIntroElapsed, onFinished]);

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
        label="Starting Quiker"
      />
      <p className="text-xs font-medium text-[var(--fg-muted)] tracking-tight">
        {activeStore.name || 'Inventory ERP & POS Billing'}
      </p>
    </div>
  );
};
