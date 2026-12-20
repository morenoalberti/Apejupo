import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { createTournament, editTournament, pairArena, selectedGame, joinTournament, startTournament, act, advance, standings, snapshot, sharedSnapshot, personalPart, moveMessage, canPossiblyMate, nextAlarm, exportPgn, BREAK_MS, RETENTION_MS } from '../src/core.js';

const NOW = 1800000000000;
function tournament(count = 2, options = {}) {
  const t = createTournament({ title: 'Abierto de prueba', minutes: 5, increment: 3, rounds: 5, capacity: 32, ...options }, 'a'.repeat(24), 'host-secret', NOW);
  for (let i = 0; i < count; i++) joinTournament(t, 'Jugador ' + (i + 1), 'secret-' + i, NOW);
  return t;
}
function play(t, san, now) {
  const g = t.games.find(g => !g.result), c = new Chess();
  for (const move of g.moves) c.move(move);
  const move = c.move(san);
  act(t, g.turn === 'w' ? g.white : g.black, false, { type: 'move', game: g.id, from: move.from, to: move.to, promotion: move.promotion, ply: g.moves.length }, now);
  return g;
}

test('validación de torneos, inscripción, capacidad, duplicados e identidad', () => {
  assert.throws(() => tournament(0, { capacity: 129 }), /128/);
  assert.equal(tournament(0, { capacity: 128 }).capacity, 128);
  assert.throws(() => tournament(0, { minutes: 7 }), /ritmo/);
  assert.throws(() => tournament(0, { startsAt: NOW - 1 }), /fecha/);
  const t = tournament(1, { capacity: 2 });
  assert.equal(joinTournament(t, 'Otro nombre', 'secret-0').id, t.players[0].id);
  assert.throws(() => joinTournament(t, 'JUGADOR 1', 'other'), /ese nombre/);
  joinTournament(t, '<Jugador> 2\u202e', 'secret-2');
  assert.equal(t.players[1].name, 'Jugador 2');
  assert.throws(() => joinTournament(t, 'Tercero', 'secret-3'), /completo/);
});

test('se puede programar y aplazar sin límite de antelación y sin caducar antes del inicio', () => {
  for (const mode of ['online', 'presencial']) {
    const formats = mode === 'online' ? ['arena', 'swiss', 'closed', 'double-closed'] : ['swiss', 'closed', 'double-closed'];
    for (const format of formats) for (const days of [14, 18, 60, 365]) {
      const startsAt = NOW + days * 86400000;
      const t = tournament(0, { mode, format, duration: 60, startsAt });
      assert.equal(t.startsAt, startsAt);
      assert.equal(t.expiresAt, startsAt + RETENTION_MS);
      assert.equal(nextAlarm(t, NOW), mode === 'online' ? startsAt - 5000 : t.expiresAt);
      const later = startsAt + 90 * 86400000;
      editTournament(t, { ...t, startsAt: later }, NOW);
      assert.equal(t.startsAt, later);
      assert.equal(t.expiresAt, later + RETENTION_MS);
      assert.equal(nextAlarm(t, NOW), mode === 'online' ? later - 5000 : t.expiresAt);
    }
    assert.equal(tournament(0, { mode }).expiresAt, NOW + RETENTION_MS);
    assert.throws(() => tournament(0, { mode, startsAt: 'fecha inválida' }), /fecha/);
    assert.throws(() => tournament(0, { mode, startsAt: Infinity }), /fecha/);
    assert.throws(() => tournament(0, { mode, startsAt: NOW - 2 * 86400000 }), /fecha/);
  }
  assert.throws(() => tournament(0, { startsAt: NOW + 30000 }), /minuto/);
  assert.equal(tournament(0, { mode: 'presencial', startsAt: NOW - 3600000 }).startsAt, NOW - 3600000);
});

test('los ritmos largos se pueden crear, editar e iniciar con el reloj correcto', () => {
  for (const format of ['swiss', 'closed']) {
    for (const minutes of [4, 20, 30, 60, 90]) {
      const t = tournament(2, { format, minutes });
      assert.equal(t.minutes, minutes);
      editTournament(t, { title: t.title, format, minutes, increment: 3, rounds: 5, capacity: 32 }, NOW);
      startTournament(t, NOW);
      assert.equal(t.games[0].whiteMs, minutes * 60000);
      assert.equal(t.games[0].blackMs, minutes * 60000);
    }
  }
});

test('solo el organizador inicia, el sorteo no cambia plazas y se ajustan rondas', () => {
  const t = tournament();
  assert.throws(() => act(t, t.players[0].id, false, { type: 'start' }, NOW), /organizador/);
  startTournament(t, NOW);
  assert.equal(t.status, 'playing'); assert.equal(t.rounds, 1); assert.equal(t.games.length, 1);
  assert.equal(new Set(t.players.map(p => p.seed)).size, 2);
  assert.throws(() => joinTournament(t, 'Tercero', 'secret-3'), /cerradas/);
});

test('validación en servidor: turnos, movimiento ilegal, espectador y repetición de un mensaje', () => {
  const t = tournament(); startTournament(t, NOW); const g = t.games[0];
  const action = { type: 'move', game: g.id, from: 'e2', to: 'e4', ply: 0 };
  assert.throws(() => act(t, null, false, action, NOW + 10), /inscribirte/);
  assert.throws(() => act(t, g.black, false, action, NOW + 10), /rival/);
  assert.throws(() => act(t, g.white, false, { ...action, to: 'e5' }, NOW + 10), /legal/);
  act(t, g.white, false, action, NOW + 2000);
  assert.equal(g.whiteMs, 301000); assert.equal(g.blackMs, 300000);
  assert.equal(g.moves[0], 'e4'); assert.equal(g.turn, 'b');
  assert.throws(() => act(t, g.black, false, { ...action, from: 'e7', to: 'e5' }, NOW + 3000), /posición/);
  act(t, g.black, false, { ...action, from: 'e7', to: 'e5', ply: 1 }, NOW + 4000);
  assert.equal(g.blackMs, 301000);
});

test('jaque mate, clasificación, PGN y secretos excluidos de la vista pública', () => {
  const t = tournament(); startTournament(t, NOW);
  for (const [i, san] of ['f3', 'e5', 'g4', 'Qh4#'].entries()) play(t, san, NOW + (i + 1) * 1000);
  const g = t.games[0]; assert.equal(g.result, '0-1'); assert.equal(g.reason, 'Jaque mate');
  assert.equal(t.status, 'finished'); assert.equal(standings(t)[0].id, g.black);
  const view = snapshot(t, null, false, g.id, NOW + 5000);
  assert.deepEqual(view.game.legal, []);
  assert.ok(!JSON.stringify(view).includes('secret'));
  const pgn = exportPgn(t, g.id), chess = new Chess(); chess.loadPgn(pgn);
  assert.equal(chess.isCheckmate(), true); assert.match(pgn, /\[Result "0-1"\]/);
});

