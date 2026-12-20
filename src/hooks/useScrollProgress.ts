import { useEffect, type RefObject } from 'react';

type ProgressMode = 'page' | 'element' | 'pinned';

interface ProgressJob {
  el: HTMLElement;
  mode: ProgressMode;
  onProgress?: (p: number) => void;
  /** Pinned mode only: the sticky stage whose sticky window drives the progress. */
  stage: HTMLElement | null;
  stickyTop: number;
}

/**
 * ONE passive, rAF-throttled scroll listener is shared by every consumer
 * (page progress bar + hero parallax + Daily Sequence pin track) so no React
 * state updates happen per scroll event — the hook only writes a `--p` CSS
 * variable on the DOM node.
 *
 * - `mode: 'page'`    -> whole document scroll progress (top progress bar).
 * - `mode: 'element'` -> progress of that element travelling through the viewport
 *                        (used for the subtle hero parallax + timeline draw-in).
 * - `mode: 'pinned'`  -> progress of a tall scroll track that PINS a sticky
 *                        stage inside it: 0 when the stage sticks, 1 when it
 *                        releases. Used to pick the active Daily Sequence step.
 */
const jobs = new Set<ProgressJob>();
let rafId = 0;
let listening = false;

function readNavHeight(): number {
  if (typeof window === 'undefined') return 64;
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--nav-h');
  const px = parseFloat(raw);
  return Number.isFinite(px) ? px : 64;
}

/** Re-read the sticky offset for padded jobs (on mount + on resize). */
function measure(job: ProgressJob): void {
  if (job.mode !== 'pinned') return;
  // The CSS keeps the stage at `top: calc(var(--nav-h) + 1rem)`.
  job.stickyTop = readNavHeight() + 16;
}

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
    } else if (job.mode === 'pinned') {
      const rect = job.el.getBoundingClientRect();
      const stageH =
        job.stage && job.stage.isConnected ? job.stage.getBoundingClientRect().height : 0;
      // Pinned travel = track height - stage height: the stage sticks once
      // `rect.top <= stickyTop` and releases when the track runs out.
      const span = rect.height - stageH;
      p = span > 0 ? (job.stickyTop - rect.top) / span : 0;
    }
    const clamped = Math.min(1, Math.max(0, p));
    job.el.style.setProperty('--p', clamped.toFixed(4));
    if (job.onProgress) job.onProgress(clamped);
  });
}

function onScroll(): void {
  if (rafId) return;
  rafId = window.requestAnimationFrame(() => {
    rafId = 0;
    compute();
  });
}

function onResize(): void {
  jobs.forEach(measure);
  onScroll();
}

function ensureListener(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
}

/**
 * Writes a `--p` custom property (0..1) on the element held by `ref` and, when
 * provided, forwards the same value to `onProgress` (called at most once per
 * animation frame — keep it cheap and only set React state on real changes).
 */
export function useScrollProgress<T extends HTMLElement>(
  ref: RefObject<T | null>,
  mode: ProgressMode = 'page',
  onProgress?: (p: number) => void
): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const job: ProgressJob = {
      el,
      mode,
      onProgress,
      stage: mode === 'pinned' ? el.querySelector<HTMLElement>('[data-pin-stage]') : null,
      stickyTop: 0,
    };
    measure(job);
    jobs.add(job);
    ensureListener();
    compute();
    return () => {
      jobs.delete(job);
    };
  }, [ref, mode, onProgress]);
}
