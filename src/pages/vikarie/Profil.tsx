import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { vikariApi } from '../../lib/api';
import { useAuth } from '../../hooks/useAuth';
import type { Vikarie } from '../../types';

import { MessageSquareText, ChevronRight } from 'lucide-react';

function LogoutLink() {
  return <Link to="/vikarie/logga-ut" className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border px-4 py-2 text-sm font-semibold" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>Logga ut</Link>;
}

export default function Profil() {
  const { användare } = useAuth();
  const [vikarie, setVikarie] = useState<Vikarie | null>(null);
  const [laddar, setLaddar] = useState(true);
  const [sparar, setSparar] = useState(false);
  const [fel, setFel] = useState('');
  const [sparat, setSparat] = useState(false);

  useEffect(() => {
    async function ladda() {
      if (!användare) return;
      const res = await vikariApi.hämtaViaProfilId(användare.id);
      setVikarie(res.data as Vikarie | null);
      setLaddar(false);
    }
    ladda();
  }, [användare]);

  async function spara() {
    if (!vikarie) return;
    setSparar(true);
    setFel('');
    setSparat(false);

    const res = await vikariApi.uppdatera(vikarie.id, {
      namn: vikarie.namn,
      epost: vikarie.epost,
      telefon: vikarie.telefon,
    });

    setSparar(false);
    if (res.error) { setFel(res.error.message); return; }
    setVikarie(res.data as Vikarie);
    setSparat(true);
    setTimeout(() => setSparat(false), 3000);
  }

  if (laddar) return (
    <div className="flex h-64 items-center justify-center">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
    </div>
  );

  if (!vikarie) return (
    <div className="mx-auto w-full max-w-3xl overflow-x-hidden p-3 pb-[calc(env(safe-area-inset-bottom)+1rem)] sm:p-6">
      <div className="rounded-lg border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-800">
        Din vikarieprofil är inte konfigurerad. Kontakta administratören.
      </div>
      <div className="mt-4"><LogoutLink /></div>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-3xl overflow-x-hidden p-3 pb-[calc(env(safe-area-inset-bottom)+1rem)] sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text)' }}>Profil & kontakt</h1>
        <LogoutLink />
      </div>
      <div className="vp-identity">
        <span>{vikarie.namn.trim().split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase()}</span>
        <div><strong>{vikarie.namn}</strong><p className="vp-muted">Vikarie</p></div>
      </div>
      {fel && <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{fel}</p>}
      {sparat && <p className="mb-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">Uppgifterna är sparade.</p>}

      <div className="vp-profile space-y-4">
        {[
          { label: 'Namn', key: 'namn', type: 'text' },
          { label: 'E-postadress', key: 'epost', type: 'email' },
          { label: 'Telefonnummer', key: 'telefon', type: 'text' },
        ].map(({ label, key, type }) => (
          <div key={key} className="flex flex-col gap-1">
            <label htmlFor={key} className="text-sm font-medium" style={{ color: 'var(--text)' }}>{label}</label>
            <input
              id={key} type={type}
              value={(vikarie as any)[key] ?? ''}
              onChange={e => setVikarie({ ...vikarie, [key]: e.target.value })}
              className="rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
            />
          </div>
        ))}


        <button onClick={spara} disabled={sparar}
          className="vp-save">
          {sparar ? 'Sparar...' : 'Spara uppgifter'}
        </button>
      </div>
      <Link to="/vikarie/feedback" className="vp-feedback"><MessageSquareText size={20}/>Rapportera problem / lämna förslag<ChevronRight className="ml-auto" size={18}/></Link>
    </div>
  );
}