test('no se exporta una partida en juego', () => {
  const t = tournament(); startTournament(t, NOW);
  assert.throws(() => exportPgn(t), /terminado/);
});

test('el reloj vence sin navegador conectado y no se aplica dos veces', () => {
  const t = tournament(); startTournament(t, NOW); const g = t.games[0];
  assert.equal(nextAlarm(t), NOW + 300000);
  assert.equal(advance(t, NOW + 300000), true); assert.equal(g.result, '0-1');
  assert.equal(g.whiteMs, 0); assert.equal(t.status, 'finished');
  const before = JSON.stringify(t); assert.equal(advance(t, NOW + 300001), false); assert.equal(JSON.stringify(t), before);
});

test('un intento de mover fuera de tiempo no modifica la posición ni la caché del motor', () => {
  const t = tournament(); startTournament(t, NOW); const g = t.games[0];
  const before = snapshot(t, g.white, false, g.id, NOW).game;
  assert.throws(() => act(t, g.white, false, { type: 'move', game: g.id, from: 'e2', to: 'e4', ply: 0 }, NOW + 300001), /tiempo/);
  const after = snapshot(t, g.white, false, g.id, NOW).game;
  assert.equal(after.fen, before.fen); assert.deepEqual(after.legal, before.legal); assert.deepEqual(after.moves, []);
});

test('material posible para ganar por tiempo: rey solo, pieza menor y alfiles del mismo color', () => {
  const queen = new Chess('7k/8/8/8/8/8/1Q6/K7 w - - 0 1');
  assert.equal(canPossiblyMate(queen, 'b'), false); assert.equal(canPossiblyMate(queen, 'w'), true);
  const knight = new Chess('7k/8/8/8/8/8/1N6/K7 w - - 0 1');
  assert.equal(canPossiblyMate(knight, 'w'), false);
  const bishops = new Chess('7k/8/8/8/8/4b3/1B6/K7 w - - 0 1');
  assert.equal(canPossiblyMate(bishops, 'w'), false); assert.equal(canPossiblyMate(bishops, 'b'), false);
  const pawn = new Chess('7k/6p1/8/8/8/8/1N6/K7 w - - 0 1');
  assert.equal(canPossiblyMate(pawn, 'w'), true);
});

test('promoción a caballo, enroque y captura al paso validados desde partidas reales', () => {
  const cases = [
    ['a4', 'h5', 'a5', 'h4', 'a6', 'h3', 'axb7', 'hxg2', 'bxa8=N'],
    ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'O-O'],
    ['e4', 'a6', 'e5', 'd5', 'exd6'],
  ];
  for (const line of cases) {
    const t = tournament(); startTournament(t, NOW);
    for (const [i, san] of line.entries()) play(t, san, NOW + (i + 1) * 1000);
    const expected = new Chess(); for (const san of line) expected.move(san);
    assert.equal(t.games[0].fen, expected.fen());
    if (line[0] === 'a4') assert.equal(expected.get('a8').type, 'n');
  }
});

test('tablas ofrecidas solo aceptables por el rival y reloj sigue corriendo', () => {
  const t = tournament(); startTournament(t, NOW); const g = t.games[0];
  act(t, g.white, false, { type: 'offer-draw', game: g.id }, NOW + 1000);
  assert.throws(() => act(t, g.white, false, { type: 'accept-draw', game: g.id }, NOW + 2000), /rival/);
  act(t, g.black, false, { type: 'accept-draw', game: g.id }, NOW + 2500);
  assert.equal(g.result, '1/2-1/2'); assert.equal(g.whiteMs, 297500);
  assert.equal(standings(t)[0].points, .5);
});

test('triple repetición se conserva al reconstruir el estado persistido', () => {
  let t = tournament(); startTournament(t, NOW);
  for (const [i, san] of ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8'].entries()) {
    t = structuredClone(t); play(t, san, NOW + (i + 1) * 1000);
  }
  assert.equal(t.games[0].result, '1/2-1/2'); assert.match(t.games[0].reason, /repetición/);
});

test('suizo de 32 jugadores durante 5 rondas: 16 tableros y sin rivales repetidos', () => {
  const t = tournament(32); startTournament(t, NOW); let now = NOW;
  const opponents = new Set();
  for (let round = 1; round <= 5; round++) {
    const games = t.games.filter(g => g.round === round);
    assert.equal(games.length, 16);
    const participants = games.flatMap(g => [g.white, g.black]); assert.equal(new Set(participants).size, 32);
    for (const [i, g] of games.entries()) {
      const key = [g.white, g.black].sort().join(':'); assert.ok(!opponents.has(key)); opponents.add(key);
      if (i % 3 === 0) {
        act(t, g.white, false, { type: 'offer-draw', game: g.id }, ++now);
        act(t, g.black, false, { type: 'accept-draw', game: g.id }, ++now);
      } else act(t, i % 2 ? g.white : g.black, false, { type: 'resign', game: g.id }, ++now);
    }
    if (round < 5) { assert.equal(t.status, 'between'); now += BREAK_MS; advance(t, now); assert.equal(t.round, round + 1); }
  }
  assert.equal(t.status, 'finished'); assert.equal(t.games.length, 80);
  assert.equal(standings(t).reduce((n, p) => n + p.points, 0), 80);
});

test('número impar: descansos repartidos y sin repetir rivales', () => {
  const t = tournament(5, { rounds: 5 }); startTournament(t, NOW); let now = NOW;
  const byes = new Set(), opponents = new Set();
  for (let round = 1; round <= 5; round++) {
    const games = t.games.filter(g => g.round === round), bye = games.find(g => g.bye);
    assert.ok(!byes.has(bye.white)); byes.add(bye.white);
    for (const g of games.filter(g => !g.bye)) {
      const key = [g.white, g.black].sort().join(':'); assert.ok(!opponents.has(key)); opponents.add(key);
      act(t, g.white, false, { type: 'resign', game: g.id }, ++now);
    }
    if (round < 5) { now += BREAK_MS; advance(t, now); }
  }
  assert.equal(t.status, 'finished'); assert.equal(byes.size, 5);
});

test('retirada pierde la partida actual y excluye de las siguientes rondas', () => {
  const t = tournament(4, { rounds: 3 }); startTournament(t, NOW); const id = t.games[0].white;
  act(t, id, false, { type: 'withdraw' }, NOW + 1000);
  for (const g of t.games.filter(g => !g.result)) act(t, g.white, false, { type: 'resign', game: g.id }, NOW + 2000);
  advance(t, NOW + 2000 + BREAK_MS);
  assert.ok(!t.games.filter(g => g.round === 2).some(g => g.white === id || g.black === id));
  assert.equal(t.players.find(p => p.id === id).active, false);
});

