import { Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import PushButton from '../PushButton';
import AdminNotiser from '../AdminNotiser';
import { LaddaSida, Modal } from '../ui';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useDarkMode } from '../../hooks/useDarkMode';
import { useTabMotion } from '../../hooks/useTabMotion';

import {
  CalendarDays, CalendarOff, UsersRound, Send, FileSpreadsheet, History, Download,
  Brush, MessageSquareText, Moon, Sun, Menu, X, LogOut, PanelLeftClose, PanelLeftOpen,
} from 'lucide-react';
import './admin.css';

const huvudNavItems = [
  { to: '/admin/vikariepass', label: 'Bemanning', icon: CalendarDays },
  { to: '/admin/franvaro', label: 'Frånvaro', icon: CalendarOff },
  { to: '/admin/utskick', label: 'Utskick', icon: Send },
  { to: '/admin/register', label: 'Personer', icon: UsersRound },
];

const merNavItems = [
  { to: '/admin/import', label: 'Schema', icon: FileSpreadsheet },
  { to: '/admin/historik', label: 'Historik', icon: History },
  { to: '/admin/export', label: 'Export', icon: Download },
  { to: '/admin/feedback', label: 'Feedback', icon: MessageSquareText },
  { to: '/admin/datastadning', label: 'Datastädning', icon: Brush },
];

export default function AdminLayout() {
  const { profil, loggaUt } = useAuth();
  const location = useLocation();
  const [menyÖppen, setMenyÖppen] = useState(false);
  const [sidopanelKollapsad, setSidopanelKollapsad] = useState(false);
  const [bekraftaLoggaUt, setBekraftaLoggaUt] = useState(false);
  const { mörkt, toggla } = useDarkMode();
  const desktop = useMediaQuery('(min-width: 1024px)');
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () => {
      root.style.setProperty('--admin-viewport-height', `${viewport.height}px`);
      root.style.setProperty('--admin-viewport-top', `${viewport.offsetTop}px`);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      root.style.removeProperty('--admin-viewport-height');
      root.style.removeProperty('--admin-viewport-top');
    };
  }, []);
  useEffect(() => {
    setMenyÖppen(false);
    if (!desktop) setSidopanelKollapsad(false);
  }, [desktop, location.pathname]);

  useEffect(() => {
    if (!menyÖppen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenyÖppen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menyÖppen]);
  const page = location.pathname.split('/')[2];
  const activeTab = huvudNavItems.findIndex(item => item.to === `/admin/${page}`);
  const content = useTabMotion(activeTab);
  const namn = profil?.namn || profil?.epost || 'Admin';
  const compact = desktop && sidopanelKollapsad;
  const sidebarNav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = sidebarNav.current;
    if (!desktop || !nav) return;
    const active = nav.querySelector<HTMLElement>('a[aria-current]');
    if (active) nav.style.setProperty('--active-y', active.offsetTop + active.offsetHeight / 2 + 'px');
  }, [desktop, compact, location.pathname]);
  const themeLabel = mörkt ? 'Byt till ljust läge' : 'Byt till mörkt läge';
  const links = (items: typeof huvudNavItems, mobile = false) => items.map(({to,label,icon:Icon}) => (
    <NavLink key={to} to={to} title={label} onClick={() => setMenyÖppen(false)}>
      <Icon size={20} aria-hidden />
      <span className={compact && !mobile ? 'sr-only' : undefined}>{label}</span>
    </NavLink>
  ));

  return (
    <div className="admin-shell flex h-[100dvh] w-full overflow-hidden" data-page={page}>
      {!desktop && <div aria-hidden="true" className="ad-menu-backdrop fixed inset-0 z-30 bg-black/40" data-open={menyÖppen} onClick={() => setMenyÖppen(false)}/>}
      <aside id="admin-navigation" aria-label="Adminmeny" data-small={compact}
        aria-hidden={!desktop && !menyÖppen}
        className={`admin-sidebar fixed inset-y-0 left-0 z-40 flex flex-col lg:static lg:translate-x-0 lg:visible ${menyÖppen ? 'visible translate-x-0' : 'invisible -translate-x-full'}`}>
        <div className="ad-brand">
          <img src={mörkt ? '/sundbyberg-silver.png' : '/sundbyberg-halm.png'} alt=""/>
          {!compact && 'Passportalen'}
          <button type="button" className="ml-auto lg:hidden" aria-label="Stäng meny" onClick={()=>setMenyÖppen(false)}><X size={20}/></button>
        </div>
        <nav ref={sidebarNav} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {!compact && <h2>Planering</h2>}
          {links(huvudNavItems)}
          {!compact ? <h2>Verktyg</h2> : <hr className="my-3"/>}
          {links(merNavItems)}
        </nav>
        <div className="ad-account" data-admin-mobile-sidebar-footer>
          {!compact && <PushButton/>}
          <div className="flex items-center gap-2">
            {!compact && <div className="min-w-0 flex-1"><strong className="block truncate">{namn}</strong><span>Administratör</span></div>}
            <button onClick={()=>setBekraftaLoggaUt(true)} title="Logga ut" aria-label="Logga ut"><LogOut size={18}/></button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="admin-mobile-header ad-header relative z-20">
          {desktop ? <>
            <button onClick={()=>setSidopanelKollapsad(v=>!v)} title={compact ? 'Visa sidopanel' : 'Dölj sidopanel'} aria-label={compact ? 'Visa sidopanel' : 'Dölj sidopanel'}>
              {compact ? <PanelLeftOpen size={20}/> : <PanelLeftClose size={20}/>}
            </button>
            <span className="ad-today">{new Date().toLocaleDateString('sv-SE',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</span>
          </> : <>
            <button aria-label="Öppna meny" aria-controls="admin-navigation" aria-expanded={menyÖppen} onClick={()=>setMenyÖppen(true)}><Menu size={21}/></button>
            <strong>Passportalen</strong>
          </>}
          <div className="ml-auto flex items-center gap-1">
            <AdminNotiser compact/>
            <button className="ad-theme-toggle" onClick={toggla} title={themeLabel} aria-label={themeLabel}>
              {mörkt ? <Sun size={20}/> : <Moon size={20}/>}
            </button>
          </div>
        </header>
        <main className={`admin-main min-h-0 min-w-0 flex-1 ${menyÖppen ? 'overflow-hidden' : 'overflow-y-auto'}`}>
          <div ref={content} className="admin-content w-full min-w-0 max-w-none">
            <Suspense fallback={<LaddaSida />}><Outlet /></Suspense>
          </div>
        </main>
        {!desktop && (
          <nav className="ad-tabs" aria-label="Snabbmeny"
            style={{ '--tab-index': Math.max(0, activeTab), '--tab-count': huvudNavItems.length } as CSSProperties}>
            {links(huvudNavItems,true)}
          </nav>
        )}
      </div>

      {bekraftaLoggaUt && (
        <Modal öppen onStäng={() => setBekraftaLoggaUt(false)} titel="Vill du logga ut?" bredd="sm">
            <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
              Du behöver logga in igen för att administrera pass.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setBekraftaLoggaUt(false)}
                className="min-h-11 rounded-xl border px-4 py-2.5 text-sm font-semibold"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                Avbryt
              </button>
              <button
                type="button"
                onClick={loggaUt}
                className="min-h-11 rounded-xl px-4 py-2.5 text-sm font-semibold text-white"
                style={{ background: 'var(--danger)' }}
              >
                Logga ut
              </button>
            </div>
        </Modal>
      )}
    </div>
  );
}
