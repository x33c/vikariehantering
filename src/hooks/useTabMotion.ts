import { useLayoutEffect, useRef } from 'react';

// Keep the direction on the persistent container while the next tab loads.
export function useTabMotion(active: number) {
  const previous = useRef(active);
  const content = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const direction = active < 0 || previous.current < 0 ? 0 : Math.sign(active - previous.current);
    content.current?.style.setProperty('--tab-offset', `${direction * 12}px`);
    previous.current = active;
  }, [active]);

  return content;
}