test('inicio programado: con 4 inscritos empieza; con menos se esperan 10 minutos y se cancela', () => {
  const START = NOW + 120000, GRACE = 10 * 60000;
  const t = tournament(4, { startsAt: START });
  assert.equal(advance(t, START - 5001), false);
  assert.equal(advance(t, START - 5000), true);
  assert.equal(t.launchAt, START); assert.equal(t.status, 'waiting');
  advance(t, START); assert.equal(t.status, 'playing');
  // Con 3 a la hora: sigue esperando; el cuarto que llega dentro del margen lo pone en marcha.
  const late = tournament(3, { startsAt: START });
  assert.equal(advance(late, START), false); assert.equal(late.status, 'waiting');
  assert.equal(nextAlarm(late, START), START + GRACE);
  joinTournament(late, 'Cuarto', 'secret-cuarto', START + 60000);
  advance(late, START + 60000); assert.equal(late.status, 'waiting');
  assert.equal(late.launchAt, START + 65000);
  advance(late, START + 65000); assert.equal(late.status, 'playing');
  // A los 10 minutos con 3 o menos: cancelado.
  const few = tournament(3, { startsAt: START });
  assert.equal(advance(few, START + GRACE - 1), false);
  advance(few, START + GRACE); assert.equal(few.status, 'cancelled'); assert.match(few.notice, /al menos 4/);
  // Y se borra: caduca en ese momento, así que la alarma siguiente elimina la sala.
  assert.equal(few.autoCancelled, true); assert.equal(few.expiresAt, START + GRACE); assert.equal(nextAlarm(few, START + GRACE), START + GRACE);
  // Cancelar a mano no borra: el torneo se conserva hasta su caducidad normal.
  const manual = tournament(4); act(manual, null, true, { type: 'cancel' }, NOW); assert.ok(manual.expiresAt > NOW && !manual.autoCancelled);
  // Un reto entre dos sigue empezando a su hora con los dos.
  const duel = tournament(2, { startsAt: START }); duel.challenge = { white: duel.players[0].id };
  advance(duel, START); assert.equal(duel.status, 'playing');
});

test('cancelación protege contra acciones posteriores', () => {
  const t = tournament(4); startTournament(t, NOW);
  assert.throws(() => act(t, t.players[0].id, false, { type: 'cancel' }, NOW + 1000), /organizador/);
  act(t, null, true, { type: 'cancel' }, NOW + 1000);
  assert.equal(t.status, 'cancelled'); assert.ok(t.games.every(g => g.result));
  assert.throws(() => act(t, t.games[0].white, false, { type: 'resign', game: t.games[0].id }, NOW + 1001), /terminado/);
});

test('arena: validación, emparejamiento continuo de libres y fin por tiempo', async () => {
  const { pairArena, ARENA_PAUSE_MS, arenaPairingsCloseAt } = await import('../src/core.js');
  assert.throws(() => tournament(0, { format: 'arena', duration: 7 }), /duración/);
  assert.throws(() => tournament(0, { format: 'arena', duration: 20, minutes: 10 }), /triple/);
  const t = tournament(5, { format: 'arena', duration: 60, rounds: undefined });
  assert.equal(t.rounds, 0);
  startTournament(t, NOW);
  assert.equal(t.status, 'playing'); assert.equal(t.endsAt, NOW + 3600000); assert.equal(t.games.length, 0);
  const ids = t.players.map(p => p.id);
  // Solo se empareja a los presentes: con uno conectado no hay partida.
  assert.equal(pairArena(t, NOW, new Set([ids[0]])), false);
  assert.equal(pairArena(t, NOW, new Set(ids)), true);
  assert.equal(t.games.length, 2);
  const waiting = ids.filter(id => !t.games.some(g => g.white === id || g.black === id));
  assert.equal(waiting.length, 1);
  // Quien termina descansa unos segundos y luego juega con el que esperaba, no con su último rival.
  const g = t.games[0];
  act(t, g.white, false, { type: 'resign', game: g.id }, NOW + 60000);
  assert.equal(pairArena(t, NOW + 60000, new Set(ids)), false);
  assert.equal(nextAlarm(t, NOW + 60000), NOW + 60000 + ARENA_PAUSE_MS);
  assert.equal(pairArena(t, NOW + 60000 + ARENA_PAUSE_MS, new Set(ids)), true);
  const second = t.games.slice(2);
  assert.equal(second.length, 1);
  assert.ok(second[0].white === waiting[0] || second[0].black === waiting[0]);
  // En pausa no se empareja.
  const loser = g.white, winner = g.black;
  const other = [second[0].white, second[0].black].find(id => id !== waiting[0]);
  const idle = [loser, winner].find(id => id !== other);
  act(t, idle, false, { type: 'pause' }, NOW + 70000);
  assert.equal(pairArena(t, NOW + 80000, new Set(ids)), false);
  act(t, idle, false, { type: 'resume' }, NOW + 80000);
  // Como en Lichess: con 10 minutos por jugador se deja de emparejar 2 minutos antes del final.
  const end = t.endsAt;
  assert.equal(arenaPairingsCloseAt(t), end - 120000);
  assert.equal(pairArena(t, end - 120000, new Set(ids)), false);
  // Al cumplirse el tiempo se espera a las partidas en juego y se suman sus resultados.
  const remaining = t.games.filter(x => !x.result);
  for (const x of remaining) x.lastAt = end - 1000; // partida viva al acabar el tiempo
  const expected = new Map(standings(t).map(p => [p.id, { points: p.points, played: p.played }]));
  for (const x of remaining) {
    expected.get(x.white).points += 2;
    expected.get(x.white).played++;
    expected.get(x.black).played++;
  }
  advance(t, end);
  assert.equal(t.status, 'playing');
  for (const x of t.games.filter(x => !x.result)) act(t, x.black, false, { type: 'resign', game: x.id }, end + 1000);
  assert.equal(t.status, 'finished');
  for (const p of standings(t)) assert.deepEqual({ points: p.points, played: p.played }, expected.get(p.id));
  assert.ok(snapshot(t, null, false, null, end + 2000).games.every(x => !x.late));
  assert.ok(t.games.filter(x => !x.bye).every(x => x.result));
  assert.equal(snapshot(t, null, false, null, end + 2000).format, 'arena');
});

test('arena sin partidas en juego termina justo al cumplirse el tiempo', () => {
  const t = tournament(2, { format: 'arena', duration: 30 });
  startTournament(t, NOW);
  assert.equal(nextAlarm(t, NOW), t.endsAt);
  assert.equal(advance(t, t.endsAt), true);
  assert.equal(t.status, 'finished');
});

