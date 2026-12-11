export type DemoShift = {
  id: number; date: string; from: string; to: string; person: string; group: string;
  status: 'request' | 'booked' | 'declined'; cancellation: boolean;
  proposal?: { from: string; to: string; reason: string };
  messages: { sender: string; text: string }[];
};

export function demoShifts(now = new Date()): DemoShift[] {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dates: string[] = [];
  while (dates.length < 5) {
    day.setDate(day.getDate() + 1);
    if (![0, 6].includes(day.getDay())) dates.push(`${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`);
  }
  return dates.map((date, index) => ({
    id: index + 1, date, from: index === 1 ? '10:00' : '08:00', to: '16:00',
    person: ['Kim Exempel', 'Robin Exempel', 'Sam Exempel', 'Alex Exempel', 'Charlie Exempel'][index],
    group: ['Åk.2', 'FSK', 'Åk.3', 'Åk.1', 'Åk.2'][index],
    status: index < 2 ? 'request' : 'booked', cancellation: false,
    messages: [{ sender: 'Demo-admin', text: 'Välkommen! Vi möts vid receptionen. Dagens planering finns under Schema.' }],
  }));
}

export function respond(shifts: DemoShift[], id: number, accept: boolean): DemoShift[] {
  return shifts.map(s => s.id === id && s.status === 'request' ? { ...s, status: accept ? 'booked' : 'declined' } : s);
}

export function validTimes(from: string, to: string) {
  const pattern = /^([01]\d|2[0-3]):[0-5]\d$/;
  return pattern.test(from) && pattern.test(to) && from < to;
}
