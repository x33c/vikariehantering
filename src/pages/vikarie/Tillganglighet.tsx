import { useEffect, useState } from 'react';
import { vikariApi } from '../../lib/api';
import { useAuth } from '../../hooks/useAuth';
import type { Vikarie, VikarieTillgänglighet } from '../../types';
import { VECKODAG_LABELS } from '../../types';
import { Alert, Button, Input, Modal, Select } from '../../components/ui';

import { Plus, CalendarDays, Repeat2, Pencil, Trash2 } from 'lucide-react';

type Typ = 'specifikt' | 'återkommande';

const tomForm = {
  datum: '',
  datum_till: '',
  veckodag: '1',
  tid_från: '',
  tid_till: '',
  tillgänglig: true,
  anteckning: '',
};

function veckaFörDatum(datum: string) {
  const d = new Date(`${datum}T12:00:00`);
  const target = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNr = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNr + 3);

  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstDayNr = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNr + 3);

  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 24 * 60 * 60 * 1000));
}

function datumIntervall(start: string, slut: string) {
  const rader: string[] = [];
  const aktuell = new Date(`${start}T12:00:00`);
  const sista = new Date(`${slut}T12:00:00`);

  while (aktuell <= sista) {
    rader.push(aktuell.toISOString().slice(0, 10));
    aktuell.setDate(aktuell.getDate() + 1);
  }

  return rader;
}

