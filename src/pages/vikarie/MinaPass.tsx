import { useEffect, useRef, useState } from 'react';
import { Archive, CalendarX2, ChevronLeft, ChevronRight, MessageSquare, Paperclip } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ExtensionInbox } from '../../components/ShiftExtensions';
import { VikariePassDialog } from '../../components/VikariePassDialog';
import { Confirm } from '../../components/ui';
import { passApi, vikariApi, passmeddelandeApi, passTidsändringApi, historikApi, notisApi, passbilagaApi } from '../../lib/api';
import { useAuth } from '../../hooks/useAuth';
import type { Vikariepass, Vikarie, Passmeddelande, PassTidsändring, PassBilaga } from '../../types';
import { PASS_STATUS_LABELS } from '../../types';
import { visaGruppInfo, visaKommentar, visaKortNamn } from '../../lib/display';

function idagIso() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

function formatDatum(datum: string) {
  return new Date(`${datum}T12:00:00`).toLocaleDateString('sv-SE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

function passNyckel(p: Vikariepass) {
  return `${p.datum}T${p.tid_från.slice(0, 5)}`;
}

function ärPassPasserat(pass: Pick<Vikariepass, 'datum' | 'tid_till'>) {
  const sluttid = pass.tid_till?.slice(0, 5) || '23:59';
  return new Date(`${pass.datum}T${sluttid}:00`).getTime() < Date.now();
}

function ärFörfrågan(pass: Vikariepass, vikarieId?: string) {
  if (pass.status === 'avbokat' || (vikarieId && pass.vikarie_id === vikarieId)) return false;
  if (vikarieId) {
    return (pass.förfrågningar ?? []).some(f => f.vikarie_id === vikarieId && f.status === 'vantar');
  }
  return (pass.förfrågningar ?? []).some(f => f.status === 'vantar');
}

function tillIsoDatum(datum: Date) {
  const kopia = new Date(datum);
  kopia.setMinutes(kopia.getMinutes() - kopia.getTimezoneOffset());
  return kopia.toISOString().slice(0, 10);
}

function månadstitel(datum: string) {
  return new Date(`${datum.slice(0, 7)}-01T12:00:00`).toLocaleDateString('sv-SE', {
    month: 'long',
    year: 'numeric',
  });
}

function bytMånad(datum: string, steg: number) {
  const d = new Date(`${datum.slice(0, 7)}-01T12:00:00`);
  d.setMonth(d.getMonth() + steg);
  return tillIsoDatum(d);
}

function kalenderDagar(månadDatum: string) {
  const första = new Date(`${månadDatum.slice(0, 7)}-01T12:00:00`);
  const år = första.getFullYear();
  const månad = första.getMonth();
  const antalDagar = new Date(år, månad + 1, 0).getDate();
  const startOffset = (första.getDay() + 6) % 7;
  const rutor: Array<string | null> = Array.from({ length: startOffset }, () => null);

  for (let dag = 1; dag <= antalDagar; dag++) {
    rutor.push(tillIsoDatum(new Date(år, månad, dag, 12)));
  }

  while (rutor.length % 7 !== 0) rutor.push(null);
  return rutor;
}

function kortDatum(datum: string) {
  return new Date(`${datum}T12:00:00`).toLocaleDateString('sv-SE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}


function meddelandeAvsandareNamn(m: Passmeddelande) {
  const namn = m.avsandare?.namn ?? m.avsandare?.epost;
  if (namn) return m.avsandare_roll === 'admin' ? `Admin: ${namn}` : namn;
  return m.avsandare_roll === 'admin' ? 'Admin' : 'Du';
}

function ärAvbokningsmeddelande(text: string) {
  const normaliserad = text.toLowerCase();
  return normaliserad.includes('avboka') || normaliserad.includes('avbokning');
}

function filstorlekText(bytes?: number | null) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

function PassKort({
  pass,
  meddelanden,
  vikarieId,
  onClick,
}: {
  pass: Vikariepass;
  meddelanden: number;
  vikarieId?: string;
  onClick: () => void;
}) {
  const kommentar = visaKommentar(pass.anteckning);
  const gruppInfo = visaGruppInfo([pass.grupp]);
  const förfrågan = ärFörfrågan(pass, vikarieId);

  return (
    <button onClick={onClick} className="vp-booking">
      <span className="flex items-center justify-between gap-2">
        <strong className="text-xl">{pass.tid_från.slice(0,5)}–{pass.tid_till.slice(0,5)}</strong>
        <span className="vp-tag">{förfrågan ? 'Förfrågan' : PASS_STATUS_LABELS[pass.status]}</span>
      </span>
      <span className="mt-2 block text-sm">{gruppInfo.text}{pass.personal?.namn && ' · För ' + visaKortNamn(pass.personal.namn)}</span>
      <span className="vp-meta">
        {kommentar && <span>Kommentar</span>}
        {meddelanden > 0 && <span><MessageSquare size={15}/>{meddelanden} från admin</span>}
        {!!pass.bilagor?.length && <span><Paperclip size={15}/>{pass.bilagor.length}</span>}
        <ChevronRight className="ml-auto" size={18}/>
      </span>
    </button>
  );
}

export default function MinaPass() {
  const { användare } = useAuth();
  const navigate = useNavigate();
  const [minVikarie, setMinVikarie] = useState<Vikarie | null>(null);
  const [pass, setPass] = useState<Vikariepass[]>([]);
  const [meddelandeAntal, setMeddelandeAntal] = useState<Record<string, number>>({});
  const [valtPass, setValtPass] = useState<Vikariepass | null>(null);
  const öppetPassId = useRef<string | null>(null);
  const [meddelanden, setMeddelanden] = useState<Passmeddelande[]>([]);
  const [bilagor, setBilagor] = useState<PassBilaga[]>([]);
  const [nyttMeddelande, setNyttMeddelande] = useState('');
  const [modalInfo, setModalInfo] = useState('');
  const [laddar, setLaddar] = useState(true);
  const [sparar, setSparar] = useState(false);
  const [visaTidigare, setVisaTidigare] = useState(false);
  const [tidsändring, setTidsändring] = useState<PassTidsändring | null>(null);
  const [visaTidsförslag, setVisaTidsförslag] = useState(false);
  const [avbokning, setAvbokning] = useState<'stängd' | 'bekräfta' | 'skickad'>('stängd');
  const [föreslagenTidFrån, setFöreslagenTidFrån] = useState('');
  const [föreslagenTidTill, setFöreslagenTidTill] = useState('');
  const [tidsändringsAnledning, setTidsändringsAnledning] = useState('');
  const [modalFel, setModalFel] = useState('');
  const [kalenderDatum, setKalenderDatum] = useState(idagIso());
  const [valdDatum, setValdDatum] = useState(idagIso());
  const [visaValdaDagensPass, setVisaValdaDagensPass] = useState(false);

  useEffect(() => {
    async function ladda() {
      if (!användare) return;

      const vRes = await vikariApi.hämtaViaProfilId(användare.id);
      const vikarie = vRes.data as Vikarie | null;
      setMinVikarie(vikarie);
      if (!vikarie) {
        setLaddar(false);
        return;
      }

      const pRes = await passApi.lista({ status: ['bokat', 'bekräftat', 'notifierat'] });
      const mina = ((pRes.data ?? []) as Vikariepass[])
        .filter(p =>
          p.vikarie_id === vikarie.id ||
          ärFörfrågan(p, vikarie.id)
        )
        .sort((a, b) => passNyckel(a).localeCompare(passNyckel(b)));

      setPass(await passbilagaApi.kopplaTillPass(mina));
      const förstaVisadePass = mina.find(p => !ärPassPasserat(p) && p.vikarie_id === vikarie.id && ['bokat','bekräftat'].includes(p.status))
        ?? mina.find(p => !ärPassPasserat(p)) ?? mina[0];
      if (förstaVisadePass) {
        setValdDatum(förstaVisadePass.datum);
        setKalenderDatum(förstaVisadePass.datum);
        setVisaValdaDagensPass(true);
      }

      const antal = await Promise.all(mina.map(async p => {
        const res = await passmeddelandeApi.lista(p.id);
        const adminAntal = ((res.data ?? []) as Passmeddelande[])
          .filter(m => m.avsandare_roll === 'admin')
          .length;
        return [p.id, adminAntal] as const;
      }));
      setMeddelandeAntal(Object.fromEntries(antal));
      setLaddar(false);
    }

    ladda();
  }, [användare]);

  async function öppnaPass(p: Vikariepass) {
    öppetPassId.current = p.id;
    setValtPass(p);
    setAvbokning('stängd');
    setMeddelanden([]);
    setTidsändring(null);
    setModalInfo('');
    setModalFel('');
    setNyttMeddelande('');
    setBilagor(p.bilagor ?? []);
    setVisaTidsförslag(false);
    setFöreslagenTidFrån(p.tid_från.slice(0, 5));
    setFöreslagenTidTill(p.tid_till.slice(0, 5));
    setTidsändringsAnledning('');

    const [meddelandeRes, tidsändringsRes, bilagorRes] = await Promise.all([
      passmeddelandeApi.lista(p.id),
      passTidsändringApi.hämtaSenasteFörPass(p.id),
      passbilagaApi.lista(p.id),
    ]);
    if (öppetPassId.current !== p.id) return;
    setMeddelanden((meddelandeRes.data ?? []) as Passmeddelande[]);
    setBilagor((bilagorRes.data ?? []) as PassBilaga[]);
    if (bilagorRes.error) setModalFel('Bilagorna kunde inte hämtas. Försök öppna passet igen.');
    const senaste = (tidsändringsRes.data ?? null) as PassTidsändring | null;
    setTidsändring(senaste);
    if (senaste?.status === 'vantar') {
      setFöreslagenTidFrån(senaste.foreslagen_tid_fran.slice(0, 5));
      setFöreslagenTidTill(senaste.foreslagen_tid_till.slice(0, 5));
      setTidsändringsAnledning(senaste.anledning);
    }
  }

  async function skickaTidsförslag() {
    if (!valtPass || !minVikarie) return;
    setModalFel('');
    setModalInfo('');

    if (!föreslagenTidFrån || !föreslagenTidTill || föreslagenTidFrån >= föreslagenTidTill) {
      setModalFel('Ange en giltig start- och sluttid.');
      return;
    }

    if (
      föreslagenTidFrån === valtPass.tid_från.slice(0, 5) &&
      föreslagenTidTill === valtPass.tid_till.slice(0, 5)
    ) {
      setModalFel('De föreslagna tiderna är samma som passets nuvarande tider.');
      return;
    }

    if (!tidsändringsAnledning.trim()) {
      setModalFel('Beskriv kort varför tiden behöver korrigeras.');
      return;
    }

    setSparar(true);
    const res = await passTidsändringApi.sparaFörslag({
      pass_id: valtPass.id,
      vikarie_id: minVikarie.id,
      foreslagen_tid_fran: föreslagenTidFrån,
      foreslagen_tid_till: föreslagenTidTill,
      anledning: tidsändringsAnledning.trim(),
    });

    if (res.error) {
      setSparar(false);
      setModalFel(res.error.message);
      return;
    }

    const text = `${minVikarie.namn} föreslår att passets tid ändras från ${valtPass.tid_från.slice(0, 5)}-${valtPass.tid_till.slice(0, 5)} till ${föreslagenTidFrån}-${föreslagenTidTill}.`;
    await Promise.all([
      passmeddelandeApi.skapa(valtPass.id, `${text} Anledning: ${tidsändringsAnledning.trim()}`, 'vikarie'),
      notisApi.skickaMeddelandeNotifiering(valtPass.id, 'vikarie', text),
      historikApi.skapa(valtPass.id, 'pass_uppdaterat', {
        åtgärd: 'tidsändring_föreslagen',
        vikarie_id: minVikarie.id,
        vikarie_namn: minVikarie.namn,
        tidigare_tid_från: valtPass.tid_från.slice(0, 5),
        tidigare_tid_till: valtPass.tid_till.slice(0, 5),
        föreslagen_tid_från: föreslagenTidFrån,
        föreslagen_tid_till: föreslagenTidTill,
      }, tidsändringsAnledning.trim()),
    ]);

    setTidsändring(res.data as PassTidsändring);
    setVisaTidsförslag(false);
    setModalInfo('Ditt tidsförslag är skickat till admin för godkännande.');
    await uppdateraMeddelanden(valtPass.id);
    setSparar(false);
  }

  async function uppdateraMeddelanden(passId: string) {
    const ny = await passmeddelandeApi.lista(passId);
    const lista = (ny.data ?? []) as Passmeddelande[];
    if (öppetPassId.current === passId) setMeddelanden(lista);
    setMeddelandeAntal(prev => ({
      ...prev,
      [passId]: lista.filter(m => m.avsandare_roll === 'admin').length,
    }));
  }

  async function skickaMeddelande() {
    if (!valtPass || !nyttMeddelande.trim()) return;
    const text = nyttMeddelande.trim();
    setSparar(true);
    const res = await passmeddelandeApi.skapa(valtPass.id, text, 'vikarie');
    setSparar(false);

    if (!res.error) {
      if (ärAvbokningsmeddelande(text)) {
        await notisApi.skickaAdminAvbokning(valtPass.id);
      } else {
        await notisApi.skickaMeddelandeNotifiering(valtPass.id, 'vikarie', text);
      }

      setNyttMeddelande('');
      setModalInfo(ärAvbokningsmeddelande(text) ? 'Admin har fått din avbokningsförfrågan.' : 'Meddelandet är skickat till admin.');
      await uppdateraMeddelanden(valtPass.id);
    }
  }

  async function beOmAvbokning() {
    if (!valtPass || sparar || avbokning !== 'bekräfta') return;
    setAvbokning('stängd');
    const visarSammaPass = () => öppetPassId.current === valtPass.id;
    if (ärPassPasserat(valtPass)) {
      setModalFel('Passet har redan slutat. Ingen förfrågan skickades.');
      return;
    }

    const text = `Jag behöver avboka passet ${valtPass.datum} ${valtPass.tid_från.slice(0, 5)}-${valtPass.tid_till.slice(0, 5)}.`;
    setSparar(true);
    setModalFel('');
    setModalInfo('');
    try {
      const res = await passmeddelandeApi.skapa(valtPass.id, text, 'vikarie');
      if (res.error) {
        if (visarSammaPass()) setModalFel('Avbokningsförfrågan kunde inte sparas. Försök igen eller kontakta administratören.');
        return;
      }
      if (visarSammaPass()) {
        setAvbokning('skickad');
        setModalInfo('Din avbokningsförfrågan är sparad. Du är fortfarande bokad tills admin hanterar återbudet.');
      }
      const notification = await notisApi.skickaAdminAvbokning(valtPass.id);
      if (notification.error && visarSammaPass()) setModalFel('Förfrågan är sparad, men adminnotisen kunde inte skickas. Kontakta administratören.');
      await uppdateraMeddelanden(valtPass.id);
    } catch {
      if (visarSammaPass()) setModalFel('Anslutningen avbröts. Kontrollera meddelandena eller kontakta admin innan du skickar igen.');
    } finally {
      setSparar(false);
    }
  }

  async function öppnaBilaga(bilaga: PassBilaga) {
    const res = await passbilagaApi.öppna(bilaga);
    if (res.error) setModalFel(res.error.message);
  }

  if (laddar) return (
    <div className="flex h-64 items-center justify-center">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-t-transparent" style={{ borderColor: 'var(--blue)', borderTopColor: 'transparent' }} />
    </div>
  );

  const kommande = pass.filter(p => !ärPassPasserat(p));
  const tidigare = pass.filter(ärPassPasserat).sort((a, b) => passNyckel(b).localeCompare(passNyckel(a)));
  const kommandeBokade = kommande.filter(p => !ärFörfrågan(p, minVikarie?.id));
  const kommandeFörfrågningar = kommande.filter(p => ärFörfrågan(p, minVikarie?.id));
  const kalenderPass = visaTidigare ? pass : kommande;
  const passPerDatum = kalenderPass.reduce<Record<string, Vikariepass[]>>((acc, p) => {
    acc[p.datum] = [...(acc[p.datum] ?? []), p].sort((a, b) => passNyckel(a).localeCompare(passNyckel(b)));
    return acc;
  }, {});
  const valdaDagensPass = passPerDatum[valdDatum] ?? [];
  const följandePass = kommandeBokade.filter(p => p.datum > valdDatum).slice(0, 3);
  const dagensDatum = idagIso();

  function väljMånad(nästaMånad: string) {
    setKalenderDatum(nästaMånad);
    const förstaPassIMånaden = kalenderPass.find(p => p.datum.startsWith(nästaMånad.slice(0, 7)));
    setValdDatum(förstaPassIMånaden?.datum ?? `${nästaMånad.slice(0, 7)}-01`);
    setVisaValdaDagensPass(!!förstaPassIMånaden);
  }

  return (
    <div className="mx-auto w-full max-w-3xl overflow-x-hidden p-3 pb-[calc(env(safe-area-inset-bottom)+1rem)] sm:p-6">
      <div className="vp-intro flex items-center justify-between gap-3">
          <h1>Mina pass</h1>
          {tidigare.length > 0 && (
            <button
              type="button"
              onClick={() => setVisaTidigare(v => !v)}
              className="shrink-0 rounded-xl border px-3 py-2 text-sm font-semibold"
              style={{
                borderColor: visaTidigare ? 'var(--blue)' : 'var(--border)',
                color: visaTidigare ? 'var(--blue)' : 'var(--text)',
                background: visaTidigare ? 'color-mix(in srgb, var(--blue) 10%, transparent)' : 'transparent',
              }}
            >
              <Archive size={16} className="inline"/> {visaTidigare ? 'Visar arkiv' : 'Arkiv'}
            </button>
          )}
      </div>
      {minVikarie && <ExtensionInbox key={minVikarie.id} sub={minVikarie.id} onAccept={row => {
        setPass(prev => prev.map(p => p.id === row.pass_id
          ? { ...p, tid_från: row.new_start, tid_till: row.new_end } : p));
        setValdDatum(row.datum);
        setKalenderDatum(row.datum);
        setVisaValdaDagensPass(true);
      }}/>}
      <div className="vp-planner">
      <section className="mb-4 rounded-2xl border p-3 sm:p-4" style={{ background: 'var(--bg-card)', borderColor: 'var(--border)' }}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => väljMånad(bytMånad(kalenderDatum, -1))}
            className="flex h-10 w-10 items-center justify-center rounded-xl border text-lg font-semibold"
            aria-label="Föregående månad"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <ChevronLeft size={18}/>
          </button>
          <div className="text-center">
            <h2 className="text-base font-semibold capitalize" style={{ color: 'var(--text)' }}>{månadstitel(kalenderDatum)}</h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {visaTidigare
                ? `${kalenderPass.length} pass totalt`
                : `${kommandeBokade.length} pass · ${kommandeFörfrågningar.length} förfrågningar`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => väljMånad(bytMånad(kalenderDatum, 1))}
            className="flex h-10 w-10 items-center justify-center rounded-xl border text-lg font-semibold"
            aria-label="Nästa månad"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <ChevronRight size={18}/>
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>
          {['M', 'T', 'O', 'T', 'F', 'L', 'S'].map((dag, index) => <span key={`${dag}-${index}`} className="py-1">{dag}</span>)}
        </div>
        <div key={kalenderDatum.slice(0, 7)} className="vp-month mt-1 grid grid-cols-7 gap-1">
          {kalenderDagar(kalenderDatum).map((datum, index) => {
            const dagensPass = datum ? passPerDatum[datum] ?? [] : [];
            const harPass = dagensPass.length > 0;
            const harFörfrågan = dagensPass.some(p => ärFörfrågan(p, minVikarie?.id));
            const harBokat = dagensPass.some(p => !ärFörfrågan(p, minVikarie?.id));
            const vald = datum === valdDatum;
            const idag = datum === dagensDatum;

            return (
              <button
                key={datum ?? `tom-${index}`}
                type="button"
                disabled={!datum}
                onClick={() => {
                  if (!datum) return;
                  setValdDatum(datum);
                  setVisaValdaDagensPass((passPerDatum[datum] ?? []).length > 0);
                }}
                aria-pressed={vald}
                aria-label={datum ? formatDatum(datum) + (harBokat ? ', bokat' : '') + (harFörfrågan ? ', förfrågan' : '') : undefined}
                className="vp-day relative aspect-square rounded-xl border text-sm font-semibold transition disabled:opacity-0"
                style={{
                  background: vald
                    ? 'var(--blue)'
                    : harFörfrågan
                      ? 'color-mix(in srgb, var(--blue) 13%, var(--bg))'
                      : harPass
                        ? 'color-mix(in srgb, var(--blue) 9%, var(--bg))'
                        : 'var(--bg)',
                  borderColor: vald ? 'var(--blue)' : idag ? 'var(--blue)' : 'transparent',
                  color: vald ? '#fff' : 'var(--text)',
                }}
              >
                {datum ? Number(datum.slice(8, 10)) : ''}
                {harPass && (
                  <span className="absolute bottom-1 left-1/2 flex -translate-x-1/2 gap-1">
                    {harBokat && <span className="h-1.5 w-1.5 rounded-full" style={{ background: vald ? '#fff' : 'var(--blue)' }} />}
                    {harFörfrågan && <span className="h-1.5 w-1.5 rounded-full" style={{ background: vald ? '#fff' : '#f59e0b' }} />}
                  </span>
                )}
                {dagensPass.length > 1 && (
                  <span className="absolute right-1 top-1 text-[9px] leading-none" style={{ color: vald ? '#fff' : 'var(--blue)' }}>
                    {dagensPass.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="vp-key"><span>Bokat</span><span>Förfrågan</span></div>
      </section>

      {kalenderPass.length > 0 && (
        <section className="vp-agenda">
          <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold capitalize" style={{ color: 'var(--text)' }}>{formatDatum(valdDatum)}</h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {valdaDagensPass.length > 0
                ? `${valdaDagensPass.filter(p => !ärFörfrågan(p, minVikarie?.id)).length} pass · ${valdaDagensPass.filter(p => ärFörfrågan(p, minVikarie?.id)).length} förfrågningar`
                : 'Inga pass denna dag'}
            </p>
          </div>
          {valdaDagensPass.length > 0 ? (
            <button
              type="button"
              onClick={() => setVisaValdaDagensPass(v => !v)}
              aria-expanded={visaValdaDagensPass}
              className="shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold"
              style={{ borderColor: 'var(--border)', color: 'var(--blue)' }}
            >
              {visaValdaDagensPass ? 'Dölj' : 'Visa pass'}
            </button>
          ) : kommande.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                const nästa = kommande.find(p => p.datum >= valdDatum) ?? kommande[0];
                if (nästa) {
                  setValdDatum(nästa.datum);
                  setKalenderDatum(nästa.datum);
                  setVisaValdaDagensPass(true);
                }
              }}
              className="rounded-xl border px-3 py-2 text-xs font-semibold"
              style={{ borderColor: 'var(--border)', color: 'var(--blue)' }}
            >
              Nästa pass
            </button>
          ) : null}
        </div>

        {valdaDagensPass.length === 0 ? (
          <div className="mt-3 rounded-2xl border border-dashed px-4 py-8 text-center" style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              {kommande.length === 0 && !visaTidigare
                ? 'Du har inga kommande pass eller förfrågningar. Lägg gärna in tillgänglighet så kan admin hitta dig lättare.'
                : 'Välj en markerad dag i kalendern för att se pass.'}
            </p>
          </div>
        ) : (
          <div className="vp-fold" data-open={visaValdaDagensPass}>
          <div key={valdDatum} className="vp-daily mt-3 grid gap-3">
            {valdaDagensPass.map(p => (
              <PassKort
                key={p.id}
                pass={p}
                meddelanden={meddelandeAntal[p.id] ?? 0}
                vikarieId={minVikarie?.id}
                onClick={() => ärFörfrågan(p, minVikarie?.id) ? navigate('/vikarie') : öppnaPass(p)}
              />
            ))}
          </div>
          </div>
        )}
        {!visaTidigare && följandePass.length > 0 && (
          <div className="vp-upcoming">
            <h3>Kommande bokningar</h3>
            {följandePass.map(p => (
              <button key={p.id} onClick={() => öppnaPass(p)}>
                <span>{kortDatum(p.datum)}</span>
                <span>{p.tid_från.slice(0,5)}–{p.tid_till.slice(0,5)}</span>
                <span>{visaGruppInfo([p.grupp]).text}</span>
                <ChevronRight size={16}/>
              </button>
            ))}
          </div>
        )}
        </section>
      )}

      </div>
      {tidigare.length > 0 && !visaTidigare && (
        <p className="mb-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          {tidigare.length} tidigare pass i arkivet
        </p>
      )}

      {valtPass && (
        <VikariePassDialog onClose={() => { öppetPassId.current = null; setValtPass(null); }} confirmation={
          <Confirm
            öppen={avbokning === 'bekräfta'}
            farlig
            titel="Be om avbokning?"
            text={`Vill du be admin att avboka ditt pass ${formatDatum(valtPass.datum)} kl. ${valtPass.tid_från.slice(0, 5)}–${valtPass.tid_till.slice(0, 5)}? Du är fortfarande bokad tills admin har hanterat din förfrågan.`}
            bekräftaText="Skicka förfrågan"
            onBekräfta={beOmAvbokning}
            onAvbryt={() => setAvbokning('stängd')}
          />
        }>
            <h2 className="mb-1 font-semibold capitalize">{formatDatum(valtPass.datum)}</h2>
            <p className="mb-4 text-2xl font-bold">{valtPass.tid_från.slice(0,5)}–{valtPass.tid_till.slice(0,5)}</p>
            <div className="mb-4 grid gap-2 rounded-xl px-3 py-3 text-sm" style={{ background: 'var(--bg)' }}>
              {valtPass.personal?.namn && (
                <div className="flex justify-between gap-3">
                  <span style={{ color: 'var(--text-muted)' }}>Vikarierar för</span>
                  <span className="text-right font-semibold" style={{ color: 'var(--text)' }}>{visaKortNamn(valtPass.personal?.namn)}</span>
                </div>
              )}
              <div className="flex items-start justify-between gap-3">
                <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>{visaGruppInfo([valtPass.grupp]).etikett}</span>
                <span className="whitespace-pre-line text-right font-semibold" style={{ color: 'var(--text)' }}>{visaGruppInfo([valtPass.grupp]).text}</span>
              </div>
              {visaKommentar(valtPass.anteckning) && (
                <p className="pt-2 text-sm" style={{ color: 'var(--text)' }}>{visaKommentar(valtPass.anteckning)}</p>
              )}
            </div>

            {modalInfo && (
              <p role="status" className="mb-4 rounded-xl border px-3 py-2 text-sm" style={{ borderColor: 'rgba(34,197,94,0.45)', background: 'rgba(34,197,94,0.12)', color: 'var(--vp-green)' }}>
                {modalInfo}
              </p>
            )}

            {modalFel && (
              <p role="alert" className="mb-4 rounded-xl border px-3 py-2 text-sm" style={{ borderColor: 'rgba(239,68,68,0.45)', background: 'rgba(239,68,68,0.12)', color: 'var(--vp-red)' }}>
                {modalFel}
              </p>
            )}

            <section className="mb-4 rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Arbetad tid</p>
                  <p className="mt-1 text-sm font-semibold" style={{ color: 'var(--text)' }}>
                    {tidsändring?.status === 'vantar'
                      ? 'Förslag väntar på admin'
                      : tidsändring?.status === 'godkand'
                        ? 'Senaste förslaget godkändes'
                        : tidsändring?.status === 'avslagen'
                          ? 'Senaste förslaget avslogs'
                          : 'Behöver tiden korrigeras?'}
                  </p>
                  {tidsändring && (
                    <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                      Föreslagen tid: {tidsändring.foreslagen_tid_fran.slice(0, 5)}-{tidsändring.foreslagen_tid_till.slice(0, 5)}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setVisaTidsförslag(v => !v)}
                  aria-expanded={visaTidsförslag}
                  className="shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold"
                  style={{ borderColor: 'var(--border)', color: 'var(--blue)' }}
                >
                  {visaTidsförslag ? 'Stäng' : tidsändring?.status === 'vantar' ? 'Ändra förslag' : 'Föreslå ändring'}
                </button>
              </div>

              <div className="vp-fold" data-open={visaTidsförslag}>
                <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="min-w-0 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                      Från
                      <input
                        type="time"
                        value={föreslagenTidFrån}
                        onChange={e => setFöreslagenTidFrån(e.target.value)}
                        className="mt-1 block min-w-0 w-full rounded-lg border px-2 py-2 text-sm"
                        style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
                      />
                    </label>
                    <label className="min-w-0 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                      Till
                      <input
                        type="time"
                        value={föreslagenTidTill}
                        onChange={e => setFöreslagenTidTill(e.target.value)}
                        className="mt-1 block min-w-0 w-full rounded-lg border px-2 py-2 text-sm"
                        style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
                      />
                    </label>
                  </div>
                  <textarea
                    value={tidsändringsAnledning}
                    onChange={e => setTidsändringsAnledning(e.target.value)}
                    rows={2}
                    maxLength={300}
                    placeholder="Kort anledning, exempelvis arbetade över eller började senare."
                    className="mt-2 w-full rounded-lg border px-3 py-2 text-sm"
                    style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
                  />
                  <button
                    type="button"
                    onClick={skickaTidsförslag}
                    disabled={sparar}
                    className="mt-2 w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                    style={{ background: 'var(--blue)' }}
                  >
                    {sparar ? 'Skickar...' : 'Skicka för godkännande'}
                  </button>
                </div>
              </div>
            </section>

            {ärPassPasserat(valtPass) || avbokning === 'skickad' ? (
              <p className="vp-muted mb-4">{ärPassPasserat(valtPass) ? 'Passet är arkiverat' : 'Avbokningsförfrågan skickad'}</p>
            ) : (
              <button type="button" className="vp-cancel-request" disabled={sparar}
                onClick={() => setAvbokning('bekräfta')}>
                <CalendarX2 size={16}/> Be om avbokning
              </button>
            )}

            <section className="mb-4 rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}>
              <p className="mb-2 text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Bilagor</p>
              {bilagor.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Inga bilagor till passet.</p>
              ) : (
                <div className="space-y-2">
                  {bilagor.map(bilaga => (
                    <button
                      key={bilaga.id}
                      type="button"
                      onClick={() => öppnaBilaga(bilaga)}
                      className="w-full rounded-lg border px-3 py-2 text-left"
                      style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
                    >
                      <span className="block truncate text-sm font-semibold" style={{ color: 'var(--text)' }}>{bilaga.filnamn}</span>
                      <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>
                        {filstorlekText(bilaga.storlek) || 'Bilaga'} · Öppna
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <h3 className="mb-2 font-semibold">Meddelanden</h3>
            <div className="mb-4 space-y-2">
              {meddelanden.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Inga meddelanden ännu.</p>
              ) : meddelanden.map(m => (
                <div key={m.id} className="rounded-xl border px-3 py-2 text-sm" style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}>
                  <div className="mb-1 flex justify-between gap-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <span>{meddelandeAvsandareNamn(m)}</span>
                    <span>{new Date(m.created_at).toLocaleString('sv-SE')}</span>
                  </div>
                  <p style={{ color: 'var(--text)' }}>{m.meddelande}</p>
                </div>
              ))}
            </div>

            <textarea
              value={nyttMeddelande}
              onChange={e => setNyttMeddelande(e.target.value)}
              rows={3}
              placeholder="Skriv meddelande till admin. Undvik känsliga uppgifter."
              className="mb-2 w-full rounded-xl border px-3 py-2 text-sm"
              style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
            />
            <button
              onClick={skickaMeddelande}
              disabled={sparar || !nyttMeddelande.trim()}
              className="w-full rounded-xl px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
              style={{ background: 'var(--blue)' }}
            >
              {sparar ? 'Skickar...' : 'Skicka meddelande'}
            </button>
        </VikariePassDialog>
      )}
    </div>
  );
}
