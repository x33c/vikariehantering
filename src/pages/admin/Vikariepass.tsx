import { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { passApi, historikApi, vikariApi, notisApi, personalApi, frånvaroApi, passmeddelandeApi, passTidsändringApi, passbilagaApi } from '../../lib/api';
import type { Bemanning, Frånvaro, PassStatus, Vikarie, Passhistorik, Personal, VikarieTillgänglighet, Schemarad, Passmeddelande, PassTidsändring, PassBilaga } from '../../types';
import { PASS_STATUS_LABELS, PASS_STATUS_COLORS, HÄNDELSE_LABELS } from '../../types';
import { Button, Input, Select, TomtTillstånd, LaddaSida, StatusBadge, Alert, Modal, Confirm } from '../../components/ui';
import { useRealtimeRefresh } from '../../hooks/useRealtimeRefresh';
import { supabase } from '../../lib/supabase';
import { absenceSuggestions } from '../../lib/absenceSuggestions';
import { useDeclinedShifts, declineText, confirmDeclines } from '../../hooks/useDeclinedShifts';
import { CopyShiftsModal } from '../../components/CopyShiftsModal';
import { SwapShiftsModal } from '../../components/SwapShiftsModal';
import { MobilePlanningDay, usePlanningDay } from '../../components/MobilePlanningDay';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { subscribeShiftUpdates } from '../../lib/shiftEvents';

const ALLA_STATUSAR: PassStatus[] = ['obokat', 'notifierat', 'bokat', 'bekräftat', 'avbokat'];
const STANDARD_TID_FRÅN = '08:00';
const STANDARD_TID_TILL = '16:30';

function bokningskrockar(bokningar: Bemanning[], passId: string, från: string, till: string) {
  const krockar: Record<string, Bemanning> = {};
  for (const bokning of bokningar) {
    if (bokning.vikarie_id && bokning.id !== passId &&
        från.slice(0, 5) < bokning.tid_till.slice(0, 5) && till.slice(0, 5) > bokning.tid_från.slice(0, 5)) {
      krockar[bokning.vikarie_id] = bokning;
    }
  }
  return krockar;
}
type SnabbFilterTyp = 'alla' | 'atgard' | 'lediga' | 'bokade' | 'ej_publicerade' | 'arkiv';

const SNABBFILTER: { id: SnabbFilterTyp; label: string }[] = [
  { id: 'atgard', label: 'Att göra' },
  { id: 'alla', label: 'Alla' },
  { id: 'lediga', label: 'Lediga' },
  { id: 'bokade', label: 'Bokade' },
  { id: 'ej_publicerade', label: 'Ej publicerade' },
  { id: 'arkiv', label: 'Arkiv' },
];

const SYNLIGA_SNABBFILTER_KEY = 'bemanning_synliga_snabbfilter_v1';
const LASTA_DAGAR_KEY = 'bemanning_lasta_dagar_v1';

function minuter(tid?: string | null) {
  const [h, m] = (tid?.slice(0, 5) ?? '00:00').split(':').map(Number);
  return h * 60 + m;
}

function isoDatum(datum: Date) {
  return datum.toISOString().slice(0, 10);
}

function veckaStartIso(datum: string) {
  const d = new Date(`${datum}T12:00:00`);
  const veckodag = d.getDay() || 7;
  d.setDate(d.getDate() - veckodag + 1);
  return isoDatum(d);
}

function läggTillDagarIso(datum: string, dagar: number) {
  const d = new Date(`${datum}T12:00:00`);
  d.setDate(d.getDate() + dagar);
  return isoDatum(d);
}

function standardVeckaStartIso() {
  const idag = new Date();
  const veckodag = idag.getDay();

  if (veckodag === 6 || veckodag === 0) {
    const nastaMandag = new Date(idag);
    nastaMandag.setDate(idag.getDate() + (veckodag === 6 ? 2 : 1));
    return isoDatum(nastaMandag);
  }

  return veckaStartIso(isoDatum(idag));
}

function lasLastaDagar() {
  if (typeof window === 'undefined') return new Set<string>();

  try {
    const sparade = window.localStorage.getItem(LASTA_DAGAR_KEY);
    const datum = sparade ? (JSON.parse(sparade) as string[]) : [];
    return new Set(datum.filter(Boolean));
  } catch {
    return new Set<string>();
  }
}

function datumIntervall(start: string, slut: string) {
  const datum: string[] = [];
  const aktuell = new Date(`${start}T12:00:00`);
  const sista = new Date(`${slut}T12:00:00`);

  while (aktuell <= sista) {
    datum.push(isoDatum(aktuell));
    aktuell.setDate(aktuell.getDate() + 1);
  }

  return datum;
}

function datumSegment(datum: string[]) {
  const sorterade = [...datum].sort();
  const segment: Array<{ start: string; slut: string }> = [];

  for (const dag of sorterade) {
    const senaste = segment[segment.length - 1];
    if (!senaste || läggTillDagarIso(senaste.slut, 1) !== dag) {
      segment.push({ start: dag, slut: dag });
    } else {
      senaste.slut = dag;
    }
  }

  return segment;
}

function kortVeckodag(datum: string) {
  return new Date(`${datum}T12:00:00`).toLocaleDateString('sv-SE', {
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
  });
}

function PeriodIkon({ typ }: { typ: 'föregående' | 'idag' | 'nästa' }) {
  if (typ === 'idag') {
    return (
      <svg aria-hidden="true" className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none">
        <rect x="4" y="5" width="16" height="15" rx="2.5" stroke="currentColor" strokeWidth="2" />
        <path d="M8 3v4M16 3v4M4 10h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none">
      <path
        d={typ === 'föregående' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'}
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function veckonummer(datum: string) {
  const d = new Date(`${datum}T12:00:00`);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const vecka1 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d.getTime() - vecka1.getTime()) / 86400000 - 3 + ((vecka1.getDay() + 6) % 7)) / 7);
}


function ärPassPasserat(pass: { datum: string; tid_till: string }) {
  const sluttid = pass.tid_till?.slice(0, 5) || '23:59';
  return new Date(`${pass.datum}T${sluttid}:00`).getTime() < Date.now();
}

function ärGruppPasserad(grupp: { pass: Array<{ datum: string; tid_till: string }> }) {
  return grupp.pass.length > 0 && grupp.pass.every(ärPassPasserat);
}

function tomTillNull(value?: string | null) {
  return value && value.trim() ? value : null;
}

function veckodagarFörVecka(start: string) {
  const bas = new Date(`${start}T12:00:00`);
  const dag = bas.getDay() || 7;
  bas.setDate(bas.getDate() - dag + 1);

  return Array.from({ length: 5 }, (_, i) => {
    const d = new Date(bas);
    d.setDate(bas.getDate() + i);
    return d.toISOString().slice(0, 10);
  });
}

function veckodagFörDatum(datum: string) {
  return new Date(`${datum}T12:00:00`).getDay();
}

function hittaTillgänglighetFörDatum(poster: VikarieTillgänglighet[], datum: string) {
  const specifik = poster.find(t => t.datum === datum);
  if (specifik) return specifik;

  const veckodag = veckodagFörDatum(datum);
  return poster.find(t => t.återkommande && t.veckodag === veckodag) ?? null;
}

function väntandeFörfrågningar(pass: Bemanning) {
  return (pass.förfrågningar ?? []).filter(f => f.status === 'vantar');
}

function harVäntandeFörfråganTill(pass: Bemanning, vikarieId?: string | null) {
  if (!vikarieId) return false;
  return väntandeFörfrågningar(pass).some(f => f.vikarie_id === vikarieId);
}

function ärAvbokningsförfrågan(meddelande?: string | null) {
  const text = (meddelande ?? '').toLowerCase();
  return text.includes('avboka') || text.includes('avbokning');
}

function notisFelText(error: unknown) {
  if (!error) return 'Okänt fel.';
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && 'message' in error) return String((error as { message?: unknown }).message);
  return String(error);
}

function filstorlekText(bytes?: number | null) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}


interface Passgrupp {
  personal_id: string;
  personalNamn: string;
  arbetslagNamn?: string;
  datum: string;
  pass: Bemanning[];
}

function arbetslagSortIndex(value?: string | null) {
  const text = (value ?? '').toLowerCase().replace(/\s+/g, '');

  if (!text) return 99;
  if (text.includes('fsk') || text.includes('förskole') || text.includes('forskole')) return 0;
  if (text.includes('prest') || text.includes('PREST')) return 7;

  const match = text.match(/(?:åk\.?|ak\.?)?([1-6])/) ?? text.match(/^([1-6])/);
  return match ? Number(match[1]) : 99;
}

function passgruppSortIndex(grupp: Passgrupp) {
  const passGruppIndex = grupp.pass
    .map((p) => arbetslagSortIndex(p.grupp))
    .reduce((bäst, index) => Math.min(bäst, index), 99);

  if (passGruppIndex !== 99) return passGruppIndex;

  const fallbackIndex = [
    grupp.arbetslagNamn,
    ...grupp.pass.map((p) => p.personal?.arbetslag?.namn),
  ].reduce((bäst, värde) => Math.min(bäst, arbetslagSortIndex(värde)), 99);

  return fallbackIndex;
}

function sorteraPassgrupper(a: Passgrupp, b: Passgrupp, fallandeDatum = false) {
  const datumSort = fallandeDatum ? b.datum.localeCompare(a.datum) : a.datum.localeCompare(b.datum);
  if (datumSort !== 0) return datumSort;

  return (
    passgruppSortIndex(a) - passgruppSortIndex(b) ||
    a.personalNamn.localeCompare(b.personalNamn, 'sv') ||
    minuter(a.pass[0]?.tid_från) - minuter(b.pass[0]?.tid_från)
  );
}

function grupperaPasser(pass: Bemanning[]): Passgrupp[] {
  const grupper = new Map<string, Passgrupp>();
  for (const p of pass) {
    const nyckel = `${p.personal_id ?? p.id}_${p.datum}`;
    if (!grupper.has(nyckel)) {
      grupper.set(nyckel, {
        personal_id: p.personal_id ?? p.id,
        personalNamn: p.personal?.namn ?? 'Fristående pass',
        arbetslagNamn: p.personal?.arbetslag?.namn,
        datum: p.datum,
        pass: [],
      });
    }
    grupper.get(nyckel)!.pass.push(p);
  }
  return [...grupper.values()].sort((a, b) =>
    a.datum !== b.datum ? a.datum.localeCompare(b.datum) : a.personalNamn.localeCompare(b.personalNamn)
  );
}

function meddelandeAvsandareNamn(m: Passmeddelande, fallbackVikarie?: string | null) {
  const namn = m.avsandare?.namn ?? m.avsandare?.epost;
  if (namn) return m.avsandare_roll === 'admin' ? `Admin: ${namn}` : namn;
  return m.avsandare_roll === 'admin' ? 'Admin' : fallbackVikarie ?? 'Vikarie';
}

function notisHistorikText(metadata: Record<string, unknown>) {
  const mottagare = typeof metadata.notis_mottagare === 'string' && metadata.notis_mottagare.trim()
    ? ` till ${metadata.notis_mottagare}`
    : '';
  const meddelande = typeof metadata.notis_meddelande === 'string' && metadata.notis_meddelande.trim()
    ? `: ${metadata.notis_meddelande}`
    : '';

  if (metadata.notis_skickad === true || metadata.notifiering === 'skickad') {
    return `Notis skickad${mottagare}${meddelande}`;
  }

  if (metadata.notis_skickad === false || metadata.notifiering === 'misslyckades') {
    const fel = typeof metadata.notis_fel === 'string' && metadata.notis_fel.trim()
      ? ` (${metadata.notis_fel})`
      : '';
    return `Notis misslyckades${mottagare}${fel}${meddelande}`;
  }

  return null;
}

import { activeWithdrawals, isPamoja, pamojaName } from '../../lib/withdrawalReport';
function historikText(h: Passhistorik, vikarier: Vikarie[] = []) {
  const metadata = h.metadata ?? {};
  if (metadata.åtgärd === 'pamoja_namn') return metadata.vikarie_namn ? `Namn i utskicket: ${metadata.vikarie_namn} (Pamoja)` : 'Tog bort Pamoja-namnet i utskicket';
  if (metadata.tyst_markering) return `${metadata.åtgärd === 'struken_tillfragad' ? 'Strök' : 'Ångrade strykning av'} tillfrågad vikarie i utskicket: ${metadata.vikarie_namn} (utan notis)`;
  if (metadata.åtgärd === 'bytte_vikarier_mellan_pass') {
    const oldName = metadata.tidigare_vikarie_id ? vikarier.find(v => v.id === metadata.tidigare_vikarie_id)?.namn ?? 'Tidigare vikarie' : 'Obokat';
    const newName = metadata.vikarie_id ? vikarier.find(v => v.id === metadata.vikarie_id)?.namn ?? 'Ny vikarie' : 'Obokat';
    return `Byte mellan två pass: ${oldName} → ${newName}`;
  }
  if (h.händelse === 'pass_avbokat') {
    if (metadata.åtgärd === 'datastadning') return 'Pass arkiverat via Datastädning';
    if (metadata.åtgärd === 'arkiverad_från_bemanning') return 'Pass arkiverat via flerval i Bemanning';
  }
  if (metadata.åtgärd === 'avbokade_pass') return 'Pass arkiverat från passdetaljer';
  if (metadata.åtgärd === 'återöppnade_pass') return 'Pass återöppnat som obokat';
  if (metadata.åtgärd === 'tidsändring_föreslagen') {
    const namn = String(metadata.vikarie_namn ?? 'Vikarien');
    const från = `${String(metadata.tidigare_tid_från ?? '')}-${String(metadata.tidigare_tid_till ?? '')}`;
    const till = `${String(metadata.föreslagen_tid_från ?? '')}-${String(metadata.föreslagen_tid_till ?? '')}`;
    return `${namn} föreslog tidsändring: ${från} -> ${till}`;
  }
  if (metadata.åtgärd === 'tidsändring_godkänd') {
    return `Tidsförslag godkänt: ${String(metadata.tid_från ?? '')}-${String(metadata.tid_till ?? '')}`;
  }
  if (metadata.åtgärd === 'tidsändring_avslagen') {
    return `Tidsförslag avslogs: ${String(metadata.föreslagen_tid_från ?? '')}-${String(metadata.föreslagen_tid_till ?? '')}`;
  }
  const vikarieId = typeof metadata.vikarie_id === 'string' ? metadata.vikarie_id : null;
  const uppslagetVikarieNamn = vikarieId ? vikarier.find(v => v.id === vikarieId)?.namn ?? null : null;
  const vikarieNamn = typeof metadata.vikarie_namn === 'string' ? metadata.vikarie_namn : uppslagetVikarieNamn;
  const profilNamn = h.utförd_av_profil?.namn ?? h.utförd_av_profil?.epost ?? null;
  const tillfrågad = typeof metadata.tillfrågad_vikarie_namn === 'string'
    ? metadata.tillfrågad_vikarie_namn
    : vikarieNamn ?? profilNamn;

  if (metadata.åtgärd === 'registrerade_aterbud') {
    return `Återbud registrerat${vikarieNamn ? `: ${vikarieNamn}` : ''}. Passet behöver en ersättare.`;
  }

  if (h.händelse === 'vikarie_borttagen' && metadata.svar === 'nej') {
    return tillfrågad ? `Vikarie tackade nej: ${tillfrågad}` : 'Vikarie tackade nej';
  }

  if (h.händelse === 'vikarie_bokat' && metadata.svar === 'ja') {
    return tillfrågad ? `Vikarie tackade ja: ${tillfrågad}` : 'Vikarie tackade ja';
  }

  if (h.händelse === 'vikarie_notifierat') {
    return tillfrågad ? `Förfrågan skickad till ${tillfrågad}` : 'Förfrågan skickad';
  }

  if (h.händelse === 'pass_uppdaterat' && metadata['åtgärd'] === 'ändrade_exkluderingar') {
    const namn = typeof metadata.exkluderade_vikarier === 'string' && metadata.exkluderade_vikarier.trim()
      ? metadata.exkluderade_vikarier
      : 'inga vikarier';
    return `Synlighet ändrad: dolt för ${namn}`;
  }

  if (h.händelse === 'pass_uppdaterat' && metadata['åtgärd'] === 'tog_tillbaka_förfrågan') {
    return vikarieNamn ? `Förfrågan togs tillbaka från ${vikarieNamn}` : 'Förfrågan togs tillbaka';
  }

  if (h.händelse === 'pass_uppdaterat' && metadata['åtgärd'] === 'ändrade_grupp') {
    const tidigare = typeof metadata.tidigare_grupp === 'string' && metadata.tidigare_grupp.trim() ? metadata.tidigare_grupp : 'Ingen grupp';
    const ny = typeof metadata.grupp === 'string' && metadata.grupp.trim() ? metadata.grupp : 'Ingen grupp';
    const notisText = notisHistorikText(metadata);
    const text = `Grupp ändrad: ${tidigare} -> ${ny}`;
    return notisText ? `${text} · ${notisText}` : text;
  }

  if (h.händelse === 'pass_uppdaterat' && metadata['åtgärd'] === 'ändrade_ersatt_personal') {
    const tidigare = typeof metadata.tidigare_personal === 'string' && metadata.tidigare_personal.trim() ? metadata.tidigare_personal : 'Fristående pass';
    const ny = typeof metadata.personal === 'string' && metadata.personal.trim() ? metadata.personal : 'Fristående pass';
    const notisText = notisHistorikText(metadata);
    const text = `Ersätter ändrad: ${tidigare} -> ${ny}`;
    return notisText ? `${text} · ${notisText}` : text;
  }

  const bastext = HÄNDELSE_LABELS[h.händelse] ?? h.händelse.replace(/_/g, ' ');
  const notisText = notisHistorikText(metadata);
  return notisText ? `${bastext} · ${notisText}` : bastext;
}

