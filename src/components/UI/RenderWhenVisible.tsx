import { useEffect, useRef, useState, type ReactNode } from 'react';

// Distance below the visible area at which a section starts rendering, so it
// is usually ready by the time it scrolls into view.
const PRELOAD_PX = 400;

/**
 * Renders its children only once their place in the page comes near the
 * visible area, or has been scrolled past, then keeps them rendered.
 *
 * Used for the sidebar sections below the fold (the SWR chart, polar plots and
 * propagation panel). Drawing the charts and tracing the propagation rays on
 * load blocked the main thread for about 0.9 s on a mid-range phone, before
 * anything on screen needed them.
 *
 * This checks the position on scroll and resize rather than using an
 * IntersectionObserver: an observer only reports changes in intersection, so a
 * section jumped past in one go (a fling, the End key) would never render.
 *
 * `placeholderHeight` reserves roughly the section's height until then, so
 * the footer and the sections after it don't jump when it appears.
 */
export function RenderWhenVisible({ children, placeholderHeight }: { children: ReactNode; placeholderHeight: number }) {
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (visible || !el) return;
    // The sidebar scrolls itself, not the page, so listen to that container.
    const container = scrollParent(el);
    const target: HTMLElement | Window = container ?? window;
    let frame = 0;
    const check = () => {
      frame = 0;
      const bottom = container ? container.getBoundingClientRect().bottom : window.innerHeight;
      if (el.getBoundingClientRect().top < bottom + PRELOAD_PX) setVisible(true);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    target.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      target.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [visible]);

  if (visible) return <>{children}</>;
  return <div ref={ref} aria-hidden="true" style={{ minHeight: placeholderHeight }} />;
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null; // the page itself scrolls
}
