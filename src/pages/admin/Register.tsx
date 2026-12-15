import { Suspense, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { NavLink, Outlet, matchPath, useLocation } from 'react-router-dom';

const tabs = [
  { to: '/admin/register/vikarier', label: 'Vikarier', beskrivning: 'Inloggning och kontakt' },
  { to: '/admin/register/personal', label: 'Personal', beskrivning: 'Ordinarie medarbetare' },
  { to: '/admin/register/konton', label: 'Admin', beskrivning: 'Administratörer' },
];

export function RegisterLoading() {
  return <div className="register-loading" role="status"><span className="sr-only">Laddar personer</span></div>;
}

export default function Register() {
  const { pathname } = useLocation();
  const active = Math.max(0, tabs.findIndex(tab => matchPath(tab.to, pathname)));
  const previous = useRef(active);
  const content = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const direction = Math.sign(active - previous.current);
    content.current?.style.setProperty('--register-offset', `${direction * 12}px`);
    previous.current = active;
  }, [active]);

  return (
    <div className="pb-6 pt-2">
      <div className="space-y-4 px-2 sm:px-4 lg:px-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-subtle)' }}>Register</p>
          <h1 className="text-xl font-semibold leading-tight" style={{ color: 'var(--text)' }}>Personer</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            Samlad hantering av vikarier, personal och admin-konton.
          </p>
        </div>

        <div className="rounded-2xl border p-1.5" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
          <nav aria-label="Personregister" className="register-tabs grid grid-cols-3"
            style={{ '--register-index': active } as CSSProperties}>
            {tabs.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                className="relative min-w-0 rounded-xl px-2 py-2.5 text-center text-sm font-semibold sm:px-3 sm:text-left"
              >
                <span className="block">{tab.label}</span>
                <span className="mt-0.5 hidden text-xs font-medium opacity-70 sm:block">{tab.beskrivning}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      </div>

      <div ref={content} className="register-content">
        <Suspense fallback={<RegisterLoading />}><Outlet /></Suspense>
      </div>
    </div>
  );
}