test('arena espera a todas las partidas, cuenta las banderas posteriores y no programa alarmas pasadas', () => {
  const t = tournament(4, { format: 'arena', duration: 30 });
  startTournament(t, NOW);
  const ids = new Set(t.players.map(p => p.id));
  pairArena(t, NOW, ids);
  const [first, last] = t.games, end = t.endsAt;
  for (const g of t.games) { g.lastAt = end - 1000; g.whiteMs = 10000; g.blackMs = 10000; }
  advance(t, end);
  assert.equal(t.status, 'playing');
  assert.equal(t.finishedAt, null);
  assert.equal(nextAlarm(t, end), end + 9000);
  assert.equal(pairArena(t, end, ids), false);
  assert.throws(() => joinTournament(t, 'Tardío', 'late-secret', end), /cerradas/);
  act(t, first.black, false, { type: 'resign', game: first.id }, end + 1000);
  assert.equal(t.status, 'playing', 'Una partida pendiente impide cerrar el torneo');
  assert.equal(standings(t).find(p => p.id === first.white).points, 2);
  assert.equal(pairArena(t, end + 1000, ids), false);
  assert.equal(t.games.length, 2);
  assert.equal(nextAlarm(t, end + 1000), end + 9000);
  advance(t, end + 8999);
  assert.equal(t.status, 'playing');
  advance(t, end + 9000);
  assert.equal(last.result, '0-1');
  assert.equal(t.status, 'finished');
  assert.equal(t.finishedAt, end + 9000);
  assert.equal(standings(t).find(p => p.id === last.black).points, 2);
  assert.ok(standings(t).every(p => p.played === 1));
  assert.equal(nextAlarm(t, end + 9000), t.expiresAt);
});

test('arena cuenta mate, tablas y bonus Berserk aunque terminen después del tiempo', () => {
  const longLine = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'd6', 'Nc3', 'Nf6', 'Bg5', 'h6', 'Bh4', 'g5', 'Bg3', 'a6', 'a3', 'b6', 'b3', 'a5'];
  for (const kind of ['mate', 'draw', 'berserk']) {
    const t = tournament(2, { format: 'arena', duration: 30 });
    startTournament(t, NOW);
    pairArena(t, NOW, new Set(t.players.map(p => p.id)));
    const g = t.games[0], end = t.endsAt;
    if (kind === 'berserk') act(t, g.white, false, { type: 'berserk', game: g.id }, NOW);
    const line = kind === 'mate' ? ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6'] : longLine.slice(0, kind === 'draw' ? 20 : 14);
    for (const [i, san] of line.entries()) play(t, san, NOW + (i + 1) * 1000);
    g.lastAt = end - 1000;
    advance(t, end);
    assert.equal(t.status, 'playing');
    if (kind === 'mate') play(t, 'Qxf7#', end + 1000);
    else if (kind === 'draw') {
      act(t, g.white, false, { type: 'offer-draw', game: g.id }, end + 1000);
      act(t, g.black, false, { type: 'accept-draw', game: g.id }, end + 1000);
    } else act(t, g.black, false, { type: 'resign', game: g.id }, end + 1000);
    assert.equal(t.status, 'finished');
    assert.equal(t.finishedAt, end + 1000);
    const rows = snapshot(t, null, false, null, end + 2000).standings;
    const white = rows.find(p => p.id === g.white), black = rows.find(p => p.id === g.black);
    assert.equal(white.points, kind === 'mate' ? 2 : kind === 'draw' ? 1 : 3);
    assert.equal(black.points, kind === 'draw' ? 1 : 0);
    assert.equal(white.sheet[0].bonus, kind === 'berserk');
    assert.equal(white.played, 1);
    assert.equal(black.played, 1);
  }
});

test('arena: berserk sin bonificación antes de 14 medias jugadas y entrada tardía', async () => {
  const { pairArena } = await import('../src/core.js');
  const t = tournament(2, { format: 'arena', duration: 30, minutes: 5, increment: 3 });
  startTournament(t, NOW);
  const ids = t.players.map(p => p.id);
  pairArena(t, NOW, new Set(ids));
  const g = t.games[0];
  // Solo en arena, una vez y antes de la primera jugada propia.
  act(t, g.white, false, { type: 'berserk', game: g.id }, NOW + 1000);
  assert.equal(g.whiteMs, 150000);
  assert.throws(() => act(t, g.white, false, { type: 'berserk', game: g.id }, NOW + 1500), /Ya has/);
  // Mate en 13 medias jugadas: aún falta la séptima jugada de negras para cobrar el extra.
  const sans = ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'a6', 'a3', 'a5', 'a4', 'b6', 'b3', 'Ra7', 'Qxf7#'];
  for (const [i, san] of sans.entries()) play(t, san, NOW + 2000 + i * 1000);
  assert.ok(g.whiteMs < 150000);
  assert.equal(g.result, '1-0');
  const rows = standings(t), w = rows.find(r => r.id === g.white);
  assert.equal(w.points, 2);
  assert.deepEqual(w.sheet[0], { s: 1, berserk: true, bonus: false, points: 2, doubled: false });
  // Con el arena en marcha se puede entrar; en suizo, no.
  joinTournament(t, 'Tardío', 'secret-late', NOW + 60000);
  assert.equal(t.players.length, 3);
  assert.throws(() => joinTournament(t, 'Muy tarde', 'secret-x', t.endsAt), /cerradas/);
  const swiss = tournament(2); startTournament(swiss, NOW);
  assert.throws(() => act(swiss, swiss.games[0].white, false, { type: 'berserk', game: swiss.games[0].id }, NOW), /arena/);
  assert.throws(() => joinTournament(swiss, 'Tardío', 'secret-late', NOW), /cerradas/);
  const view = snapshot(t, null, false, null, NOW + 70000);
  assert.ok(view.standings[0].sheet);
});

test('arena: relojes Berserk de ambos colores, excepción 1+2 e incremento intacto del rival', () => {
  for (const [minutes, increment] of [[1, 2], [1, 0], [1, 3], [5, 3], [20, 10], [30, 0]]) {
    for (const color of ['w', 'b']) {
      const t = tournament(2, { format: 'arena', duration: 120, minutes, increment });
      startTournament(t, NOW);
      pairArena(t, NOW, new Set(t.players.map(p => p.id)));
      const g = t.games[0], player = color === 'w' ? g.white : g.black;
      const key = color === 'w' ? 'whiteMs' : 'blackMs', other = color === 'w' ? 'blackMs' : 'whiteMs';
      if (color === 'b') play(t, 'e4', NOW + 1000);
      act(t, player, false, { type: 'berserk', game: g.id }, NOW + (color === 'b' ? 1000 : 0));
      const initial = minutes * 60000 / (minutes === 1 && increment === 2 ? 1 : 2);
      assert.equal(g[key], initial);
      if (color === 'w') play(t, 'e4', NOW + 1000);
      play(t, 'e5', NOW + 2000);
      assert.equal(g[key], initial - 1000);
      assert.equal(g[other], minutes * 60000 - 1000 + increment * 1000);
    }
  }
});

