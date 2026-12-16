import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Vikariepass } from '../types';
import { useRealtimeRefresh } from '../hooks/useRealtimeRefresh';
import { changeExtension, fetchExtensions, hours, type Extension } from '../lib/shiftExtensions';
import { Alert, Button, Input, Modal } from './ui';

function useExtensions(sub: string, shift?: string) {
  const [rows, setRows] = useState<Extension[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');
  const sequence = useRef(0);

  async function load() {
    const current = ++sequence.current;
    try {
      const data = await fetchExtensions(shift ? { shift, sub } : { sub });
      if (current === sequence.current) setRows(data);
    } catch {
      if (current === sequence.current) setError('Kunde inte hämta förlängningar.');
    }
  }

  useEffect(() => {
    void load();
    return () => { sequence.current++; };
  }, [sub, shift]);
  useRealtimeRefresh(!busy, load, ['notiser', 'vikariepass']);

  async function submit(action: Parameters<typeof changeExtension>[0]) {
    if (busy) return;
    sequence.current++;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const { row, notified } = await changeExtension(action);
      setRows(prev => shift ? [row] : prev.filter(item => item.id !== row.id));
      if (!notified) setError('Sparat, men notisen kunde inte bekräftas.');
      if (action.action === 'accept' || action.action === 'decline') {
        setInfo(action.action === 'accept' ? 'Du tackade ja. Ny tid: ' + hours(row.new_start, row.new_end)
          : 'Du tackade nej. Din bokning gäller fortfarande: ' + hours(row.original_start, row.original_end));
      }
      return row;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kunde inte spara. Kontrollera förfrågan igen.');
      void load();
    } finally {
      setBusy(false);
    }
  }
  return { rows, busy, error, info, submit };
}

export function RequestExtension({ pass, name, locked, dirty }: {
  pass: Vikariepass; name: string; locked: boolean; dirty: boolean;
}) {
  const { rows: [latest], busy, error, submit } = useExtensions(pass.vikarie_id!, pass.id);
  const originalStart = pass.tid_från.slice(0, 5);
  const originalEnd = pass.tid_till.slice(0, 5);
  const [start, setStart] = useState(originalStart);
  const [end, setEnd] = useState(originalEnd);
  const valid = start && end && start <= originalStart && end >= originalEnd && (start < originalStart || end > originalEnd);
  const pending = latest?.status === 'pending';
  const status = latest && {
    pending: 'Väntar på svar', accepted: 'Tackat ja', declined: 'Tackat nej',
    withdrawn: 'Återkallad', expired: 'Inaktuell',
  }[latest.status];
  return <details className="pass-fold">
    <summary>
      <span>Förläng passet</span>
      <span>{status || 'Fråga ' + name}</span>
      <ChevronDown size={16}/>
    </summary>
    <div className="grid gap-3 text-sm">
      {error && <Alert typ="error">{error}</Alert>}
      {latest && <p>{status}: {hours(latest.new_start, latest.new_end)}</p>}
      {pending ? <Button variant="secondary" disabled={locked} loading={busy}
        onClick={() => submit({ action: 'withdraw', request: latest })}>Återkalla förlängning</Button> :
        dirty ? <p>Spara eller återställ de ändrade tiderna först.</p> : <>
          <p>{name} är bokad {hours(originalStart, originalEnd)}. Tiden ändras först vid ett ja.</p>
          <div className="admin-time-grid grid gap-2">
            <Input type="time" label="Ny starttid" value={start} max={originalStart} onChange={e => setStart(e.target.value)}/>
            <Input type="time" label="Ny sluttid" value={end} min={originalEnd} onChange={e => setEnd(e.target.value)}/>
          </div>
          {!valid && <p>Välj en tidigare start eller ett senare slut.</p>}
          <Button disabled={!valid || locked} loading={busy}
            onClick={() => submit({ action: 'request', shift: pass.id, version: pass.updated_at, start, end })}>
            Skicka förfrågan om förlängning
          </Button>
        </>}
    </div>
  </details>;
}

export function ExtensionInbox({ sub, onAccept }: { sub: string; onAccept: (row: Extension) => void }) {
  const { rows, busy, error, info, submit } = useExtensions(sub);
  const [choice, setChoice] = useState<{ id: string; action: 'accept' | 'decline' } | null>(null);
  const selected = rows.find(row => row.id === choice?.id);
  const yes = choice?.action === 'accept';
  return <>
    {error && <Alert typ="error">{error}</Alert>}
    {info && <Alert typ="success">{info}</Alert>}
    {rows.map(row => (
      <section key={row.id} className="mb-4 grid gap-3 rounded-lg border p-3 text-sm"
        style={{ borderColor: 'var(--accent)', background: 'var(--bg-card)' }}>
        <h2 className="font-semibold">Förlängning av pass · {row.datum}</h2>
        <div className="grid grid-cols-2 gap-2">
          <div><p className="vp-muted">Bokad tid</p>{hours(row.original_start, row.original_end)}</div>
          <div><p className="vp-muted">Föreslagen tid</p><strong>{hours(row.new_start, row.new_end)}</strong></div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button disabled={busy} onClick={() => setChoice({ id: row.id, action: 'accept' })}>Tacka ja</Button>
          <Button disabled={busy} variant="secondary" onClick={() => setChoice({ id: row.id, action: 'decline' })}>Tacka nej</Button>
        </div>
      </section>
    ))}
    {selected && choice && <Modal öppen bredd="sm" titel={yes ? 'Tacka ja till förlängningen?' : 'Tacka nej till förlängningen?'}
      onStäng={() => { if (!busy) setChoice(null); }}>
      <p className="text-sm">{selected.datum} · {yes ? 'Ny tid: ' + hours(selected.new_start, selected.new_end)
        : 'Du behåller tiden ' + hours(selected.original_start, selected.original_end)}.</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => setChoice(null)}>Avbryt</Button>
        <Button loading={busy} onClick={async () => {
          const row = await submit({ action: choice.action, request: selected });
          setChoice(null);
          if (row?.status === 'accepted') onAccept(row);
        }}>{yes ? 'Ja, förläng passet' : 'Nej, behåll tiden'}</Button>
      </div>
    </Modal>}
  </>;
}
