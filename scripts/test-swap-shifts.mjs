import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import(pathToFileURL(resolve('../feedback-test-runtime/package/dist/index.js')));
const db = new PGlite();
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const version = '2026-12-01T10:00:00Z';
const call = (a=1,b=2) => `select * from swap_shift_assignments('${id(a)}','${id(b)}','${version}','${version}')`;
const currentCall = (a=1,b=2) => `select * from swap_shift_assignments('${id(a)}','${id(b)}',(select updated_at from vikariepass where id='${id(a)}'),(select updated_at from vikariepass where id='${id(b)}'))`;
async function seed(extra='') {
 await db.exec(`reset role; truncate vikariepass,passhistorik,notiser,pass_forfragningar,pass_tidsandringar;
 update profiler set aktiv=true; update vikarier set aktiv=true;
 insert into vikariepass(id,vikarie_id,datum,"tid_från",tid_till,status,grupp,personal_id,frånvaro_id,updated_at) values
 ('${id(1)}','${id(11)}','2026-12-02','08:00','10:00','bokat','3A','${id(21)}','${id(31)}','${version}'),
 ('${id(2)}','${id(12)}','2026-12-02','08:00','10:00','bekräftat','FSK','${id(22)}','${id(32)}','${version}');
 insert into pass_forfragningar values ('${id(1)}','vantar',null);
 insert into pass_tidsandringar(pass_id,status) values ('${id(2)}','vantar');
 ${extra}
 set role authenticated; set test.uid='${id(100)}';`);
}
async function fails(sql, pattern) { await assert.rejects(() => db.exec(sql),pattern); }
async function unchanged() {
 const rows=(await db.query('select vikarie_id from vikariepass order by id limit 2')).rows;
 assert.deepEqual(rows.map(x=>x.vikarie_id),[id(11),id(12)]);
 assert.equal((await db.query('select count(*)::int as n from passhistorik')).rows[0].n,0);
 assert.equal((await db.query('select count(*)::int as n from notiser')).rows[0].n,0);
 assert.equal((await db.query('select status from pass_forfragningar')).rows[0].status,'vantar');
}
try {
 await db.exec(`create role authenticated; create role anon; create schema auth;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
 create table profiler(id uuid,roll text,aktiv boolean);
 insert into profiler values ('${id(100)}','admin',true),('${id(101)}','vikarie',true);
 create table vikarier(id uuid,aktiv boolean);
 insert into vikarier values ('${id(11)}',true),('${id(12)}',true);
 create type public.pass_status as enum ('obokat','notifierat','bokat','bekräftat','avbokat');
 create table vikariepass(id uuid primary key, vikarie_id uuid,datum date,"tid_från" time,tid_till time,status public.pass_status,grupp text,personal_id uuid,frånvaro_id uuid,riktad_till_vikarie_id uuid,publicerad boolean default false,updated_at timestamptz);
 create table passhistorik(pass_id uuid,händelse text,utförd_av uuid,metadata jsonb,anteckning text);
 create table notiser(pass_id uuid,vikarie_id uuid,mottagare text,kanal text,status text,ämne text,innehåll text,skickat_kl timestamptz);
 create table pass_forfragningar(pass_id uuid,status text,svarat_kl timestamptz);
 create table pass_tidsandringar(pass_id uuid,status text,beslutad_av uuid,beslutad_kl timestamptz,updated_at timestamptz);
 create function stamp() returns trigger language plpgsql as $$ begin new.updated_at:=clock_timestamp(); return new; end $$;
 create trigger stamp before update on vikariepass for each row execute function stamp();
 grant usage on schema auth to authenticated;
 grant select,insert,update on all tables in schema public to authenticated;
 alter table vikariepass enable row level security;
 create policy admin_only on vikariepass to authenticated using (exists(select 1 from profiler where id=auth.uid() and roll='admin')) with check (exists(select 1 from profiler where id=auth.uid() and roll='admin'));`);
 await db.exec(readFileSync('supabase/migrations/20260513085814_fix_double_booking_enum_status.sql','utf8'));
 await db.exec(`create trigger overlap before insert or update of vikarie_id,status,"tid_från",tid_till,datum on vikariepass for each row execute function stoppa_dubbelbokad_vikarie();`);
 await db.exec(readFileSync('supabase/migrations/20261202091118_swap_booked_substitutes.sql','utf8'));
 await seed();
 const before=(await db.query('select id,datum,"tid_från",tid_till,grupp,personal_id,frånvaro_id from vikariepass order by id')).rows;
 await db.exec(call());
 assert.deepEqual((await db.query('select id,datum,"tid_från",tid_till,grupp,personal_id,frånvaro_id from vikariepass order by id')).rows,before);
 assert.deepEqual((await db.query('select vikarie_id from vikariepass order by id')).rows.map(x=>x.vikarie_id),[id(12),id(11)]);
 assert.equal((await db.query('select count(*)::int n from notiser')).rows[0].n,2);
 assert.equal((await db.query('select count(*)::int n from passhistorik')).rows[0].n,2);
 assert.equal((await db.query('select status from pass_forfragningar')).rows[0].status,'aterkallad');
 assert.equal((await db.query('select status from pass_tidsandringar')).rows[0].status,'avslagen');
 await fails(call(),/ändrats/);
 console.log('PASS atomic swap, preserved shift fields, notifications/history, closed requests, stale retry protection');
 await seed(); await fails(call(1,1),/olika/); await unchanged();
 await seed(); await db.exec(`set test.uid='${id(101)}'`); await fails(call(),/administratör/);
 await db.exec('set role anon'); await fails(call(),/permission denied/);
 await seed(`update profiler set aktiv=false where id='${id(100)}';`); await fails(call(),/administratör/);
 await seed(`update vikarier set aktiv=false where id='${id(12)}';`); await fails(call(),/aktiva/); await unchanged();
 await seed(`update vikariepass set status='avbokat' where id='${id(2)}';`); await fails(call(),/bokade/); await unchanged();
 await seed(`update vikariepass set "tid_från"='07:00' where id='${id(2)}';`); await fails(call(),/ändrats/); await unchanged();
 console.log('PASS authorization, inactive users, cancelled shifts and stale versions');
 // Second assignment fails after the first has been updated: every write rolls back.
 await seed(`update vikariepass set "tid_från"='10:00',tid_till='12:00' where id='${id(2)}';
 update vikariepass set updated_at='${version}' where id='${id(2)}';
 insert into vikariepass(id,vikarie_id,datum,"tid_från",tid_till,status) values ('${id(3)}','${id(11)}','2026-12-02','10:00','11:00','bokat');`);
 await fails(currentCall(),/överlappar/);
 await unchanged();
 await seed(`insert into vikariepass(id,vikarie_id,datum,"tid_från",tid_till,status) values ('${id(3)}','${id(12)}','2026-12-02','10:00','11:00','bokat');`);
 await db.exec(call());
 console.log('PASS rollback on conflict and adjacent non-overlapping shifts');
 for (const empty of [1,2]) {
   await seed(`update vikariepass set vikarie_id=null,status='obokat' where id='${id(empty)}';`);
   await db.exec(currentCall());
   const rows=(await db.query('select id,vikarie_id,status from vikariepass order by id')).rows;
   assert.equal(rows[empty-1].status,'bokat');
   assert.equal(rows[empty-1].vikarie_id,id(empty===1?12:11));
   assert.equal(rows[empty===1?1:0].status,'obokat');
   assert.equal(rows[empty===1?1:0].vikarie_id,null);
   assert.equal((await db.query('select count(*)::int n from notiser')).rows[0].n,1);
   assert.equal((await db.query('select count(*)::int n from passhistorik')).rows[0].n,2);
 }
 await seed(`update vikariepass set vikarie_id=null,status='obokat';`);
 await fails(currentCall(),/Minst ett pass/);
 await seed(`update vikariepass set vikarie_id=null,status='notifierat' where id='${id(2)}';`);
 await db.exec(currentCall());
 assert.equal((await db.query('select status from pass_forfragningar')).rows[0].status,'aterkallad');
 await seed(`update vikariepass set vikarie_id=null,status='obokat',"tid_från"='10:00',tid_till='12:00' where id='${id(2)}';
 insert into vikariepass(id,vikarie_id,datum,"tid_från",tid_till,status) values ('${id(3)}','${id(11)}','2026-12-02','10:00','11:00','bokat');`);
 await fails(currentCall(),/överlappar/);
 assert.equal((await db.query(`select vikarie_id from vikariepass where id='${id(1)}'`)).rows[0].vikarie_id,id(11));
 assert.equal((await db.query(`select vikarie_id from vikariepass where id='${id(2)}'`)).rows[0].vikarie_id,null);
 console.log('PASS move from either pass, reject two empty shifts, close requests and roll back move on conflict');
 await seed();
 await db.exec(`reset role; create function fail_notice() returns trigger language plpgsql as $$ begin raise exception 'test notification failure'; end $$;
 create trigger fail_notice before insert on notiser for each row execute function fail_notice(); set role authenticated;`);
 await fails(call(),/test notification failure/); await unchanged();
 console.log('PASS notification failure rolls back both bookings and history');
} finally { await db.close(); }