test('arena: bonus Berserk desde 14 medias jugadas para ambos colores, nunca para el perdedor', () => {
  const sans = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'd6', 'Nc3', 'Nf6', 'Bg5', 'h6', 'Bh4', 'g5', 'Bg3'];
  for (const plies of [0, 13, 14, 15]) {
    for (const color of ['w', 'b']) {
      const t = tournament(2, { format: 'arena', duration: 30 });
      startTournament(t, NOW);
      pairArena(t, NOW, new Set(t.players.map(p => p.id)));
      const g = t.games[0];
      for (const player of [g.white, g.black]) act(t, player, false, { type: 'berserk', game: g.id }, NOW);
      for (const [i, san] of sans.slice(0, plies).entries()) play(t, san, NOW + (i + 1) * 1000);
      const winnerId = color === 'w' ? g.white : g.black, loserId = color === 'w' ? g.black : g.white;
      act(t, loserId, false, { type: 'resign', game: g.id }, NOW + (plies + 1) * 1000);
      const rows = standings(t), winner = rows.find(p => p.id === winnerId), loser = rows.find(p => p.id === loserId);
      assert.equal(winner.points, plies >= 14 ? 3 : 2);
      assert.equal(winner.sheet[0].bonus, plies >= 14);
      assert.equal(loser.points, 0);
      assert.equal(loser.sheet[0].bonus, false);
    }
  }
});

test('arena: 2/1/0, rachas dobles y extra Berserk que no se duplica', () => {
  const t = tournament(2, { format: 'arena', duration: 30 });
  const [white, black] = t.players.map(p => p.id);
  // Resultados consecutivos del mismo jugador; la cuarta victoria activa Berserk.
  t.games = ['1-0', '1-0', '1-0', '1-0', '1/2-1/2', '1-0', '0-1'].map((result, i) => ({
    white, black, result, moves: Array(20).fill(''), berserkW: i === 3, finishedAt: NOW + i
  }));
  const rows = standings(t), winner = rows.find(p => p.id === white), rival = rows.find(p => p.id === black);
  assert.deepEqual(winner.sheet.map(s => s.points), [2, 2, 4, 5, 2, 2, 0]);
  assert.equal(winner.points, 17);
  assert.deepEqual(rival.sheet.map(s => s.points), [0, 0, 0, 0, 1, 0, 2]);
  assert.equal(rival.points, 3);
  assert.equal(winner.sheet[3].bonus, true);
  assert.equal(winner.sheet[3].doubled, true);
  assert.equal(winner.sheet[4].bonus, false);
});

test('arena: tablas rápidas, tablas repetidas y reinicio de la restricción solo al ganar', () => {
  const t = tournament(2, { format: 'arena', duration: 30 });
  const [white, black] = t.players.map(p => p.id);
  const results = [['1/2-1/2', 19], ['1/2-1/2', 20], ['0-1', 20], ['1/2-1/2', 59], ['1/2-1/2', 60], ['1-0', 20], ['1/2-1/2', 20]];
  t.games = results.map(([result, plies], i) => ({ white, black, result, moves: Array(plies).fill(''), berserkW: true, finishedAt: NOW + i }));
  const row = standings(t).find(p => p.id === white);
  assert.deepEqual(row.sheet.map(s => s.points), [0, 0, 0, 0, 1, 3, 1]);
  assert.equal(row.points, 5);
  assert.ok(row.sheet.filter(s => s.s === .5).every(s => !s.bonus));
  // Una primera tabla de al menos 20 medias jugadas sí puntúa.
  t.games = [{ white, black, result: '1/2-1/2', moves: Array(20).fill(''), finishedAt: NOW }];
  assert.ok(standings(t).every(p => p.points === 1));
});

test('arena 1+0: se deja de emparejar 30 s antes y la bandera caída a tiempo cuenta', async () => {
  const { pairArena, arenaPairingsCloseAt } = await import('../src/core.js');
  const t = tournament(2, { format: 'arena', duration: 3, minutes: 1, increment: 0 });
  startTournament(t, NOW);
  const ids = t.players.map(p => p.id);
  assert.equal(arenaPairingsCloseAt(t), t.endsAt - 30000);
  assert.equal(pairArena(t, t.endsAt - 31000, new Set(ids)), true);
  const g = t.games[0];
  // Las blancas no mueven: su bandera cae 1 s antes del final, aunque el servidor lo detecte después.
  g.lastAt = t.endsAt - 61000;
  advance(t, t.endsAt + 5000);
  assert.equal(g.result, '0-1');
  assert.equal(t.status, 'finished');
  assert.equal(standings(t).find(p => p.id === g.black).points, 2);
});

test('clave de inscripción: se pide al apuntarse, solo la ve el organizador y se puede cambiar', () => {
  assert.throws(() => tournament(0, { joinKey: 'abc' }), /entre 4 y 20/);
  const t = tournament(0, { joinKey: 'Apejupo26' });
  assert.throws(() => joinTournament(t, 'Ana', 'secret-a', NOW), /tiene clave/);
  assert.throws(() => joinTournament(t, 'Ana', 'secret-a', NOW, 'otra'), /no es correcta/);
  const ana = joinTournament(t, 'Ana', 'secret-a', NOW, ' apejupo26 ');
  // Quien ya está inscrito vuelve a entrar sin clave.
  assert.equal(joinTournament(t, 'Ana', 'secret-a', NOW), ana);
  assert.equal(snapshot(t, ana.id, false, null, NOW).joinKey, undefined);
  assert.equal(snapshot(t, ana.id, false, null, NOW).locked, true);
  assert.equal(snapshot(t, null, true, null, NOW).joinKey, 'Apejupo26');
  assert.throws(() => act(t, ana.id, false, { type: 'join-key', key: 'nueva' }, NOW), /organizador/);
  act(t, null, true, { type: 'join-key', key: '' }, NOW);
  assert.equal(snapshot(t, null, false, null, NOW).locked, false);
  joinTournament(t, 'Bea', 'secret-b', NOW);
  assert.equal(t.players.length, 2);
});

test('estado repartido: parte común + parte de cada uno, y jugadas como mensaje pequeño', () => {
  const t = tournament(8); startTournament(t, NOW);
  const g = play(t, 'e4', NOW + 1000);
  const me = g.black, joined = JSON.stringify(sharedSnapshot(t, NOW + 2000)).slice(0, -1) + ',' + JSON.stringify(personalPart(t, me, false, null)).slice(1);
  assert.deepEqual(JSON.parse(joined), snapshot(t, me, false, null, NOW + 2000));
  assert.equal(JSON.parse(joined).game.id, g.id);
  assert.equal(sharedSnapshot(t, NOW).games.find(x => x.id === g.id).ply, 1);
  const m = moveMessage(t, g, NOW + 2000);
  assert.equal(m.type, 'move'); assert.equal(m.game.ply, 1); assert.equal(m.game.san, 'e4'); assert.equal(m.game.turn, 'b');
  assert.ok(m.game.legal.some(x => x.from === 'e7' && x.to === 'e5'));
  assert.ok(JSON.stringify(m).length < JSON.stringify(snapshot(t, me, false, null)).length / 2);
  // El organizador recibe la clave; los demás, no.
  assert.ok('joinKey' in personalPart(t, null, true, null)); assert.ok(!('joinKey' in personalPart(t, me, false, null)));
});

