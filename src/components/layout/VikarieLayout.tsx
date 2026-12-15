import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useDarkMode } from '../../hooks/useDarkMode';
import PushButton from '../PushButton';

import { Inbox, CalendarDays, Clock3, CalendarRange, UserRound, LogOut, Mail, Sun, Moon, MessageSquareText } from 'lucide-react';
import './vikarie.css';

const navItems = [
  { to: '/vikarie', label: 'Pass', icon: Inbox },
  { to: '/vikarie/mina-pass', label: 'Mina pass', icon: CalendarDays },
  { to: '/vikarie/tillganglighet', label: 'Tillgänglighet', icon: Clock3 },
  { to: '/vikarie/schema', label: 'Schema', icon: CalendarRange },
  { to: '/vikarie/profil', label: 'Profil', icon: UserRound },
];

export default function VikarieLayout() {
  const { profil } = useAuth();
  const location = useLocation();
  const [visaNotisLathund, setVisaNotisLathund] = useState(false);
  const { mörkt, toggla } = useDarkMode();

  const page = location.pathname.split('/')[2] || 'pass';
  const brand = <div className="vp-brand">
    <img src={mörkt ? '/sundbyberg-silver.png' : '/sundbyberg-halm.png'} alt="" />
    Passportalen
  </div>;
  const navigation = navItems.map(({to,label,icon: Icon}) => (
    <NavLink key={to} to={to} end aria-label={label}>
      <Icon aria-hidden size={21}/><span>{label === 'Tillgänglighet' ? <><span className="lg:hidden">Tid</span><span className="hidden lg:inline">Tillgänglighet</span></> : label}</span>
    </NavLink>
  ));

  useEffect(() => {
    if (!profil?.id) return;
    const nyckel = `notis_lathund_visad_${profil.id}`;
    if (!localStorage.getItem(nyckel)) {
      setVisaNotisLathund(true);
    }
  }, [profil?.id]);

  function stängNotisLathund() {
    if (profil?.id) localStorage.setItem(`notis_lathund_visad_${profil.id}`, 'true');
    setVisaNotisLathund(false);
  }

  return (
    <div className="vp-shell">
      <aside className="vp-rail">
        {brand}
        <nav aria-label="Huvudmeny">
          {navigation}
          <NavLink to="/vikarie/notiser"><Mail size={21}/>Notiser</NavLink>
          <NavLink to="/vikarie/feedback"><MessageSquareText size={21}/>Feedback</NavLink>
        </nav>
        <div className="mt-auto"><PushButton/></div>
        <Link to="/vikarie/logga-ut" className="vp-signout"><LogOut size={18}/>Logga ut</Link>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="vikarie-mobile-header vp-header">
          {brand}
          <span className="hidden lg:block">{profil?.namn ?? profil?.epost} · Vikarie</span>
          <div className="ml-auto flex items-center">
            <Link to="/vikarie/notiser" aria-label="Öppna notiser" title="Notiser"><Mail size={21}/></Link>
            <div className="lg:hidden"><PushButton compact /></div>
            <button onClick={toggla} aria-label="Växla tema" title={mörkt ? 'Ljust läge' : 'Mörkt läge'}>
              {mörkt ? <Sun size={21}/> : <Moon size={21}/>}
            </button>
          </div>
        </header>
        <main key={page} className="vp-main" data-page={page}><Outlet /></main>
        <nav className="vp-tabs" aria-label="Mobilmeny">{navigation}</nav>
      </div>

      {visaNotisLathund && (
        <div className="vp-overlay fixed inset-0 z-[80] flex items-end justify-center bg-black/45 px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:items-center sm:p-4">
          <div className="max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border p-5 shadow-xl" style={{ background: 'var(--bg-card)', borderColor: 'var(--border)' }}>
            <h2 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>
              Kom igång med notiser
            </h2>
            <p className="mt-2 text-sm" style={{ color: 'var(--text-muted)' }}>
              Aktivera notiser så får du nya pass och meddelanden utan att behöva uppdatera sidan.
            </p>

            <div className="mt-4 space-y-3 text-sm" style={{ color: 'var(--text)' }}>
              <div className="rounded-xl px-3 py-3" style={{ background: 'var(--bg)' }}>
                <p className="font-semibold">iPhone</p>
                <p className="mt-1" style={{ color: 'var(--text-muted)' }}>
                  Öppna sidan i Safari, välj Dela och Lägg till på hemskärmen. Öppna sedan appen från hemskärmen och tryck på Notiser.
                </p>
              </div>
              <div className="rounded-xl px-3 py-3" style={{ background: 'var(--bg)' }}>
                <p className="font-semibold">Android</p>
                <p className="mt-1" style={{ color: 'var(--text-muted)' }}>
                  Öppna sidan i Chrome, tryck på Notiser och tillåt aviseringar när mobilen frågar.
                </p>
              </div>
            </div>

            <div className="mt-4 rounded-xl border p-3" style={{ borderColor: 'var(--border)' }}>
              <PushButton />
            </div>

            <button
              type="button"
              onClick={stängNotisLathund}
              className="mt-4 w-full rounded-xl px-4 py-3 text-sm font-semibold text-white"
              style={{ background: 'var(--blue)' }}
            >
              Jag förstår
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
