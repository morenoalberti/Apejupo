import test from 'node:test';
import assert from 'node:assert/strict';
import { createTournament, joinTournament, act, advance, nextAlarm, snapshot, editTournament, WELCOME_MS } from '../src/core.js';
const NOW = 1800000000000;
function tournament(format = 'swiss', count = 4) {
  const t = createTournament({ title: 'Torneo de bienvenida', format, minutes: 3, increment: 2, rounds: 3, duration: 30, capacity: 8 }, 'a'.repeat(24), 'host', NOW);
  for (let i = 0; i < count; i++) joinTournament(t, `Jugador ${i}`, `token-${i}`, NOW);
  return t;
}
test('inicio manual: todos reciben cinco segundos antes de arrancar los relojes', () => {
  for (const format of ['swiss', 'closed', 'double-closed', 'arena']) {
    const t = tournament(format);
    assert.throws(() => act(t, null, false, { type: 'start' }, NOW), /organizador/);
    act(t, null, true, { type: 'start' }, NOW);
    assert.equal(t.status, 'waiting'); assert.equal(t.games.length, 0);
    assert.equal(snapshot(t, null, false, null, NOW).launchAt, NOW + WELCOME_MS);
    assert.equal(nextAlarm(t, NOW), NOW + WELCOME_MS);
    assert.equal(advance(t, NOW + WELCOME_MS - 1), false);
    assert.throws(() => act(t, null, true, { type: 'start' }, NOW + 1), /punto de empezar/);
    assert.throws(() => joinTournament(t, 'Tardío', 'tardio', NOW + 1), /cerradas/);
    assert.throws(() => editTournament(t, { ...t, title: 'Otro nombre' }, NOW + 1), /punto de empezar/);
    assert.throws(() => act(t, null, true, { type: 'remove', playerId: t.players[0].id }, NOW + 1), /punto de empezar/);
    assert.equal(advance(t, NOW + WELCOME_MS), true);
    assert.equal(t.status, 'playing'); assert.equal(t.launchAt, undefined);
    for (const g of t.games.filter(g => !g.bye)) assert.equal(g.lastAt, NOW + WELCOME_MS);
    if (format === 'arena') assert.equal(t.endsAt, NOW + WELCOME_MS + 30 * 60000);
  }
});
test('cancelar durante la bienvenida no inicia el torneo; una retirada puede aplazarlo', () => {
  const cancelled = tournament();
  act(cancelled, null, true, { type: 'start' }, NOW);
  act(cancelled, null, true, { type: 'cancel' }, NOW + 1);
  advance(cancelled, NOW + WELCOME_MS);
  assert.equal(cancelled.status, 'cancelled'); assert.equal(cancelled.launchAt, undefined);
  const t = tournament('swiss', 2);
  act(t, null, true, { type: 'start' }, NOW);
  act(t, t.players[0].id, false, { type: 'withdraw' }, NOW + 1);
  advance(t, NOW + WELCOME_MS);
  assert.equal(t.status, 'waiting'); assert.equal(t.launchAt, undefined); assert.match(t.notice, /Inicio aplazado/);
  joinTournament(t, 'Nuevo jugador', 'nuevo', NOW + WELCOME_MS);
  act(t, null, true, { type: 'start' }, NOW + WELCOME_MS);
  assert.equal(t.launchAt, NOW + 2 * WELCOME_MS);
});
test('inicio programado: alarma cinco segundos antes y bienvenida compartida sin perder el horario', () => {
  const t = tournament(), startsAt = NOW + 60000;
  t.startsAt = startsAt;
  assert.equal(nextAlarm(t, NOW), startsAt - WELCOME_MS);
  assert.equal(advance(t, startsAt - WELCOME_MS), true);
  assert.equal(t.launchAt, startsAt); assert.equal(nextAlarm(t, startsAt - WELCOME_MS), startsAt);
  assert.equal(advance(t, startsAt - 1), false);
  advance(t, startsAt); assert.equal(t.status, 'playing');
  // Si una alarma antigua llega a la hora o el servidor se despierta tarde, mantiene cinco segundos completos.
  for (const delay of [0, 100, 60000]) {
    const late = tournament(); late.startsAt = startsAt;
    advance(late, startsAt + delay);
    assert.equal(late.status, 'waiting'); assert.equal(late.launchAt, startsAt + delay + WELCOME_MS);
  }
});