test('suizo de 128 jugadores durante 7 rondas: 64 tableros y sin rivales repetidos', () => {
  const t = tournament(128, { capacity: 128, rounds: 7 }); startTournament(t, NOW); let now = NOW;
  const seen = new Set();
  for (let r = 1; r <= 7; r++) {
    const games = t.games.filter(g => g.round === r);
    assert.equal(games.length, 64);
    for (const g of games) {
      const pair = [g.white, g.black].sort().join('|'); assert.ok(!seen.has(pair), 'rival repetido'); seen.add(pair);
      act(t, g.white, false, { type: 'resign', game: g.id }, now += 10);
    }
    if (r < 7) { advance(t, now += BREAK_MS + 1); }
  }
  assert.equal(t.status, 'finished');
});

test('doble vuelta online: cada pareja juega dos partidas seguidas, una con cada color', () => {
  for (const n of [2, 3, 4, 5, 6, 7, 9, 16]) {
    const t = tournament(n, { format: 'double-closed', capacity: 20 }); startTournament(t, NOW); let now = NOW;
    assert.equal(t.rounds, n % 2 ? n : n - 1);
    for (let round = 1; round <= t.rounds; round++) {
      const first = t.games.filter(g => g.round === round && !g.bye);
      assert.equal(first.length, Math.floor(n / 2));
      const rests = t.games.filter(g => g.round === round && g.rest);
      assert.equal(rests.length, n % 2, 'un único descanso por ronda si hay impares');
      const participants = [...first.flatMap(g => [g.white, g.black]), ...rests.map(g => g.white)];
      assert.equal(participants.length, n);
      assert.equal(new Set(participants).size, n, 'cada jugador juega o descansa una vez por ronda');
      // La primera mesa que acaba empieza la revancha al instante, aunque las demás sigan jugando.
      for (const [i, g] of first.entries()) {
        act(t, g.white, false, { type: 'resign', game: g.id }, ++now);
        const r = t.games.find(x => x.rematch === g.id);
        assert.ok(r, 'falta la revancha');
        assert.deepEqual([r.white, r.black, r.round, r.result], [g.black, g.white, round, null]);
        assert.equal(r.lastAt, now);
        assert.equal(r.whiteMs, t.minutes * 60000);
        assert.equal(r.blackMs, t.minutes * 60000);
        assert.equal(selectedGame(t, g.white, null).id, r.id);
        assert.equal(selectedGame(t, g.black, null).id, r.id);
        assert.equal(t.status, 'playing');
        // Las primeras que faltan más las revanchas ya empezadas: siempre una partida en juego por pareja.
        assert.equal(t.games.filter(x => x.round === round && !x.result).length, first.length);
      }
      for (const g of t.games.filter(g => g.round === round && g.rematch)) act(t, g.white, false, { type: 'resign', game: g.id }, ++now);
      assert.equal(t.games.filter(g => g.round === round && !g.bye).length, first.length * 2);
      for (const rest of rests) {
        assert.ok(!t.games.some(g => g.rematch === rest.id), 'el descanso no genera una segunda partida');
        assert.equal(selectedGame(t, rest.white, null), null);
      }
      if (round < t.rounds) { assert.equal(t.status, 'between'); now += BREAK_MS; advance(t, now); }
    }
    assert.equal(t.status, 'finished');
    const real = t.games.filter(g => !g.bye);
    assert.equal(real.length, n * (n - 1));
    assert.equal(new Set(real.map(g => `${g.white}:${g.black}`)).size, real.length, 'cada pareja juega exactamente una vez con cada color');
    for (const p of t.players) {
      assert.equal(t.games.filter(g => g.rest && g.white === p.id).length, n % 2, 'cada jugador descansa exactamente una ronda si hay impares');
      assert.equal(real.filter(g => g.white === p.id).length, n - 1);
      assert.equal(real.filter(g => g.black === p.id).length, n - 1);
    }
    // Las negras ganan siempre: cada uno gana su partida con negras contra cada rival.
    for (const row of standings(t)) assert.equal(row.points, n - 1);
  }
});

test('cerrado: todos contra todos una vez, descanso sin punto y colores equilibrados', () => {
  for (const n of [2, 5, 6, 9, 10]) {
    const t = tournament(n, { format: 'closed', capacity: 20 }); startTournament(t, NOW); let now = NOW;
    assert.equal(t.rounds, n % 2 ? n : n - 1);
    for (let round = 1; round <= t.rounds; round++) {
      const games = t.games.filter(g => g.round === round);
      assert.equal(games.filter(g => g.bye).length, n % 2);
      for (const g of games.filter(g => !g.bye)) act(t, g.white, false, { type: 'resign', game: g.id }, ++now);
      if (round < t.rounds) { now += BREAK_MS; advance(t, now); }
    }
    assert.equal(t.status, 'finished');
    const real = t.games.filter(g => !g.bye), keys = new Set(real.map(g => [g.white, g.black].sort().join(':')));
    assert.equal(real.length, n * (n - 1) / 2); assert.equal(keys.size, real.length);
    for (const p of t.players) {
      const whites = real.filter(g => g.white === p.id).length, blacks = real.filter(g => g.black === p.id).length;
      assert.ok(Math.abs(whites - blacks) <= 1, `colores de ${p.name}: ${whites}/${blacks}`);
    }
    // Todas las partidas las ganan las negras: el descanso no suma.
    for (const row of standings(t)) assert.equal(row.points, real.filter(g => g.black === row.id).length);
  }
});

test('editar antes de empezar: se valida como al crear y no después de empezar', () => {
  const t = tournament(3); t.joinKey = 'secreta';
  editTournament(t, { title: 'Abierto editado', format: 'closed', minutes: 3, increment: 2, capacity: 10, joinKey: '' }, NOW);
  assert.equal(t.title, 'Abierto editado'); assert.equal(t.format, 'closed'); assert.equal(t.minutes, 3); assert.equal(t.joinKey, '');
  assert.equal(t.players.length, 3);
  t.joinKey = 'otra';
  editTournament(t, { title: 'Abierto editado', format: 'closed', minutes: 3, increment: 2, capacity: 10 }, NOW);
  assert.equal(t.joinKey, 'otra');
  assert.throws(() => editTournament(t, { title: 'Abierto editado', format: 'swiss', rounds: 3, minutes: 3, increment: 2, capacity: 2 }, NOW), /3 jugadores/);
  assert.throws(() => editTournament(t, { title: 'x', format: 'swiss', rounds: 3, minutes: 3, increment: 2, capacity: 10 }, NOW), /nombre/);
  assert.equal(t.title, 'Abierto editado');
  startTournament(t, NOW);
  assert.throws(() => editTournament(t, { title: 'Otro nombre', format: 'swiss', rounds: 3, minutes: 3, increment: 2, capacity: 10 }, NOW), /empezado/);
});

