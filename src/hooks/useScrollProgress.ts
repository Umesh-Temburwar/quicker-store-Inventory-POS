import { useEffect, type RefObject } from 'react';

type ProgressMode = 'page' | 'element';

interface ProgressJob {
  el: HTMLElement;
  mode: ProgressMode;
}

/**
 * ONE passive, rAF-throttled scroll listener is shared by every consumer
 * (page progress bar + hero parallax) so no React state updates happen per
 * scroll event — the hook only writes a `--p` CSS variable on the DOM node.
 */
const jobs = new Set<ProgressJob>();
let rafId = 0;
let listening = false;

function compute(): void {
  const docEl = document.documentElement;
  const vh = window.innerHeight || docEl.clientHeight;
  const maxScroll = docEl.scrollHeight - vh;
  const pageP = maxScroll > 0 ? window.scrollY / maxScroll : 0;

  jobs.forEach((job) => {
    if (!job.el.isConnected) return;
    let p = pageP;
    if (job.mode === 'element') {
      const rect = job.el.getBoundingClientRect();
      const span = rect.height + vh;
      p = span > 0 ? (vh - rect.top) / span : 0;
    }
    job.el.style.setProperty('--p', Math.min(1, Math.max(0, p)).toFixed(4));
  });
}

function onScroll(): void {
  if (rafId) return;
  rafId = window.requestAnimationFrame(() => {
    rafId = 0;
    compute();
  });
}

function ensureListener(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
}

/**
 * Writes a `--p` custom property (0..1) on the element held by `ref`.
 *
 * - `mode: 'page'`    -> whole document scroll progress (top progress bar).
 * - `mode: 'element'` -> progress of that element travelling through the viewport
 *                        (used for the subtle hero parallax).
 */
export function useScrollProgress<T extends HTMLElement>(
  ref: RefObject<T | null>,
  mode: ProgressMode = 'page'
): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const job: ProgressJob = { el, mode };
    jobs.add(job);
    ensureListener();
    compute();
    return () => {
      jobs.delete(job);
    };
  }, [ref, mode]);
}
