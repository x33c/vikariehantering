import { useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';

export function useDarkMode() {
  const [mörkt, setMörkt] = useState(() => document.documentElement.classList.contains('dark'));
  function toggla(event: MouseEvent<HTMLButtonElement>) {
    const root = document.documentElement;
    function applyTheme() {
      const next = root.classList.toggle('dark');
      setMörkt(next);
      try { localStorage.setItem('tema', next ? 'dark' : 'light'); } catch { /* Storage may be blocked. */ }
    }

    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      applyTheme();
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.style.setProperty('--theme-origin', `${x}px ${y}px`);
    root.style.setProperty('--theme-radius', `${Math.ceil(radius)}px`);
    root.classList.add('theme-changing');
    // Include the updated React icon in the new snapshot, not just the CSS colors.
    const transition = document.startViewTransition(() => flushSync(applyTheme));
    transition.finished.finally(() => {
      root.classList.remove('theme-changing');
      root.style.removeProperty('--theme-origin');
      root.style.removeProperty('--theme-radius');
    });
  }

  return { mörkt, toggla };
}