test('arena con 3: quien espera rival no recibe la partida de otros; el espectador sí', () => {
  const t = tournament(3, { format: 'arena', duration: 60 }); startTournament(t, NOW); pairArena(t, NOW + 1);
  const game = t.games.find(g => !g.bye), waiting = t.players.find(p => p.id !== game.white && p.id !== game.black);
  assert.equal(selectedGame(t, waiting.id, null), null);
  assert.equal(selectedGame(t, waiting.id, game.id).id, game.id);
  assert.equal(selectedGame(t, game.white, null).id, game.id);
  assert.equal(selectedGame(t, null, null).id, game.id);
});

test('arena: evita a los últimos rivales mientras haya otro libre', () => {
  const t = tournament(4, { format: 'arena', duration: 60 }); startTournament(t, NOW);
  const [a, b, c, d] = t.players.map(p => p.id), game = (w, k, r) => ({ id: w + k + r, round: r, white: w, black: k, result: '1/2-1/2', bye: false, finishedAt: NOW, moves: [] });
  t.round = 3;
  // A ha jugado contra B (antes) y contra C (la última); D está en pausa. Libres: A, B y C.
  t.games.push(game(a, b, 1), game(a, c, 2));
  t.players.find(p => p.id === d).paused = true;
  pairArena(t, NOW + 60000, new Set([a, b, c, d]));
  // Elija quien elija primero (el orden depende del sorteo), nadie repite contra su último rival:
  // A y C acaban de jugar, así que la pareja nunca es A-C.
  const g = t.games.at(-1);
  assert.notDeepEqual([g.white, g.black].sort(), [a, c].sort());
});

test('arena: entre los libres prefiere a quien no ha sido rival reciente', () => {
  const t = tournament(4, { format: 'arena', duration: 60 }); startTournament(t, NOW);
  const [a, b, c, d] = t.players.map(p => p.id);
  t.players.forEach((p, i) => { p.seed = i + 1; }); // con la misma espera, A elige primero
  // Partidas terminadas hace rato: todos llevan el mismo tiempo libres y decide el número de sorteo.
  const game = (w, k, r) => ({ id: w + k + r, round: r, white: w, black: k, result: '1/2-1/2', bye: false, finishedAt: NOW - 100000, moves: [] });
  t.round = 2; t.games.push(game(a, b, 1), game(a, c, 2));
  pairArena(t, NOW + 60000, new Set([a, b, c, d]));
  const mine = t.games.slice(-2).find(g => g.white === a || g.black === a);
  assert.ok([mine.white, mine.black].includes(d)); // ni C (la última) ni B (la anterior): D
});

test('match entre dos a 3 partidas: no se limitan las rondas, colores alternos y pausa corta entre partidas', () => {
  const t = createTournament({ title: 'Match a 3: A – B', format: 'swiss', minutes: 1, increment: 1, rounds: 3, capacity: 2 }, 'c'.repeat(24), 'host', NOW);
  const a = joinTournament(t, 'Ana', 'secret-a', NOW), b = joinTournament(t, 'Beto', 'secret-b', NOW);
  t.challenge = { white: b.id };
  startTournament(t, NOW);
  assert.equal(t.rounds, 3);
  const colors = [];
  let now = NOW;
  for (let round = 1; round <= 3; round++) {
    const g = t.games.find(x => x.round === round);
    assert.ok(g, 'partida de la ronda ' + round);
    colors.push(g.white === b.id ? 'B' : 'A');
    act(t, g.black, false, { type: 'resign', game: g.id }, now += 1000);
    if (round < 3) {
      assert.equal(t.status, 'between');
      assert.ok(t.nextRoundAt - now <= 10000, 'pausa corta entre partidas');
      advance(t, now = t.nextRoundAt);
      assert.equal(t.status, 'playing');
    }
  }
  assert.deepEqual(colors, ['B', 'A', 'B']);
  assert.equal(t.status, 'finished');
  assert.equal(t.games.length, 3);
  assert.equal(createTournament({ title: 'Match a 20: A – B', minutes: 1, increment: 0, rounds: 20, capacity: 2, match: true }, 'd'.repeat(24), 'h', NOW).rounds, 20);
  assert.throws(() => createTournament({ title: 'Match a 21: A – B', minutes: 1, increment: 0, rounds: 21, capacity: 2, match: true }, 'd'.repeat(24), 'h', NOW), /20 partidas/);
  assert.throws(() => createTournament({ title: 'Suizo de 20 rondas', minutes: 1, increment: 0, rounds: 20, capacity: 2 }, 'd'.repeat(24), 'h', NOW), /9 rondas/);
  assert.throws(() => createTournament({ title: 'Suizo disfrazado de match', minutes: 1, increment: 0, rounds: 20, capacity: 32, match: true }, 'd'.repeat(24), 'h', NOW), /dos jugadores/);
});