function PassDetaljer({ pass, vikarier, personal, dagLast = false, isLocked, onSwapSaved, onStäng, onUppdaterad, onRaderad }: {
  pass: Bemanning;
  vikarier: Vikarie[];
  personal: Personal[];
  dagLast?: boolean;
  isLocked: (date: string) => boolean;
  onSwapSaved: () => void;
  onStäng: () => void;
  onUppdaterad: (p: Bemanning) => void;
  onRaderad: (id: string) => void;
}) {
  const [historik, setHistorik] = useState<Passhistorik[]>([]);
  const [swapOpen, setSwapOpen] = useState(false);
  const declined = useDeclinedShifts([pass.datum]);
  const [återbudRegistrerat, setÅterbudRegistrerat] = useState(false);
  useEffect(() => { setÅterbudRegistrerat(false); }, [pass.id]);
  const [valdVikarieId, setValdVikarieId] = useState(pass.vikarie_id ?? pass.riktad_till_vikarie_id ?? '');
  const [tidFrån, setTidFrån] = useState(pass.tid_från.slice(0, 5));
  const [tidTill, setTidTill] = useState(pass.tid_till.slice(0, 5));
  const [grupp, setGrupp] = useState(pass.grupp ?? '');
  const [valdPersonalId, setValdPersonalId] = useState(pass.personal_id ?? '');
  const [personalSök, setPersonalSök] = useState('');
  const [laddar, setLaddar] = useState(true);
  const [fel, setFel] = useState('');
  const [sparar, setSparar] = useState(false);
  const [meddelanden, setMeddelanden] = useState<Passmeddelande[]>([]);
  const [dagensBokningar, setDagensBokningar] = useState<Bemanning[]>([]);
  const bokadeVikarier = bokningskrockar(dagensBokningar, pass.id, tidFrån, tidTill);
  const [tillgMap, setTillgMap] = useState<Record<string, VikarieTillgänglighet | null>>({});
  const [nyttMeddelande, setNyttMeddelande] = useState('');
  const [skickarMeddelande, setSkickarMeddelande] = useState(false);
  const [visaHistorik, setVisaHistorik] = useState(false);
  const [visaAllaVikarier, setVisaAllaVikarier] = useState(false);
  const [vikarieSök, setVikarieSök] = useState('');
  const [exkluderadeVikarieIds, setExkluderadeVikarieIds] = useState<Set<string>>(new Set());
  const [exkluderingSök, setExkluderingSök] = useState('');
  const [spararExkluderingar, setSpararExkluderingar] = useState(false);
  const [visaExkluderingar, setVisaExkluderingar] = useState(false);
  const [matchandeFrånvaro, setMatchandeFrånvaro] = useState<Frånvaro | null>(null);
  const [tidsändringsförslag, setTidsändringsförslag] = useState<PassTidsändring | null>(null);
  const [beslutarTidsändring, setBeslutarTidsändring] = useState(false);
  const [skickaNotis, setSkickaNotis] = useState(true);
  const [bilagor, setBilagor] = useState<PassBilaga[]>(pass.bilagor ?? []);
  const [laddarUppBilaga, setLaddarUppBilaga] = useState(false);
  const [draggarBilaga, setDraggarBilaga] = useState(false);

  useEffect(() => {
    setTidFrån(pass.tid_från.slice(0, 5));
    setTidTill(pass.tid_till.slice(0, 5));
    setGrupp(pass.grupp ?? '');
    setValdPersonalId(pass.personal_id ?? '');
  }, [pass.id, pass.tid_från, pass.tid_till, pass.grupp, pass.personal_id]);

  useEffect(() => {
    setValdVikarieId(pass.vikarie_id ?? pass.riktad_till_vikarie_id ?? '');
  }, [pass.id, pass.vikarie_id, pass.riktad_till_vikarie_id]);

  async function laddaHistorikFörPass() {
    const res = await historikApi.listaFörPass(pass.id);
    setHistorik((res.data ?? []) as Passhistorik[]);
  }

  async function laddaExkluderingar() {
    const res = await passApi.listaExkluderingar(pass.id);
    const ids = (res.data ?? []).map((rad: { vikarie_id: string }) => rad.vikarie_id);
    setExkluderadeVikarieIds(new Set(ids));
  }

  useEffect(() => {
    async function laddaPassdata() {
      const [historikRes, meddelandeRes, tidsändringsRes, bilagorRes] = await Promise.all([
        historikApi.listaFörPass(pass.id),
        passmeddelandeApi.lista(pass.id),
        passTidsändringApi.listaFörPass(pass.id),
        passbilagaApi.lista(pass.id),
      ]);
      setHistorik((historikRes.data ?? []) as Passhistorik[]);
      setMeddelanden((meddelandeRes.data ?? []) as Passmeddelande[]);
      const förslag = (tidsändringsRes.data ?? []) as PassTidsändring[];
      setTidsändringsförslag(förslag.find(rad => rad.status === 'vantar') ?? förslag[0] ?? null);
      setBilagor((bilagorRes.data ?? []) as PassBilaga[]);
      if (bilagorRes.error) setFel('Bilagorna kunde inte hämtas. Kontrollera att bilagefunktionen är aktiverad i Supabase.');
      await laddaExkluderingar();
      setLaddar(false);
    }
    laddaPassdata();
  }, [pass.id]);

  useEffect(() => {
    let aktiv = true;

    async function laddaMatchandeFrånvaro() {
      if (!pass.personal_id) {
        setMatchandeFrånvaro(null);
        return;
      }

      const res = await frånvaroApi.hämtaFörPersonalDatum(pass.personal_id, pass.datum);
      if (!aktiv) return;
      setMatchandeFrånvaro((res.data ?? null) as Frånvaro | null);
    }

    laddaMatchandeFrånvaro();
    return () => { aktiv = false; };
  }, [pass.personal_id, pass.datum]);

  useEffect(() => {
    let aktiv = true;
    async function laddaBokade() {
      const res = await passApi.lista({ datumFrån: pass.datum, datumTill: pass.datum, status: ["bokat", "bekräftat"] });
      if (aktiv) setDagensBokningar((res.data ?? []) as Bemanning[]);
    }

    laddaBokade();
    return () => { aktiv = false; };
  }, [pass.datum, pass.id, pass.tid_från, pass.tid_till]);

  async function notifieraBokadVikarieOmPassÄndrats(data: Partial<Bemanning>) {
    const målVikarieId = typeof data.vikarie_id === 'string' ? data.vikarie_id : pass.vikarie_id;
    const målStatus = (data.status ?? pass.status) as PassStatus;
    const blirBokat = målStatus === 'bokat' || målStatus === 'bekräftat';
    const varBokat = !!pass.vikarie_id && (pass.status === 'bokat' || pass.status === 'bekräftat');
    const ändrarRelevant =
      'datum' in data ||
      'tid_från' in data ||
      'tid_till' in data ||
      'status' in data ||
      'publicerad' in data ||
      'grupp' in data ||
      'personal_id' in data ||
      'vikarie_id' in data;

    if (!målVikarieId || !blirBokat || !ändrarRelevant) return {};

    const vikarieNamn = vikarier.find(v => v.id === målVikarieId)?.namn ?? 'vikarien';
    const ärNyBokning = !varBokat || målVikarieId !== pass.vikarie_id;
    const ändringar: string[] = [];

    if (!ärNyBokning && 'grupp' in data && (data.grupp ?? '') !== (pass.grupp ?? '')) {
      ändringar.push(`Grupp ändrad: ${pass.grupp || 'Ingen grupp'} -> ${data.grupp || 'Ingen grupp'}`);
    }

    if (!ärNyBokning && 'personal_id' in data && (data.personal_id ?? '') !== (pass.personal_id ?? '')) {
      const nyPersonal = data.personal_id ? personal.find(p => p.id === data.personal_id)?.namn ?? 'vald personal' : 'Fristående pass';
      ändringar.push(`Ersätter ändrad: ${pass.personal?.namn ?? 'Fristående pass'} -> ${nyPersonal}`);
    }

    if (!ärNyBokning && typeof data.datum === 'string' && data.datum !== pass.datum) {
      ändringar.push(`Datum ändrat: ${pass.datum} -> ${data.datum}`);
    }

    const gammalStart = pass.tid_från.slice(0, 5);
    const gammaltSlut = pass.tid_till.slice(0, 5);
    const nyStart = (data.tid_från ?? pass.tid_från).slice(0, 5);
    const nyttSlut = (data.tid_till ?? pass.tid_till).slice(0, 5);

    if (!ärNyBokning && (nyStart !== gammalStart || nyttSlut !== gammaltSlut)) {
      if (nyStart !== gammalStart && nyttSlut !== gammaltSlut) {
        ändringar.push(`Tid ändrad: ${gammalStart}-${gammaltSlut} -> ${nyStart}-${nyttSlut}`);
      } else if (nyStart !== gammalStart) {
        ändringar.push(`Starttid ändrad: ${gammalStart} -> ${nyStart}`);
      } else {
        ändringar.push(`Sluttid ändrad: ${gammaltSlut} -> ${nyttSlut}`);
      }
    }

    if (!ärNyBokning && data.status === 'avbokat' && pass.status !== 'avbokat') {
      ändringar.push('Passet avbokades');
    }

    if (!ärNyBokning && 'publicerad' in data && data.publicerad !== pass.publicerad) {
      ändringar.push(data.publicerad ? 'Passet publicerades' : 'Passet doldes');
    }

    const meddelande = ärNyBokning
      ? 'Du har bokats på passet.'
      : ändringar.length > 0
        ? ändringar.join(' · ')
        : 'Passet har uppdaterats.';

    try {
      const { error } = await notisApi.skickaMeddelandeNotifiering(pass.id, 'admin', meddelande);
      return {
        notis_skickad: !error,
        notifiering: error ? 'misslyckades' : 'skickad',
        notis_typ: ärNyBokning ? 'ny_bokning' : 'pass_uppdaterat',
        notis_mottagare: vikarieNamn,
        notis_meddelande: meddelande,
        notis_fel: error?.message ?? null,
      };
    } catch (error) {
      return {
        notis_skickad: false,
        notifiering: 'misslyckades',
        notis_typ: ärNyBokning ? 'ny_bokning' : 'pass_uppdaterat',
        notis_mottagare: vikarieNamn,
        notis_meddelande: meddelande,
        notis_fel: error instanceof Error ? error.message : String(error),
      };
    }
  }


  async function uppdateraPass(data: Partial<Bemanning>, historik: Record<string, unknown>) {
    setSparar(true);
    setFel('');

    const res = await passApi.uppdatera(pass.id, data as any);

    if (res.error) {
      setSparar(false);
      setFel(res.error.message.includes('dubbelbokad') || res.error.message.includes('redan bokad') ? 'Vikarien är redan bokad på ett pass som överlappar denna tid.' : res.error.message);
      return false;
    }

    const notisMetadata = await notifieraBokadVikarieOmPassÄndrats(data);

    await historikApi.skapa(pass.id, 'pass_uppdaterat', { ...historik, ...notisMetadata });
    await laddaHistorikFörPass();

    setSparar(false);
    const uppdateradPersonal = 'personal_id' in data
      ? personal.find(p => p.id === data.personal_id)
      : pass.personal;

    onUppdaterad({ ...pass, ...res.data, personal: uppdateradPersonal,
      frånvaro: data.frånvaro_id === null ? undefined : pass.frånvaro });
    return true;
  }

  async function godkännTidsändring() {
    if (!tidsändringsförslag || tidsändringsförslag.status !== 'vantar') return;

    const nyFrån = tidsändringsförslag.foreslagen_tid_fran.slice(0, 5);
    const nyTill = tidsändringsförslag.foreslagen_tid_till.slice(0, 5);
    setBeslutarTidsändring(true);

    const ok = await uppdateraPass(
      { tid_från: nyFrån, tid_till: nyTill } as Partial<Bemanning>,
      {
        åtgärd: 'tidsändring_godkänd',
        tidsändrings_id: tidsändringsförslag.id,
        vikarie_id: tidsändringsförslag.vikarie_id,
        tid_från: nyFrån,
        tid_till: nyTill,
      }
    );

    if (!ok) {
      setBeslutarTidsändring(false);
      return;
    }

    const beslut = await passTidsändringApi.besluta(tidsändringsförslag.id, 'godkand');
    if (beslut.error) {
      setFel(`Passet uppdaterades, men förslaget kunde inte markeras som godkänt: ${beslut.error.message}`);
      setBeslutarTidsändring(false);
      return;
    }

    const text = `Ditt förslag på ny arbetstid godkändes. Passet är nu ${nyFrån}-${nyTill}.`;
    await passmeddelandeApi.skapa(pass.id, text, 'admin');
    setTidsändringsförslag(beslut.data as PassTidsändring);
    const meddelandeRes = await passmeddelandeApi.lista(pass.id);
    setMeddelanden((meddelandeRes.data ?? []) as Passmeddelande[]);
    setBeslutarTidsändring(false);
  }

  async function avslåTidsändring() {
    if (!tidsändringsförslag || tidsändringsförslag.status !== 'vantar') return;

    setBeslutarTidsändring(true);
    setFel('');
    const beslut = await passTidsändringApi.besluta(tidsändringsförslag.id, 'avslagen');
    if (beslut.error) {
      setFel(beslut.error.message);
      setBeslutarTidsändring(false);
      return;
    }

    const föreslagenTid = `${tidsändringsförslag.foreslagen_tid_fran.slice(0, 5)}-${tidsändringsförslag.foreslagen_tid_till.slice(0, 5)}`;
    const text = `Ditt förslag på arbetstid ${föreslagenTid} avslogs. Passets tid är fortfarande ${pass.tid_från.slice(0, 5)}-${pass.tid_till.slice(0, 5)}.`;
    await Promise.all([
      passmeddelandeApi.skapa(pass.id, text, 'admin'),
      notisApi.skickaMeddelandeNotifiering(pass.id, 'admin', text),
      historikApi.skapa(pass.id, 'pass_uppdaterat', {
        åtgärd: 'tidsändring_avslagen',
        tidsändrings_id: tidsändringsförslag.id,
        vikarie_id: tidsändringsförslag.vikarie_id,
        föreslagen_tid_från: tidsändringsförslag.foreslagen_tid_fran.slice(0, 5),
        föreslagen_tid_till: tidsändringsförslag.foreslagen_tid_till.slice(0, 5),
      }, tidsändringsförslag.anledning),
    ]);

    setTidsändringsförslag(beslut.data as PassTidsändring);
    const [meddelandeRes] = await Promise.all([
      passmeddelandeApi.lista(pass.id),
      laddaHistorikFörPass(),
    ]);
    setMeddelanden((meddelandeRes.data ?? []) as Passmeddelande[]);
    setBeslutarTidsändring(false);
  }

  async function sparaTider() {
    if (!tidFrån || !tidTill || tidFrån >= tidTill) {
      setFel('Ange en giltig start- och sluttid.');
      return;
    }

    await uppdateraPass(
      { tid_från: tidFrån, tid_till: tidTill } as Partial<Bemanning>,
      { åtgärd: 'ändrade_tider', tid_från: tidFrån, tid_till: tidTill }
    );
  }

  async function sparaPassÄndringar() {
    if (!tidFrån || !tidTill || tidFrån >= tidTill) {
      setFel('Ange en giltig start- och sluttid.');
      return false;
    }

    if (!harPassÄndringar) return true;

    const data: Partial<Bemanning> = {};
    const historik: Record<string, unknown> = {
      åtgärd: gruppÄndrad && tiderÄndrade ? 'ändrade_passdetaljer' : gruppÄndrad ? 'ändrade_grupp' : 'ändrade_tider',
    };

    if (gruppÄndrad) {
      data.grupp = normaliseradGrupp || null;
      historik.grupp = normaliseradGrupp || null;
      historik.gammal_grupp = pass.grupp ?? null;
    }

    if (tiderÄndrade) {
      data.tid_från = tidFrån;
      data.tid_till = tidTill;
      historik.tid_från = tidFrån;
      historik.tid_till = tidTill;
    }

    return uppdateraPass(data, historik);
  }

  async function sparaGrupp() {
    const nyGrupp = grupp.trim() || null;
    const gammalGrupp = pass.grupp ?? null;

    if ((nyGrupp ?? '') === (gammalGrupp ?? '')) return;

    await uppdateraPass(
      { grupp: nyGrupp } as Partial<Bemanning>,
      {
        åtgärd: 'ändrade_grupp',
        tidigare_grupp: gammalGrupp,
        grupp: nyGrupp,
      }
    );
  }

  async function sparaErsattPersonal() {
    const nyPersonalId = valdPersonalId || null;
    const gammalPersonalId = pass.personal_id ?? null;

    if ((nyPersonalId ?? '') === (gammalPersonalId ?? '')) return;

    const valdPersonal = nyPersonalId ? personal.find(p => p.id === nyPersonalId) : undefined;

    await uppdateraPass(
      { personal_id: nyPersonalId, frånvaro_id: null } as Partial<Bemanning>,
      {
        åtgärd: 'ändrade_ersatt_personal',
        tidigare_personal: pass.personal?.namn ?? null,
        personal: valdPersonal?.namn ?? null,
      }
    );
  }


  async function publiceraLedigt() {
    if (dagLast) {
      setFel('Dagen är låst. Lås upp dagen innan passet publiceras.');
      return;
    }

    const skaNotifiera = !pass.publicerad;

    const ok = await uppdateraPass(
      {
        status: 'obokat',
        publicerad: true,
        vikarie_id: null,
        riktad_till_vikarie_id: null,
      } as Partial<Bemanning>,
      { åtgärd: 'publicerade_ledigt' }
    );

    if (ok && skaNotifiera) {
      const { error } = await notisApi.skickaLedigtPass(pass.id);
      if (error) {
        setFel(`Passet publicerades, men notisen kunde inte skickas: ${notisFelText(error)}`);
      }
    }
  }

  async function avpublicera() {
    await uppdateraPass(
      { publicerad: false } as Partial<Bemanning>,
      { åtgärd: 'avpublicerade_ledigt' }
    );
  }

  async function skickaFörfrågan() {
    if (sparar) return;
    try { if (!await confirmDeclines([pass.datum], valdVikarieId)) return; }
    catch (error) { setFel((error as Error).message); return; }
    if (dagLast) {
      setFel('Dagen är låst. Lås upp dagen innan du skickar en förfrågan.');
      return;
    }

    if (!valdVikarieId) {
      setFel('Välj en vikarie först.');
      return;
    }

    if (harVäntandeFörfråganTill(pass, valdVikarieId)) {
      setFel('Vikarien har redan en aktiv förfrågan på passet.');
      return;
    }

    if (pass.vikarie_id === valdVikarieId) {
      setFel('Vikarien är redan bokad på passet.');
      return;
    }
    if (pass.vikarie_id && !window.confirm(
      `Begär vikariebyte ${pass.datum} ${tidFrån}-${tidTill}?\n\nNär ${vikarier.find(v => v.id === valdVikarieId)?.namn ?? 'den nya vikarien'} tackar ja ersätts ${vikarier.find(v => v.id === pass.vikarie_id)?.namn ?? 'den bokade vikarien'}. Den befintliga bokningen behålls tills dess. Vid nej sker inget byte.`
    )) return;

    setSparar(true);
    setFel('');

    // Save the draft before creating the request and sending its notification.
    if (!await sparaPassÄndringar()) {
      setSparar(false);
      return;
    }
    setSparar(true);
    const res = await passApi.läggTillFörfrågningar(pass.id, [valdVikarieId]);

    if (res.error) {
      setSparar(false);
      setFel(res.error.message.includes('dubbelbokad') || res.error.message.includes('redan bokad') ? 'Vikarien är redan bokad på ett pass som överlappar denna tid.' : res.error.message);
      return;
    }

    let notisMetadata: Record<string, unknown>;
    if (!skickaNotis) {
      notisMetadata = {
        notis_skickad: false,
        notifiering: 'avstängd',
        notis_typ: 'förfrågan',
        notis_mottagare: valdVikarie?.namn ?? 'vikarien',
      };
    } else {
      try {
        const { error } = await notisApi.skickaNotiser(pass.id, [valdVikarieId]);
        notisMetadata = {
          notis_skickad: !error,
          notifiering: error ? 'misslyckades' : 'skickad',
          notis_typ: 'förfrågan',
          notis_mottagare: valdVikarie?.namn ?? 'vikarien',
          notis_fel: error?.message ?? null,
        };
      } catch (error) {
        notisMetadata = {
          notis_skickad: false,
          notifiering: 'misslyckades',
          notis_typ: 'förfrågan',
          notis_mottagare: valdVikarie?.namn ?? 'vikarien',
          notis_fel: error instanceof Error ? error.message : String(error),
        };
      }
    }

    await historikApi.skapa(pass.id, 'vikarie_notifierat', {
      vikarie_id: valdVikarieId,
      tillfrågad_vikarie_namn: valdVikarie?.namn,
      ...notisMetadata,
    });
    await laddaHistorikFörPass();

    setSparar(false);
    onUppdaterad({
      ...pass,
      status: pass.vikarie_id ? (pass.status === 'bekräftat' ? 'bekräftat' : 'bokat') : 'notifierat',
      tid_från: tidFrån,
      tid_till: tidTill,
      grupp: normaliseradGrupp || null,
      publicerad: false,
      vikarie_id: pass.vikarie_id,
      riktad_till_vikarie_id: pass.riktad_till_vikarie_id,
      förfrågningar: [
        ...(pass.förfrågningar ?? []).filter(f => f.vikarie_id !== valdVikarieId),
        ...((res.data ?? []) as any[]),
      ],
    });
  }

  async function taTillbakaFörfrågan() {
    const aktiva = väntandeFörfrågningar(pass);
    const ids = valdVikarieId && harVäntandeFörfråganTill(pass, valdVikarieId)
      ? [valdVikarieId]
      : aktiva.map(f => f.vikarie_id);
    const gamlaRiktadeIds = pass.riktad_till_vikarie_id ? [pass.riktad_till_vikarie_id] : [];
    const idsAttÅterkalla = [...new Set([...ids, ...gamlaRiktadeIds])];

    if (idsAttÅterkalla.length === 0 || pass.status === 'avbokat') {
      setFel('Det finns ingen aktiv förfrågan att ta tillbaka.');
      return;
    }

    setSparar(true);
    setFel('');
    const res = await passApi.återkallaFörfrågningar(pass.id, idsAttÅterkalla);
    setSparar(false);

    if (res.error) {
      setFel(res.error.message);
      return;
    }

    const namn = idsAttÅterkalla
      .map(id => vikarier.find(v => v.id === id)?.namn)
      .filter(Boolean)
      .join(', ');

    await historikApi.skapa(pass.id, 'pass_uppdaterat', {
      åtgärd: 'tog_tillbaka_förfrågan',
      vikarie_ids: idsAttÅterkalla,
      vikarie_namn: namn || null,
    });

    const kvar = (pass.förfrågningar ?? []).filter(f => !(idsAttÅterkalla.includes(f.vikarie_id) && f.status === 'vantar'));
    onUppdaterad({
      ...pass,
      status: pass.vikarie_id ? pass.status : kvar.some(f => f.status === 'vantar') ? 'notifierat' : 'obokat',
      riktad_till_vikarie_id: idsAttÅterkalla.includes(pass.riktad_till_vikarie_id ?? '') ? null : pass.riktad_till_vikarie_id,
      förfrågningar: kvar,
    });
    setValdVikarieId('');
    await laddaHistorikFörPass();
  }

  async function bokaDirekt() {
    if (!tidFrån || !tidTill || tidFrån >= tidTill) {
      setFel('Ange en giltig start- och sluttid.');
      return;
    }
    if (dagLast) {
      setFel('Dagen är låst. Lås upp dagen innan du bokar passet.');
      return;
    }

    if (!valdVikarieId) {
      setFel('Välj en vikarie först.');
      return;
    }

    const ok = await uppdateraPass(
      {
        status: 'bokat',
        tid_från: tidFrån,
        tid_till: tidTill,
        publicerad: false,
        vikarie_id: valdVikarieId,
        riktad_till_vikarie_id: null,
      } as Partial<Bemanning>,
      { åtgärd: 'bokade_direkt', vikarie_id: valdVikarieId }
    );

    if (ok) await historikApi.skapa(pass.id, 'vikarie_bokat', { vikarie_id: valdVikarieId, vikarie_namn: valdVikarie?.namn });
  }

  async function markeraTyst(id: string, namn: string, markerad: boolean) {
    if (sparar || dagLast) return;
    setSparar(true);
    setFel('');
    try {
      const res = await historikApi.listaFörPass(pass.id);
      if (res.error) throw res.error;
      const rader = res.data as Passhistorik[];
      const aktiva = markeringar(rader, id);
      if (markerad !== Boolean(aktiva.length)) {
        const svar = await historikApi.skapa(pass.id, 'pass_uppdaterat', {
          åtgärd: markerad ? 'struken_tillfragad' : 'dolde_aterbud_i_utskick',
          tid_från: pass.tid_från, tid_till: pass.tid_till, grupp: pass.grupp,
          tyst_markering: true, vikarie_id: id, vikarie_namn: namn, datum: pass.datum,
          ...(markerad ? {} : { återbud_ids: aktiva.map(rad => rad.id) }),
        });
        if (svar.error) throw svar.error;
      }
      await laddaHistorikFörPass();
    } catch {
      setFel('Kunde inte bekräfta markeringen. Öppna passet igen och kontrollera utskicket.');
    } finally { setSparar(false); }
  }

  function markeringar(rows: Passhistorik[], id: string) {
    return activeWithdrawals(rows.filter(h => h.pass_id === pass.id &&
      (h.metadata?.åtgärd === 'struken_tillfragad' || h.metadata?.åtgärd === 'dolde_aterbud_i_utskick')))
      .filter(h => h.metadata?.vikarie_id === id && (!h.metadata.datum || h.metadata.datum === pass.datum));
  }

  async function registreraÅterbud() {
    if (sparar || dagLast || !pass.vikarie_id) return;
    const namn = vikarier.find(v => v.id === pass.vikarie_id)?.namn ?? 'vikarien';
    if (!window.confirm(`Registrera återbud från ${namn} den ${pass.datum} ${pass.tid_från.slice(0, 5)}-${pass.tid_till.slice(0, 5)}?\n\nBokningen tas bort direkt och gamla förfrågningar återkallas. Passet och kopplad frånvaro behålls. Du väljer sedan en ersättare. ${namn} får en bekräftelse inne i appen.`)) return;
    setSparar(true);
    setFel('');
    try {
      const res = await passApi.registreraÅterbud(pass.id, pass.vikarie_id);
      if (res.error || !res.data) {
        setFel(res.error?.message ?? 'Återbudet kunde inte bekräftas. Ladda om passet.');
        return;
      }
      onUppdaterad({ ...pass, ...res.data, vikarie: null,
        förfrågningar: (pass.förfrågningar ?? []).map(f => f.status === 'vantar' ? { ...f, status: 'aterkallad' as const } : f),
      });
      setValdVikarieId('');
      setVisaAllaVikarier(true);
      setÅterbudRegistrerat(true);
      await laddaHistorikFörPass();
    } catch {
      setFel('Kunde inte bekräfta återbudet. Ladda om passet innan du försöker igen.');
    } finally {
      setSparar(false);
    }
  }

  async function avbokaPass() {
    if (sparar || dagLast) return;
    if (!window.confirm(`Arkivera passet ${pass.datum} ${pass.tid_från.slice(0, 5)}–${pass.tid_till.slice(0, 5)}? En eventuell bokning tas bort och passet kan inte bemannas förrän det återöppnas.`)) return;
    await uppdateraPass(
      {
        status: 'avbokat',
        publicerad: false,
        vikarie_id: null,
        riktad_till_vikarie_id: null,
      } as Partial<Bemanning>,
      { åtgärd: 'avbokade_pass' }
    );
  }

  async function återöppnaPass() {
    if (sparar || dagLast || pass.status !== 'avbokat') return;
    if (!window.confirm(`Återöppna passet ${pass.datum} som obokat? Datum, tider och frånvarokoppling behålls. Tidigare bokning och förfrågningar återställs inte. Du kan därefter boka en vikarie på nytt.`)) return;
    setSparar(true);
    setFel('');
    try {
      const res = await passApi.återöppna(pass.id);
      if (res.error || !res.data) {
        setFel(res.error?.message ?? 'Passet kunde inte återöppnas. Uppdatera vyn och försök igen.');
        return;
      }
      const logg = await historikApi.skapa(pass.id, 'pass_uppdaterat', { åtgärd: 'återöppnade_pass' });
      onUppdaterad(res.data as unknown as Bemanning);
      setValdVikarieId('');
      await laddaHistorikFörPass();
      if (logg.error) setFel('Passet återöppnades, men historiken kunde inte sparas.');
    } catch {
      setFel('Kunde inte bekräfta återöppningen. Uppdatera vyn innan du försöker igen.');
    } finally {
      setSparar(false);
    }
  }

  async function taBortAvbokatPass() {
    if (!window.confirm('Ta bort det avbokade passet permanent? Kopplad frånvaro behålls.')) return;

    setSparar(true);
    setFel('');
    const res = await supabase.from('vikariepass').delete().eq('id', pass.id);
    setSparar(false);

    if (res.error) {
      setFel(res.error.message);
      return;
    }

    onRaderad(pass.id);
  }

  async function laddaUppBilagor(filer: FileList | File[]) {
    if (laddarUppBilaga) return;
    const valdaFiler = Array.from(filer).filter(Boolean);
    if (valdaFiler.length === 0) return;

    setLaddarUppBilaga(true);
    setFel('');

    const uppladdade: PassBilaga[] = [];
    try {
      for (const fil of valdaFiler) {
        const res = await passbilagaApi.laddaUpp(pass.id, fil);
        if (res.error) {
          setFel(`${fil.name}: ${res.error.message}`);
          break;
        }
        if (res.data) uppladdade.push(res.data);
      }
    } catch {
      setFel('Uppladdningen avbröts. Kontrollera anslutningen och försök igen.');
    } finally {
      if (uppladdade.length > 0) {
        setBilagor(prev => [...uppladdade, ...prev]);
      }
      setLaddarUppBilaga(false);
    }
    if (uppladdade.length > 0) {
      await historikApi.skapa(pass.id, 'pass_uppdaterat', {
        åtgärd: 'lade_till_bilagor',
        bilagor: uppladdade.map(b => b.filnamn),
      });
      await laddaHistorikFörPass();
    }
  }

  async function öppnaBilaga(bilaga: PassBilaga) {
    const res = await passbilagaApi.öppna(bilaga);
    if (res.error) setFel(res.error.message);
  }

  async function raderaBilaga(bilaga: PassBilaga) {
    if (!window.confirm(`Ta bort bilagan "${bilaga.filnamn}"?`)) return;

    const res = await passbilagaApi.radera(bilaga);
    if (res.error) {
      setFel(res.error.message);
      return;
    }

    setBilagor(prev => prev.filter(b => b.id !== bilaga.id));
    await historikApi.skapa(pass.id, 'pass_uppdaterat', {
      åtgärd: 'raderade_bilaga',
      bilaga: bilaga.filnamn,
    });
    await laddaHistorikFörPass();
  }

  async function skickaMeddelande() {
    if (!nyttMeddelande.trim()) return;
    const text = nyttMeddelande.trim();
    setSkickarMeddelande(true);
    setFel('');

    const res = await passmeddelandeApi.skapa(pass.id, text, 'admin');

    if (res.error) {
      setFel(res.error.message.includes('dubbelbokad') || res.error.message.includes('redan bokad') ? 'Vikarien är redan bokad på ett pass som överlappar denna tid.' : res.error.message);
    } else {
      await notisApi.skickaMeddelandeNotifiering(pass.id, 'admin', text);
      await historikApi.skapa(pass.id, 'pass_uppdaterat', { åtgärd: 'admin_meddelande' }, text);
      const ny = await passmeddelandeApi.lista(pass.id);
      setMeddelanden((ny.data ?? []) as Passmeddelande[]);
      setNyttMeddelande('');
    }

    setSkickarMeddelande(false);
  }

  async function raderaMeddelande(id: string) {
    if (!window.confirm('Ta bort meddelandet?')) return;

    const res = await passmeddelandeApi.radera(id);
    if (res.error) {
      setFel(res.error.message);
      return;
    }

    setMeddelanden(prev => prev.filter(m => m.id !== id));
    await historikApi.skapa(pass.id, 'pass_uppdaterat', { åtgärd: 'raderade_meddelande', meddelande_id: id });
  }


  const laddaTillgänglighet = useCallback(async () => {
    const res = await vikariApi.hämtaTillgänglighetFörFlera(vikarier.map(v => v.id));
    if (res.error) return;
    const poster = vikarier.map((v) => {
        const rad = hittaTillgänglighetFörDatum((res.data ?? []).filter(p => p.vikarie_id === v.id), pass.datum);
        return [v.id, rad] as const;
      });

    setTillgMap(Object.fromEntries(poster));
  }, [vikarier, pass.datum]);

  useEffect(() => {
    void laddaTillgänglighet();
  }, [laddaTillgänglighet]);

  useEffect(() => {
    function skaUppdatera(vikarieId?: string | null) {
      return !vikarieId || vikarier.some((v) => v.id === vikarieId);
    }

    function vidTillgänglighetÄndrad(event: Event) {
      const detail = (event as CustomEvent<{ vikarieId?: string | null }>).detail;
      if (skaUppdatera(detail?.vikarieId)) void laddaTillgänglighet();
    }

    function vidStorage(event: StorageEvent) {
      if (event.key !== 'passportalen:tillganglighet-andrad' || !event.newValue) return;

      try {
        const detail = JSON.parse(event.newValue) as { vikarieId?: string | null };
        if (skaUppdatera(detail.vikarieId)) void laddaTillgänglighet();
      } catch {
        void laddaTillgänglighet();
      }
    }

    window.addEventListener('passportalen:tillganglighet-andrad', vidTillgänglighetÄndrad);
    window.addEventListener('storage', vidStorage);

    return () => {
      window.removeEventListener('passportalen:tillganglighet-andrad', vidTillgänglighetÄndrad);
      window.removeEventListener('storage', vidStorage);
    };
  }, [laddaTillgänglighet, vikarier]);

  const tillsattVikarie = vikarier.find(v => v.id === pass.vikarie_id);
  const riktadVikarie = vikarier.find(v => v.id === pass.riktad_till_vikarie_id);
  const valdVikarie = vikarier.find(v => v.id === valdVikarieId);
  const pamoja = vikarier.find(v => v.id === (valdVikarieId || pass.vikarie_id) && isPamoja(v.namn));
  const sparatNamn = pamoja ? pamojaName(historik, pass.id, pamoja.id) : '';
  const personalSökTerm = personalSök.trim().toLowerCase();
  const filtreradPersonal = personal
    .filter(p => {
      if (!personalSökTerm) return true;
      return [p.namn, p.signatur, p.epost, p.arbetslag?.namn]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(personalSökTerm);
    })
    .slice(0, 80);
  const ersattPersonalÄndrad = valdPersonalId !== (pass.personal_id ?? '');
  const normaliseradGrupp = grupp.trim();
  const gruppÄndrad = normaliseradGrupp !== (pass.grupp ?? '');
  const tiderÄndrade = tidFrån !== pass.tid_från.slice(0, 5) || tidTill !== pass.tid_till.slice(0, 5);
  const harPassÄndringar = gruppÄndrad || tiderÄndrade;
  const rekommenderadeVikarier = [...vikarier]
    .map(v => {
      const tillg = tillgMap[v.id];
      const bokad = bokadeVikarier[v.id];
      let status = "okänd";
      let detalj = "Okänd tillgänglighet";

      if (bokad) {
        status = "bokad";
        detalj = `Bokad ${bokad.tid_från.slice(0, 5)}-${bokad.tid_till.slice(0, 5)}`;
      } else if (tillg?.tillgänglig) {
        status = "ledig";
        detalj = tillg.tid_från && tillg.tid_till
          ? `Tillgänglig ${tillg.tid_från.slice(0, 5)}-${tillg.tid_till.slice(0, 5)}`
          : "Tillgänglig heldag";
      } else if (tillg) {
        status = "otillgänglig";
        detalj = tillg.tid_från && tillg.tid_till
          ? `Inte tillgänglig ${tillg.tid_från.slice(0, 5)}-${tillg.tid_till.slice(0, 5)}`
          : "Inte tillgänglig";
      }

      return { vikarie: v, status, detalj };
    })
    .sort((a, b) => {
      const prioritet: Record<string, number> = { ledig: 0, okänd: 1, otillgänglig: 2, bokad: 3 };
      return (prioritet[a.status] ?? 9) - (prioritet[b.status] ?? 9) || a.vikarie.namn.localeCompare(b.vikarie.namn);
    });
  const rekommenderadeSynliga = rekommenderadeVikarier.slice(0, 4);
  const sökText = vikarieSök.trim().toLowerCase();
  const filtreradeVikarier = sökText
    ? rekommenderadeVikarier.filter(({ vikarie }) => vikarie.namn.toLowerCase().includes(sökText))
    : rekommenderadeVikarier;

  function vikarieStatusFärg(status: string) {
    if (status === 'ledig') return '#16a34a';
    if (status === 'bokad') return '#ef4444';
    if (status === 'otillgänglig') return '#f59e0b';
    return 'var(--text-muted)';
  }

  function väljVikarie(id: string) {
    setValdVikarieId(id);
    setVisaAllaVikarier(false);
    setVikarieSök('');
  }

  function växlaExkluderadVikarie(id: string) {
    setExkluderadeVikarieIds(prev => {
      const nästa = new Set(prev);
      if (nästa.has(id)) nästa.delete(id);
      else nästa.add(id);
      return nästa;
    });
  }

  async function sparaExkluderingar() {
    setSpararExkluderingar(true);
    setFel('');

    const ids = [...new Set([...exkluderadeVikarieIds].flatMap((id) => {
      const vald = vikarier.find(v => v.id === id);
      const epost = vald?.epost?.trim().toLowerCase();
      const profilId = vald?.profil_id;

      return vikarier
        .filter(v =>
          v.id === id ||
          (!!profilId && v.profil_id === profilId) ||
          (!!epost && v.epost?.trim().toLowerCase() === epost)
        )
        .map(v => v.id);
    }))];
    const res = await passApi.sparaExkluderingar(pass.id, ids);
    setSpararExkluderingar(false);

    if (res.error) {
      setFel(res.error.message);
      return;
    }

    const namn = ids
      .map(id => vikarier.find(v => v.id === id)?.namn)
      .filter(Boolean)
      .join(', ');

    await historikApi.skapa(pass.id, 'pass_uppdaterat', {
      åtgärd: 'ändrade_exkluderingar',
      exkluderade_vikarie_ids: ids,
      exkluderade_vikarier: namn || null,
    });
    await laddaHistorikFörPass();
  }

  const exkluderadeVikarier = vikarier.filter(v => exkluderadeVikarieIds.has(v.id));
  const exkluderingSökText = exkluderingSök.trim().toLowerCase();
  const filtreradeExkluderingVikarier = exkluderingSökText
    ? vikarier.filter(v => `${v.namn} ${v.epost ?? ''}`.toLowerCase().includes(exkluderingSökText))
    : vikarier;
  const visadFrånvaro = pass.frånvaro ?? matchandeFrånvaro;
  const harFrånvaro = !!pass.frånvaro_id || !!visadFrånvaro;
  const frånvaroText = visadFrånvaro
    ? (visadFrånvaro.hel_dag ? 'Heldag' : `${visadFrånvaro.tid_från?.slice(0, 5) ?? ''}-${visadFrånvaro.tid_till?.slice(0, 5) ?? ''}`)
    : pass.frånvaro_id ? 'Kopplad' : 'Saknar frånvaro';
  const harAktivBokning = !!pass.vikarie_id && (pass.status === 'bokat' || pass.status === 'bekräftat');
  const aktivaFörfrågningar = väntandeFörfrågningar(pass);
  const tillfrågadeIds = new Set((pass.förfrågningar ?? []).map(f => f.vikarie_id));
  if (pass.riktad_till_vikarie_id) tillfrågadeIds.add(pass.riktad_till_vikarie_id);
  for (const h of historik) {
    if (h.pass_id === pass.id && h.händelse === 'vikarie_notifierat' && typeof h.metadata?.vikarie_id === 'string') {
      tillfrågadeIds.add(h.metadata.vikarie_id);
    }
  }
  const harAktivFörfrågan = aktivaFörfrågningar.length > 0;
  const valdVikarieHarFörfrågan = harVäntandeFörfråganTill(pass, valdVikarieId);
  const harAvbokningsförfrågan = harAktivBokning && meddelanden.some(m => m.avsandare_roll === 'vikarie' && ärAvbokningsförfrågan(m.meddelande));
  const valdVikarieHarKrock = !!valdVikarieId && !!bokadeVikarier[valdVikarieId];
  const valdVikarieÄrRedanBokadPåPasset = harAktivBokning && pass.vikarie_id === valdVikarieId;
  const kanBemannaMedValdVikarie = !dagLast && !!valdVikarieId && !valdVikarieHarKrock && !valdVikarieÄrRedanBokadPåPasset && pass.status !== 'avbokat';
  const kanSkickaFörfrågan = !dagLast && !!valdVikarieId && pass.vikarie_id !== valdVikarieId && !valdVikarieHarKrock && !valdVikarieHarFörfrågan && pass.status !== 'avbokat';
  const bemanningsKnappText = harAktivBokning ? 'Byt vikarie' : 'Boka vald vikarie';

  return (
    <div className="pass-details flex max-h-[88dvh] flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: 'var(--border)' }}>
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>{pass.personal?.namn ?? 'Fristående pass'}</h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {pass.datum} · {pass.tid_från.slice(0, 5)}-{pass.tid_till.slice(0, 5)}
          </p>
        </div>
        <button onClick={onStäng} className="rounded-full px-2 py-1 text-lg leading-none" style={{ color: 'var(--text-muted)' }}>×</button>
      </div>

      <div className="pass-details-content min-h-0 flex-1 space-y-5 overflow-y-auto p-3 sm:p-5">
        {fel && <Alert typ="error">{fel}</Alert>}
        {declined.error && <Alert typ="warning">{declined.error}</Alert>}
        {återbudRegistrerat && !pass.vikarie_id && (
          <Alert typ="success">Återbud registrerat. Passet är obemannat. Välj en ersättare för att skicka förfrågan eller boka direkt.</Alert>
        )}
        {dagLast && (
          <Alert typ="warning">Dagen är låst. Lås upp dagen innan du publicerar, skickar förfrågan eller bokar pass.</Alert>
        )}

        {tidsändringsförslag && (
          <section
            className="rounded-xl border p-4"
            style={{
              borderColor: tidsändringsförslag.status === 'vantar' ? '#f59e0b' : 'var(--border)',
              background: tidsändringsförslag.status === 'vantar' ? 'rgba(245, 158, 11, 0.10)' : 'var(--bg)',
            }}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Tidsändringsförslag</p>
                <p className="mt-1 text-base font-semibold" style={{ color: 'var(--text)' }}>
                  {pass.tid_från.slice(0, 5)}-{pass.tid_till.slice(0, 5)}
                  <span className="mx-2" style={{ color: 'var(--text-muted)' }}>→</span>
                  {tidsändringsförslag.foreslagen_tid_fran.slice(0, 5)}-{tidsändringsförslag.foreslagen_tid_till.slice(0, 5)}
                </p>
                <p className="mt-2 text-sm" style={{ color: 'var(--text-muted)' }}>
                  {tidsändringsförslag.vikarie?.namn ?? tillsattVikarie?.namn ?? 'Vikarien'}: {tidsändringsförslag.anledning}
                </p>
              </div>
              <span
                className="shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold"
                style={{
                  color: tidsändringsförslag.status === 'vantar' ? '#f59e0b' : tidsändringsförslag.status === 'godkand' ? '#22c55e' : '#ef4444',
                  background: 'var(--bg-card)',
                }}
              >
                {tidsändringsförslag.status === 'vantar' ? 'Väntar på beslut' : tidsändringsförslag.status === 'godkand' ? 'Godkänt' : 'Avslaget'}
              </span>
            </div>

            {tidsändringsförslag.status === 'vantar' && (
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={avslåTidsändring} loading={beslutarTidsändring}>
                  Avslå
                </Button>
                <Button onClick={godkännTidsändring} loading={beslutarTidsändring}>
                  Godkänn nya tider
                </Button>
              </div>
            )}
          </section>
        )}

        {harAvbokningsförfrågan && (
          <div className="rounded-xl border px-4 py-3 text-sm" style={{ borderColor: '#f97316', background: 'rgba(249, 115, 22, 0.12)', color: '#fb923c' }}>
            Vikarien har skickat en avbokningsförfrågan. Läs meddelandet nedan innan du ändrar passet.
          </div>
        )}

        <section className="rounded-xl border p-4" style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 break-words">
              <p className="text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Översikt</p>
              <p className="mt-1 text-sm font-semibold" style={{ color: 'var(--text)' }}>
                {pass.grupp ? `Grupp: ${pass.grupp}` : 'Ingen grupp angiven'}
              </p>
              {pass.anteckning && (
                <p className="mt-2 text-sm" style={{ color: 'var(--text-muted)' }}>{pass.anteckning}</p>
              )}
            </div>
            <StatusBadge status={pass.status} />
          </div>

          <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
            <div className="rounded-lg px-3 py-2" style={{ background: 'var(--bg-card)', color: 'var(--text-muted)' }}>
              Synlighet<br />
              <span className="font-semibold" style={{ color: pass.publicerad ? 'var(--blue)' : 'var(--text)' }}>
                {pass.publicerad ? 'Publicerad som ledig' : 'Inte publicerad'}
              </span>
            </div>
            <div className="rounded-lg px-3 py-2" style={{ background: 'var(--bg-card)', color: 'var(--text-muted)' }}>
              Vikarie<br />
              <span className="font-semibold" style={{ color: tillsattVikarie ? '#22c55e' : 'var(--text)' }}>
                {tillsattVikarie?.namn ?? riktadVikarie?.namn ?? 'Ingen vald'}
              </span>
            </div>
            <div className="rounded-lg px-3 py-2" style={{ background: 'var(--bg-card)', color: 'var(--text-muted)' }}>
              Frånvaro<br />
              <span className="font-semibold" style={{ color: harFrånvaro ? '#22c55e' : '#f97316' }}>
                {frånvaroText}
              </span>
            </div>
          </div>
        </section>

        <section className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}>
          <div className="mb-3 flex items-start justify-between gap-2 sm:gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Ersätter</p>
              <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                {pass.personal?.namn ?? 'Fristående pass'}
              </p>
            </div>
            {pass.personal_id ? (
              <span className="rounded-full px-2.5 py-1 text-xs font-semibold" style={{ color: '#22c55e', background: 'rgba(34, 197, 94, 0.12)' }}>Kopplat</span>
            ) : (
              <span className="rounded-full px-2.5 py-1 text-xs font-semibold" style={{ color: '#f97316', background: 'rgba(249, 115, 22, 0.12)' }}>Fristående</span>
            )}
          </div>

          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input
              type="search"
              value={personalSök}
              onChange={e => setPersonalSök(e.target.value)}
              placeholder="Sök personal..."
              className="rounded-md border px-3 py-2 text-sm"
              style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
            />
            <select
              value={valdPersonalId}
              onChange={e => setValdPersonalId(e.target.value)}
              className="rounded-md border px-3 py-2 text-sm"
              style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
            >
              <option value="">Fristående pass</option>
              {filtreradPersonal.map(p => (
                <option key={p.id} value={p.id}>
                  {p.namn}{p.arbetslag?.namn ? ` · ${p.arbetslag.namn}` : ''}
                </option>
              ))}
            </select>
            <Button size="sm" onClick={sparaErsattPersonal} loading={sparar} disabled={!ersattPersonalÄndrad}>
              Spara
            </Button>
          </div>
        </section>

                <section>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Grupp</p>
          <div className="grid gap-2">
            <input
              value={grupp}
              onChange={e => setGrupp(e.target.value)}
              placeholder="Exempel: Åk.5, FSK eller PREST"
              className="rounded-md border px-3 py-2 text-sm"
              style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
            />
          </div>
        </section>

<section>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Tid</p>
          <div className="admin-time-grid grid gap-2">
            <Input label="Från kl" type="time" value={tidFrån} onChange={e => setTidFrån(e.target.value)} />
            <Input label="Till kl" type="time" value={tidTill} onChange={e => setTidTill(e.target.value)} />
          </div>


        </section>
        <section className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}>
          <div className="mb-3">
            <p className="text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Bemanning</p>
            <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              {valdVikarie ? valdVikarie.namn : 'Välj vikarie'}
            </p>
          </div>

          {harAktivFörfrågan && (
  <p className="mb-3 rounded-lg border px-3 py-2 text-xs" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)', color: 'var(--text-muted)' }}>
    {valdVikarieHarFörfrågan ? (
      <>Förfrågan är redan skickad till <strong style={{ color: 'var(--text)' }}>{valdVikarie?.namn ?? riktadVikarie?.namn ?? 'vald vikarie'}</strong>.</>
    ) : (
      <>Passet har en aktiv förfrågan till annan vikarie. Du kan skicka till <strong style={{ color: 'var(--text)' }}>{valdVikarie?.namn ?? 'vald vikarie'}</strong> också.</>
    )}
  </p>
)}

          {rekommenderadeSynliga.length > 0 && (
            <div className="mb-3">
              <p className="mb-2 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Rekommenderade vikarier</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {rekommenderadeSynliga.map(({ vikarie, status, detalj }) => {
                  const vald = vikarie.id === valdVikarieId;
                  const ärBokad = status === 'bokad';

                  return (
                    <div key={vikarie.id} className="min-w-0">
                    <button
                      key={vikarie.id}
                      type="button"
                      onClick={() => väljVikarie(vikarie.id)}
                      disabled={ärBokad}
                      className="w-full rounded-lg border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-55"
                      style={{
                        borderColor: vald ? 'var(--blue)' : 'var(--border)',
                        background: vald ? 'color-mix(in srgb, var(--blue) 10%, var(--bg-card))' : 'var(--bg-card)',
                      }}
                    >
                      <span className="block text-sm font-semibold" style={{ color: 'var(--text)' }}>{vikarie.namn}</span>
                      <span className="block text-xs" style={{ color: declineText(declined.rows, vikarie.id) ? '#ef4444' : vikarieStatusFärg(status), fontWeight: declineText(declined.rows, vikarie.id) ? 600 : undefined }}>{declineText(declined.rows, vikarie.id) ? 'Tackat nej denna dag' : detalj}</span>
                    </button>
                    {declineText(declined.rows, vikarie.id) && <details className="mt-1 px-2 text-xs" style={{ color: 'var(--text)' }}><summary className="cursor-pointer py-2" aria-label={`Visa nej-svar för ${vikarie.namn}`}>Visa nej-svar</summary><p className="break-words pb-2">{vikarie.namn}: {declineText(declined.rows, vikarie.id)}</p></details>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mb-3 rounded-lg border" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
            <button
              type="button"
              onClick={() => setVisaAllaVikarier(v => !v)}
              className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left"
              style={{ color: 'var(--text)' }}
            >
              <span>
                <span className="block text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Alla vikarier</span>
                <span className="block text-sm font-semibold">{valdVikarie?.namn ?? 'Ingen vald'}</span>
              </span>
              <span className="text-xs font-semibold" style={{ color: 'var(--blue)' }}>
                {visaAllaVikarier ? 'Dölj' : 'Visa'}
              </span>
            </button>

            {visaAllaVikarier && (
              <div className="border-t p-3" style={{ borderColor: 'var(--border)' }}>
                <input
                  value={vikarieSök}
                  onChange={e => setVikarieSök(e.target.value)}
                  placeholder="Sök vikarie..."
                  className="mb-2 w-full rounded-md border px-3 py-2 text-sm"
                  style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
                />
                <div className="grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
                  {filtreradeVikarier.map(({ vikarie, status, detalj }) => {
                    const vald = vikarie.id === valdVikarieId;
                    const ärBokad = status === 'bokad';

                    return (
                      <div key={vikarie.id} className="min-w-0">
                      <button
                        key={vikarie.id}
                        type="button"
                        onClick={() => väljVikarie(vikarie.id)}
                        disabled={ärBokad}
                        className="w-full rounded-lg border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-55"
                        style={{
                          borderColor: vald ? 'var(--blue)' : 'var(--border)',
                          background: vald ? 'color-mix(in srgb, var(--blue) 10%, var(--bg-card))' : 'var(--bg-card)',
                        }}
                      >
                        <span className="block text-sm font-semibold" style={{ color: 'var(--text)' }}>{vikarie.namn}</span>
                        <span className="block text-xs" style={{ color: declineText(declined.rows, vikarie.id) ? '#ef4444' : vikarieStatusFärg(status), fontWeight: declineText(declined.rows, vikarie.id) ? 600 : undefined }}>{declineText(declined.rows, vikarie.id) ? 'Tackat nej denna dag' : detalj}</span>
                      </button>
                      {declineText(declined.rows, vikarie.id) && <details className="mt-1 px-2 text-xs" style={{ color: 'var(--text)' }}><summary className="cursor-pointer py-2" aria-label={`Visa nej-svar för ${vikarie.namn}`}>Visa nej-svar</summary><p className="break-words pb-2">{vikarie.namn}: {declineText(declined.rows, vikarie.id)}</p></details>}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {valdVikarieId && bokadeVikarier[valdVikarieId] && (
            <p className="mt-2 rounded-md border px-3 py-2 text-xs" style={{ borderColor: '#ef4444', color: '#fca5a5', background: 'rgba(239, 68, 68, 0.10)' }}>
              Den valda vikarien är redan bokad {bokadeVikarier[valdVikarieId].tid_från.slice(0, 5)}-{bokadeVikarier[valdVikarieId].tid_till.slice(0, 5)}.
            </p>
          )}
        </section>

        {pamoja && !laddar && <form key={JSON.stringify([pass.id,pamoja.id,sparatNamn])}
          className="space-y-2" onSubmit={async e => {
            e.preventDefault();
            if (sparar || dagLast) return;
            const namn = String(new FormData(e.currentTarget).get('namn') ?? '').trim().replace(/\s*\(Pamoja\)$/i, '').trim();
            if (namn === sparatNamn) return;
            setSparar(true);
            setFel('');
            try {
              const res = await historikApi.skapa(pass.id, 'pass_uppdaterat', {
                åtgärd: 'pamoja_namn', vikarie_id: pamoja.id, vikarie_namn: namn,
              });
              if (res.error) throw res.error;
              await laddaHistorikFörPass();
            } catch { setFel('Kunde inte spara namnet i utskicket. Försök igen.'); }
            finally { setSparar(false); }
          }}>
          <label className="block text-sm font-medium">Namn i utskicket · {pamoja.namn}
            <input name="namn" maxLength={80} defaultValue={sparatNamn} disabled={dagLast || sparar}
              placeholder="Vikariens namn" className="mt-1 block w-full rounded-lg border px-3 py-2"
              style={{background:'var(--input-bg)',borderColor:'var(--border)'}} />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm">Sparat: {sparatNamn ? sparatNamn + ' (Pamoja)' : pamoja.namn}</span>
            <Button type="submit" size="sm" variant="secondary" disabled={dagLast || sparar}>Spara namn</Button>
          </div>
        </form>}
        {tillfrågadeIds.size > 0 && <fieldset className="space-y-2" disabled={dagLast || sparar || laddar}>
          <legend className="text-sm font-semibold">Markera återbud i utskicket · utan notis</legend>
          <p className="text-xs">Vikarien visas i frånvarolistan och stryks på vikarieraden.</p>
          <p className="text-xs" style={{color:'var(--text-muted)'}}>Bokningar och förfrågningar ändras inte. En obesvarad förfrågan går fortfarande att besvara.</p>
          {[...tillfrågadeIds].map(id => {
            const fråga = pass.förfrågningar?.find(f => f.vikarie_id === id);
            const namn = vikarier.find(v => v.id === id)?.namn ?? fråga?.vikarie?.namn;
            if (!namn) return null;
            const status = pass.vikarie_id === id ? 'Bokad' : fråga?.status === 'nej' ? 'Tackat nej' : fråga?.status === 'ja' ? 'Tackat ja' : fråga?.status === 'vantar' ? 'Väntar på svar' : 'Tillfrågad';
            return <label key={id} className="flex items-center gap-2 py-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={markeringar(historik,id).length > 0}
                onChange={e => void markeraTyst(id,namn,e.target.checked)} />
              {namn} · {status}
            </label>;
          })}
        </fieldset>}
        <section>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Synlighet</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button size="sm" variant="secondary" onClick={publiceraLedigt} loading={sparar} disabled={dagLast}>
              Gör ledigt
            </Button>
            <Button size="sm" variant="secondary" onClick={avpublicera} loading={sparar} disabled={!pass.publicerad}>
              Dölj
            </Button>
          </div>

          <div className="mt-2 rounded-xl border" style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}>
            <button
              type="button"
              onClick={() => setVisaExkluderingar(v => !v)}
              className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left"
              style={{ color: 'var(--text)' }}
            >
              <span className="min-w-0">
                <span className="block text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Dölj för vikarier</span>
                <span className="block truncate text-sm font-semibold">
                  {exkluderadeVikarier.length === 0 ? 'Ingen vikarie dold' : `Dolt för ${exkluderadeVikarier.length}`}
                </span>
              </span>
              <span className="shrink-0 text-lg leading-none" style={{ color: 'var(--text-muted)' }}>
                {visaExkluderingar ? '▲' : '▼'}
              </span>
            </button>

            {visaExkluderingar && (
              <div className="border-t p-3" style={{ borderColor: 'var(--border)' }}>
                {exkluderadeVikarier.length > 0 && (
                  <p className="mb-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {exkluderadeVikarier.map(v => v.namn).join(', ')}
                  </p>
                )}

                <input
                  value={exkluderingSök}
                  onChange={e => setExkluderingSök(e.target.value)}
                  placeholder="Sök vikarie att dölja för..."
                  className="mb-2 w-full rounded-md border px-3 py-2 text-sm"
                  style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
                />

                <div className="grid max-h-44 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {filtreradeExkluderingVikarier.map(v => {
                    const vald = exkluderadeVikarieIds.has(v.id);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => växlaExkluderadVikarie(v.id)}
                        className="rounded-lg border px-3 py-2 text-left text-sm font-semibold transition"
                        style={{
                          borderColor: vald ? '#f97316' : 'var(--border)',
                          background: vald ? 'rgba(249, 115, 22, 0.12)' : 'var(--bg-card)',
                          color: vald ? '#fb923c' : 'var(--text)',
                        }}
                      >
                        <span className="block">
                          {v.namn}
                          {vald && <span className="ml-2 text-xs">Dold</span>}
                        </span>
                        <span className="mt-0.5 block truncate text-xs font-normal" style={{ color: vald ? '#fdba74' : 'var(--text-muted)' }}>
                          {v.epost ?? (v.profil_id ? 'Konto kopplat' : 'Inget konto')}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 flex justify-end">
                  <Button size="sm" variant="secondary" onClick={sparaExkluderingar} loading={spararExkluderingar}>
                    Spara dolda vikarier
                  </Button>
                </div>
              </div>
            )}
          </div>
        </section>


        <section>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Bilagor</p>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDraggarBilaga(true);
            }}
            onDragLeave={() => setDraggarBilaga(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDraggarBilaga(false);
              void laddaUppBilagor(e.dataTransfer.files);
            }}
            className="rounded-xl border p-3"
            style={{
              borderColor: draggarBilaga ? 'var(--blue)' : 'var(--border)',
              background: draggarBilaga ? 'color-mix(in srgb, var(--blue) 10%, var(--bg))' : 'var(--bg)',
            }}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                  {bilagor.length > 0 ? `${bilagor.length} ${bilagor.length === 1 ? 'bilaga' : 'bilagor'}` : 'Inga bilagor'}
                </p>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  PDF, Office, bilder eller text. Max 10 MB per fil.
                </p>
              </div>
              <label
                className="relative inline-flex cursor-pointer items-center justify-center rounded-lg px-3 py-2 text-sm font-semibold text-white focus-within:outline focus-within:outline-2 focus-within:outline-offset-2"
                style={{ background: 'var(--blue)', opacity: laddarUppBilaga ? 0.65 : 1 }}
              >
                {laddarUppBilaga ? 'Laddar upp...' : 'Lägg till fil'}
                <input
                  type="file"
                  aria-label="Lägg till bilagor"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  multiple
                  disabled={laddarUppBilaga}
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.txt"
                  onChange={(e) => {
                    if (e.target.files) void laddaUppBilagor(e.target.files);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
            </div>

            {bilagor.length > 0 && (
              <div className="mt-3 space-y-2">
                {bilagor.map(bilaga => (
                  <div
                    key={bilaga.id}
                    className="flex flex-col gap-2 rounded-lg border px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                    style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
                  >
                    <button
                      type="button"
                      onClick={() => öppnaBilaga(bilaga)}
                      className="min-w-0 text-left"
                    >
                      <span className="block truncate text-sm font-semibold" style={{ color: 'var(--text)' }}>{bilaga.filnamn}</span>
                      <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>
                        {filstorlekText(bilaga.storlek) || 'Bilaga'} · {new Date(bilaga.created_at).toLocaleDateString('sv-SE')}
                      </span>
                    </button>
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() => öppnaBilaga(bilaga)}
                        className="rounded-md border px-2.5 py-1.5 text-xs font-semibold"
                        style={{ borderColor: 'var(--border)', color: 'var(--blue)' }}
                      >
                        Öppna
                      </button>
                      <button
                        type="button"
                        onClick={() => raderaBilaga(bilaga)}
                        className="rounded-md px-2.5 py-1.5 text-xs font-semibold"
                        style={{ color: '#ef4444', background: 'rgba(239, 68, 68, 0.10)' }}
                      >
                        Ta bort
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Meddelanden</p>
          <div className="rounded-lg border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}>
            <div className="mb-3 max-h-48 space-y-2 overflow-y-auto">
              {meddelanden.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--text-subtle)' }}>Inga meddelanden ännu.</p>
              ) : meddelanden.map(m => (
                <div key={m.id} className="rounded-lg border px-3 py-2 text-xs" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
                  <div className="mb-1 flex items-center justify-between gap-2" style={{ color: 'var(--text-muted)' }}>
                    <span>{meddelandeAvsandareNamn(m, tillsattVikarie?.namn ?? riktadVikarie?.namn)}</span>
                    <div className="flex items-center gap-2">
                      <span>{new Date(m.created_at).toLocaleString('sv-SE')}</span>
                      <button
                        type="button"
                        onClick={() => raderaMeddelande(m.id)}
                        className="rounded px-1.5 py-0.5 text-[11px] font-semibold"
                        style={{ color: '#ef4444', background: 'rgba(239, 68, 68, 0.10)' }}
                      >
                        Ta bort
                      </button>
                    </div>
                  </div>
                  <p className="text-sm" style={{ color: 'var(--text)' }}>{m.meddelande}</p>
                </div>
              ))}
            </div>
            <textarea
              value={nyttMeddelande}
              onChange={e => setNyttMeddelande(e.target.value)}
              rows={3}
              placeholder={pass.vikarie_id ? 'Skriv meddelande till vikarien. Undvik känsliga uppgifter.' : 'Meddelanden kan skickas när passet är bokat.'}
              disabled={!pass.vikarie_id}
              className="mb-2 w-full rounded-md border px-3 py-2 text-sm disabled:opacity-50"
              style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
            />
            <Button size="sm" onClick={skickaMeddelande} loading={skickarMeddelande} disabled={!pass.vikarie_id || !nyttMeddelande.trim()}>
              Skicka meddelande
            </Button>
          </div>
        </section>

        <section>
          <button
            type="button"
            onClick={() => setVisaHistorik(!visaHistorik)}
            className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide"
            style={{ borderColor: 'var(--border)', color: 'var(--text-muted)', background: 'var(--bg)' }}
          >
            <span>Historik ({historik.length})</span>
            <span>{visaHistorik ? 'Dölj' : 'Visa'}</span>
          </button>
          {visaHistorik && (
            <div className="mt-2 rounded-lg border p-3" style={{ borderColor: 'var(--border)' }}>
              {laddar ? <p className="text-xs" style={{ color: 'var(--text-subtle)' }}>Laddar...</p>
                : historik.length === 0 ? <p className="text-xs" style={{ color: 'var(--text-subtle)' }}>Ingen historik.</p>
                : historik.map(h => (
                  <div key={h.id} className="mb-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <span style={{ color: 'var(--text-subtle)' }}>{new Date(h.created_at).toLocaleString('sv-SE')}</span>
                    {' '}{historikText(h, vikarier)}
                    {h.utförd_av_profil && <span> · Utfört av {h.utförd_av_profil.namn ?? h.utförd_av_profil.epost}</span>}
                  </div>
                ))}
            </div>
          )}
        </section>
      </div>

      <div className="border-t p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
        {(harAktivBokning || pass.frånvaro_id) && (
          <div className="mb-3 rounded-lg border px-3 py-2 text-xs" style={{ borderColor: 'var(--border)', background: 'var(--bg)', color: 'var(--text-muted)' }}>
            {harAktivBokning && valdVikarie && !valdVikarieÄrRedanBokadPåPasset && (
              <p>
                Byter från <strong style={{ color: 'var(--text)' }}>{tillsattVikarie?.namn ?? 'nuvarande vikarie'}</strong> till <strong style={{ color: 'var(--text)' }}>{valdVikarie.namn}</strong>.
              </p>
            )}
            {pass.frånvaro_id && (
              <p>Kopplad frånvaro behålls när passet arkiveras.</p>
            )}
          </div>
        )}
        <label className="mb-3 flex items-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
          <input
            type="checkbox"
            checked={skickaNotis}
            onChange={e => setSkickaNotis(e.target.checked)}
            className="h-4 w-4 rounded border-gray-300"
          />
          Skicka push-notis vid förfrågan
        </label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
          {['bokat','bekräftat','obokat','notifierat'].includes(pass.status) && <Button variant="secondary" disabled={dagLast || sparar || harPassÄndringar} onClick={() => setSwapOpen(true)}>Byt eller flytta vikarie</Button>}
          {swapOpen && <SwapShiftsModal source={pass} substitutes={vikarier} isLocked={isLocked} onClose={() => setSwapOpen(false)} onSaved={() => { setSwapOpen(false); onSwapSaved(); }} />}
          {pass.vikarie_id && pass.status !== 'avbokat' && (
            <Button variant="secondary" onClick={registreraÅterbud} loading={sparar} disabled={dagLast}>
              Återbud – sök ersättare
            </Button>
          )}
          <Button onClick={bokaDirekt} loading={sparar} disabled={!kanBemannaMedValdVikarie}>
            {bemanningsKnappText}
          </Button>
          <Button variant="secondary" onClick={skickaFörfrågan} loading={sparar} disabled={!kanSkickaFörfrågan}>
  {valdVikarieHarFörfrågan ? 'Förfrågan skickad' : pass.vikarie_id ? 'Begär vikariebyte' : 'Skicka förfrågan'}
</Button>
{valdVikarieHarFörfrågan && (
  <Button variant="secondary" onClick={taTillbakaFörfrågan} loading={sparar}>
    Ta tillbaka förfrågan
  </Button>
)}
          <Button variant="secondary" onClick={sparaPassÄndringar} loading={sparar} disabled={!harPassÄndringar || pass.status === 'avbokat'}>
            Spara ändringar
          </Button>
          {pass.status === 'avbokat' ? (
            <>
            <Button onClick={återöppnaPass} loading={sparar} disabled={dagLast}>
              Återöppna pass
            </Button>
            <Button variant="danger" onClick={taBortAvbokatPass} loading={sparar}>
              Ta bort pass
            </Button>
            </>
          ) : (
            <Button variant="danger" onClick={avbokaPass} loading={sparar}>
              Arkivera pass
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
function NyttPassModal({ öppen, onStäng, personal, vikarier, frånvaron, onSkapad, förvaltDatum, förvaldFrånvaro, lastaDagar }: {
  öppen: boolean; onStäng: () => void; personal: Personal[]; vikarier: Vikarie[]; frånvaron: Frånvaro[]; onSkapad: () => void; förvaltDatum?: string; förvaldFrånvaro?: Frånvaro | null; lastaDagar: Set<string>;
}) {
  const [form, setForm] = useState({
    personal_id: '', datum: new Date().toISOString().slice(0, 10),
    tid_från: STANDARD_TID_FRÅN, tid_till: STANDARD_TID_TILL, grupp: '', anteckning: '', publicerad: false,
    veckopass: false,
    registreraFrånvaro: false, frånvaroHelDag: true,
  });
  const [laddar, setLaddar] = useState(false);
  const [hämtarSchema, setHämtarSchema] = useState(false);
  const [schemaInfo, setSchemaInfo] = useState('');
  const [veckopassTider, setVeckopassTider] = useState<Record<string, { aktiv: boolean; tid_från: string; tid_till: string }>>({});
  const [fel, setFel] = useState('');
  const [bemanningLäge, setBemanningLäge] = useState<'ingen' | 'förfrågan' | 'direkt'>('ingen');
  const [valdVikarieId, setValdVikarieId] = useState('');

  useEffect(() => {
    if (öppen) return;
    setBemanningLäge('ingen');
    setValdVikarieId('');
  }, [öppen]);

  useEffect(() => {
    if (!öppen) return;

    if (förvaldFrånvaro) {
      const datum = förvaltDatum ?? förvaldFrånvaro.datum_från;
      const frånvaroStart = förvaldFrånvaro.tid_från?.slice(0, 5) || STANDARD_TID_FRÅN;
      const frånvaroSlut = förvaldFrånvaro.tid_till?.slice(0, 5) || STANDARD_TID_TILL;
      const harFrånvaroTid = !förvaldFrånvaro.hel_dag && !!(förvaldFrånvaro.tid_från || förvaldFrånvaro.tid_till);

      setForm(prev => ({
        ...prev,
        personal_id: förvaldFrånvaro.personal_id,
        datum,
        tid_från: harFrånvaroTid ? frånvaroStart : prev.tid_från,
        tid_till: harFrånvaroTid ? frånvaroSlut : prev.tid_till,
        grupp: förvaldFrånvaro.personal?.arbetslag?.namn ?? prev.grupp,
        frånvaroHelDag: förvaldFrånvaro.hel_dag,
        registreraFrånvaro: false,
      }));
      setVeckopassTider({});

      if (harFrånvaroTid) {
        setSchemaInfo(`Tider hämtade från frånvaron: ${frånvaroStart}-${frånvaroSlut}.`);
      } else {
        void hämtaSchemaTid(förvaldFrånvaro.personal_id, datum);
      }
      return;
    }

    if (förvaltDatum) {
      setForm(prev => ({ ...prev, datum: förvaltDatum }));
      setVeckopassTider({});
    }
  }, [öppen, förvaltDatum, förvaldFrånvaro]);

  const veckopassDatum = form.veckopass && form.datum ? veckodagarFörVecka(form.datum) : [];
  const declined = useDeclinedShifts(öppen ? (form.veckopass ? veckopassDatum : [form.datum]) : []);
  const aktivaVeckopassDagar = veckopassDatum.filter(datum => tidFörDatum(datum).aktiv).length;

  function tidFörDatum(datum: string) {
    return veckopassTider[datum] ?? { aktiv: true, tid_från: form.tid_från, tid_till: form.tid_till };
  }

  function uppdateraVeckopassTid(datum: string, data: Partial<{ aktiv: boolean; tid_från: string; tid_till: string }>) {
    setVeckopassTider(prev => ({
      ...prev,
      [datum]: {
        aktiv: prev[datum]?.aktiv ?? true,
        tid_från: prev[datum]?.tid_från ?? form.tid_från,
        tid_till: prev[datum]?.tid_till ?? form.tid_till,
        ...data,
      },
    }));
  }

  function sammanfattaSchemaRader(rader: Schemarad[]) {
    const sorterade = rader
      .filter(r => r.tid_från && r.tid_till)
      .sort((a, b) => minuter(a.tid_från) - minuter(b.tid_från));

    if (sorterade.length === 0) return null;

    const första = sorterade[0];
    const sista = sorterade.reduce((senast, rad) =>
      minuter(rad.tid_till) > minuter(senast.tid_till) ? rad : senast
    , sorterade[0]);

    return {
      tid_från: första.tid_från!.slice(0, 5),
      tid_till: sista.tid_till!.slice(0, 5),
      grupp: [...new Set(sorterade.map(r => r.grupp).filter(Boolean))].slice(0, 3).join(', '),
      antal: sorterade.length,
    };
  }

  async function hämtaSchemaTid(personalId: string, datum: string) {
    if (!personalId || !datum) {
      setSchemaInfo('');
      return;
    }

    setHämtarSchema(true);
    setSchemaInfo('');

    const res = await frånvaroApi.hämtaSchemaraderFörFrånvaro(personalId, datum, datum);
    const rader = ((res.data ?? []) as Schemarad[])
      .filter(r => r.datum === datum && r.tid_från && r.tid_till)
      .sort((a, b) => minuter(a.tid_från) - minuter(b.tid_från));

    setHämtarSchema(false);

    const schemaTid = sammanfattaSchemaRader(rader);
    if (!schemaTid) {
      setSchemaInfo('Inget schema hittades för vald person och dag. Tiderna kan anges manuellt.');
      return;
    }

    setForm(prev => ({
      ...prev,
      tid_från: schemaTid.tid_från,
      tid_till: schemaTid.tid_till,
      grupp: schemaTid.grupp || prev.grupp,
    }));

    setSchemaInfo(`Tider hämtade från schema: ${schemaTid.tid_från}-${schemaTid.tid_till} (${schemaTid.antal} lektioner).`);
  }

  async function hämtaVeckopassSchemaTider(personalId: string, startDatum: string) {
    if (!personalId || !startDatum) {
      setSchemaInfo('');
      return;
    }

    const datum = veckodagarFörVecka(startDatum);
    if (datum.length === 0) return;

    setHämtarSchema(true);
    setSchemaInfo('');

    const res = await frånvaroApi.hämtaSchemaraderFörFrånvaro(personalId, datum[0], datum[datum.length - 1]);
    const rader = ((res.data ?? []) as Schemarad[]).filter(r => r.datum && r.tid_från && r.tid_till);
    const tiderPerDatum: Record<string, { aktiv: boolean; tid_från: string; tid_till: string }> = {};
    const grupper: string[] = [];
    let förstaSchemaTid: { tid_från: string; tid_till: string } | null = null;
    let dagarMedSchema = 0;
    let antalRader = 0;

    for (const dag of datum) {
      const schemaTid = sammanfattaSchemaRader(rader.filter(r => r.datum === dag));
      if (schemaTid) {
        dagarMedSchema += 1;
        antalRader += schemaTid.antal;
        förstaSchemaTid ??= { tid_från: schemaTid.tid_från, tid_till: schemaTid.tid_till };
        if (schemaTid.grupp) grupper.push(schemaTid.grupp);
        tiderPerDatum[dag] = {
          aktiv: true,
          tid_från: schemaTid.tid_från,
          tid_till: schemaTid.tid_till,
        };
      } else {
        tiderPerDatum[dag] = {
          aktiv: true,
          tid_från: STANDARD_TID_FRÅN,
          tid_till: STANDARD_TID_TILL,
        };
      }
    }

    setVeckopassTider(tiderPerDatum);
    setHämtarSchema(false);

    setForm(prev => ({
      ...prev,
      tid_från: förstaSchemaTid?.tid_från ?? prev.tid_från,
      tid_till: förstaSchemaTid?.tid_till ?? prev.tid_till,
      grupp: [...new Set(grupper)].slice(0, 3).join(', ') || prev.grupp,
    }));

    setSchemaInfo(
      dagarMedSchema > 0
        ? `Tider hämtade per dag från schema: ${dagarMedSchema} av ${datum.length} dagar (${antalRader} lektioner).`
        : 'Inget schema hittades för vald person och vecka. Standardtider kan justeras per dag.'
    );
  }

  async function spara() {
    setLaddar(true);
    setFel('');

    const passSomSkaSkapas = form.veckopass
      ? veckopassDatum
          .map((datum) => ({ datum, ...tidFörDatum(datum) }))
          .filter((dag) => dag.aktiv)
      : [{ datum: form.datum, aktiv: true, tid_från: form.tid_från, tid_till: form.tid_till }];

    if (passSomSkaSkapas.length === 0) {
      setLaddar(false);
      setFel('Välj minst en dag för veckopasset.');
      return;
    }

    const lastaPassDagar = passSomSkaSkapas.filter((dag) => lastaDagar.has(dag.datum));
    if (lastaPassDagar.length > 0) {
      setLaddar(false);
      setFel(`Dagen är låst: ${lastaPassDagar.map((dag) => dag.datum).join(', ')}. Lås upp dagen innan du skapar pass.`);
      return;
    }

    for (const dag of passSomSkaSkapas) {
      if (!dag.tid_från || !dag.tid_till || dag.tid_från >= dag.tid_till) {
        setLaddar(false);
        setFel('Kontrollera tiderna för veckopasset.');
        return;
      }
    }

    if (form.personal_id) {
      for (const dag of passSomSkaSkapas) {
        const befintliga = await passApi.lista({ datumFrån: dag.datum, datumTill: dag.datum });
        const krock = ((befintliga.data ?? []) as Bemanning[]).find(p =>
          p.personal_id === form.personal_id &&
          p.status !== 'avbokat' &&
          dag.tid_från < p.tid_till &&
          dag.tid_till > p.tid_från
        );

        if (krock) {
          setLaddar(false);
          const namn = personal.find(p => p.id === form.personal_id)?.namn ?? 'Personen';
          setFel(`${namn} har redan ett pass ${dag.datum} ${krock.tid_från.slice(0, 5)}-${krock.tid_till.slice(0, 5)} som överlappar.`);
          return;
        }
      }
    }

    if (bemanningLäge !== 'ingen' && !valdVikarieId) {
      setLaddar(false);
      setFel('Välj vikarie eller ändra bemanning till "Ingen bemanning".');
      return;
    }

    const valdVikarie = vikarier.find(v => v.id === valdVikarieId);
    const skapadePass: Bemanning[] = [];
    if (bemanningLäge === 'förfrågan') {
      try { if (!await confirmDeclines(passSomSkaSkapas.map(p => p.datum), valdVikarieId)) { setLaddar(false); return; } }
      catch (error) { setFel((error as Error).message); setLaddar(false); return; }
    }

    for (const dag of passSomSkaSkapas) {
      let frånvaroId: string | null = förvaldFrånvaro?.id ?? null;

      if (!frånvaroId && form.registreraFrånvaro && form.personal_id) {
        const befintligFrånvaro = frånvaron.find((frånvaro) =>
          frånvaro.personal_id === form.personal_id &&
          frånvaro.datum_från <= dag.datum &&
          frånvaro.datum_till >= dag.datum
        );

        if (befintligFrånvaro) {
          frånvaroId = befintligFrånvaro.id;
        } else {
        const frånvaroRes = await frånvaroApi.skapa({
          personal_id: form.personal_id,
          datum_från: dag.datum,
          datum_till: dag.datum,
          hel_dag: form.frånvaroHelDag,
          tid_från: form.frånvaroHelDag ? null : dag.tid_från,
          tid_till: form.frånvaroHelDag ? null : dag.tid_till,
          orsak: null,
          anteckning: form.anteckning || null,
          skapad_av: null,
        });

        if (frånvaroRes.error) {
          setLaddar(false);
          setFel(frånvaroRes.error.message);
          return;
        }

        frånvaroId = frånvaroRes.data?.id ?? null;
        }
      }

      const res = await passApi.skapa({
        personal_id: form.personal_id || null,
        frånvaro_id: frånvaroId,
        schemarad_id: null,
        vikarie_id: bemanningLäge === 'direkt' ? valdVikarieId : null,
        datum: dag.datum,
        tid_från: dag.tid_från,
        tid_till: dag.tid_till,
        typ: 'del_av_dag',
        ämne: null,
        grupp: form.grupp || null,
        sal: null,
        anteckning: form.anteckning || null,
        riktad_till_vikarie_id: bemanningLäge === 'förfrågan' ? valdVikarieId : null,
        publicerad: bemanningLäge === 'ingen' ? form.publicerad : false,
        status: bemanningLäge === 'förfrågan' ? 'notifierat' : bemanningLäge === 'direkt' ? 'bokat' : 'obokat',
        skapad_av: null,
      });

      if (res.error) {
        setLaddar(false);
        setFel(res.error.message.includes('dubbelbokad') || res.error.message.includes('redan bokad')
          ? 'Vikarien är redan bokad på ett pass som överlappar denna tid.'
          : res.error.message);
        return;
      }

      if (res.data) {
        skapadePass.push(res.data as Bemanning);
        await historikApi.skapa(res.data.id, 'pass_skapat', {
          ...(form.veckopass ? { typ: 'veckopass', datum: dag.datum } : {}),
          ...(frånvaroId ? { frånvaro_id: frånvaroId, åtgärd: förvaldFrånvaro ? 'skapade_pass_från_befintlig_frånvaro' : 'skapade_pass_med_frånvaro' } : {}),
        });

        if (bemanningLäge === 'förfrågan') {
          await historikApi.skapa(res.data.id, 'vikarie_notifierat', {
            vikarie_id: valdVikarieId,
            vikarie_namn: valdVikarie?.namn,
            ...(form.veckopass ? { typ: 'veckopass', samlad_notis: true } : {}),
          });
        }

        if (bemanningLäge === 'direkt') {
          await historikApi.skapa(res.data.id, 'vikarie_bokat', {
            vikarie_id: valdVikarieId,
            vikarie_namn: valdVikarie?.namn,
            ...(form.veckopass ? { typ: 'veckopass', samlad_notis: true } : {}),
          });
        }
      }
    }

    const notisPass = skapadePass[0];
    if (notisPass && valdVikarieId) {
      if (bemanningLäge === 'förfrågan') {
        await notisApi.skickaNotiser(notisPass.id, [valdVikarieId]);
      } else if (bemanningLäge === 'direkt') {
        await notisApi.skickaPassAndrat(notisPass.id, valdVikarieId);
      }
    }

    setLaddar(false);
    onSkapad();
    onStäng();
  }


  useEffect(() => {
    if (!öppen || laddar) return;

    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        spara();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [öppen, laddar, form, bemanningLäge, valdVikarieId]);

  return (
    <Modal öppen={öppen} onStäng={onStäng} titel="Skapa vikariepass" bredd="lg">
      <div className="space-y-4 pb-2">
        {fel && <Alert typ="error">{fel}</Alert>}

        <Select
          label="Personal, valfritt"
          value={form.personal_id}
          onChange={e => {
            const personal_id = e.target.value;
            setForm({ ...form, personal_id, registreraFrånvaro: personal_id ? form.registreraFrånvaro : false });
            if (form.veckopass) {
              hämtaVeckopassSchemaTider(personal_id, form.datum);
            } else {
              hämtaSchemaTid(personal_id, form.datum);
            }
          }}
        >
          <option value="">Fristående pass</option>
          {personal.map(p => <option key={p.id} value={p.id}>{p.namn}</option>)}
        </Select>
        <Input
          label={form.veckopass ? "Vecka som ska skapas *" : "Datum *"}
          type="date"
          value={form.datum}
          onChange={e => {
            const datum = e.target.value;
            setForm({ ...form, datum });
            setVeckopassTider({});
            if (form.veckopass) {
              hämtaVeckopassSchemaTider(form.personal_id, datum);
            } else {
              hämtaSchemaTid(form.personal_id, datum);
            }
          }}
        />
        <section className="rounded-xl border p-2" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: false, label: 'En dag', hjälp: 'Skapa ett pass' },
              { id: true, label: 'Veckopass', hjälp: 'Mån-fre' },
            ].map(val => {
              const aktiv = form.veckopass === val.id;
              return (
                <button
                  key={val.label}
                  type="button"
                  onClick={() => {
                    setForm({ ...form, veckopass: val.id });
                    setVeckopassTider({});
                    if (val.id) {
                      hämtaVeckopassSchemaTider(form.personal_id, form.datum);
                    } else {
                      hämtaSchemaTid(form.personal_id, form.datum);
                    }
                  }}
                  className="rounded-lg border px-3 py-2 text-left transition"
                  style={{
                    borderColor: aktiv ? 'var(--blue)' : 'var(--border)',
                    background: aktiv ? 'color-mix(in srgb, var(--blue) 14%, var(--bg-card))' : 'var(--bg-card)',
                  }}
                >
                  <span className="block text-sm font-semibold" style={{ color: aktiv ? 'var(--blue)' : 'var(--text)' }}>{val.label}</span>
                  <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{val.hjälp}</span>
                </button>
              );
            })}
          </div>
          {form.veckopass && (
            <p className="mt-2 px-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Skapar ett pass per vald vardag. Tider kan justeras per dag och bara en notis skickas.
            </p>
          )}
        </section>

        {form.veckopass && veckopassDatum.length > 0 && (
          <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                  Veckans pass
                </p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{aktivaVeckopassDagar} dagar valda</p>
              </div>
              <button
                type="button"
                onClick={() => setVeckopassTider({})}
                className="text-xs font-medium"
                style={{ color: 'var(--text-muted)' }}
              >
                Återställ
              </button>
            </div>

            <div className="space-y-2">
              {veckopassDatum.map(datum => {
                const dagensTid = tidFörDatum(datum);

                return (
                  <div
                    key={datum}
                    className="rounded-lg border p-3 transition"
                    style={{
                      borderColor: dagensTid.aktiv ? 'var(--blue)' : 'var(--border)',
                      background: dagensTid.aktiv ? 'color-mix(in srgb, var(--blue) 7%, transparent)' : 'transparent',
                    }}
                  >
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <label className="flex min-w-0 items-start gap-3">
                        <input
                          type="checkbox"
                          checked={dagensTid.aktiv}
                          onChange={e => uppdateraVeckopassTid(datum, { aktiv: e.target.checked })}
                          className="mt-1 h-4 w-4 shrink-0 rounded"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold capitalize" style={{ color: 'var(--text)' }}>
                            {new Date(`${datum}T12:00:00`).toLocaleDateString('sv-SE', { weekday: 'short', day: 'numeric', month: 'short' })}
                          </span>
                          <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{datum}</span>
                        </span>
                      </label>
                      <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{
                        background: dagensTid.aktiv ? 'color-mix(in srgb, var(--blue) 16%, transparent)' : 'var(--hover)',
                        color: dagensTid.aktiv ? 'var(--blue)' : 'var(--text-muted)',
                      }}>
                        {dagensTid.aktiv ? 'Ingår' : 'Hoppas över'}
                      </span>
                    </div>
                    <div className="admin-time-grid grid gap-2">
                      <label>
                        <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>Från</span>
                        <input
                          type="time"
                          value={dagensTid.tid_från}
                          disabled={!dagensTid.aktiv}
                          onChange={e => uppdateraVeckopassTid(datum, { tid_från: e.target.value })}
                          className="w-full rounded-md border px-2 py-2 text-sm disabled:opacity-40"
                          style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
                        />
                      </label>
                      <label>
                        <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>Till</span>
                        <input
                          type="time"
                          value={dagensTid.tid_till}
                          disabled={!dagensTid.aktiv}
                          onChange={e => uppdateraVeckopassTid(datum, { tid_till: e.target.value })}
                          className="w-full rounded-md border px-2 py-2 text-sm disabled:opacity-40"
                          style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {(hämtarSchema || schemaInfo) && (
          <p className="rounded-lg border px-3 py-2 text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
            {hämtarSchema ? 'Hämtar tider från schema...' : schemaInfo}
          </p>
        )}

        <div className="admin-time-grid grid gap-3">
          <Input label={form.veckopass ? "Standard från kl *" : "Från kl *"} type="time" value={form.tid_från} onChange={e => setForm({ ...form, tid_från: e.target.value })} />
          <Input label={form.veckopass ? "Standard till kl *" : "Till kl *"} type="time" value={form.tid_till} onChange={e => setForm({ ...form, tid_till: e.target.value })} />
        </div>
        <Input label="Grupp" value={form.grupp} onChange={e => setForm({ ...form, grupp: e.target.value })} />
        {form.personal_id && (
          <section className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
            <label className="flex items-start gap-2 text-sm" style={{ color: 'var(--text)' }}>
              <input
                type="checkbox"
                checked={form.registreraFrånvaro}
                onChange={e => setForm({ ...form, registreraFrånvaro: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-gray-300"
              />
              <span>
                Registrera även frånvaro
                <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>
                  Skapar frånvaro för vald personal och kopplar passet till den.
                </span>
              </span>
            </label>

            {form.registreraFrånvaro && (
              <div className="mt-3">
                <label className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
                  <input
                    type="checkbox"
                    checked={form.frånvaroHelDag}
                    onChange={e => setForm({ ...form, frånvaroHelDag: e.target.checked })}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  Heldag
                </label>
              </div>
            )}
          </section>
        )}
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium" style={{ color: 'var(--text)' }}>Kommentar</label>
          <textarea
            value={form.anteckning}
            onChange={e => setForm({ ...form, anteckning: e.target.value })}
            rows={3}
            className="rounded-md border px-3 py-2 text-sm"
            style={{ background: 'var(--input-bg)', color: 'var(--text)', borderColor: 'var(--border)' }}
          />
        </div>
        <section className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
          <div className="mb-3">
            <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Bemanning</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {form.veckopass
                ? 'Välj vikarie här om samma person ska kopplas till alla valda dagar. Endast en notis skickas.'
                : 'Välj vikarie direkt när passet skapas.'}
            </p>
          </div>

          <div className="mb-3 grid gap-2 sm:grid-cols-3">
            {[
              { id: 'ingen', label: 'Ingen bemanning', hjälp: 'Skapa som obokat eller ledigt' },
              { id: 'förfrågan', label: 'Skicka förfrågan', hjälp: 'Vikarien får svara' },
              { id: 'direkt', label: 'Boka direkt', hjälp: 'Kopplas direkt' },
            ].map(val => {
              const aktiv = bemanningLäge === val.id;
              return (
                <button
                  key={val.id}
                  type="button"
                  onClick={() => {
                    setBemanningLäge(val.id as typeof bemanningLäge);
                    if (val.id !== 'ingen') setForm(prev => ({ ...prev, publicerad: false }));
                  }}
                  className="rounded-lg border px-3 py-2 text-left transition"
                  style={{
                    borderColor: aktiv ? 'var(--blue)' : 'var(--border)',
                    background: aktiv ? 'color-mix(in srgb, var(--blue) 14%, var(--bg-card))' : 'var(--bg-card)',
                    color: aktiv ? 'var(--blue)' : 'var(--text)',
                  }}
                >
                  <span className="block text-sm font-semibold">{val.label}</span>
                  <span className="block text-xs" style={{ color: aktiv ? 'var(--blue)' : 'var(--text-muted)' }}>{val.hjälp}</span>
                </button>
              );
            })}
          </div>

          {bemanningLäge !== 'ingen' && (
            <Select
              label="Vikarie"
              value={valdVikarieId}
              onChange={e => setValdVikarieId(e.target.value)}
            >
              <option value="">Välj vikarie...</option>
              {vikarier.map(v => <option key={v.id} value={v.id}>{v.namn}{declineText(declined.rows, v.id) ? ` · Tackat nej: ${declineText(declined.rows, v.id)}` : ''}</option>)}
            </Select>
          )}
        </section>
        <label className="flex items-start gap-2 rounded-xl border p-3 text-sm" style={{ color: 'var(--text)', borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
          <input
            type="checkbox"
            checked={form.publicerad}
            disabled={bemanningLäge !== 'ingen'}
            onChange={e => setForm({ ...form, publicerad: e.target.checked })}
            className="mt-0.5 h-4 w-4 rounded border-gray-300"
          />
          <span>
            Publicera direkt för vikarier
            {bemanningLäge !== 'ingen' && (
              <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>Inte tillgängligt när vikarie redan valts.</span>
            )}
          </span>
        </label>
        <div className="grid grid-cols-2 gap-2 border-t py-3 sm:flex sm:justify-end" style={{ background: 'var(--bg-card)', borderColor: 'var(--border)' }}>
          <Button variant="secondary" onClick={onStäng}>Avbryt</Button>
          <Button loading={laddar} onClick={spara}>
            {form.veckopass ? 'Skapa veckopass' : 'Skapa pass'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export default function Bemanning() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [pass, setPass] = useState<Bemanning[]>([]);
  const [veckansPass, setVeckansPass] = useState<Bemanning[]>([]);
  const [vikarier, setVikarier] = useState<Vikarie[]>([]);
  const [personal, setPersonal] = useState<Personal[]>([]);
  const [frånvaron, setFrånvaron] = useState<Frånvaro[]>([]);
  const [laddar, setLaddar] = useState(true);
  const [valtPass, setValtPass] = useState<Bemanning | null>(null);
  const [skapaModal, setSkapaModal] = useState(false);
  const [skapaDatum, setSkapaDatum] = useState<string | undefined>(undefined);
  const [förvaldFrånvaroFörPass, setFörvaldFrånvaroFörPass] = useState<Frånvaro | null>(null);
  const [statusFilter, setStatusFilter] = useState<PassStatus | ''>('');
  const [vikarieFilter, setVikarieFilter] = useState('');
  const [snabbFilter, setSnabbFilter] = useState<SnabbFilterTyp>('alla');
  const [synligaSnabbfilter, setSynligaSnabbfilter] = useState<Set<SnabbFilterTyp>>(() => {
    try {
      const sparade = window.localStorage.getItem(SYNLIGA_SNABBFILTER_KEY);
      if (!sparade) return new Set();
      const värden = JSON.parse(sparade) as SnabbFilterTyp[];
      return new Set(värden.filter((värde) => SNABBFILTER.some((filter) => filter.id === värde)));
    } catch {
      return new Set();
    }
  });
  const [bemanningSok, setBemanningSok] = useState('');
  const [datumFrån, setDatumFrån] = useState('');
  const [datumTill, setDatumTill] = useState('');
  const [döljPasserade, setDöljPasserade] = useState(false);
  const [veckaStart, setVeckaStart] = useState(() => standardVeckaStartIso());
  const [mobilDag, setMobilDag] = usePlanningDay(veckaStart);
  const mobil = useMediaQuery('(max-width: 767px)');
  const [lastaDagar, setLastaDagar] = useState<Set<string>>(() => lasLastaDagar());
  const [valda, setValda] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (mobil) setValda(new Set());
  }, [mobil, mobilDag]);
  const [copySource, setCopySource] = useState<Bemanning[] | null>(null);
  const [copyResult, setCopyResult] = useState('');
  const [massVikarieId, setMassVikarieId] = useState('');
  const [massSkickaNotis, setMassSkickaNotis] = useState(true);
  const [massSparar, setMassSparar] = useState(false);
  const [massFel, setMassFel] = useState('');
  const [avbokningsPassIds, setAvbokningsPassIds] = useState<Set<string>>(new Set());
  const [arkiveraValda, setArkiveraValda] = useState(false);
  const [arkiverar, setArkiverar] = useState(false);
  const [senastMarkeradIndex, setSenastMarkeradIndex] = useState<number | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(SYNLIGA_SNABBFILTER_KEY, JSON.stringify([...synligaSnabbfilter]));
    } catch {
      // Synliga genvägar är en lokal preferens, inte kritisk data.
    }
  }, [synligaSnabbfilter]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LASTA_DAGAR_KEY, JSON.stringify([...lastaDagar].sort()));
    } catch {
      // Lokalt daglås är en adminpreferens.
    }
  }, [lastaDagar]);

  const ladda = useCallback(async () => {
    const veckaSlutFörFrånvaro = läggTillDagarIso(veckaStart, 4);
    const veckohämtning = passApi.lista({ datumFrån: veckaStart, datumTill: veckaSlutFörFrånvaro });
    const [pRes, vRes, perRes, fRes, veckaPassRes] = await Promise.all([
      !statusFilter && !datumFrån && !datumTill ? veckohämtning : passApi.lista({
        status: statusFilter ? [statusFilter] : undefined,
        datumFrån: datumFrån || (datumTill ? undefined : veckaStart),
        datumTill: datumTill || (datumFrån ? undefined : veckaSlutFörFrånvaro),
      }),
      vikariApi.lista(),
      personalApi.lista(),
      frånvaroApi.lista(veckaStart, veckaSlutFörFrånvaro),
      veckohämtning,
    ]);
    const passLista = (pRes.data ?? []) as Bemanning[];
    setPass(passLista);
    setVikarier((vRes.data ?? []) as Vikarie[]);
    setPersonal((perRes.data ?? []) as Personal[]);
    setFrånvaron((fRes.data ?? []) as Frånvaro[]);
    setVeckansPass((veckaPassRes.data ?? []) as Bemanning[]);

    const avbokningsIds = new Set<string>();
    const aktivaBokningar = passLista.filter(passrad =>
      !!passrad.vikarie_id && (passrad.status === 'bokat' || passrad.status === 'bekräftat'));
    const meddelandeRes = await passmeddelandeApi.listaVikariemeddelanden(aktivaBokningar.map(p => p.id));
    for (const meddelande of meddelandeRes.data ?? []) {
      if (ärAvbokningsförfrågan(meddelande.meddelande)) avbokningsIds.add(meddelande.pass_id);
    }
    setAvbokningsPassIds(avbokningsIds);

    setLaddar(false);
  }, [statusFilter, datumFrån, datumTill, veckaStart]);

  useEffect(() => { ladda(); }, [ladda]);
  useEffect(() => subscribeShiftUpdates(updated => {
    const merge = (row: Bemanning): Bemanning => ({ ...row, ...updated,
      personal: row.personal_id === updated.personal_id ? row.personal : updated.personal });
    setPass(previous => previous.map(row => row.id === updated.id ? merge(row) : row));
    setValtPass(previous => previous?.id === updated.id ? merge(previous) : previous);
  }), []);
  useRealtimeRefresh(true, ladda, ['vikariepass', 'frånvaro', 'passmeddelanden', 'notiser', 'pass_bilagor']);

  const passIdFrånUrl = searchParams.get('pass');

  useEffect(() => {
    if (!passIdFrånUrl) return;

    const hittatPass = pass.find(p => p.id === passIdFrånUrl);
    if (hittatPass) {
      setValtPass(hittatPass);
      return;
    }

    let aktiv = true;
    passApi.hämta(passIdFrånUrl).then((res) => {
      if (!aktiv || res.error || !res.data) return;
      const hämtatPass = res.data as Bemanning;
      setValtPass(hämtatPass);
      setPass(prev => prev.some(p => p.id === hämtatPass.id) ? prev : [...prev, hämtatPass]);
    });

    return () => {
      aktiv = false;
    };
  }, [passIdFrånUrl, pass]);

  function stängPassModal() {
    setValtPass(null);

    if (searchParams.has('pass')) {
      const nästa = new URLSearchParams(searchParams);
      nästa.delete('pass');
      setSearchParams(nästa, { replace: true });
    }
  }

  async function arkiveraMånga() {
    setArkiverar(true);
    const ids = [...valda];

    for (const id of ids) {
      const res = await passApi.radera(id);
      if (!res.error) {
        await historikApi.skapa(id, 'pass_avbokat', { åtgärd: 'arkiverad_från_bemanning' }, 'Pass arkiverat från bemanningsvyn.');
      }
    }

    setPass(prev => prev.map(p => ids.includes(p.id) ? { ...p, status: 'avbokat' as PassStatus } : p));
    setValda(new Set());
    setArkiveraValda(false);
    setArkiverar(false);
    ladda();
  }


  async function bemannaMarkerade(typ: 'förfrågan' | 'boka') {
    if (massSparar) return;
    if (!massVikarieId) {
      setMassFel('Välj en vikarie först.');
      return;
    }

    const ids = [...valda];
    const passAttBemanna = pass
      .filter(p => ids.includes(p.id))
      .sort((a, b) => a.datum.localeCompare(b.datum) || minuter(a.tid_från) - minuter(b.tid_från));
    const valdVikarie = vikarier.find(v => v.id === massVikarieId);
    if (typ === 'förfrågan') {
      try { if (!await confirmDeclines(passAttBemanna.map(p => p.datum), massVikarieId)) return; }
      catch (error) { setMassFel((error as Error).message); return; }
    }

    if (passAttBemanna.length === 0) {
      setMassFel('Markera minst ett pass först.');
      return;
    }

    const låstaDatum = [...new Set(passAttBemanna.filter(p => arDagLast(p.datum)).map(p => p.datum))];
    if (låstaDatum.length > 0) {
      setMassFel(`Dagen är låst (${låstaDatum.join(', ')}). Lås upp dagen innan du bemannar markerade pass.`);
      return;
    }

    if (typ === 'förfrågan' && passAttBemanna.some(p => p.vikarie_id === massVikarieId)) {
      setMassFel('Den valda vikarien är redan bokad på ett av passen. Avmarkera det passet först.');
      return;
    }
    const byten = passAttBemanna.filter(p => p.vikarie_id && p.vikarie_id !== massVikarieId);
    if (typ === 'förfrågan' && byten.length && !window.confirm(
      `Begär vikariebyte till ${valdVikarie?.namn ?? 'vald vikarie'}?\n\n${byten.map(p => `${p.datum} ${p.tid_från.slice(0, 5)}-${p.tid_till.slice(0, 5)}: ${vikarier.find(v => v.id === p.vikarie_id)?.namn ?? 'Bokad vikarie'}`).join('\n')}\n\nFör varje pass sker bytet först när den nya vikarien tackar ja. Vid nej behålls den befintliga bokningen.`
    )) return;

    setMassSparar(true);
    setMassFel('');

    const uppdateradeIds: string[] = [];

    for (const passrad of passAttBemanna) {
      const res = typ === 'förfrågan'
        ? await passApi.läggTillFörfrågningar(passrad.id, [massVikarieId])
        : await passApi.uppdatera(passrad.id, { status: 'bokat', publicerad: false, vikarie_id: massVikarieId, riktad_till_vikarie_id: null } as any);

      if (res.error) {
        setMassSparar(false);
        setMassFel(res.error.message.includes('dubbelbokad') || res.error.message.includes('redan bokad')
          ? 'Vikarien är redan bokad på ett pass som överlappar någon av de markerade tiderna.'
          : res.error.message);
        return;
      }
      uppdateradeIds.push(passrad.id);
    }

    const notisPass = passAttBemanna[0];
    let notisMetadata: Record<string, unknown> = {
      samlad_åtgärd: true,
      antal_pass: passAttBemanna.length,
      notis_mottagare: valdVikarie?.namn ?? 'vikarien',
    };

    try {
      const { error } = massSkickaNotis
        ? (typ === 'förfrågan'
          ? await notisApi.skickaNotiser(notisPass.id, [massVikarieId])
          : await notisApi.skickaPassAndrat(notisPass.id, massVikarieId))
        : { error: null };
      notisMetadata = {
        ...notisMetadata,
        notis_skickad: massSkickaNotis && !error,
        notifiering: massSkickaNotis ? (error ? 'misslyckades' : 'skickad') : 'avstängd',
        notis_typ: typ === 'förfrågan' ? 'samlad_förfrågan' : 'samlad_bokning',
        notis_fel: error?.message ?? null,
      };
    } catch (error) {
      notisMetadata = {
        ...notisMetadata,
        notis_skickad: false,
        notifiering: 'misslyckades',
        notis_typ: typ === 'förfrågan' ? 'samlad_förfrågan' : 'samlad_bokning',
        notis_fel: error instanceof Error ? error.message : String(error),
      };
    }

    await Promise.all(passAttBemanna.map(passrad => historikApi.skapa(
      passrad.id,
      typ === 'förfrågan' ? 'vikarie_notifierat' : 'vikarie_bokat',
      {
        vikarie_id: massVikarieId,
        vikarie_namn: valdVikarie?.namn,
        tillfrågad_vikarie_namn: typ === 'förfrågan' ? valdVikarie?.namn : undefined,
        ...notisMetadata,
      }
    )));

    setPass(prev => prev.map(p => {
      if (!uppdateradeIds.includes(p.id)) return p;
      return typ === 'förfrågan'
        ? { ...p, status: (p.vikarie_id ? (p.status === 'bekräftat' ? 'bekräftat' : 'bokat') : 'notifierat') as PassStatus, publicerad: false }
        : { ...p, status: 'bokat' as PassStatus, publicerad: false, vikarie_id: massVikarieId, riktad_till_vikarie_id: null };
    }));
    setValda(new Set());
    setMassVikarieId('');
    setMassSparar(false);
    ladda();
  }

  const declined = useDeclinedShifts(pass.filter(p => valda.has(p.id)).map(p => p.datum));
  if (laddar) return <LaddaSida />;

  const bemanningSokTerm = bemanningSok.trim().toLowerCase();
  const visadePass = bemanningSokTerm
    ? pass.filter((p) => {
        const bokadVikarie = p.vikarie_id ? vikarier.find(v => v.id === p.vikarie_id)?.namn : '';
        const riktadVikarie = p.riktad_till_vikarie_id ? vikarier.find(v => v.id === p.riktad_till_vikarie_id)?.namn : '';
        const text = [
          p.personal?.namn,
          p.personal?.arbetslag?.namn,
          p.grupp,
          p.ämne,
          p.anteckning,
          p.datum,
          p.tid_från,
          p.tid_till,
          p.status,
          p.status ? PASS_STATUS_LABELS[p.status] : '',
          bokadVikarie,
          riktadVikarie,
        ].filter(Boolean).join(' ').toLowerCase();

        return text.includes(bemanningSokTerm);
      })
    : pass;

  const grupper = grupperaPasser(visadePass);
  const grupperEfterVikarie = vikarieFilter
    ? grupper.filter(grupp => grupp.pass.some(p => p.vikarie_id === vikarieFilter))
    : grupper;
  function gruppInfo(grupp: Passgrupp) {
    const harBokad = grupp.pass.some(p => !!p.vikarie_id && (p.status === 'bokat' || p.status === 'bekräftat'));
    const harAvbokningsförfrågan = grupp.pass.some(p => avbokningsPassIds.has(p.id) && !!p.vikarie_id && (p.status === 'bokat' || p.status === 'bekräftat'));
    const harRiktadFörfrågan = grupp.pass.some(p =>
      p.status === 'notifierat' && (!!p.riktad_till_vikarie_id || väntandeFörfrågningar(p).length > 0)
    );
    const publicerad = grupp.pass.some(p => p.publicerad);
    const avbokad = grupp.pass.every(p => p.status === 'avbokat');
    const passerad = ärGruppPasserad(grupp);
    const ejPublicerad = !publicerad && !harBokad && !harRiktadFörfrågan && !avbokad;
    const ledigtPassKräverÅtgärd = publicerad && !harBokad && !harRiktadFörfrågan && !avbokad;
    const atgard = !passerad && (harAvbokningsförfrågan || harRiktadFörfrågan || ejPublicerad || ledigtPassKräverÅtgärd);

    return { harBokad, harAvbokningsförfrågan, harRiktadFörfrågan, publicerad, avbokad, passerad, ejPublicerad, atgard };
  }

  function matcharSnabbFilter(grupp: Passgrupp, filter: SnabbFilterTyp) {
    const info = gruppInfo(grupp);

    if (filter === 'arkiv') return info.passerad || info.avbokad;
    if ((info.passerad || info.avbokad) && döljPasserade) return false;

    if (filter === 'alla') return true;
    if (filter === 'atgard') return info.atgard;
    if (filter === 'lediga') return info.publicerad && !info.harBokad && !info.avbokad;
    if (filter === 'bokade') return info.harBokad;
    if (filter === 'ej_publicerade') return info.ejPublicerad;
    return true;
  }

  const filterCounts: Record<SnabbFilterTyp, number> = {
    alla: grupperEfterVikarie.filter(g => matcharSnabbFilter(g, 'alla')).length,
    atgard: grupperEfterVikarie.filter(g => matcharSnabbFilter(g, 'atgard')).length,
    lediga: grupperEfterVikarie.filter(g => matcharSnabbFilter(g, 'lediga')).length,
    bokade: grupperEfterVikarie.filter(g => matcharSnabbFilter(g, 'bokade')).length,
    ej_publicerade: grupperEfterVikarie.filter(g => matcharSnabbFilter(g, 'ej_publicerade')).length,
    arkiv: grupperEfterVikarie.filter(g => matcharSnabbFilter(g, 'arkiv')).length,
  };

  const filtreradeGrupper = grupperEfterVikarie
    .filter(grupp => matcharSnabbFilter(grupp, snabbFilter))
    .sort((a, b) => sorteraPassgrupper(a, b, snabbFilter === 'arkiv'));
  const veckodagar = Array.from({ length: 5 }, (_, index) => läggTillDagarIso(veckaStart, index));
  const kalenderGrupper = snabbFilter === 'arkiv'
    ? filtreradeGrupper
    : filtreradeGrupper.filter(grupp => veckodagar.includes(grupp.datum));
  const grupperPerDag = veckodagar.map((datum) => ({
    datum,
    grupper: kalenderGrupper.filter(grupp => grupp.datum === datum),
  }));
  const frånvaroFörslagPerDag = new Map(veckodagar.map((datum) => [
    datum,
    absenceSuggestions(frånvaron, veckansPass, datum)
      .sort((a, b) => (a.personal?.arbetslag?.namn ?? '').localeCompare(b.personal?.arbetslag?.namn ?? '', 'sv') || (a.personal?.namn ?? '').localeCompare(b.personal?.namn ?? '', 'sv')),
  ]));
  const synligaDagar = grupperPerDag;
  const kalenderKolumner = Math.max(1, Math.min(synligaDagar.length, 5));
  const kalenderKolumnerMd = Math.max(1, Math.min(synligaDagar.length, 2));
  const veckaSlut = veckodagar[4];
  const idag = new Date().toLocaleDateString('sv-SE');
  const aktivaFilterAntal = [
    bemanningSok,
    statusFilter,
    datumFrån,
    datumTill,
    vikarieFilter,
    snabbFilter !== 'alla' ? snabbFilter : '',
  ].filter(Boolean).length;
  const valdaPass = pass.filter(p => valda.has(p.id));
  const valdaPassMedFrånvaro = valdaPass.filter(p => !!p.frånvaro_id).length;
  const arkiveringsText = valdaPassMedFrånvaro > 0
    ? `Arkivera ${valda.size} markerade pass? ${valdaPassMedFrånvaro} av passen är kopplade till frånvaro. Passen flyttas till Arkiv och frånvaron behålls.`
    : `Arkivera ${valda.size} markerade pass? Passen flyttas till Arkiv. Historik, notiser och meddelanden behålls.`;

  function snabbfilterLabel(filterId: SnabbFilterTyp) {
    const filter = SNABBFILTER.find((f) => f.id === filterId);
    if (!filter) return filterId;
    return filter.id === 'alla' && döljPasserade ? 'Aktiva' : filter.label;
  }

  function togglaSynligtSnabbfilter(filterId: SnabbFilterTyp) {
    setSynligaSnabbfilter((prev) => {
      const nästa = new Set(prev);
      if (nästa.has(filterId)) nästa.delete(filterId);
      else nästa.add(filterId);
      return nästa;
    });
  }

  function sättGruppMarkerad(grupp: Passgrupp, markerad: boolean, index: number, shiftKey = false) {
    const ny = new Set(valda);

    if (shiftKey && senastMarkeradIndex !== null) {
      const start = Math.min(senastMarkeradIndex, index);
      const slut = Math.max(senastMarkeradIndex, index);
      filtreradeGrupper.slice(start, slut + 1).forEach(g => {
        g.pass.forEach(p => markerad ? ny.add(p.id) : ny.delete(p.id));
      });
    } else {
      grupp.pass.forEach(p => markerad ? ny.add(p.id) : ny.delete(p.id));
    }

    setValda(ny);
    setSenastMarkeradIndex(index);
  }

  function arDagLast(datum: string) {
    return lastaDagar.has(datum);
  }

  function togglaDagLas(datum: string) {
    setLastaDagar(prev => {
      const nasta = new Set(prev);
      if (nasta.has(datum)) nasta.delete(datum);
      else nasta.add(datum);
      return nasta;
    });
  }

  function öppnaSkapaPass(datum?: string, frånvaro?: Frånvaro | null) {
    if (datum && arDagLast(datum)) return;
    setSkapaDatum(datum);
    setFörvaldFrånvaroFörPass(frånvaro ?? null);
    setSkapaModal(true);
  }

  function stängSkapaPass() {
    setSkapaModal(false);
    setFörvaldFrånvaroFörPass(null);
  }

  function efterSkapatPass() {
    setFörvaldFrånvaroFörPass(null);
    ladda();
  }

  function öppnaPassDetaljer(pass: Bemanning, element?: HTMLElement | null) {
    element?.blur();
    setValtPass(pass);
    const nästa = new URLSearchParams(searchParams);
    nästa.set('pass', pass.id);
    setSearchParams(nästa, { replace: true });
  }


  return (
    <div className="flex h-full min-h-0">
      <div className={`admin-staffing flex min-h-0 min-w-0 flex-1 flex-col px-2 pb-6 pt-2 sm:px-4 sm:pt-3 lg:px-5 ${valtPass ? 'hidden lg:flex' : ''}`}>
        <div className="mb-3 flex items-start justify-between gap-2 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-subtle)' }}>Veckoplanering</p>
            <h1 className="text-xl font-semibold leading-tight" style={{ color: 'var(--text)' }}>Bemanning</h1>
            <p className="mt-1 text-sm" style={{ color: filterCounts.atgard > 0 ? '#f97316' : 'var(--text-muted)' }}>
              {filterCounts.atgard > 0 ? `${filterCounts.atgard} pass behöver åtgärd` : 'Inga akuta pass just nu'}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            {valda.size > 0 && (
              <Button variant="danger" size="sm" onClick={() => setArkiveraValda(true)}>
                Arkivera ({valda.size})
              </Button>
            )}
          </div>
        </div>

        <div className="mb-3 rounded-xl border p-2 sm:p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
          <div className="grid gap-3 xl:grid-cols-[minmax(190px,240px)_minmax(260px,1fr)_auto] xl:items-center">
            <div className="rounded-lg px-2 py-1.5" style={{ background: 'var(--bg)' }}>
              <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Vecka {veckonummer(veckaStart)}</p>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{kortVeckodag(veckaStart)} - {kortVeckodag(veckaSlut)}</p>
            </div>

            <label className="min-w-0">
              <span className="sr-only">Sök pass</span>
              <input
                type="search"
                value={bemanningSok}
                onChange={e => setBemanningSok(e.target.value)}
                placeholder="Sök personal, vikarie, grupp eller datum..."
                className="w-full rounded-lg border px-3 py-2 text-sm outline-none transition focus:ring-2"
                style={{
                  background: 'var(--input-bg)',
                  borderColor: bemanningSok ? 'var(--blue)' : 'var(--border)',
                  color: 'var(--text)',
                }}
              />
            </label>

            <div className="grid gap-2 sm:grid-cols-[auto_1fr] sm:items-center">
              <details className="relative">
                <summary className="flex h-full cursor-pointer list-none items-center justify-center rounded-lg border px-3 py-2 text-xs font-semibold" style={{ borderColor: 'var(--border)', color: aktivaFilterAntal ? 'var(--blue)' : 'var(--text)', background: 'var(--bg)' }}>
                  Filter{aktivaFilterAntal ? ` (${aktivaFilterAntal})` : ''}
                </summary>
                <div className="fixed inset-x-3 top-24 z-50 grid max-h-[72vh] gap-3 overflow-y-auto rounded-xl border p-3 shadow-xl sm:absolute sm:inset-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[min(92vw,640px)] sm:grid-cols-2" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
                  <div className="grid gap-2 sm:col-span-2">
                    <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-subtle)' }}>
                      Visa
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {SNABBFILTER.map((filter) => {
                        const aktiv = snabbFilter === filter.id;
                        return (
                          <button
                            key={filter.id}
                            type="button"
                            aria-pressed={aktiv}
                            onClick={() => setSnabbFilter(filter.id)}
                            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-semibold"
                            style={{
                              background: aktiv ? 'var(--blue)' : 'var(--bg)',
                              borderColor: aktiv ? 'var(--blue)' : 'var(--border)',
                              color: aktiv ? '#fff' : 'var(--text-muted)',
                            }}
                          >
                            {snabbfilterLabel(filter.id)}
                            <span className="rounded-full px-1.5 py-0.5 text-[10px]" style={{ background: aktiv ? 'rgba(255,255,255,0.22)' : 'var(--hover)' }}>
                              {filterCounts[filter.id]}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <Select value={statusFilter} onChange={e => setStatusFilter(e.target.value as PassStatus | '')}>
                    <option value="">Alla statusar</option>
                    {ALLA_STATUSAR.map(s => <option key={s} value={s}>{PASS_STATUS_LABELS[s]}</option>)}
                  </Select>
                  <Select value={vikarieFilter} onChange={e => setVikarieFilter(e.target.value)}>
                    <option value="">Alla vikarier</option>
                    {vikarier.map(v => <option key={v.id} value={v.id}>{v.namn}</option>)}
                  </Select>
                  <Input type="date" value={datumFrån} onChange={e => {
                    setDatumFrån(e.target.value);
                    if (e.target.value) setVeckaStart(veckaStartIso(e.target.value));
                  }} />
                  <Input type="date" value={datumTill} onChange={e => setDatumTill(e.target.value)} />
                  <div className="grid gap-2 sm:col-span-2">
                    <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-subtle)' }}>
                      Synliga genvägar
                    </p>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {SNABBFILTER.map((filter) => (
                        <label key={filter.id} className="flex min-h-9 items-center gap-2 rounded-lg border px-2.5 text-xs font-semibold" style={{ borderColor: 'var(--border)', color: 'var(--text)', background: 'var(--bg)' }}>
                          <input
                            type="checkbox"
                            checked={synligaSnabbfilter.has(filter.id)}
                            onChange={() => togglaSynligtSnabbfilter(filter.id)}
                          />
                          {snabbfilterLabel(filter.id)}
                        </label>
                      ))}
                    </div>
                  </div>
                  {aktivaFilterAntal > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setBemanningSok('');
                        setStatusFilter('');
                        setDatumFrån('');
                        setDatumTill('');
                        setVikarieFilter('');
                        setSnabbFilter('alla');
                      }}
                      className="rounded-lg border px-3 py-2 text-sm font-semibold sm:col-span-2"
                      style={{ borderColor: 'var(--border)', color: 'var(--text)', background: 'var(--bg)' }}
                    >
                      Rensa filter
                    </button>
                  )}
                </div>
              </details>

              <div className="grid grid-cols-3 gap-1.5 sm:flex sm:justify-center sm:gap-2">
                <Button aria-label="Föregående vecka" size="sm" variant="secondary" onClick={() => setVeckaStart(läggTillDagarIso(veckaStart, -7))}>
                  <PeriodIkon typ="föregående" />
                  <span className="hidden min-[390px]:inline">Föregående</span>
                </Button>
                <Button size="sm" variant="secondary" onClick={() => { setVeckaStart(standardVeckaStartIso()); setMobilDag(idag); }}>
                  <PeriodIkon typ="idag" />
                  <span>Idag</span>
                </Button>
                <Button aria-label="Nästa vecka" size="sm" variant="secondary" onClick={() => setVeckaStart(läggTillDagarIso(veckaStart, 7))}>
                  <span className="hidden min-[390px]:inline">Nästa</span>
                  <PeriodIkon typ="nästa" />
                </Button>
              </div>
            </div>
          </div>

          <div className="-mx-2 mt-3 flex min-w-0 snap-x gap-1.5 overflow-x-auto px-2 pb-1 sm:mx-0 sm:px-0 sm:gap-2">
              {SNABBFILTER.filter((filter) => synligaSnabbfilter.has(filter.id)).map(f => {
                const aktiv = snabbFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={aktiv}
                    onClick={() => setSnabbFilter(f.id)}
                    className="flex shrink-0 snap-start items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-semibold transition hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:gap-2 sm:px-3"
                    style={{
                      background: aktiv ? 'var(--blue)' : 'var(--bg-card)',
                      borderColor: aktiv ? 'var(--blue)' : 'var(--border)',
                      color: aktiv ? '#fff' : 'var(--text-muted)',
                    }}
                  >
                    <span>{snabbfilterLabel(f.id)}</span>
                    <span className="rounded-full px-1.5 py-0.5 text-[10px]" style={{ background: aktiv ? 'rgba(255,255,255,0.22)' : 'var(--hover)' }}>
                      {filterCounts[f.id]}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                data-hide-past-toggle
                aria-pressed={döljPasserade}
                onClick={() => setDöljPasserade(!döljPasserade)}
                className="flex shrink-0 snap-start items-center gap-2 rounded-full border px-2.5 py-1.5 text-xs font-semibold transition hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:px-3"
                style={{
                  background: döljPasserade ? 'var(--blue)' : 'var(--bg-card)',
                  borderColor: döljPasserade ? 'var(--blue)' : 'var(--border)',
                  color: döljPasserade ? '#fff' : 'var(--text-muted)',
                }}
              >
                {döljPasserade ? 'Visar aktiva' : 'Dölj passerade'}
              </button>
            </div>
        </div>

        {copyResult && <div className="mb-3"><Alert typ="info">{copyResult}</Alert></div>}
        {valda.size > 0 && (
          <section className="mb-3 rounded-xl border p-3" style={{ borderColor: 'var(--blue)', background: 'color-mix(in srgb, var(--blue) 8%, var(--bg-card))' }}>
            {massFel && <div className="mb-3"><Alert typ="error">{massFel}</Alert></div>}
            <div className="grid gap-3 lg:grid-cols-[minmax(220px,280px)_minmax(0,1fr)] lg:items-end">
              <div className="flex flex-wrap items-center justify-between gap-2 lg:col-span-2">
                <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{valda.size} markerade pass</p>
                <Button size="sm" variant="secondary" disabled={massSparar || valdaPass.length === 0} onClick={() => { setCopySource([...valdaPass]); setCopyResult(''); }}>
                  Kopiera till fler veckor
                </Button>
              </div>
              <div className="space-y-2">
                <Select value={massVikarieId} onChange={e => { setMassVikarieId(e.target.value); setMassFel(''); }}>
                  <option value="">Välj vikarie</option>
                  {vikarier.map(v => <option key={v.id} value={v.id}>{v.namn}{declineText(declined.rows, v.id) ? ` · Tackat nej: ${declineText(declined.rows, v.id)}` : ''}</option>)}
                </Select>
                <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                  <input
                    type="checkbox"
                    checked={massSkickaNotis}
                    onChange={e => setMassSkickaNotis(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  Skicka en samlad push-notis
                </label>
              </div>
              <div className="grid gap-2 sm:flex sm:flex-wrap sm:items-center">
                <Button size="sm" onClick={() => bemannaMarkerade('förfrågan')} loading={massSparar} disabled={!massVikarieId}>
                  {pass.some(p => valda.has(p.id) && p.vikarie_id) ? 'Begär vikariebyte / förfrågan' : 'Skicka förfrågan'}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => bemannaMarkerade('boka')} loading={massSparar} disabled={!massVikarieId}>
                  Boka direkt
                </Button>
                <Button size="sm" variant="secondary" onClick={() => { setValda(new Set()); setMassFel(''); }} disabled={massSparar}>
                  Avmarkera
                </Button>
              </div>
            </div>
          </section>
        )}

        {snabbFilter === 'arkiv' && filtreradeGrupper.length === 0 ? (
          <TomtTillstånd text="Inga vikariepass matchar filtret." />
        ) : snabbFilter === 'arkiv' ? (
          <div className="space-y-3">
            {kalenderGrupper.map((grupp, index) => {
              const tidFrån = grupp.pass[0].tid_från.slice(0, 5);
              const tidTill = grupp.pass[grupp.pass.length - 1].tid_till.slice(0, 5);
              const alleMarkerade = grupp.pass.every(p => valda.has(p.id));

              return (
                <div key={`${grupp.personal_id}_${grupp.datum}`} className="rounded-xl border p-3 shadow-sm sm:p-4" style={{ background: 'var(--bg-card)', borderColor: alleMarkerade ? 'var(--blue)' : 'var(--border)' }}>
                  <div className="flex items-start gap-3">
                    <button type="button" aria-pressed={alleMarkerade} onClick={(e) => { e.stopPropagation(); sättGruppMarkerad(grupp, !alleMarkerade, index, e.shiftKey); }} className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border" style={{ background: alleMarkerade ? 'var(--blue)' : 'var(--input-bg)', borderColor: alleMarkerade ? 'var(--blue)' : 'var(--border)', color: alleMarkerade ? '#fff' : 'var(--text-subtle)' }}>{alleMarkerade ? '✓' : ''}</button>
                    <button type="button" onClick={(e) => öppnaPassDetaljer(grupp.pass[0], e.currentTarget)} className="min-w-0 flex-1 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                      <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{new Date(`${grupp.datum}T12:00:00`).toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
                      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{tidFrån}–{tidTill}</p>
                      <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}><span className="font-medium" style={{ color: 'var(--text)' }}>{grupp.personalNamn}</span>{grupp.arbetslagNamn && <> · {grupp.arbetslagNamn}</>}</p>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <>
              <MobilePlanningDay days={veckodagar} selected={mobilDag} counts={grupperPerDag.map(dag => dag.grupper.length)} onSelect={setMobilDag} disabled={massSparar} />
              <div className="space-y-3 md:hidden" data-testid="mobile-staffing-day">
                {synligaDagar.filter(dag => dag.datum === mobilDag).map(({ datum, grupper }) => {
                  const passförslag = frånvaroFörslagPerDag.get(datum) ?? [];
                  const dagLast = arDagLast(datum);
                  const dagHarÅtgärd = !dagLast && (grupper.some(grupp => gruppInfo(grupp).atgard) || passförslag.length > 0);
                  return (
                    <section
                      key={datum}
                      className="bemanning-dag"
                      style={{
                        borderColor: 'transparent',
                        background: 'transparent',
                      }}
                    >
                      <div
                        className="mb-2 flex items-center justify-between gap-2 rounded-2xl border px-3 py-2"
                        style={{
                          borderColor: datum === idag ? 'var(--blue)' : dagHarÅtgärd ? '#f97316' : 'var(--border)',
                          background: 'var(--bg-card)',
                        }}
                      >
                        <div className="min-w-0">
                          <h2 className="truncate text-sm font-semibold capitalize" style={{ color: 'var(--text)' }}>{kortVeckodag(datum)}</h2>
                          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{grupper.length} pass{passförslag.length > 0 ? ` · ${passförslag.length} förslag` : ''}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          {dagHarÅtgärd && (
                            <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ color: '#f97316', background: 'rgba(249, 115, 22, 0.12)' }}>
                              Åtgärd
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => öppnaSkapaPass(datum)}
                            disabled={dagLast}
                            className="rounded-full border px-2.5 py-1 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                            style={{ borderColor: 'var(--blue)', background: 'var(--blue)', color: '#fff' }}
                          >
                            + Pass
                          </button>
                          <button
                            type="button"
                            onClick={() => togglaDagLas(datum)}
                            className="rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                            style={{ borderColor: dagLast ? '#f97316' : 'var(--border)', color: dagLast ? '#fb923c' : 'var(--text-muted)', background: dagLast ? 'rgba(249, 115, 22, 0.14)' : 'var(--bg-card)' }}
                          >
                            {dagLast ? 'Lås upp' : 'Lås'}
                          </button>
                        </div>
                      </div>

                      {dagLast && (
                        <p className="mb-2 rounded-2xl border px-3 py-2 text-xs font-semibold" style={{ borderColor: '#f97316', color: '#fb923c', background: 'rgba(249, 115, 22, 0.10)' }}>Dagen är låst för nya pass.</p>
                      )}

                      {!dagLast && passförslag.length > 0 && (
                        <div className="mb-2 rounded-2xl border px-3 py-2" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
                          <p className="mb-2 text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Frånvaro utan pass</p>
                          <div className="space-y-1.5">
                            {passförslag.slice(0, 4).map((frånvaro) => (
                              <button key={`${frånvaro.id}_${datum}`} type="button" onClick={() => öppnaSkapaPass(datum, frånvaro)} className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left" style={{ background: 'var(--bg)' }}>
                                <span className="min-w-0">
                                  <span className="block truncate text-sm font-semibold" style={{ color: 'var(--text)' }}>{frånvaro.personal?.namn ?? 'Okänd person'}</span>
                                  <span className="block truncate text-xs" style={{ color: 'var(--text-muted)' }}>{frånvaro.personal?.arbetslag?.namn ?? 'Ingen grupp'} · {frånvaro.hel_dag ? 'Heldag' : `${frånvaro.tid_från?.slice(0, 5) ?? ''}-${frånvaro.tid_till?.slice(0, 5) ?? ''}`}</span>
                                </span>
                                <span className="shrink-0 text-xs font-semibold" style={{ color: 'var(--blue)' }}>Skapa pass</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {grupper.length === 0 ? (
                        <div className="rounded-lg border border-dashed px-3 py-6 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-subtle)' }}>
                          Inga pass
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {grupper.map((grupp) => {
                            const globalIndex = filtreradeGrupper.findIndex(g => g.personal_id === grupp.personal_id && g.datum === grupp.datum);
                            const tidFrån = grupp.pass[0].tid_från.slice(0, 5);
                            const tidTill = grupp.pass[grupp.pass.length - 1].tid_till.slice(0, 5);
                            const vikarie = grupp.pass.find(p => p.vikarie_id && (p.status === 'bokat' || p.status === 'bekräftat'));
                            const vikarieNamn = vikarie ? vikarier.find(v => v.id === vikarie.vikarie_id)?.namn : null;
                            const statusar = [...new Set(grupp.pass.map(p => p.status))];
                            const dominerandStatus = statusar.length === 1 ? statusar[0] : 'obokat';
                            const alleMarkerade = grupp.pass.every(p => valda.has(p.id));
                            const info = gruppInfo(grupp);

                            return (
                              <article
                                key={`${grupp.personal_id}_${grupp.datum}`}
                                className="rounded-2xl border p-3 shadow-sm"
                                style={{
                                  borderColor: alleMarkerade ? 'var(--blue)' : info.atgard ? '#f97316' : 'var(--border)',
                                  background: alleMarkerade ? 'color-mix(in srgb, var(--blue) 8%, var(--bg-card))' : 'var(--bg-card)',
                                }}
                              >
                                <div className="flex items-start gap-2.5">
                                  <button
                                    type="button"
                                    aria-pressed={alleMarkerade}
                                    aria-label={alleMarkerade ? 'Avmarkera pass' : 'Markera pass'}
                                    onClick={(e) => { e.stopPropagation(); sättGruppMarkerad(grupp, !alleMarkerade, Math.max(globalIndex, 0), e.shiftKey); }}
                                    className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                    style={{
                                      background: alleMarkerade ? 'var(--blue)' : 'var(--input-bg)',
                                      borderColor: alleMarkerade ? 'var(--blue)' : 'var(--border)',
                                      color: alleMarkerade ? '#fff' : 'var(--text-subtle)',
                                    }}
                                  >
                                    {alleMarkerade ? '✓' : ''}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={(e) => öppnaPassDetaljer(grupp.pass[0], e.currentTarget)}
                                    className="min-w-0 flex-1 rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        {vikarieNamn ? (
                                          <>
                                            <p className="truncate text-base font-semibold" style={{ color: info.passerad ? 'var(--text)' : '#22c55e' }}>{vikarieNamn}</p>
                                            <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>Ersätter {grupp.personalNamn}</p>
                                          </>
                                        ) : (
                                          <p className="truncate text-base font-semibold" style={{ color: 'var(--text)' }}>{grupp.personalNamn}</p>
                                        )}
                                      </div>
                                      <StatusBadge status={dominerandStatus as PassStatus} />
                                    </div>

                                    <div className="mt-3 grid grid-cols-[1fr_auto] items-end gap-2">
                                      <div>
                                        <p className="text-lg font-semibold leading-tight" style={{ color: 'var(--text)' }}>{tidFrån}–{tidTill}</p>
                                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{grupp.arbetslagNamn || grupp.pass[0].grupp || 'Ingen grupp'}</p>
                                      </div>
                                      {info.atgard && !vikarieNamn && (
                                        <span className="rounded-full px-2 py-1 text-[11px] font-semibold" style={{ color: '#f97316', background: 'rgba(249, 115, 22, 0.12)' }}>
                                          Åtgärd
                                        </span>
                                      )}
                                    </div>
                                  </button>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>

              <div
                className="bemanning-kalender-grid hidden gap-2 transition-[grid-template-columns,opacity] duration-300 ease-out md:grid md:[grid-template-columns:repeat(var(--bemanning-kolumner-md),minmax(0,1fr))] xl:[grid-template-columns:repeat(var(--bemanning-kolumner),minmax(0,1fr))]"
                style={{ ['--bemanning-kolumner']: kalenderKolumner, ['--bemanning-kolumner-md']: kalenderKolumnerMd } as any}
              >
                {synligaDagar.map(({ datum, grupper }) => {
                  const passförslag = frånvaroFörslagPerDag.get(datum) ?? [];
                  const dagLast = arDagLast(datum);

                  return (
                  <section key={datum} className="bemanning-dag scroll-mt-32 rounded-xl border p-2 transition-[border-color,background-color,box-shadow,transform,opacity] duration-300 ease-out md:min-h-[240px] xl:min-h-[300px]" style={{ borderColor: datum === idag ? 'var(--blue)' : 'var(--border)', background: 'var(--bg-card)', boxShadow: datum === idag ? 'inset 0 0 0 2px color-mix(in srgb, var(--blue) 55%, transparent)' : 'none' }}>
                    <div className="mb-2 flex items-center justify-between gap-2 rounded-lg px-1.5 py-1" style={{ background: grupper.some(grupp => gruppInfo(grupp).atgard) ? 'rgba(249, 115, 22, 0.08)' : 'transparent' }}>
                      <div>
                        <h2 className="text-sm font-semibold capitalize" style={{ color: 'var(--text)' }}>{kortVeckodag(datum)}</h2>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{grupper.length} pass{passförslag.length > 0 ? ` · ${passförslag.length} förslag` : ''}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {grupper.some(grupp => gruppInfo(grupp).atgard) && (
                          <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ color: '#f97316', background: 'rgba(249, 115, 22, 0.12)' }}>Åtgärd</span>
                        )}
                        <button
                          type="button"
                          onClick={() => öppnaSkapaPass(datum)}
                            disabled={dagLast}
                          className="rounded-full border px-2.5 py-1 text-[11px] font-semibold opacity-90 transition hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:opacity-60 sm:hover:opacity-100 sm:focus-visible:opacity-100"
                          style={{ borderColor: 'var(--blue)', background: 'var(--blue)', color: '#fff' }}
                        >
                          + Pass
                        </button>
                          <button
                            type="button"
                            onClick={() => togglaDagLas(datum)}
                            className="rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                            style={{ borderColor: dagLast ? '#f97316' : 'var(--border)', color: dagLast ? '#fb923c' : 'var(--text-muted)', background: dagLast ? 'rgba(249, 115, 22, 0.14)' : 'var(--bg-card)' }}
                          >
                            {dagLast ? 'Lås upp' : 'Lås'}
                          </button>
                      </div>
                    </div>

                    {dagLast && (
                      <p className="mb-2 rounded-lg border px-2.5 py-2 text-xs font-semibold" style={{ borderColor: '#f97316', color: '#fb923c', background: 'rgba(249, 115, 22, 0.10)' }}>Dagen är låst för nya pass.</p>
                    )}

                    {!dagLast && passförslag.length > 0 && (
                      <details className="mb-2 rounded-lg border px-2.5 py-2" style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}>
                        <summary className="cursor-pointer text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>Frånvaro utan pass ({passförslag.length})</summary>
                        <div className="mt-2 space-y-1.5">
                          {passförslag.slice(0, 5).map((frånvaro) => (
                            <button key={`${frånvaro.id}_${datum}`} type="button" onClick={() => öppnaSkapaPass(datum, frånvaro)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left" style={{ background: 'var(--bg-card)' }}>
                              <span className="min-w-0">
                                <span className="block truncate text-xs font-semibold" style={{ color: 'var(--text)' }}>{frånvaro.personal?.namn ?? 'Okänd person'}</span>
                                <span className="block truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{frånvaro.personal?.arbetslag?.namn ?? 'Ingen grupp'}</span>
                              </span>
                              <span className="shrink-0 text-[11px] font-semibold" style={{ color: 'var(--blue)' }}>Skapa</span>
                            </button>
                          ))}
                        </div>
                      </details>
                    )}


                    {grupper.length === 0 ? (
                      <div className="rounded-lg border border-dashed px-3 py-8 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-subtle)' }}>
                        Inga pass
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {grupper.map((grupp) => {
                          const globalIndex = filtreradeGrupper.findIndex(g => g.personal_id === grupp.personal_id && g.datum === grupp.datum);
                          const tidFrån = grupp.pass[0].tid_från.slice(0, 5);
                          const tidTill = grupp.pass[grupp.pass.length - 1].tid_till.slice(0, 5);
                          const vikarie = grupp.pass.find(p => p.vikarie_id && (p.status === 'bokat' || p.status === 'bekräftat'));
                          const vikariNamn = vikarie ? vikarier.find(v => v.id === vikarie.vikarie_id)?.namn : null;
                          const statusar = [...new Set(grupp.pass.map(p => p.status))];
                          const dominerandStatus = statusar.length === 1 ? statusar[0] : 'obokat';
                          const alleMarkerade = grupp.pass.every(p => valda.has(p.id));
                          const info = gruppInfo(grupp);
                          const statusText = info.passerad ? 'Passerat' : info.avbokad ? 'Avbokat' : info.harAvbokningsförfrågan ? 'Avbokning' : vikariNamn ? 'Bokad' : info.harRiktadFörfrågan ? 'Förfrågan' : info.publicerad ? 'Ledigt' : 'Ej publicerad';
                          const statusColor = info.passerad ? 'var(--text-muted)' : vikariNamn ? '#22c55e' : info.atgard ? '#f97316' : info.publicerad ? 'var(--blue)' : 'var(--text-muted)';

                          return (
                            <div key={`${grupp.personal_id}_${grupp.datum}`} className="min-h-[104px] rounded-xl border p-2.5 transition hover:-translate-y-0.5 hover:shadow-sm sm:min-h-[116px] sm:p-3" style={{ borderColor: alleMarkerade ? 'var(--blue)' : info.atgard ? '#f97316' : 'var(--border)', background: alleMarkerade ? 'color-mix(in srgb, var(--blue) 8%, var(--bg))' : 'var(--bg)' }}>
                              <div className="flex items-start gap-2.5 sm:gap-3">
                                <button type="button" aria-pressed={alleMarkerade} aria-label={alleMarkerade ? 'Avmarkera pass' : 'Markera pass'} onClick={(e) => { e.stopPropagation(); sättGruppMarkerad(grupp, !alleMarkerade, Math.max(globalIndex, 0), e.shiftKey); }} className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" style={{ background: alleMarkerade ? 'var(--blue)' : 'var(--input-bg)', borderColor: alleMarkerade ? 'var(--blue)' : 'var(--border)', color: alleMarkerade ? '#fff' : 'var(--text-subtle)' }}>{alleMarkerade ? '✓' : ''}</button>
                                <button type="button" onClick={(e) => öppnaPassDetaljer(grupp.pass[0], e.currentTarget)} className="min-w-0 flex-1 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                      {vikariNamn ? (
                                        <>
                                          <p className="truncate text-sm font-semibold" style={{ color: info.passerad ? 'var(--text)' : '#22c55e' }}>{vikariNamn}</p>
                                          <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>Ersätter: {grupp.personalNamn}</p>
                                        </>
                                      ) : (
                                        <p className="truncate text-sm font-semibold" style={{ color: 'var(--text)' }}>{grupp.personalNamn}</p>
                                      )}
                                    </div>
                                    <div className="shrink-0">
                                      {info.passerad ? (
                                        <span className="rounded-full px-2.5 py-1 text-[10px] font-semibold" style={{ color: 'var(--text-muted)', background: 'var(--hover)' }}>
                                          Passerat
                                        </span>
                                      ) : (
                                        <StatusBadge status={dominerandStatus as PassStatus} />
                                      )}
                                    </div>
                                  </div>

                                  <div className="mt-2.5 grid grid-cols-[1fr_auto] items-end gap-2 sm:mt-3">
                                    <div className="min-w-0">
                                      <p className="text-base font-semibold leading-tight" style={{ color: 'var(--text)' }}>{tidFrån}–{tidTill}</p>
                                      <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>{grupp.arbetslagNamn || grupp.pass[0].grupp || 'Ingen grupp'}</p>
                                    </div>
                                    {!vikariNamn && (
                                      <span className="truncate rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ color: statusColor, background: 'var(--hover)' }}>{statusText}</span>
                                    )}
                                  </div>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                  );
                })}
              </div>
          </>
        )}
      </div>

      {valtPass && (
        <Modal öppen={!!valtPass} onStäng={stängPassModal} bredd="xl">
          <PassDetaljer
            pass={valtPass}
            vikarier={vikarier}
            personal={personal}
            dagLast={lastaDagar.has(valtPass.datum)}
            isLocked={arDagLast}
            onSwapSaved={() => { stängPassModal(); void ladda(); }}
            onStäng={stängPassModal}
            onUppdaterad={uppdaterad => {
              setPass(prev => prev.map(p => p.id === uppdaterad.id ? { ...p, ...uppdaterad } : p));
              setValtPass(uppdaterad);
            }}
            onRaderad={id => {
              setPass(prev => prev.filter(p => p.id !== id));
              stängPassModal();
            }}
          />
        </Modal>
      )}

      <NyttPassModal öppen={skapaModal} onStäng={stängSkapaPass} personal={personal} vikarier={vikarier} frånvaron={frånvaron} onSkapad={efterSkapatPass} förvaltDatum={skapaDatum} förvaldFrånvaro={förvaldFrånvaroFörPass} lastaDagar={lastaDagar} />
      {copySource && <CopyShiftsModal source={copySource} personal={personal} substitutes={vikarier} locked={lastaDagar}
        onClose={() => setCopySource(null)} onSaved={(count, warning) => {
          setCopySource(null); setValda(new Set());
          setCopyResult(`${count} pass kopierade. ${warning || 'Inga notiser eller förfrågningar skickades.'}`);
          ladda();
        }} />}

      <Confirm
        öppen={arkiveraValda}
        titel="Arkivera pass"
        text={arkiveringsText}
        bekräftaText={arkiverar ? 'Arkiverar…' : `Arkivera ${valda.size} pass`}
        farlig
        onBekräfta={arkiveraMånga}
        onAvbryt={() => setArkiveraValda(false)}
      />
    </div>
  );
}
