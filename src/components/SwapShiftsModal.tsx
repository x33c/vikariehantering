import { useEffect, useState } from 'react';
import { passApi } from '../lib/api';
import { supabase } from '../lib/supabase';
import { publishShiftUpdate } from '../lib/shiftEvents';
import type { Vikarie, Vikariepass } from '../types';
import { Alert, Button, Input, Modal, Select } from './ui';

export function SwapShiftsModal({ source, substitutes, isLocked, onClose, onSaved }: {
  source: Vikariepass; substitutes: Vikarie[]; isLocked: (date: string) => boolean;
  onClose: () => void; onSaved: () => void;
}) {
  const [date, setDate] = useState(source.datum);
  const [candidates, setCandidates] = useState<Vikariepass[]>([]);
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const target = candidates.find(row => row.id === selected);
  const name = (id: string | null | undefined) => id ? substitutes.find(row => row.id === id)?.namn ?? 'Okänd vikarie' : 'Obokat';
  const moving = !!target && (!source.vikarie_id || !target.vikarie_id);
  const describe = (row: Vikariepass) => `${row.datum} · ${row.tid_från.slice(0,5)}–${row.tid_till.slice(0,5)} · ${row.grupp || row.personal?.arbetslag?.namn || 'Ingen grupp'} · ${row.personal?.namn || 'Fristående pass'}`;

  useEffect(() => {
    let active = true;
    setLoading(true); setSelected(''); setCandidates([]); setError('');
    if (!date) { setLoading(false); return; }
    passApi.lista({ datumFrån: date, datumTill: date, status: ['bokat','bekräftat','obokat','notifierat'] }).then(result => {
      if (!active) return;
      if (result.error) setError('Kunde inte hämta pass. Välj datum igen för att försöka på nytt.');
      else setCandidates(((result.data ?? []) as Vikariepass[]).filter(row => row.id !== source.id && (row.vikarie_id || source.vikarie_id) && row.vikarie_id !== source.vikarie_id));
      setLoading(false);
    }).catch(() => { if (active) { setError('Kunde inte hämta bokade pass.'); setLoading(false); } });
    return () => { active = false; };
  }, [date, source.id, source.vikarie_id]);

  async function swap() {
    if (!target || saving || isLocked(source.datum) || isLocked(target.datum)) return;
    setSaving(true); setError('');
    try {
      const result = await supabase.rpc('swap_shift_assignments', {
        p_first: source.id, p_second: target.id,
        p_first_version: source.updated_at, p_second_version: target.updated_at,
      });
      if (result.error) throw result.error;
      for (const row of (result.data ?? []) as Vikariepass[]) {
        publishShiftUpdate({ ...row, vikarie: substitutes.find(sub => sub.id === row.vikarie_id) });
      }
      onSaved();
    } catch (reason) {
      setError(reason && typeof reason === 'object' && 'message' in reason ? String(reason.message) : 'Bytet kunde inte bekräftas. Kontrollera passen innan du försöker igen.');
    } finally { setSaving(false); }
  }

  return <Modal öppen onStäng={() => { if (!saving) onClose(); }} titel="Byt eller flytta vikarie" bredd="lg">
    <div className="space-y-4">
      {error && <Alert typ="error">{error}</Alert>}
      <p className="text-sm"><strong>{name(source.vikarie_id)}</strong><br />{describe(source)}</p>
      <Input label="Datum för det andra passet" type="date" value={date} disabled={saving} onChange={event => setDate(event.target.value)} />
      <Select label="Det andra passet" value={selected} disabled={saving || loading || isLocked(date)} onChange={event => setSelected(event.target.value)}>
        <option value="">{loading ? 'Laddar…' : 'Välj pass'}</option>
        {candidates.map(row => <option key={row.id} value={row.id}>{name(row.vikarie_id)} · {describe(row)}</option>)}
      </Select>
      {!loading && !error && !candidates.length && <p className="text-sm">Inga pass med annan bemanning detta datum.</p>}
      {(isLocked(date) || isLocked(source.datum)) && <Alert typ="error">Dagen är låst. Lås upp den i bemanningsvyn innan du byter.</Alert>}
      {target && <div className="space-y-3 border-y py-3 text-sm" style={{ borderColor: 'var(--border)' }}>
        <h3 className="font-semibold">{moving ? 'Efter flytten' : 'Efter bytet'}</h3>
        <p><strong>{name(target.vikarie_id)}</strong><br />{describe(source)}</p>
        <p><strong>{name(source.vikarie_id)}</strong><br />{describe(target)}</p>
        <p style={{ color: 'var(--text-muted)' }}>{moving ? 'Vikarien får en notis i appen. Det tidigare passet blir obokat och dolt för nya bokningar.' : 'Båda får en notis i appen.'} Väntande förfrågningar återkallas och väntande tidsförslag avslås.</p>
      </div>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" disabled={saving} onClick={onClose}>Avbryt</Button>
        <Button loading={saving} disabled={!target || loading || isLocked(date) || isLocked(source.datum)} onClick={swap}>{moving ? 'Bekräfta flytt' : 'Bekräfta byte'}</Button>
      </div>
    </div>
  </Modal>;
}
