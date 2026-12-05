import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { DAILY_START, dailyPuzzle, madridDay, availableDaily } from '../../../js/reto-diario-core.js';
import { validateDailyResult } from '../src/daily-puzzle.js';
const now=Date.parse('2029-01-01T12:00:00Z');
test('reto diario: 730 días sin repetir, posiciones legales y soluciones completas',()=>{
  const seen=new Set();
  for(let i=0;i<730;i++){
    const day=new Date(Date.parse(DAILY_START+'T12:00:00Z')+i*86400000).toISOString().slice(0,10),p=dailyPuzzle(day);
    assert.ok(!seen.has(p.i));seen.add(p.i);
    assert.equal(validateDailyResult({day,moves:p.s},now).i,p.i);
    if(day>='2026-12-06')assert.ok(p.r>=1900&&p.r<=2400&&p.s.length>=5&&p.s.length<=9);
    else assert.ok(p.r>=1000&&p.r<=1600&&p.s.length<=5);
  }
});
test('reto diario: el nuevo nivel conserva el reto ya publicado y sus resultados',()=>{
  assert.equal(dailyPuzzle('2026-12-05').i,'0D3eZ');
  assert.ok(dailyPuzzle('2026-12-06').r>=1900);
});
test('reto diario: cambio de día de Madrid en invierno y verano',()=>{
  assert.equal(madridDay(Date.parse('2026-12-04T22:59:59Z')),'2026-12-04');
  assert.equal(madridDay(Date.parse('2026-12-04T23:00:00Z')),'2026-12-05');
  assert.equal(madridDay(Date.parse('2027-06-05T21:59:59Z')),'2027-06-05');
  assert.equal(madridDay(Date.parse('2027-06-05T22:00:00Z')),'2027-06-06');
});
test('reto diario: fechas inválidas, anteriores al estreno y futuras',()=>{
  for(const date of ['2026-12-04','2027-02-29','2026-13-01','2026-12-05x',null])assert.equal(dailyPuzzle(date),null);
  assert.ok(dailyPuzzle('2028-02-29'));
  assert.equal(availableDaily('2026-12-06',Date.parse('2026-12-05T12:00Z')),false);
});
test('reto diario: el servidor rechaza movimientos falsos, incompletos o sobrantes',()=>{
  const p=dailyPuzzle(DAILY_START),chess=new Chess(p.f);
  const wrong=chess.moves({verbose:true}).find(m=>m.from+m.to!==p.s[0]);
  for(const moves of [[],['a1a1'],[wrong.from+wrong.to],p.s.slice(0,-1),[...p.s,p.s[0]],'resuelto'])assert.throws(()=>validateDailyResult({day:DAILY_START,moves},now));
  assert.throws(()=>validateDailyResult({day:'2099-01-01',moves:p.s},now));
});
