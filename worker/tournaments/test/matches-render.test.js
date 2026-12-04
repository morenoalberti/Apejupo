import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createTournament, joinTournament, startTournament, snapshot } from '../src/core.js';

const source = await readFile(new URL('../../../js/torneo-online.js', import.meta.url), 'utf8');
const renderSource = source.slice(source.indexOf('function renderMatches() {'), source.indexOf('function renderControls() {'));

test('el listado de tableros distingue el descanso sin puntos del punto por descanso del suizo', () => {
  const now = 1800000000000;
  for (const format of ['double-closed', 'closed', 'swiss']) {
    const t = createTournament({ title: 'Prueba de descansos', format, minutes: 5, increment: 3, rounds: 3, capacity: 8 }, 'test', 'host', now);
    for (let i = 0; i < 5; i++) joinTournament(t, `Jugador ${i}`, `secret-${i}`, now);
    startTournament(t, now);
    const state = snapshot(t, null, false, null, now);
    const list = { innerHTML: '', classList: { toggle() {} } };
    runInNewContext(`${renderSource}\nrenderMatches();`, {
      state, viewedRound: 1, arena: () => false, $: () => list,
      nameEloHtml: id => id, name: id => id, esc: value => value, miniBoard: () => ''
    });
    const bye = t.games.find(g => g.bye);
    const row = state.standings.find(p => p.id === bye.white);
    if (format === 'swiss') {
      assert.match(list.innerHTML, /Descanso · \+1/);
      assert.equal(row.points, 1);
    } else {
      assert.match(list.innerHTML, /Descanso · 0 puntos/);
      assert.doesNotMatch(list.innerHTML, /Descanso · \+1/);
      assert.equal(row.points, 0);
    }
  }
});
