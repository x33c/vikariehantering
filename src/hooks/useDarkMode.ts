import { useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';

// A rapid second toggle can start before the previous transition finishes.
let activeTransition: Pick<ViewTransition, 'skipTransition'> | undefined;

export function useDarkMode() {
  const [mörkt, setMörkt] = useState(() => document.documentElement.classList.contains('dark'));
  function toggla(event: MouseEvent<HTMLButtonElement>) {
    const root = document.documentElement;
    function applyTheme() {
      const next = root.classList.toggle('dark');
      setMörkt(next);
      try { localStorage.setItem('tema', next ? 'dark' : 'light'); } catch { /* Storage may be blocked. */ }
    }

    activeTransition?.skipTransition();
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      applyTheme();
      return;
    }

    // Avoid capturing a half-faded admin page when toggling right after navigation.
    const page = event.currentTarget.closest('.admin-shell')?.querySelector('.admin-content > div');
    page?.getAnimations().forEach(animation => {
      if (animation instanceof CSSAnimation && animation.animationName === 'admin-fade') animation.finish();
    });
    const rect = event.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.style.setProperty('--theme-origin', `${x}px ${y}px`);
    root.style.setProperty('--theme-radius', `${Math.ceil(radius)}px`);
    root.classList.add('theme-changing');
    // Include the updated React icon in the new snapshot, not just the CSS colors.
    const transition = document.startViewTransition(() => flushSync(applyTheme));
    activeTransition = transition;
    transition.finished.finally(() => {
      if (activeTransition !== transition) return;
      activeTransition = undefined;
      root.classList.remove('theme-changing');
      root.style.removeProperty('--theme-origin');
      root.style.removeProperty('--theme-radius');
    });
  }

  return { mörkt, toggla };
}
