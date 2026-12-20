import { useEffect, type RefObject } from 'react';

/**
 * Shared scroll-reveal engine.
 *
 * A SINGLE IntersectionObserver pair drives every `[data-section-reveal]` and
 * `[data-reveal]` element inside `rootRef`, so the whole page only ever pays for
 * two observers regardless of how many sections/cards exist.
 *
 * - Each target reveals ONCE (it is unobserved as soon as it fires).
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

    const revealSectionWithChildren = (sectionEl: HTMLElement) => {
      sectionEl.classList.add('is-visible');
      sectionEl.querySelectorAll<HTMLElement>('[data-reveal]').forEach((child) => {
        child.classList.add('is-visible');
      });
    };

    const revealVisibleInViewport = () => {
      const vh = window.innerHeight || document.documentElement.clientHeight;
      sectionTargets.forEach((sec) => {
        if (sec.classList.contains('is-visible')) return;
        const rect = sec.getBoundingClientRect();
        if (rect.top <= vh - 24 && rect.bottom >= 0) {
          revealSectionWithChildren(sec);
        }
      });
      cardTargets.forEach((el) => {
        if (el.classList.contains('is-visible')) return;
        const rect = el.getBoundingClientRect();
        if (rect.top <= vh + 20 && rect.bottom >= 0) {
          el.classList.add('is-visible');
        }
      });
    };

    const sectionObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            revealSectionWithChildren(entry.target as HTMLElement);
            sectionObserver.unobserve(entry.target);
          }
        });
      },
      {
        root: scrollParent,
        rootMargin: '0px 0px -48px 0px',
        threshold: 0.04,
      }
    );

    const cardObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            cardObserver.unobserve(entry.target);
          }
        });
      },
      {
        root: scrollParent,
        rootMargin: '0px 0px -30px 0px',
        threshold: 0.04,
      }
    );

    sectionTargets.forEach((sec) => sectionObserver.observe(sec));
    cardTargets.forEach((el) => cardObserver.observe(el));
    revealVisibleInViewport();

    const onScroll = () => revealVisibleInViewport();
    const targetScroller: EventTarget = scrollParent || window;
    targetScroller.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      sectionObserver.disconnect();
      cardObserver.disconnect();
      targetScroller.removeEventListener('scroll', onScroll);
    };
  }, [rootRef]);
}
