import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const ctx = { exports: {} };
vm.runInNewContext(ts.transpileModule(readFileSync('src/pages/demo/model.ts','utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, ctx);
const {demoShifts,respond,validTimes} = ctx.exports;
const shifts=demoShifts(new Date(2026,11,11,12));
assert.equal(shifts[0].date,'2026-12-14');
assert.equal(shifts[4].date,'2026-12-18');
assert.equal(shifts.filter(s=>s.status==='request').length,2);
assert.equal(respond(shifts,1,true)[0].status,'booked');
assert.equal(respond(shifts,2,false)[1].status,'declined');
assert.equal(respond(respond(shifts,1,true),1,false)[0].status,'booked');
assert.equal(shifts[0].status,'request');
assert.equal(demoShifts(new Date(2026,11,31,12))[1].date,'2027-01-04');
assert(validTimes('08:00','16:00'));
assert(!validTimes('16:00','08:00'));
assert(!validTimes('08:00','08:00'));
assert(!validTimes('25:00','26:00'));
console.log('PASS demo dates, weekend/year boundaries, responses, repeated response guard, time validation');
