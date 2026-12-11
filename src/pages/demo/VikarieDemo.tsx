import { useState } from 'react';
import { Alert, Button, Input, Modal } from '../../components/ui';
import { VikariePassDialog } from '../../components/VikariePassDialog';
import { demoShifts, respond, validTimes, type DemoShift } from './model';

type Tab = 'Pass' | 'Mina pass' | 'Tid' | 'Schema' | 'Profil' | 'Meddelanden';
const tabs: Tab[] = ['Pass', 'Mina pass', 'Tid', 'Schema', 'Profil'];
const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
const statusLabel = (s: DemoShift) => s.status === 'request' ? 'Förfrågan' : s.status === 'declined' ? 'Tackat nej' : 'Bokat';

export default function VikarieDemo() {
  const [shifts, setShifts] = useState(demoShifts);
  const [tab, setTab] = useState<Tab>('Pass');
  const [selected, setSelected] = useState<number | null>(null);
  const [reset, setReset] = useState(false);
  const [info, setInfo] = useState('');
  const [availability, setAvailability] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');
  const shift = shifts.find(s => s.id === selected);
  const update = (next: DemoShift) => setShifts(current => current.map(s => s.id === next.id ? next : s));
  const answer = (id: number, accept: boolean) => {
    setShifts(current => respond(current, id, accept));
    setInfo(accept ? 'Du är bokad på demopasset. Det finns under Mina pass.' : 'Du har tackat nej till demoförfrågan.');
    setSelected(null);
  };
  const visible = shifts.filter(s => tab === 'Pass' ? s.status === 'request' : s.status === 'booked');
  async function copyLink() {
    try { await navigator.clipboard.writeText(`${location.origin}/demo/vikarie`); setInfo('Demolänken är kopierad.'); }
    catch { setInfo(`Demolänk: ${location.origin}/demo/vikarie`); }
  }
  return <div className="demo-shell">
    <div className="demo-banner"><strong>Demoläge</strong><span>Påhittade uppgifter. Inget skickas till skolan.</span></div>
    <header className="demo-header">
      <h1 className="text-lg font-semibold">{tab}</h1>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setTab('Meddelanden')}>Meddelanden</Button>
        <Button size="sm" variant="secondary" onClick={() => setReset(true)}>Återställ demo</Button>
        <a className="demo-exit" href="/">Avsluta</a>
      </div>
    </header>
    <main className="demo-main">
      {info && <div role="status" className="mb-4"><Alert typ="info">{info}</Alert></div>}
      {(tab === 'Pass' || tab === 'Mina pass') && <>
        <h2 className="mb-3 text-base font-semibold">{tab === 'Pass' ? 'Förfrågningar' : 'Bokade pass'} · {visible.length}</h2>
        {!visible.length && <p>Inga {tab === 'Pass' ? 'förfrågningar' : 'bokade pass'} just nu.</p>}
        <div className="space-y-3">{visible.map(s => <article key={s.id} className="demo-shift">
          <div className="flex items-start justify-between gap-3"><h3 className="font-semibold capitalize">{dateLabel(s.date)}</h3><span className="demo-status">{statusLabel(s)}</span></div>
          <p className="my-2 text-2xl font-semibold">{s.from}–{s.to}</p>
          <p>Vikarierar för {s.person}</p><p className="text-sm" style={{ color: 'var(--text-muted)' }}>{s.group}</p>
          {s.cancellation && <p className="mt-2 text-sm">Avbokning begärd · Du är fortfarande bokad.</p>}
          {s.proposal && <p className="mt-2 text-sm">Tidsförslag väntar på admin: {s.proposal.from}–{s.proposal.to}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {s.status === 'request' && <><Button onClick={() => answer(s.id,true)}>Tacka ja</Button><Button variant="secondary" onClick={() => answer(s.id,false)}>Tacka nej</Button></>}
            <Button variant="secondary" onClick={() => setSelected(s.id)}>Öppna pass</Button>
          </div>
        </article>)}</div>
        {tab === 'Pass' && shifts.some(s => s.status === 'declined') && <details className="mt-5"><summary>Tackat nej</summary>{shifts.filter(s=>s.status==='declined').map(s=><p key={s.id} className="mt-2">{dateLabel(s.date)} · {s.group}</p>)}</details>}
      </>}
      {tab === 'Tid' && <div className="space-y-4">{shifts.map(s => <label key={s.id} className="flex flex-wrap items-center justify-between gap-3 border-b pb-3" style={{borderColor:'var(--border)'}}>
        <span className="capitalize">{dateLabel(s.date)}</span>
        <select aria-label={`Tillgänglighet ${s.date}`} className="demo-select" value={availability[s.date] ?? ''} onChange={e=>setAvailability({...availability,[s.date]:e.target.value})}>
          <option value="">Ej angiven</option><option>Tillgänglig heldag</option><option>Inte tillgänglig</option>
        </select>
      </label>)}</div>}
      {tab === 'Schema' && <><h2 className="mb-4 font-semibold">Exempelschema</h2>{[['08:00','Samling','Klassrum 2A'],['09:00','Matematik','Klassrum 2A'],['10:00','Rast','Skolgården'],['10:30','Svenska','Klassrum 2A'],['11:30','Lunch','Matsalen'],['12:15','Läsning','Biblioteket'],['13:00','Fritids','Fritidshemmet']].map(([time,subject,room])=><div key={time} className="flex gap-4 border-b py-3" style={{borderColor:'var(--border)'}}><strong>{time}</strong><div>{subject}<p className="text-sm" style={{color:'var(--text-muted)'}}>{room}</p></div></div>)}</>}
      {tab === 'Meddelanden' && <div className="space-y-3">{shifts.filter(s=>s.status!=='declined').map(s=><button key={s.id} className="demo-shift w-full text-left" onClick={()=>setSelected(s.id)}><strong className="capitalize">{dateLabel(s.date)} · {s.group}</strong><p className="mt-2">{s.messages[s.messages.length - 1]?.text}</p></button>)}</div>}
      {tab === 'Profil' && <div className="space-y-5"><h2 className="text-lg font-semibold">Demo Vikarie</h2><p>demo@example.test</p><Button variant="secondary" onClick={copyLink}>Kopiera demolänk</Button>
        <form onSubmit={e=>{e.preventDefault();setFeedback('');setInfo('Din demorapport är registrerad i övningen. Inget har skickats till skolan.');}}>
          <label className="block font-semibold" htmlFor="demo-feedback">Rapportera problem eller lämna förslag</label><textarea id="demo-feedback" required maxLength={2000} className="demo-textarea mt-2" value={feedback} onChange={e=>setFeedback(e.target.value)} /><Button disabled={!feedback.trim()}>Skicka demorapport</Button>
        </form></div>}
    </main>
    <nav className="demo-nav" aria-label="Vikariemeny">{tabs.map(t=><button key={t} aria-current={tab===t?'page':undefined} onClick={()=>{setTab(t);setInfo('');}}>{t}</button>)}</nav>
    {shift && <DemoDetails key={shift.id} shift={shift} update={update} answer={answer} close={()=>setSelected(null)} />}
    <Modal öppen={reset} onStäng={()=>setReset(false)} titel="Återställ demo?">
      <p className="mb-4">Dina övningssvar och meddelanden tas bort. Alla exempel återställs.</p><div className="flex gap-2"><Button variant="secondary" onClick={()=>setReset(false)}>Avbryt</Button><Button onClick={()=>{setShifts(demoShifts());setAvailability({});setFeedback('');setSelected(null);setTab('Pass');setInfo('Demon är återställd.');setReset(false);}}>Återställ</Button></div>
    </Modal>
  </div>;
}

