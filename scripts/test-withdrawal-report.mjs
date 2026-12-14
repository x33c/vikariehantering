import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const ctx = { exports: {} };
vm.runInNewContext(ts.transpileModule(readFileSync('src/lib/withdrawalReport.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, ctx);
const { withdrawalBookings, appendWithdrawnNames } = ctx.exports;
const { isPamoja, pamojaName } = ctx.exports;
for (const name of ['Pamoja 1', 'Pamoja 2', 'Pamoja 3', 'Pamoja 1.']) assert(isPamoja(name));
assert(!isPamoja('Pamoja 10'));
const entry = {pass_id:'p',metadata:{åtgärd:'pamoja_namn',vikarie_id:'v',vikarie_namn:'Anna'}};
assert.equal(pamojaName([entry],'p','v'),'Anna');
assert.equal(pamojaName([entry],'other','v'),'');
assert.equal(pamojaName([entry],'p','other'),'');
assert.equal(pamojaName([{...entry,metadata:{...entry.metadata,vikarie_namn:''}},entry],'p','v'),'');
assert.equal(ctx.exports.activeWithdrawals([entry]).length,0);
const shift = { id: 'pass', datum: '2026-10-14', vikarie_id: 'replacement', tid_från: '09:00', tid_till: '17:00', grupp: '2A', status: 'bokat' };
const record = { pass_id: 'pass', metadata: { vikarie_id: 'daren', datum: '2026-10-14', tid_från: '08:00', tid_till: '16:00', grupp: '1A' } };
const bookings = withdrawalBookings([record, record], [shift]);
assert.equal(bookings.length, 1);
assert.equal(bookings[0].vikarie_id, 'daren');
assert.equal(bookings[0].tid_från, '08:00');
assert.equal(bookings[0].grupp, '1A');
assert.equal(shift.vikarie_id, 'replacement', 'Do not change the new booking');
assert.equal(appendWithdrawnNames('Gordana\nJonas J.\nJakob (08:00-09:30)', [...bookings, ...bookings], () => 'Daren'), 'Gordana\nJonas J.\nJakob (08:00-09:30)\n\nDaren');
assert.equal(appendWithdrawnNames('', bookings, () => 'Daren'), 'Daren');
assert.equal(withdrawalBookings([{ pass_id: 'missing', metadata: record.metadata }], [shift]).length, 0);
assert.equal(withdrawalBookings([{ pass_id: 'pass', metadata: { vikarie_id: 'daren' } }], [shift])[0].tid_från, '09:00', 'Old records remain readable');
const source = ts.createSourceFile('Utskick.tsx', readFileSync('src/pages/admin/Utskick.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['esc', 'normaliseraVikarieRadbrytningar', 'htmlVikarieCell', 'htmlCell', 'gruppForUtskick', 'utskickGruppText', 'arbetslagSortIndex', 'sorteraPass', 'vikarieText', 'frånvaroText', 'tid'];
const code = source.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name?.text)).map(n => n.getText(source)).join('\n');
vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText, ctx);
const personShift = { ...shift, personal: { arbetslag: { namn: 'Åk.3' } }, vikarie: { namn: 'Wilmer' }, grupp: '3A' };
const agencyShift = { ...personShift,id:'p',vikarie_id:'v',vikarie:{namn:'Pamoja 1'} };
assert.equal(ctx.vikarieText(agencyShift, name => isPamoja(name) ? pamojaName([entry],'p','v') + ' (Pamoja)' : name, new Map()),'Anna (Pamoja) - 3A\n(09:00-17:00)');
const partialAbsence = { personal: { namn: 'Anna' }, hel_dag: false, tid_från: '10:00:00', tid_till: '16:30:00' };
for (const end of [null, undefined, '']) {
  assert.equal(ctx.frånvaroText({ ...partialAbsence, tid_till: end }, name => name), 'Anna (fr. 10:00)');
}
assert.equal(ctx.frånvaroText({ ...partialAbsence, hel_dag: true }, name => name), 'Anna');
assert.equal(ctx.frånvaroText({ ...partialAbsence, tid_från: null }, name => name), 'Anna');
assert.equal(ctx.frånvaroText(partialAbsence, name => name), 'Anna (10:00-16:30)');
assert.equal(ctx.htmlCell(ctx.frånvaroText({ ...partialAbsence, tid_till: null }, name => name)), 'Anna (fr. 10:00)');
console.log('PASS: unknown end shows start only, known end retains interval, full-day and missing start unchanged');
assert.equal(ctx.gruppForUtskick(personShift), '3A');
for (const group of ['3A', '4B', '3A/3B', 'FSK Blå', 'PREST fm', '3A fm; 4B em']) {
  assert.equal(ctx.utskickGruppText(ctx.gruppForUtskick({ ...personShift, grupp: group })), group);
}
for (const group of ['', '   ', null, undefined]) {
  assert.equal(ctx.gruppForUtskick({ ...personShift, grupp: group }), 'Åk.3');
}
assert.equal(ctx.gruppForUtskick({ grupp: '', personal: null }), '');
assert.equal(ctx.vikarieText(personShift, name => name, new Map()), 'Wilmer - 3A\n(09:00-17:00)');
const ordered = ['6B', '3A', 'FSK Blå', '1A', 'PREST'].map(grupp => ({ ...personShift, grupp })).sort(ctx.sorteraPass);
assert.deepEqual(ordered.map(row => row.grupp), ['FSK Blå', '1A', '3A', '6B', 'PREST']);
console.log('PASS: exact shift group, staff fallback, exported class text and FSK/year ordering');
const html = ctx.htmlVikarieCell('Amanda - 1A\n(09:00-17:00)\n\nÅterbud: Daren - 1A\n(08:00-16:00)');
const manual = { ...record, id: 'manual', metadata: { ...record.metadata, åtgärd: 'struken_tillfragad' } };
const pending = { ...shift, vikarie_id: null, riktad_till_vikarie_id: 'daren', status: 'notifierat' };
const rows = withdrawalBookings([manual], [pending]);
assert.equal(appendWithdrawnNames('Anna', rows, () => 'Daren'), 'Anna\n\nDaren');
const marked = ctx.htmlVikarieCell('Återbud: ' + ctx.vikarieText(rows[0], name => name, new Map([['daren',{namn:'Daren'}]])));
assert.equal(marked, '<s style="text-decoration:line-through;"><strong>Daren - 1A</strong><br>(08:00-16:00)</s>');
assert.equal(pending.vikarie_id, null);
assert.equal(withdrawalBookings([manual, {pass_id:'pass',metadata:{åtgärd:'dolde_aterbud_i_utskick',återbud_ids:['manual']}}], [pending]).length,0);
assert.equal((html.match(/<s /g) ?? []).length, 1);
assert(html.includes('<s style="text-decoration:line-through;"><strong>Daren - 1A</strong><br>(08:00-16:00)</s>'));
assert(!html.includes('Återbud:'));
assert(!ctx.htmlVikarieCell('Återbud: <img src=x onerror=alert(1)>\n(08:00-16:00)').includes('<img'));
assert.equal(ctx.htmlCell('Gordana\n\nDaren'), 'Gordana<br><br>Daren');
console.log('PASS: withdrawal snapshots, replacement retained, unique absence names, blank line, Outlook strike HTML, escaping, legacy records');
const hidden = { pass_id: 'pass', metadata: { åtgärd: 'dolde_aterbud_i_utskick', återbud_ids: ['old'] } };
assert.equal(withdrawalBookings([{ ...record, id: 'old' }, hidden], [shift]).length, 0);
assert.equal(withdrawalBookings([{ ...record, id: 'old' }, hidden, { ...record, id: 'new' }], [shift]).length, 1, 'A future withdrawal is not hidden');
assert.equal(withdrawalBookings([{ ...record, id: 'old' }, hidden, hidden], [shift]).length, 0, 'Repeated removal is harmless');
console.log('PASS: hide only selected withdrawal IDs, preserve future withdrawals and history');