test('match por tramos: cada tramo con su tiempo y su ritmo; la partida en juego al cumplirse el tiempo cuenta', () => {
  const segments = [{ duration: 2, minutes: 5, increment: 1 }, { duration: 1, minutes: 1, increment: 0 }];
  const make = (extra = {}) => createTournament({ title: 'Match por tramos: A – B', format: 'swiss', capacity: 2, segments, ...extra }, 'e'.repeat(24), 'host', NOW);
  const t = make(), a = joinTournament(t, 'Ana', 'secret-a', NOW), b = joinTournament(t, 'Beto', 'secret-b', NOW);
  t.challenge = { white: b.id };
  startTournament(t, NOW);
  assert.equal(t.segmentEndsAt, NOW + 120000);
  const live = () => t.games.find(g => !g.result), resign = at => act(t, live().black, false, { type: 'resign', game: live().id }, at);
  assert.equal(live().whiteMs, 300000); assert.equal(live().white, b.id);
  resign(NOW + 30000);
  assert.equal(t.segment, 0); assert.equal(t.nextRoundAt, NOW + 40000);
  advance(t, t.nextRoundAt); assert.equal(live().white, a.id, 'colores alternos');
  advance(t, NOW + 130000); assert.ok(live(), 'cumplido el tiempo, la partida sigue');
  act(t, live().white, false, { type: 'move', game: live().id, ply: 0, from: 'e2', to: 'e4' }, NOW + 131000);
  assert.equal(t.games[1].whiteMs, 300000 - 91000 + 1000, 'incremento de su tramo');
  resign(NOW + 140000);
  assert.equal(t.status, 'between'); assert.equal(t.segment, 1); assert.equal(t.nextRoundAt, NOW + 170000);
  advance(t, t.nextRoundAt);
  assert.equal(live().whiteMs, 60000); assert.equal(live().segment, 1); assert.equal(t.segmentEndsAt, NOW + 230000);
  // Quedan menos de 10 s de tramo: no da tiempo a otra partida y el match termina.
  resign(NOW + 222000);
  assert.equal(t.status, 'finished'); assert.equal(t.games.length, 3);
  assert.equal(standings(t).reduce((sum, p) => sum + p.points, 0), 3);
  assert.match(exportPgn(t, t.games[1].id), /TimeControl "300\+1"/); assert.match(exportPgn(t, t.games[2].id), /TimeControl "60\+0"/);
  for (const [bad, message] of [[[], /1 a 20 tramos/], [Array(21).fill(segments[0]), /1 a 20 tramos/], [[{ ...segments[0], duration: 0 }], /Tramo 1: la duración/],
    [[segments[0], { ...segments[1], minutes: 1.5 }], /Tramo 2/], [[{ ...segments[0], increment: 31 }], /incremento/], [[{ ...segments[0], duration: 180 }, { ...segments[0], duration: 121 }], /5 horas/]])
    assert.throws(() => make({ segments: bad }), message);
  assert.throws(() => make({ capacity: 8 }), /dos jugadores/);
});
test('Match por tramos: la pausa acordada para todos los relojes', () => {
  const segments = [{ duration: 2, minutes: 1, increment: 0 }, { duration: 1, minutes: 1, increment: 0 }];
  const t = createTournament({ title: 'Match por tramos: A – B', format: 'swiss', capacity: 2, segments }, 'f'.repeat(24), 'host', NOW);
  const a = joinTournament(t, 'Ana', 'secret-a', NOW), b = joinTournament(t, 'Beto', 'secret-b', NOW);
  t.challenge = { white: a.id }; startTournament(t, NOW);
  const live = () => t.games.find(g => !g.result), does = (p, type, at, extra = {}) => act(t, p.id, false, { type, ...extra }, at);
  does(a, 'hold-ask', NOW + 1000);
  assert.throws(() => does(a, 'hold-accept', NOW + 1000), /ya no pide/, 'no se acepta la propia');
  does(b, 'hold-decline', NOW + 2000); assert.ok(!t.hold);
  assert.throws(() => does(a, 'hold-ask', NOW + 3000), /Espera/);
  does(b, 'hold-ask', NOW + 4000); advance(t, NOW + 5000); assert.ok(t.hold, 'sigue pedida'); assert.ok(live());
  does(b, 'hold-decline', NOW + 5000); assert.ok(!t.hold, 'quien la pide puede retirarla');
  const u = createTournament({ title: 'Match por tramos: A – B', format: 'swiss', capacity: 2, segments }, 'a'.repeat(24), 'host', NOW);
  const c = joinTournament(u, 'Ana', 'secret-a', NOW), d = joinTournament(u, 'Beto', 'secret-b', NOW);
  u.challenge = { white: c.id }; startTournament(u, NOW);
  const go = (p, type, at, extra = {}) => act(u, p.id, false, { type, ...extra }, at), game = () => u.games.find(g => !g.result);
  go(c, 'hold-ask', NOW + 5000); go(d, 'hold-accept', NOW + 10000);
  assert.equal(advance(u, NOW + 600000), false, 'en pausa no cae la bandera'); assert.ok(game());
  assert.equal(nextAlarm(u, NOW + 10000), NOW + 10000 + 3600000);
  assert.throws(() => go(c, 'move', NOW + 20000, { game: game().id, ply: 0, from: 'e2', to: 'e4' }), /en pausa/);
  assert.throws(() => go(c, 'offer-draw', NOW + 20000, { game: game().id }), /en pausa/);
  assert.equal(sharedSnapshot(u, NOW + 20000).hold.since, NOW + 10000);
  go(c, 'hold-resume', NOW + 605000); assert.equal(nextAlarm(u, NOW + 605000), NOW + 610000);
  assert.equal(advance(u, NOW + 610000), true); assert.ok(!u.hold);
  assert.equal(u.segmentEndsAt, NOW + 120000 + 600000);
  go(c, 'move', NOW + 611000, { game: game().id, ply: 0, from: 'e2', to: 'e4' });
  assert.equal(game().whiteMs, 60000 - 11000, 'solo cuenta el tiempo fuera de la pausa');
  // Pausa entre partidas: se conserva la cuenta atrás.
  go(d, 'resign', NOW + 612000, { game: game().id }); assert.equal(u.nextRoundAt, NOW + 622000);
  go(d, 'hold-ask', NOW + 613000); go(c, 'hold-accept', NOW + 614000); go(d, 'hold-resume', NOW + 700000); go(c, 'hold-resume', NOW + 702000);
  advance(u, NOW + 705000); assert.equal(u.status, 'between'); assert.equal(u.nextRoundAt, NOW + 622000 + 91000);
  // Abandonar en pausa la termina.
  advance(u, u.nextRoundAt); const now = NOW + 720000; go(c, 'hold-ask', now); go(d, 'hold-accept', now + 1000); go(c, 'resign', now + 50000, { game: game().id });
  assert.ok(!u.hold); assert.equal(u.games.at(-1).reason, 'Abandono');
  // Nadie contesta en un minuto: la petición caduca. Nadie reanuda en una hora: sigue sola.
  const v = createTournament({ title: 'Match por tramos: A – B', format: 'swiss', capacity: 2, segments: [{ duration: 20, minutes: 10, increment: 0 }] }, 'b'.repeat(24), 'host', NOW);
  const e = joinTournament(v, 'Ana', 'secret-a', NOW), f = joinTournament(v, 'Beto', 'secret-b', NOW);
  v.challenge = { white: e.id }; startTournament(v, NOW);
  act(v, e.id, false, { type: 'hold-ask' }, NOW + 1000); assert.equal(nextAlarm(v, NOW + 1000), NOW + 61000);
  assert.equal(advance(v, NOW + 61000), true); assert.ok(!v.hold);
  act(v, f.id, false, { type: 'hold-ask' }, NOW + 62000); act(v, e.id, false, { type: 'hold-accept' }, NOW + 63000);
  advance(v, NOW + 63000 + 3600000); assert.ok(!v.hold); assert.equal(v.segmentEndsAt, NOW + 1200000 + 3600000);
  // Un torneo normal no tiene esta pausa.
  const w = createTournament({ title: 'Torneo suizo', minutes: 5, increment: 0, rounds: 3, capacity: 8 }, 'c'.repeat(24), 'host', NOW), x = joinTournament(w, 'Ana', 'secret-a', NOW);
  assert.throws(() => act(w, x.id, false, { type: 'hold-ask' }, NOW), /no se puede pausar/);
});