function DemoDetails({shift,update,answer,close}:{shift:DemoShift;update:(s:DemoShift)=>void;answer:(id:number,accept:boolean)=>void;close:()=>void}) {
  const [message,setMessage]=useState('');
  const [from,setFrom]=useState(shift.from);
  const [to,setTo]=useState(shift.to);
  const [reason,setReason]=useState('');
  const [info,setInfo]=useState('');
  const [error,setError]=useState('');
  const [cancel,setCancel]=useState(false);
  return <VikariePassDialog onClose={close}>
    <p className="mb-3 text-sm font-semibold">Demopass · Inget skickas till skolan</p>
    <h2 className="font-semibold capitalize">{dateLabel(shift.date)} · {shift.from}–{shift.to}</h2><p className="mb-4">{shift.person} · {shift.group}</p>
    {info && <div role="status"><Alert typ="info">{info}</Alert></div>}{error && <Alert typ="error">{error}</Alert>}
    {shift.status==='request' ? <div className="my-4 flex gap-2"><Button onClick={()=>answer(shift.id,true)}>Tacka ja</Button><Button variant="secondary" onClick={()=>answer(shift.id,false)}>Tacka nej</Button></div> : <>
      <details className="my-4"><summary className="cursor-pointer font-semibold">Föreslå ändring av tid</summary>
        <form className="mt-3 space-y-3" onSubmit={e=>{e.preventDefault();setError('');if(!validTimes(from,to)){setError('Sluttiden måste vara efter starttiden.');return;}if(from===shift.from&&to===shift.to){setError('Välj en annan tid än den nuvarande.');return;}update({...shift,proposal:{from,to,reason:reason.trim()}});setInfo('Ditt tidsförslag väntar på demo-admin. Bokningens tider är ännu oförändrade.');}}>
          <div className="grid grid-cols-2 gap-3"><Input label="Från" type="time" required value={from} onChange={e=>setFrom(e.target.value)} /><Input label="Till" type="time" required value={to} onChange={e=>setTo(e.target.value)} /></div>
          <Input label="Anledning" required maxLength={300} value={reason} onChange={e=>setReason(e.target.value)} /><Button disabled={!reason.trim()}>Skicka för godkännande</Button>
        </form>
      </details>
      {shift.cancellation ? <p className="my-4">Avbokning begärd. Du är fortfarande bokad tills admin hanterar återbudet.</p> : <div className="my-4"><Button variant="secondary" onClick={()=>setCancel(true)}>Be om avbokning</Button>{cancel && <div className="mt-3"><p>Du är fortfarande bokad tills admin hanterar återbudet.</p><div className="mt-2 flex gap-2"><Button variant="secondary" onClick={()=>setCancel(false)}>Avbryt</Button><Button onClick={()=>{update({...shift,cancellation:true});setCancel(false);setInfo('Avbokningsförfrågan är sparad i demon.');}}>Bekräfta förfrågan</Button></div></div>}</div>}
    </>}
    <h3 className="mb-3 font-semibold">Meddelanden</h3>
    <div className="space-y-3">{shift.messages.map((m,i)=><div key={i} className="demo-message"><strong className="text-xs">{m.sender}</strong><p className="whitespace-pre-wrap">{m.text}</p></div>)}</div>
    <form className="mt-4" onSubmit={e=>{e.preventDefault();if(!message.trim())return;update({...shift,messages:[...shift.messages,{sender:'Du',text:message.trim()}]});setMessage('');setInfo('Ditt demosvar är sparat. Inget har skickats till skolan.');}}>
      <label htmlFor="demo-message" className="text-sm">Meddelande till admin</label><textarea id="demo-message" className="demo-textarea" rows={3} maxLength={2000} required value={message} onChange={e=>setMessage(e.target.value)} /><Button disabled={!message.trim()}>Skicka meddelande</Button>
    </form>
  </VikariePassDialog>;
}
