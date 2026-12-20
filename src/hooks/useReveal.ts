import { useEffect, type RefObject } from 'react';

/**
 * Shared scroll-reveal engine.
 *
 * A SINGLE IntersectionObserver pair drives every `[data-section-reveal]` and
 * `[data-reveal]` element inside `rootRef`, so the whole page only ever pays for
 * two observers regardless of how many sections/cards exist.
 *
 * - Reveal REPEATS: an element fades in when it enters the viewport and fades
 *   back out once it leaves, so scrolling down *and* up re-plays the animation
 *   (including the card image/icon settle) instead of firing only once.
 * - Elements already inside the viewport on mount — or reached through a hash jump
 *   such as `/#security` — are revealed immediately, so no section is ever blank.
 * - `prefers-reduced-motion: reduce` shows everything instantly (no movement).
 *
 * Elements must carry the `.reveal-on-scroll` / `.section-reveal` class; the hidden
 * initial state lives behind `html.js`, so without JavaScript the content is visible.
 */
export function useReveal<T extends HTMLElement>(rootRef: RefObject<T | null>): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const sectionTargets = Array.from(root.querySelectorAll<HTMLElement>('[data-section-reveal]'));
    const cardTargets = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'));
    const allTargets = [...sectionTargets, ...cardTargets];
    if (allTargets.length === 0) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      allTargets.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    const scrollParent = root.closest('[class*="overflow-y-auto"]') as HTMLElement | null;

    // Sections and their cards are observed independently. `threshold: 0` (any
    // overlap) keeps very tall sections working — a ratio-based threshold would
    // never be met by a section taller than the viewport, leaving it blank.
    const sectionObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          entry.target.classList.toggle('is-visible', entry.isIntersecting);
        });
      },
      {
        root: scrollParent,
        rootMargin: '0px 0px -48px 0px',
        threshold: 0,
      }
    );

    const cardObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          entry.target.classList.toggle('is-visible', entry.isIntersecting);
        });
      },
      {
        root: scrollParent,
        rootMargin: '0px 0px -30px 0px',
        threshold: 0,
      }
    );

    sectionTargets.forEach((sec) => sectionObserver.observe(sec));
    cardTargets.forEach((el) => cardObserver.observe(el));

    return () => {
      sectionObserver.disconnect();
      cardObserver.disconnect();
    };
  }, [rootRef]);
}
