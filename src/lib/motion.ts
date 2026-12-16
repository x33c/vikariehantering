// Mobile admin keeps its transitions even when the device requests reduced motion.
export function isMobileAdmin(element: Element) {
  return !!element.closest('.admin-shell') && window.matchMedia('(max-width: 1023px)').matches;
}

export function reduceMotion(element: Element) {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches && !isMobileAdmin(element);
}
