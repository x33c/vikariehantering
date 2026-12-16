import { supabase } from './supabase';
import { notisApi } from './api';

export interface Extension {
  id: string;
  pass_id: string;
  vikarie_id: string;
  datum: string;
  original_start: string;
  original_end: string;
  new_start: string;
  new_end: string;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'expired';
}

export function hours(start: string, end: string) {
  return `${start.slice(0, 5)}–${end.slice(0, 5)}`;
}

export async function fetchExtensions(filter: { shift: string; sub: string } | { sub: string }) {
  const query = supabase.from('shift_extensions').select('*').eq('vikarie_id', filter.sub);
  const result = 'shift' in filter
    ? await query.eq('pass_id', filter.shift).order('created_at', { ascending: false }).limit(1)
    : await query.eq('status', 'pending').gte('datum', new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }))
      .order('datum').order('original_start');
  if (result.error) throw result.error;
  const now = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm' });
  return (result.data as Extension[]).filter(row => row.datum + ' ' + row.original_end > now);
}

type Action =
  | { action: 'request'; shift: string; version: string; start: string; end: string }
  | { action: 'withdraw' | 'accept' | 'decline'; request: Extension };

export async function changeExtension(input: Action) {
  const params = input.action === 'request'
    ? { p_pass: input.shift, p_version: input.version, p_start: input.start, p_end: input.end }
    : { p_pass: input.request.pass_id, p_request: input.request.id };
  const result = await supabase.rpc('handle_shift_extension', { p_action: input.action, ...params }).single();
  if (result.error) throw new Error(result.error.message);
  const row = result.data as Extension;
  const proposed = hours(row.new_start, row.new_end);
  const original = hours(row.original_start, row.original_end);
  const message = {
    request: `Kan du arbeta ${proposed} i stället för ${original}? Svara under Mina pass.`,
    withdraw: `Förfrågan om förlängning är återkallad. Din bokning ${original} gäller.`,
    accept: `Jag tackade ja till förlängningen. Ny tid: ${proposed}.`,
    decline: `Jag tackade nej till förlängningen till ${proposed}. Min bokning ${original} gäller.`,
  }[input.action];
  const admin = input.action === 'request' || input.action === 'withdraw';
  // Delivery is separate from the committed booking. Never retry a decision on push failure.
  const notified = await notisApi.skickaMeddelandeNotifiering(row.pass_id, admin ? 'admin' : 'vikarie', message)
    .then(res => !res.error && res.data?.skickat !== false, () => false);
  return { row, notified };
}