function formatDatum(datum: string) {
  return new Date(`${datum}T12:00:00`).toLocaleDateString('sv-SE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

function formatRad(t: VikarieTillgänglighet) {
  const dag = t.datum ? formatDatum(t.datum) : (t.veckodag !== null ? VECKODAG_LABELS[t.veckodag] : '–');
  const vecka = t.datum ? `Vecka ${veckaFörDatum(t.datum)}` : null;
  const tid = t.tid_från && t.tid_till ? `${t.tid_från.slice(0, 5)}–${t.tid_till.slice(0, 5)}` : 'Heldag';
  return { dag, tid, vecka };
}

export default function Tillganglighet() {
  const { användare } = useAuth();
  const [vikarie, setVikarie] = useState<Vikarie | null>(null);
  const [tillg, setTillg] = useState<VikarieTillgänglighet[]>([]);
  const [laddar, setLaddar] = useState(true);
  const [hämtfel, setHämtfel] = useState(false);
  const [modalÖppen, setModalÖppen] = useState(false);
  const [raderaId, setRaderaId] = useState<string | null>(null);
  const [rensning, setRensning] = useState('');
  const [från, setFrån] = useState('');
  const [till, setTill] = useState('');
  const [ävenOtillgänglig, setÄvenOtillgänglig] = useState(false);
  const [bekräfta, setBekräfta] = useState(false);
  const [redigerar, setRedigerar] = useState<VikarieTillgänglighet | null>(null);
  const [typ, setTyp] = useState<Typ>('specifikt');
  const [form, setForm] = useState(tomForm);
  const [sparar, setSparar] = useState(false);
  const [fel, setFel] = useState('');

  useEffect(() => {
    async function ladda() {
      if (!användare) return;
      const vRes = await vikariApi.hämtaViaProfilId(användare.id);
      const v = vRes.data as Vikarie | null;
      setVikarie(v);
      if (v) {
        const tRes = await vikariApi.hämtaTillgänglighetFörFlera([v.id]);
        setHämtfel(!!tRes.error);
        setTillg(tRes.data ?? []);
      }
      setLaddar(false);
    }
    ladda();
  }, [användare]);

  function öppnaModal(nyTyp: Typ = 'specifikt') {
    setRedigerar(null);
    setTyp(nyTyp);
    setForm(tomForm);
    setFel('');
    setModalÖppen(true);
  }

  function öppnaRedigera(rad: VikarieTillgänglighet) {
    setRedigerar(rad);
    setTyp(rad.återkommande ? 'återkommande' : 'specifikt');
    setForm({
      datum: rad.datum ?? '',
      datum_till: rad.datum ?? '',
      veckodag: String(rad.veckodag ?? 1),
      tid_från: rad.tid_från?.slice(0, 5) ?? '',
      tid_till: rad.tid_till?.slice(0, 5) ?? '',
      tillgänglig: rad.tillgänglig,
      anteckning: rad.anteckning ?? '',
    });
    setFel('');
    setModalÖppen(true);
  }

  function snabbTid(tid_från: string, tid_till: string) {
    setForm(prev => ({ ...prev, tid_från, tid_till }));
  }

  function ärSnabbTid(tid_från: string, tid_till: string) {
    return form.tid_från === tid_från && form.tid_till === tid_till;
  }

  async function spara() {
    if (!vikarie) return;
    if (typ === 'specifikt' && !form.datum) {
      setFel('Välj från-datum.');
      return;
    }

    if (typ === 'specifikt' && form.datum_till && form.datum_till < form.datum) {
      setFel('T.o.m. datum måste vara samma dag eller senare.');
      return;
    }

    setSparar(true);
    setFel('');

    const basdata = {
      vikarie_id: vikarie.id,
      tillgänglig: form.tillgänglig,
      tid_från: form.tid_från || null,
      tid_till: form.tid_till || null,
      anteckning: form.anteckning || null,
    };

    const rader = typ === 'specifikt'
      ? datumIntervall(form.datum, form.datum_till || form.datum).map(datum => ({
          ...basdata,
          datum,
          veckodag: null,
          återkommande: false,
        }))
      : [{
          ...basdata,
          datum: null,
          veckodag: parseInt(form.veckodag),
          återkommande: true,
        }];

    if (redigerar) {
      const bort = await vikariApi.raderaTillgänglighet(redigerar.id);
      if (bort.error) {
        setSparar(false);
        setFel(bort.error.message);
        return;
      }
    }

    const skapade: VikarieTillgänglighet[] = [];
    for (const data of rader) {
      const res = await vikariApi.sättTillgänglighet(data as Omit<VikarieTillgänglighet, 'id' | 'created_at' | 'updated_at'>);
      if (res.error) {
        setSparar(false);
        setFel(res.error.message);
        return;
      }
      skapade.push(res.data as VikarieTillgänglighet);
    }

    setSparar(false);
    setTillg(prev => redigerar ? [...skapade, ...prev.filter(t => t.id !== redigerar.id)] : [...skapade, ...prev]);
    setModalÖppen(false);
    setRedigerar(null);
    setForm(tomForm);
  }

  function stängRensning() {
    setRaderaId(null);
    setRensning('');
    setBekräfta(false);
    setFel('');
  }

  const valda = tillg.filter(rad => {
    if (raderaId) return rad.id === raderaId;
    if (!rad.tillgänglig && !ävenOtillgänglig) return false;
    if (rensning === 'alla') return true;
    if (rensning === 'vecka') return rad.återkommande;
    if (rensning === 'datum') return !rad.återkommande;
    return rensning === 'period' && !rad.återkommande && rad.datum && från && till && rad.datum >= från && rad.datum <= till;
  });

  async function radera() {
    if (!vikarie || !valda.length || sparar) return;
    const ids = new Set(valda.map(rad => rad.id));
    setSparar(true);
    setFel('');
    const res = await vikariApi.rensaTillgänglighet(vikarie.id, [...ids]);
    setSparar(false);
    if (res.error || res.data !== ids.size) {
      setFel('Kunde inte bekräfta borttagningen. Ladda om sidan och kontrollera tillgängligheten.');
      return;
    }
    setTillg(prev => prev.filter(t => !ids.has(t.id)));
    stängRensning();
  }

  if (laddar) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-t-transparent" style={{ borderColor: 'var(--blue)', borderTopColor: 'transparent' }} />
      </div>
    );
  }

  if (hämtfel) return <Alert typ="error">Kunde inte hämta tillgängligheten. Ladda om sidan.</Alert>;

  const återkommande = tillg.filter(t => t.återkommande);
  const specifika = tillg.filter(t => !t.återkommande);

  return (
    <div className="mx-auto w-full max-w-3xl overflow-x-hidden p-3 pb-6 sm:p-6">
      <div className="mb-5">
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text)' }}>Tillgänglighet</h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
          {specifika.length} specifika datum · {återkommande.length} återkommande dagar
        </p>
      </div>

      {!vikarie && (
        <div className="mb-4 rounded-lg border px-4 py-3 text-sm" style={{ borderColor: 'rgba(234,179,8,0.45)', background: 'rgba(234,179,8,0.12)', color: '#eab308' }}>
          Din vikarieprofil är inte konfigurerad. Kontakta administratören.
        </div>
      )}

      <div className="mb-5 flex flex-wrap gap-2">
        <button
          onClick={() => öppnaModal('specifikt')}
          className="w-full rounded-xl px-4 py-3 text-sm font-semibold text-white sm:w-auto"
          style={{ background: 'var(--blue)' }}
        >
          <Plus className="inline" size={18}/> Lägg till tillgänglighet
        </button>
        {tillg.length > 1 && <Button variant="secondary" className="min-h-11 w-full sm:w-auto" onClick={() => {
          setFel('');
          setFrån('');
          setTill('');
          setÄvenOtillgänglig(false);
          setRensning(specifika.length ? 'period' : 'vecka');
        }}><Trash2 size={16}/>Rensa flera</Button>}
      </div>

      {tillg.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed py-12 text-center" style={{ borderColor: 'var(--border)' }}>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Ingen tillgänglighet registrerad.</p>
        </div>
      ) : (
        <div className="vp-availability">
          {[specifika, återkommande].map((rows,index) => (
            <section key={index}>
              <h2>{index ? <Repeat2 size={18}/> : <CalendarDays size={18}/>}
                {index ? 'Återkommande' : 'Specifika datum'}
              </h2>
              {!rows.length && <p className="vp-muted py-4">{index ? 'Inga återkommande dagar ännu.' : 'Inga datum ännu.'}</p>}
              {rows.map(t => {
                const {dag,tid,vecka} = formatRad(t);
                return <article key={t.id} className="vp-slot" data-available={t.tillgänglig}>
                  <div className="min-w-0">
                    <p className="font-semibold capitalize">{dag}</p>
                    <p className="vp-muted">{tid}{vecka && ' · ' + vecka}</p>
                    <span>{t.tillgänglig ? 'Tillgänglig' : 'Inte tillgänglig'}</span>
                    {t.anteckning && <p className="vp-muted">{t.anteckning}</p>}
                  </div>
                  <button title="Redigera" aria-label={'Redigera ' + dag} onClick={() => öppnaRedigera(t)}><Pencil size={17}/></button>
                  <button title="Ta bort" aria-label={'Ta bort ' + dag} onClick={() => { setFel(''); setRaderaId(t.id); }}><Trash2 size={17}/></button>
                </article>;
              })}
            </section>
          ))}
        </div>
      )}

      {modalÖppen && (
        <div className="vp-overlay fixed inset-0 z-50 flex items-end justify-center overflow-hidden px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3 sm:items-center sm:p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setModalÖppen(false)} />
          <div className="availability-modal relative max-h-[calc(100dvh-1.5rem)] w-full max-w-md min-w-0 overflow-x-hidden overflow-y-auto rounded-2xl border p-4 shadow-xl sm:p-5" style={{ background: 'var(--bg-card)', borderColor: 'var(--border)' }}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>{redigerar ? 'Redigera tillgänglighet' : 'Lägg till tillgänglighet'}</h2>
              <button onClick={() => setModalÖppen(false)} style={{ color: 'var(--text-muted)' }}>✕</button>
            </div>

            {fel && <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{fel}</p>}

            <div className="mb-4 grid grid-cols-2 overflow-hidden rounded-xl border" style={{ borderColor: 'var(--border)' }}>
              {(['specifikt', 'återkommande'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => setTyp(t)}
                  className="py-2.5 text-sm font-semibold"
                  style={{
                    background: typ === t ? 'var(--blue)' : 'var(--bg-card)',
                    color: typ === t ? 'var(--vp-ink)' : 'var(--text-muted)',
                  }}
                >
                  {t === 'specifikt' ? 'Datum' : 'Veckodag'}
                </button>
              ))}
            </div>

            <div className="mobile-form-grid space-y-3">
              {typ === 'specifikt' ? (
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
                  <label className="block min-w-0">
                    <span className="mb-1 block text-sm font-medium" style={{ color: 'var(--text)' }}>Från datum</span>
                    <span className="field-shell block">
                      <input
                        type="date"
                        value={form.datum}
                        onChange={e => setForm({ ...form, datum: e.target.value, datum_till: form.datum_till || e.target.value })}
                        className="min-h-11 w-full max-w-full min-w-0 appearance-none rounded-lg border px-3 py-2 text-base sm:text-sm"
                        style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
                      />
                    </span>
                  </label>
                  <label className="block min-w-0">
                    <span className="mb-1 block text-sm font-medium" style={{ color: 'var(--text)' }}>T.o.m. datum</span>
                    <span className="field-shell block">
                      <input
                        type="date"
                        value={form.datum_till}
                        onChange={e => setForm({ ...form, datum_till: e.target.value })}
                        className="min-h-11 w-full max-w-full min-w-0 appearance-none rounded-lg border px-3 py-2 text-base sm:text-sm"
                        style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
                      />
                    </span>
                  </label>
                  {form.datum && (
                    <p className="text-xs sm:col-span-2" style={{ color: 'var(--text-muted)' }}>
                      {form.datum_till && form.datum_till !== form.datum
                        ? `Vecka ${veckaFörDatum(form.datum)}–${veckaFörDatum(form.datum_till)}`
                        : `Vecka ${veckaFörDatum(form.datum)}`}
                    </p>
                  )}
                </div>
              ) : (
                <label className="block min-w-0">
                  <span className="mb-1 block text-sm font-medium" style={{ color: 'var(--text)' }}>Veckodag</span>
                  <select value={form.veckodag} onChange={e => setForm({ ...form, veckodag: e.target.value })}
                    className="min-h-11 w-full max-w-full min-w-0 appearance-none rounded-lg border px-3 py-2 text-base sm:text-sm"
                    style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}>
                    {VECKODAG_LABELS.slice(1, 6).map((dag, i) => (
                      <option key={i + 1} value={i + 1}>{dag}</option>
                    ))}
                  </select>
                </label>
              )}

              <div className="grid min-w-0 grid-cols-3 gap-2">
                {[
                  { label: 'Heldag', från: '', till: '' },
                  { label: 'FM', från: '08:00', till: '12:00' },
                  { label: 'EM', från: '12:00', till: '17:00' },
                ].map(val => {
                  const aktiv = ärSnabbTid(val.från, val.till);
                  return (
                    <button
                      key={val.label}
                      type="button"
                      onClick={() => snabbTid(val.från, val.till)}
                      className="min-h-11 rounded-lg border px-2 py-2 text-xs font-semibold transition-all"
                      style={{
                        background: aktiv ? 'var(--blue)' : 'var(--bg-card)',
                        borderColor: aktiv ? 'var(--blue)' : 'var(--border)',
                        color: aktiv ? 'var(--vp-ink)' : 'var(--text)',
                        boxShadow: aktiv ? '0 0 0 3px var(--nav-active-ring-soft)' : 'none',
                      }}
                    >
                      {val.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
                <label className="block min-w-0">
                  <span className="mb-1 block text-sm font-medium" style={{ color: 'var(--text)' }}>Från</span>
                  <span className="field-shell block">
                    <input type="time" value={form.tid_från} onChange={e => setForm({ ...form, tid_från: e.target.value })}
                      className="min-h-11 w-full max-w-full min-w-0 appearance-none rounded-lg border px-3 py-2 text-base sm:text-sm"
                      style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }} />
                  </span>
                </label>
                <label className="block min-w-0">
                  <span className="mb-1 block text-sm font-medium" style={{ color: 'var(--text)' }}>Till</span>
                  <span className="field-shell block">
                    <input type="time" value={form.tid_till} onChange={e => setForm({ ...form, tid_till: e.target.value })}
                      className="min-h-11 w-full max-w-full min-w-0 appearance-none rounded-lg border px-3 py-2 text-base sm:text-sm"
                      style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }} />
                  </span>
                </label>
              </div>

              <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                <button onClick={() => setForm({ ...form, tillgänglig: true })} className="rounded-lg border px-3 py-2 text-sm font-semibold" style={{ borderColor: form.tillgänglig ? 'var(--vp-green)' : 'var(--border)', color: form.tillgänglig ? 'var(--vp-green)' : 'var(--text)' }}>Tillgänglig</button>
                <button onClick={() => setForm({ ...form, tillgänglig: false })} className="rounded-lg border px-3 py-2 text-sm font-semibold" style={{ borderColor: !form.tillgänglig ? 'var(--vp-red)' : 'var(--border)', color: !form.tillgänglig ? 'var(--vp-red)' : 'var(--text)' }}>Inte tillgänglig</button>
              </div>

              <input value={form.anteckning} onChange={e => setForm({ ...form, anteckning: e.target.value })}
                placeholder="Anteckning"
                className="min-h-11 w-full max-w-full min-w-0 appearance-none rounded-lg border px-3 py-2 text-base sm:text-sm"
                style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }} />

              <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
                <button onClick={() => setModalÖppen(false)} className="min-h-11 rounded-lg border px-4 py-2.5 text-sm font-medium" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>Avbryt</button>
                <button onClick={spara} disabled={sparar} className="min-h-11 rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" style={{ background: 'var(--blue)' }}>
                  {sparar ? 'Sparar...' : redigerar ? 'Spara ändringar' : 'Spara'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <Modal öppen={!!(rensning || raderaId)} bredd="sm" onStäng={() => { if (!sparar) stängRensning(); }}
        titel={bekräfta || raderaId ? 'Ta bort tillgänglighet?' : 'Rensa tillgänglighet'}>
        <div className="grid gap-3 text-sm">
          {!bekräfta && !raderaId && <>
            <Select label="Urval" value={rensning} onChange={e => setRensning(e.target.value)}>
              <option value="period">Datumintervall</option>
              <option value="datum">Alla specifika datum</option>
              <option value="vecka">Alla återkommande dagar</option>
              <option value="alla">Alla datum och återkommande dagar</option>
            </Select>
            {rensning === 'period' && <>
              <Input type="date" label="Från datum" value={från} onChange={e => setFrån(e.target.value)}/>
              <Input type="date" label="Till datum" min={från} value={till} onChange={e => setTill(e.target.value)}/>
              {till && till < från && <Alert typ="error">Slutdatum får inte vara före startdatum.</Alert>}
            </>}
            {tillg.some(rad => !rad.tillgänglig) && <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="h-5 w-5" checked={ävenOtillgänglig}
                onChange={e => setÄvenOtillgänglig(e.target.checked)}/>Även ”Inte tillgänglig”
            </label>}
          </>}
          <p aria-live="polite">{valda.length} {valda.length === 1 ? 'post' : 'poster'} · Bokade pass påverkas inte.</p>
          {(bekräfta || raderaId) && <ul className="max-h-44 overflow-y-auto">
            {valda.map(rad => <li key={rad.id}>{rad.datum ?? formatRad(rad).dag} · {formatRad(rad).tid}
              {!rad.tillgänglig && ' · Inte tillgänglig'}</li>)}
          </ul>}
          {fel && <Alert typ="error">{fel}</Alert>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={sparar} onClick={stängRensning}>Avbryt</Button>
            {bekräfta || raderaId ?
              <Button variant="danger" loading={sparar} onClick={radera}>Ta bort</Button> :
              <Button disabled={!valda.length} onClick={() => setBekräfta(true)}>Granska</Button>}
          </div>
        </div>
      </Modal>
    </div>
  );
}
