import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from './ui';

export function VikariePassDialog({ onClose, children, confirmation, origin }: {
  origin?: DOMRect;
  onClose: () => void;
  children: ReactNode;
  confirmation?: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The app scrolls main, not body. Preserve its position while the dialog is open.
    const main = document.querySelector<HTMLElement>('main');
    const overflow = main?.style.overflow;
    if (main) main.style.overflow = 'hidden';
    const viewport = window.visualViewport;
    const resize = () => {
      root.current?.style.setProperty('--pass-dialog-height', `${viewport?.height ?? window.innerHeight}px`);
      root.current?.style.setProperty('--pass-dialog-top', `${viewport?.offsetTop ?? 0}px`);
    };
    resize();
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', resize);
    window.addEventListener('resize', resize);
    return () => {
      if (main) main.style.overflow = overflow ?? '';
      viewport?.removeEventListener('resize', resize);
      viewport?.removeEventListener('scroll', resize);
      window.removeEventListener('resize', resize);
    };
  }, []);
  return createPortal(<div ref={root} className="vikarie-pass-dialog">
    <Modal öppen origin={origin} onStäng={onClose} titel="Pass" bredd="lg">{children}</Modal>
    {confirmation}
  </div>, document.body);
}
