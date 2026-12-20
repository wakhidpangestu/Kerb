// Scroll-driven motion without a library. Everything is skipped under prefers-reduced-motion.
import { useEffect, useRef, useState, type RefObject } from 'react';

const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * How far an element has travelled through the viewport: 0 when its top meets the bottom edge,
 * 1 when its bottom meets the top edge. Updates once per frame while scrolling.
 */
export function useScrollProgress<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [p, setP] = useState(0);
  useEffect(() => {
    if (reduce()) {
      setP(0.5);
      return;
    }
    let raf = 0;
    const measure = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      setP(Math.min(1, Math.max(0, (vh - r.top) / (vh + r.height))));
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
    };
  }, []);
  return [ref, p];
}

/** Same measure as useScrollProgress, but written into a ref so a canvas loop can read it without re-rendering. */
export function useScrollRef<T extends HTMLElement>(): [RefObject<T | null>, RefObject<number>] {
  const ref = useRef<T>(null);
  const value = useRef(0);
  useEffect(() => {
    if (reduce()) return;
    const on = () => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      value.current = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height)));
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return [ref, value];
}

/**
 * Reveals every [data-reveal] element inside the root as it scrolls into view.
 * The hidden state is a small offset only (no opacity, no blur; see index.css), so content is always fully legible,
 * also in full-page captures and on fast scroll. It applies only under .motion-on, i.e. never without JavaScript
 * or under prefers-reduced-motion.
 */
export function useReveal<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || reduce() || !('IntersectionObserver' in window)) return;
    root.classList.add('motion-on');
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          // reveal on entry, and also anything already scrolled past (fast scroll, jump links)
          if (e.isIntersecting || e.boundingClientRect.top < 0) {
            e.target.classList.add('is-in');
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: '0px 0px -5% 0px', threshold: 0 },
    );
    const all = root.querySelectorAll('[data-reveal], [data-words]');
    all.forEach((el) => io.observe(el));
    // printing settles everything at rest
    const settle = () => all.forEach((el) => el.classList.add('is-in'));
    window.addEventListener('beforeprint', settle);
    return () => {
      io.disconnect();
      window.removeEventListener('beforeprint', settle);
      root.classList.remove('motion-on');
    };
  }, []);
  return ref;
}

/**
 * Starts once, when "some" of the element is on screen (or already scrolled past). Under reduced motion,
 * or without IntersectionObserver, it reports started right away so the final state shows.
 */
export function useStartOnView<T extends HTMLElement>(amount = 0.2): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [started, setStarted] = useState(
    () => typeof window !== 'undefined' && (reduce() || !('IntersectionObserver' in window)),
  );
  useEffect(() => {
    const el = ref.current;
    if (!el || started) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e && (e.isIntersecting || e.boundingClientRect.top < 0)) {
          setStarted(true);
          io.disconnect();
        }
      },
      { threshold: amount },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [amount, started]);
  return [ref, started];
}

/**
 * 0 → 1 while a tall wrapper scrolls past its sticky content (CSS position: sticky, top at
 * max(5.5rem, 50vh − 22rem), the same offset the sections use). The content stays pinned meanwhile.
 */
export function pinProgress(outer: HTMLElement, inner: HTMLElement): number {
  const stickyTop = Math.max(88, window.innerHeight / 2 - 352);
  const r = outer.getBoundingClientRect();
  const range = r.height - inner.offsetHeight;
  if (range <= 0) return 1;
  return Math.min(1, Math.max(0, (stickyTop - r.top) / range));
}
