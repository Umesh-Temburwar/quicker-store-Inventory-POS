import { useEffect, useRef, useState } from 'react';

interface UseDelayedLoadingOptions {
  /** Wait this many ms before showing the loader (avoids flashing on quick loads). */
  delay?: number;
  /** Once shown, keep visible at least this many ms before hiding. */
  minVisible?: number;
}

/**
 * Anti-flicker loading hook: suppresses loaders for quick operations (< delay ms)
 * and keeps shown loaders mounted for at least minVisible ms.
 */
export function useDelayedLoading(
  isLoading: boolean,
  options: UseDelayedLoadingOptions = {}
): boolean {
  const { delay = 150, minVisible = 400 } = options;
  const [visible, setVisible] = useState(false);
  const shownAtRef = useRef<number | null>(null);

  useEffect(() => {
    let timer: number | undefined;

    if (isLoading) {
      if (!visible) {
        timer = window.setTimeout(() => {
          shownAtRef.current = Date.now();
          setVisible(true);
        }, delay);
      }
    } else if (visible) {
      const elapsed = shownAtRef.current ? Date.now() - shownAtRef.current : minVisible;
      const remaining = Math.max(0, minVisible - elapsed);
      timer = window.setTimeout(() => {
        shownAtRef.current = null;
        setVisible(false);
      }, remaining);
    }

    return () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [isLoading, visible, delay, minVisible]);

  return visible;
}
