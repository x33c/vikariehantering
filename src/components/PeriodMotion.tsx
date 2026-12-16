import { useLayoutEffect, useRef } from 'react';
import { reduceMotion } from '../lib/motion';

// Compare the ISO dates actually displayed, not intermediate clicks during a fetch.
export function usePeriodMotion(date: string, ready = true) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(date);
  useLayoutEffect(() => {
    if (!ready || previous.current === date) return;
    const offset = date > previous.current ? 12 : -12;
    previous.current = date;
    const el = ref.current;
    if (!el?.getClientRects().length || reduceMotion(el)) return;
    const animation = el.animate([
      { opacity: 0, transform: `translateX(${offset}px)` },
      { opacity: 1, transform: 'translateX(0)' },
    ], { duration: 240, easing: 'cubic-bezier(.22,.75,.3,1)' });
    return () => animation.cancel();
  }, [date, ready]);
  return ref;
}

export function PeriodLoading() {
  return <div role="status" className="period-loading"><span className="sr-only">Hämtar vecka</span></div>;
}
