import { useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { isMobileAdmin, reduceMotion } from '../lib/motion';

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
    if (reduceMotion(event.currentTarget)) {
      applyTheme();
      return;
    }

    const shell = event.currentTarget.closest<HTMLElement>('.admin-shell');
    if (!document.startViewTransition) {
      if (!shell?.animate || !isMobileAdmin(shell)) {
        applyTheme();
        return;
      }

      // Older WebKit: fade the new page over the previous background, without a DOM copy.
      const backgroundColor = getComputedStyle(shell).backgroundColor;
      flushSync(applyTheme);
      const timing = { duration: 230, easing: 'ease-out' };
      document.body.animate([{ backgroundColor }, { backgroundColor: getComputedStyle(shell).backgroundColor }], timing);
      shell.animate([{ opacity: 0.35 }, { opacity: 1 }], timing);
      return;
    }

    // Avoid capturing a half-faded admin page when toggling right after navigation.
    const page = shell?.querySelector('.admin-content > div');
    page?.getAnimations().forEach(animation => {
      if (animation instanceof CSSAnimation && animation.animationName === 'register-enter') animation.finish();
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
