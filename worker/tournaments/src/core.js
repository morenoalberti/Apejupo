import { Chess } from 'chess.js';
import { toTrf, parsePairs, orderByRating } from './swiss-dutch.js';
import { gamesPerTable, validResults, whiteScore, isForfeit } from './results.js';
import { cleanTiebreaks, computeTiebreaks, orderByTiebreaks, tiebreaksOf } from './tiebreaks.js';
export { gamesPerTable, validResults, whiteScore };

// Comprobado con la prueba de carga: 128 jugadores y 32 espectadores sin retrasos apreciables.
export const MAX_PLAYERS = 128;
export const BREAK_MS = 30000;
export const WELCOME_MS = 5000;
// Match entre dos (reto a varias partidas): pausa corta entre una partida y la siguiente.
export const MATCH_BREAK_MS = 10000;
// Match por tramos (como el Speed Chess): cada tramo dura un tiempo fijo con su propio ritmo y se encadenan partidas.
// La partida en juego al cumplirse el tiempo se termina y cuenta; la siguiente ya es del tramo siguiente.
export const MAX_SEGMENTS = 20, MAX_SEGMENTS_MINUTES = 300, MAX_SEGMENT_GAMES = 300;
export function cleanSegments(value) {
  requireThat(Array.isArray(value) && value.length >= 1 && value.length <= MAX_SEGMENTS, `Un match por tramos puede tener de 1 a ${MAX_SEGMENTS} tramos.`);
  const between = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  const segments = value.map((s, i) => {
    const [duration, minutes, increment] = [s?.duration, s?.minutes, s?.increment].map(Number);
    requireThat(between(duration, 1, 180), `Tramo ${i + 1}: la duración debe ser de 1 a 180 minutos.`);
    requireThat(between(minutes, 1, 60), `Tramo ${i + 1}: cada jugador debe tener de 1 a 60 minutos por partida.`);
    requireThat(between(increment, 0, 30), `Tramo ${i + 1}: el incremento debe ser de 0 a 30 segundos.`);
    return { duration, minutes, increment };
  });
  requireThat(segments.reduce((sum, s) => sum + s.duration, 0) <= MAX_SEGMENTS_MINUTES, `El match no puede durar más de ${MAX_SEGMENTS_MINUTES / 60} horas en total.`);
  return segments;
}
export const RETENTION_MS = 30 * 86400000;
// Pausa de un match por tramos: la pide uno y la acepta el otro. Con t.hold.since todo está parado (reloj de la partida,
// del tramo y cuenta atrás); cualquiera de los dos reanuda. Si nadie lo hace en una hora, sigue sola.
export const HOLD_ASK_MS = 60000, HOLD_RESUME_MS = 5000, HOLD_MAX_MS = 3600000;
const holdEnd = t => t.hold.resumeAt || t.hold.since + HOLD_MAX_MS;
function releaseHold(t, at) {
  if (!t.hold) return;
  const lost = t.hold.since ? Math.max(0, at - t.hold.since) : 0;
  for (const g of t.games) if (!g.result) g.lastAt += lost;
  if (t.segmentEndsAt) t.segmentEndsAt += lost;
  if (t.nextRoundAt) t.nextRoundAt += lost;
  delete t.hold;
}
const INITIAL_FEN = new Chess().fen();
const engines = new WeakMap();

export class GameError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export function requireThat(ok, message, status = 400) {
  if (!ok) throw new GameError(message, status);
}
export function cleanName(value, max = 28) {
  return String(value || '').normalize('NFKC').replace(/[\p{Cc}\p{Cf}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max);
}
export const ARENA_PAUSE_MS = 10000;
// Clave de inscripción opcional: quien entra con el enlace la necesita para apuntarse (ver y seguir el torneo es libre).
export function cleanJoinKey(value) {
  const key = cleanName(value, 40);
  requireThat(!key || (key.length >= 4 && key.length <= 20), 'La clave del torneo debe tener entre 4 y 20 caracteres.');
  return key;
}
const sameKey = (a, b) => a.toLocaleLowerCase('es') === b.toLocaleLowerCase('es');
export const ARENA_DURATIONS = [3, 5, 10, 15, 20, 30, 45, 60, 90, 120];
export const isArena = t => t.format === 'arena';
export const isClosed = t => ['closed', 'double-closed'].includes(t.format);
export const isPresencial = t => t.mode === 'presencial';
// Motor FIDE del suizo (bbpPairings). Lo instala el servidor al arrancar; sin él se usa el emparejamiento de club.
let swissEngine = null;
export function setSwissEngine(run) { swissEngine = run; }
export const BERSERK_BONUS = 1;
// Se deja de emparejar cuando queda menos de la mitad del tiempo base de una partida
// (entre 30 s y 2 min). Las partidas en curso cuentan aunque terminen después del tiempo.
export const arenaPairingsCloseAt = t => t.endsAt - Math.max(30, Math.min(t.minutes * 30, 120)) * 1000;
export const BERSERK_MIN_PLIES = 14; // siete jugadas de cada bando para cobrar el extra
const berserkBonus = (g, color) => !!(color === 'w' ? g.berserkW : g.berserkB) && g.moves.length >= BERSERK_MIN_PLIES;

// Arena de Lichess: 2/1/0, puntuación doble tras dos victorias y Berserk aparte.
function arenaScore(score, plies, run) {
  const doubled = run.wins >= 2;
  let points = score * (doubled ? 4 : 2);
  if (score === .5 && (plies < 20 || (run.drawSinceWin && plies < 60))) points = 0;
  run.wins = score === 1 ? run.wins + 1 : 0;
  if (score === 1) run.drawSinceWin = false;
  else if (score === .5) run.drawSinceWin = true;
  return { points, doubled: doubled && points > 0 };
}
export function tournamentTrfDetails(t) {
  const { city = '', federation = 'ESP', chiefArbiter = '', deputyArbiters = '' } = t.trfReport || {};
  return { city, federation, chiefArbiter, deputyArbiters };
}

function readTrfDetails(details, previous = tournamentTrfDetails({})) {
  requireThat(details && typeof details === 'object' && !Array.isArray(details), 'Los datos para el TRF no son válidos.');
  const federation = String(details.federation ?? previous.federation).trim().toUpperCase();
  requireThat(!federation || /^[A-Z]{3}$/.test(federation), 'La federación del torneo debe tener tres letras, por ejemplo ESP.');
  return {
    city: cleanName(details.city ?? previous.city, 120),
    federation: federation || 'ESP',
    chiefArbiter: cleanName(details.chiefArbiter ?? previous.chiefArbiter, 120),
    deputyArbiters: String(details.deputyArbiters ?? previous.deputyArbiters).split(/[;\r\n]/).slice(0, 12)
      .map(name => cleanName(name, 120)).filter(Boolean).join('; ')
  };
}

export function createTournament(input, id, hostHash, now = Date.now()) {
  const title = cleanName(input.title, 70);
  const mode = input.mode || 'online';
  requireThat(['online', 'presencial'].includes(mode), 'Elige la modalidad del torneo.');
  const formats = mode === 'presencial' ? ['swiss', 'closed', 'double-closed'] : ['arena', 'swiss', 'closed', 'double-closed'];
  requireThat(!input.format || formats.includes(input.format), 'Elige un formato válido para esta modalidad.');
  const format = input.format || 'swiss';
  const segments = input.segments ? cleanSegments(input.segments) : null; // solo lo manda el servidor de retos
  const minutes = segments ? segments[0].minutes : Number(input.minutes), increment = segments ? segments[0].increment : Number(input.increment);
  const capacity = Number(input.capacity), joinKey = cleanJoinKey(input.joinKey);
  // Cerrado: las rondas salen del número de inscritos al empezar (todos contra todos).
  const rounds = format === 'swiss' && !segments ? Number(input.rounds) : 0;
  const duration = format === 'arena' ? Number(input.duration) : null;
  requireThat(title.length >= 4, 'El nombre del torneo debe tener al menos 4 caracteres.');
  if (!segments) {
    requireThat([1, 2, 3, 4, 5, 10, 15, 20, 30, 60, 90].includes(minutes), 'Elige un ritmo válido.');
    requireThat([0, 1, 2, 3, 5, 10].includes(increment), 'Elige un incremento válido.');
  }
  if (segments) requireThat(format === 'swiss' && mode === 'online' && capacity === 2, 'Un match es entre dos jugadores.');
  else if (format === 'arena') {
    requireThat(ARENA_DURATIONS.includes(duration), 'Elige una duración válida.');
    requireThat(duration >= minutes * 3, 'La duración debe dar para varias partidas: al menos el triple de los minutos por jugador.');
  } else if (format === 'swiss' && input.match === true) { // reto personal a varias partidas: solo dos jugadores (lo crea el servidor de retos)
    requireThat(Number(input.capacity) === 2, 'Un match es entre dos jugadores.');
    requireThat(Number.isInteger(rounds) && rounds >= 2 && rounds <= 20, 'Un match puede ser de 2 a 20 partidas.');
  }
  else if (format === 'swiss') requireThat(Number.isInteger(rounds) && rounds >= 1 && rounds <= 9, 'Elige entre 1 y 9 rondas.');
  requireThat(Number.isInteger(capacity) && capacity >= 2 && capacity <= MAX_PLAYERS, `El límite es de 2 a ${MAX_PLAYERS} jugadores.`);
  // Puntuación por partida (suizo y Round-Robin; el arena tiene la suya).
  const scoring = format === 'arena' || input.scoring == null || input.scoring === '' ? '1' : String(input.scoring);
  requireThat(SCORING[scoring], 'Elige una puntuación válida.');
  requireThat(!(scoring === '3' && format === 'double-closed'), 'En el Round-Robin a doble vuelta la puntuación puede ser 1/½/0 o 2/1/0.');
  let startsAt = input.startsAt ? Number(input.startsAt) : null;
  if (mode === 'presencial') requireThat(startsAt === null || (Number.isFinite(startsAt) && startsAt > now - 86400000), 'Elige una fecha desde hoy.');
  else requireThat(startsAt === null || (Number.isFinite(startsAt) && startsAt > now + 60000), 'La fecha de inicio debe ser al menos un minuto en el futuro.');
  const trfReport = mode === 'presencial' && input.trfDetails !== undefined ? readTrfDetails(input.trfDetails) : null;
  return { id, title, hostHash, mode, format, duration, endsAt: null, minutes, increment, rounds, capacity, startsAt, createdAt: now,
    expiresAt: Math.max(now, startsAt || now) + RETENTION_MS, status: 'waiting', round: 0, nextRoundAt: null,
    players: [], games: [], revision: 0, finishedAt: null, notice: '', joinKey, tiebreaks: cleanTiebreaks(format, input.tiebreaks), scoring,
    ...(segments ? { segments, segment: 0, segmentEndsAt: null } : {}),
    ...(trfReport ? { trfReport } : {}) };
}

// Editar antes de empezar: se valida igual que al crear y se conservan inscritos y fechas internas.
export function editTournament(t, input, now = Date.now()) {
  requireThat(!t.launchAt, 'El torneo está a punto de empezar: no se puede editar.', 409);
  // Un presencial emparejado sin ningún resultado anotado aún no se está jugando: se puede editar.
  const paired = canChangeInitialRoster(t);
  requireThat(t.status === 'waiting' || paired, 'El torneo ya ha empezado: no se puede editar.', 409);
  const previousTrf = tournamentTrfDetails(t);
  const trfDetails = input.mode === 'presencial' && input.trfDetails !== undefined ? readTrfDetails(input.trfDetails, previousTrf) : undefined;
  const n = createTournament({ ...input, trfDetails: undefined }, t.id, t.hostHash, now);
  if (paired) requireThat(n.mode === 'presencial', 'Un torneo presencial ya emparejado no puede pasar a online.');
  // Al emparejar, el suizo limita las rondas al número de jugadores: se compara con las rondas pedidas.
  const plan = x => [x.format, x.format === 'swiss' ? x.plannedRounds ?? x.rounds : '', x.minutes, x.increment].join();
  const before = plan(t), keepRounds = t.rounds;
  requireThat(n.mode === (t.mode || 'online') || !t.players.length, 'Para cambiar la modalidad, retira primero a los inscritos.');
  requireThat(n.capacity >= t.players.length, `Ya hay ${t.players.length} jugadores inscritos: el máximo no puede ser menor.`);
  // Sin «joinKey» en la petición, la clave de inscripción se queda como estaba.
  if (input.joinKey === undefined) n.joinKey = t.joinKey;
  // Sin «tiebreaks» en la petición se conservan los que había (si siguen valiendo para el formato).
  if (input.tiebreaks === undefined) n.tiebreaks = cleanTiebreaks(n.format, t.tiebreaks);
  if (input.scoring === undefined && n.format !== 'arena' && !(t.scoring === '3' && n.format === 'double-closed')) n.scoring = scoringOf(t);
  // Al aplazarlo, la sala debe seguir disponible hasta después de la nueva fecha.
  if (n.startsAt !== t.startsAt) t.expiresAt = Math.max(t.expiresAt, n.expiresAt);
  for (const k of ['title', 'mode', 'format', 'duration', 'minutes', 'increment', 'rounds', 'capacity', 'startsAt', 'joinKey', 'tiebreaks', 'scoring']) t[k] = n[k];
  if (trfDetails && Object.keys(trfDetails).some(key => trfDetails[key] !== previousTrf[key])) {
    t.trfReport = { ...t.trfReport, ...trfDetails };
    t.trfVersion = (t.trfVersion || 0) + 1;
  }
  // Si cambia el sistema, las rondas o el ritmo, se rehacen los emparejamientos (no hay resultados que perder).
  if (paired) {
    if (before !== plan(n)) regenerateInitialPairings(t, now);
    else t.rounds = keepRounds;
  }
}

// Puntuación por partida: victoria y tablas (la derrota vale 0). «1» es la habitual 1/½/0.
export const SCORING = { '1': [1, .5], '2': [2, 1], '3': [3, 1] };
export const scoringOf = t => SCORING[t.scoring] ? t.scoring : '1';
// Puntos de un resultado (s de n partidas por mesa). Con dos partidas por mesa solo se admiten 1/½/0 y 2/1/0, que son proporcionales.
export function gameScore(t, s, n = 1) {
  const [win, draw] = SCORING[scoringOf(t)];
  return n === 1 ? (s === 1 ? win : s === .5 ? draw : 0) : s * win;
}

export function standings(t) {
  const rows = t.players.map(p => ({ id: p.id, name: p.name, seed: p.seed, rating: p.rating || null, source: p.source || null, fideId: p.fideId || null, fide: p.fide ?? null, fada: p.fada ?? null, fadaId: p.fadaId || null, fed: p.fed || null, title: p.title || null, birth: p.birth || null, sex: p.sex || null, club: p.club || null, active: p.active, registered: !!p.accountId,
    points: 0, wins: 0, buchholz: 0, sonneborn: 0, played: 0, byes: 0, opponents: [], colors: [], sheet: [] }));
  const map = new Map(rows.map(p => [p.id, p]));
  const arenaRuns = new Map(rows.map(p => [p.id, { wins: 0, drawSinceWin: false }]));
  function recordResult(row, g, score, color) {
    const bonus = isArena(t) && score === 1 && berserkBonus(g, color);
    const entry = { s: score, berserk: !!(color === 'w' ? g.berserkW : g.berserkB), bonus, ...(gamesPerTable(t) > 1 ? { n: gamesPerTable(t) } : {}), ...(isForfeit(g.result) ? { forfeit: true } : {}) };
    if (isArena(t)) {
      const value = arenaScore(score, g.moves.length, arenaRuns.get(row.id));
      entry.points = value.points + (bonus ? BERSERK_BONUS : 0);
      entry.doubled = value.doubled;
      row.points += entry.points;
    } else row.points += score;
    row.sheet.push(entry);
  }
  for (const g of t.games) {
    const white = map.get(g.white), black = map.get(g.black);
    if (!white) continue;
    const n = gamesPerTable(t);
    if (g.bye) { const s = g.rest ? 0 : n; white.points += s; white.byes++; white.sheet.push({ s, bye: true, ...(n > 1 ? { n } : {}) }); continue; }
    white.colors.push('w'); black.colors.push('b');
    white.opponents.push(black.id); black.opponents.push(white.id);
    if (!g.result) continue;
    white.played++; black.played++;
    const a = whiteScore(t, g.result);
    if (a > n / 2) white.wins++; if (a < n / 2) black.wins++;
    recordResult(white, g, a, 'w');
    recordResult(black, g, n - a, 'b');
  }
  for (const g of t.games) {
    if (!g.result || g.bye) continue;
    const a = map.get(g.white), b = map.get(g.black);
    const score = whiteScore(t, g.result);
    a.buchholz += b.points; b.buchholz += a.points;
    a.sonneborn += b.points * score; b.sonneborn += a.points * (gamesPerTable(t) - score);
  }
  // Puntos de la clasificación con la puntuación del torneo (los desempates y los emparejamientos usan 1/½/0).
  if (!isArena(t)) for (const r of rows) r.score = r.sheet.reduce((sum, e) => sum + gameScore(t, e.s, e.n || 1), 0);
  for (const p of t.players) { const row = map.get(p.id); row.paused = !!p.paused; row.playing = t.games.some(g => !g.result && (g.white === p.id || g.black === p.id)); }
  // Arena: con número de partidas desigual, Buchholz no es comparable; desempatan victorias y eficacia.
  if (isArena(t)) return rows.sort((a, b) => b.points - a.points || b.wins - a.wins || a.played - b.played || a.seed - b.seed);
  // Cerrado: todos juegan contra todos, así que Buchholz no distingue; manda Sonneborn-Berger.
  // Suizo y Round-Robin: los desempates que eligió el organizador, en su orden (ver tiebreaks.js).
  computeTiebreaks(t, rows);
  for (const r of rows) { r.buchholz = r.tb.bh; r.sonneborn = r.tb.sb; }
  return orderByTiebreaks(t, rows);
}

// Arena: cada jugador libre (conectado, sin pausa y tras una breve pausa desde su última partida)
// se empareja con otro libre. El que más tiempo lleva esperando elige primero; se busca un rival
// de puntuación parecida y se evitan sus últimos rivales (primero el más reciente) si hay alternativa.
export const ARENA_RECENT_RIVALS = 3;
function recentRivals(t, id) {
  const out = [];
  for (let i = t.games.length - 1; i >= 0 && out.length < ARENA_RECENT_RIVALS; i--) {
    const g = t.games[i];
    if (g.bye || (g.white !== id && g.black !== id)) continue;
    out.push(g.white === id ? g.black : g.white);
  }
  return out;
}
function lastGame(t, id) { return [...t.games].reverse().find(g => g.white === id || g.black === id) || null; }
export function arenaReadyAt(t, id) {
  const g = lastGame(t, id);
  if (g && !g.result) return Infinity;
  return Math.max(t.endsAt - t.duration * 60000, g ? g.finishedAt + ARENA_PAUSE_MS : 0);
}
export function pairArena(t, now = Date.now(), online = null) {
  if (!isArena(t) || t.status !== 'playing' || now >= arenaPairingsCloseAt(t)) return false;
  const ranked = standings(t), free = ranked
    .filter(p => p.active && !p.paused && (!online || online.has(p.id)))
    .map(p => ({ p, ready: arenaReadyAt(t, p.id) }))
    .filter(x => x.ready <= now)
    .sort((a, b) => a.ready - b.ready || a.p.seed - b.p.seed)
    .map(x => x.p);
  if (free.length < 2) return false;
  t.round++;
  const pairs = [];
  while (free.length >= 2) {
    const a = free.shift(), recent = recentRivals(t, a.id);
    // Cuanto más reciente el rival, más se evita: el último solo si no queda nadie más.
    const recency = c => { const i = recent.indexOf(c.id); return i < 0 ? 0 : ARENA_RECENT_RIVALS - i; };
    const better = (c, best) => (recency(c) - recency(best) || Math.abs(c.points - a.points) - Math.abs(best.points - a.points)) < 0;
    const b = free.reduce((best, c) => better(c, best) ? c : best);
    free.splice(free.indexOf(b), 1);
    pairs.push(orient(a, b, t.round));
  }
  for (const [a, b] of pairs) t.games.push(newGame(t, a, b, now));
  return true;
}

function colorCost(p, color) {
  const balance = p.colors.reduce((n, c) => n + (c === 'w' ? 1 : -1), 0);
  const repeated = p.colors.slice(-2).length === 2 && p.colors.slice(-2).every(c => c === color);
  return Math.abs(balance + (color === 'w' ? 1 : -1)) * 3 + (repeated ? 20 : 0);
}
function orient(a, b, round) {
  const ab = colorCost(a, 'w') + colorCost(b, 'b');
  const ba = colorCost(a, 'b') + colorCost(b, 'w');
  return ab < ba || (ab === ba && (a.seed + round) % 2 === 0) ? [a, b] : [b, a];
}

// Cerrado: tabla Berger. Los números i y j (sin contar el último) se cruzan en la ronda
// (i + j − 2) mod (n − 1) + 1; el que queda libre juega con el último. Con número impar,
// el último es un hueco (descanso). Así nadie pasa de una partida de diferencia entre blancas y negras.
export function closedPairs(players, round) {
  const ids = [...players].sort((a, b) => a.seed - b.seed);
  if (ids.length % 2) ids.push(null);
  const n = ids.length, pairs = [], used = new Set();
  for (let i = 1; i < n; i++) for (let j = i + 1; j < n; j++) {
    if ((i + j - 2) % (n - 1) + 1 !== round) continue;
    pairs.push((i + j) % 2 ? [ids[i - 1], ids[j - 1]] : [ids[j - 1], ids[i - 1]]);
    used.add(i); used.add(j);
  }
  const k = Array.from({ length: n - 1 }, (_, x) => x + 1).find(x => !used.has(x));
  // El último número lleva negras en las rondas impares y blancas en las pares (tablas Berger de la FIDE, C.05 anexo 1).
  pairs.unshift(round % 2 ? [ids[k - 1], ids[n - 1]] : [ids[n - 1], ids[k - 1]]);
  return pairs;
}
// Emparejamientos [blancas, negras] de una ronda del Round-Robin. En la doble vuelta cada pareja juega sus
// dos partidas en la misma ronda: en la presencial es una mesa con el marcador conjunto y en la online la
// revancha, con los colores cambiados, empieza en cuanto termina la primera (ver startRematches).
export function closedRoundPairs(t, round) {
  const legRounds = t.players.length % 2 ? t.players.length : t.players.length - 1;
  const pairs = closedPairs(t.players, (round - 1) % legRounds + 1);
  return round > legRounds ? pairs.map(pair => [...pair].reverse()) : pairs;
}
// Round-Robin: el calendario entero sale del sorteo. Las rondas que faltan, para enseñarlas en la página:
// [{ round, pairs: [[blancas, negras]] }] con null en el hueco del descanso.
export function closedSchedule(t) {
  if (!isClosed(t) || !['playing', 'between'].includes(t.status)) return [];
  const out = [];
  for (let round = t.round + 1; round <= t.rounds; round++) {
    out.push({ round, pairs: closedRoundPairs(t, round).map(pair => pair.map(p => p?.id || null)) });
  }
  return out;
}
function beginClosedRound(t, now) {
  t.round++;
  t.nextRoundAt = null; t.status = 'playing'; t.notice = '';
  for (const [a, b] of closedRoundPairs(t, t.round)) {
    const present = [a, b].filter(p => p && p.active);
    if (present.length === 2) { t.games.push(newGame(t, a, b, now)); continue; }
    if (!present.length) continue;
    const g = newGame(t, present[0], null, now);
    // Hueco de número impar: descansa sin punto. Rival retirado: el punto es para quien sigue.
    const rest = !a || !b;
    g.result = '1-0'; g.reason = rest ? 'Descanso' : gamesPerTable(t) > 1 ? 'Rival retirado: dos puntos' : 'Rival retirado: un punto'; g.finishedAt = now;
    if (rest) g.rest = true;
    t.games.push(g);
  }
  startRematches(t, now);
}

// Suizo de club: busca primero una ronda completa sin rivales repetidos y aproxima puntuaciones y colores.
// Es un sistema propio, no se presenta como emparejador homologado FIDE.
export function pairRound(t) {
  const ranked = standings(t).filter(p => p.active);
  if (ranked.length < 2) return { pairs: [], bye: null, repeated: false };
  const byeCandidates = ranked.length % 2 ? [...ranked].sort((a, b) => a.byes - b.byes || a.points - b.points || b.seed - a.seed) : [null];
  for (const allowRepeats of [false, true]) {
    for (const bye of byeCandidates) {
      let budget = 20000;
      function search(left) {
        if (!left.length) return [];
        if (--budget <= 0) return null;
        const a = left[0];
        const candidates = left.slice(1).filter(b => allowRepeats || !a.opponents.includes(b.id));
        candidates.sort((b, c) => {
          const cost = p => (a.opponents.includes(p.id) ? 10000 : 0) + Math.abs(a.points - p.points) * 100 + Math.min(colorCost(a, 'w') + colorCost(p, 'b'), colorCost(a, 'b') + colorCost(p, 'w'));
          return cost(b) - cost(c) || b.seed - c.seed;
        });
        for (const b of candidates) {
          const rest = search(left.filter(p => p !== a && p !== b));
          if (rest) return [orient(a, b, t.round + 1), ...rest];
        }
        return null;
      }
      const pairs = search(ranked.filter(p => p !== bye));
      if (pairs) return { pairs, bye, repeated: pairs.some(([a, b]) => a.opponents.includes(b.id)) };
    }
  }
  throw new GameError('No se pudieron generar los emparejamientos.');
}

// «account» solo lo pone el servidor tras comprobar la sesión: { id, nick, elo? } de una cuenta confirmada.
// El Elo de la cuenta se guarda en la inscripción y ordena a los jugadores en el suizo.
// Presencial: nombre como en las listas oficiales («Apellidos, Nombre»), Elo y, si viene de una lista, su origen.
export const PRESENCIAL_NAME = 48;
export const MAX_REQUESTS = 64;
function presencialEntry(input) {
  const name = cleanName(input?.name, PRESENCIAL_NAME);
  requireThat(name.length >= 2, 'Escribe un nombre de al menos 2 caracteres.');
  const rating = input?.rating === '' || input?.rating == null ? null : Number(input.rating);
  requireThat(rating === null || (Number.isInteger(rating) && rating >= 0 && rating <= 4000), 'El Elo debe estar entre 0 y 4000.');
  const source = ['FIDE', 'FADA'].includes(input?.source) ? input.source : null;
  const fideId = /^\d{1,12}$/.test(String(input?.fideId ?? '')) ? String(input.fideId) : null;
  const fed = /^[A-Z]{3}$/.test(String(input?.fed ?? '')) ? input.fed : null; // federación FIDE, para la bandera
  const title = /^[A-Z]{1,4}$/.test(String(input?.title ?? '')) ? input.title : null; // título FIDE (GM, IM, WFM…)
  // Año de nacimiento (de las listas FIDE/FADA o escrito a mano): para los premios Sub y Supra.
  const year = Number(input?.birth), birth = Number.isInteger(year) && year >= 1900 && year <= new Date().getFullYear() ? year : null;
  const sex = input?.sex === 'M' || input?.sex === 'F' ? input.sex : null; // de las listas: M masculino, F femenino
  const club = cleanName(input?.club, 80) || null;
  const extraRatings = {};
  for (const k of ['fide', 'fada']) { const v = Number(input?.[k]); if (Number.isInteger(v) && v >= 0 && v <= 4000) extraRatings[k] = v; }
  const fadaId = /^\d{1,11}$/.test(String(input?.fadaId ?? '')) ? String(input.fadaId) : null;
  return { name, rating: rating || null, source: rating ? source : null, fideId, fed, title, birth, sex, club, ...extraRatings, ...(fadaId ? { fadaId } : {}) };
}
function addPresencial(t, entry, now, extra = {}) {
  requireThat(!t.players.some(p => sameKey(p.name, entry.name)), `Ya hay un jugador con ese nombre («${entry.name}»). Añade un apellido.`);
  requireThat(t.players.length < t.capacity, 'El torneo está completo.');
  const p = { id: crypto.randomUUID(), hash: extra.hash || crypto.randomUUID(), name: entry.name, active: true, seed: t.players.length + 1, joinedAt: now,
    rating: entry.rating, ...(entry.source ? { source: entry.source } : {}), ...(entry.fideId ? { fideId: entry.fideId } : {}), ...(entry.fed ? { fed: entry.fed } : {}), ...(entry.title ? { title: entry.title } : {}), ...(entry.birth ? { birth: entry.birth } : {}), ...(entry.sex ? { sex: entry.sex } : {}), ...(entry.club ? { club: entry.club } : {}), ...(extra.accountId ? { accountId: extra.accountId } : {}) };
  for (const k of ['fide', 'fada', 'fadaId']) if (Object.hasOwn(entry, k)) p[k] = entry[k];
  t.players.push(p);
  return p;
}
// Un jugador pide plaza desde su móvil (QR de la sala); la organización la aprueba o la rechaza.
export function requestPresencial(t, input, playerHash, now = Date.now(), account = null) {
  requireThat(isPresencial(t), 'Este torneo no admite solicitudes.');
  requireThat(t.status === 'waiting', 'Las inscripciones están cerradas.');
  const mine = t.players.find(p => p.hash === playerHash || (account && p.accountId === account.id));
  if (mine) { mine.hash = playerHash; return { player: mine }; }
  const entry = presencialEntry(input);
  requireThat(!t.players.some(p => sameKey(p.name, entry.name)), 'Ya hay un jugador inscrito con ese nombre. Habla con la organización.');
  t.requests = (t.requests || []).filter(r => r.hash !== playerHash);
  requireThat(t.requests.length < MAX_REQUESTS, 'Hay demasiadas solicitudes pendientes. Habla con la organización.', 429);
  const r = { id: crypto.randomUUID(), hash: playerHash, ...entry, at: now, ...(account ? { accountId: account.id } : {}) };
  t.requests.push(r);
  return { request: r };
}

export function joinTournament(t, name, playerHash, now = Date.now(), key = '', account = null, organizer = false) {
  requireThat(!t.launchAt, 'Las inscripciones están cerradas: el torneo empieza en unos segundos.');
  requireThat(!isPresencial(t) || organizer, 'En un torneo presencial, el organizador inscribe a los jugadores.', 403);
  const existing = t.players.find(p => p.hash === playerHash);
  if (existing) return existing;
  // Con cuenta, el jugador recupera su plaza desde cualquier dispositivo: pasa a este navegador.
  const mine = account && t.players.find(p => p.accountId === account.id);
  if (mine) { mine.hash = playerHash; return mine; }
  if (t.joinKey) {
    requireThat(cleanName(key, 40), 'Este torneo tiene clave. Escríbela para inscribirte.', 403);
    requireThat(sameKey(cleanName(key, 40), t.joinKey), 'La clave del torneo no es correcta.', 403);
  }
  // Como en Lichess, en el arena se puede entrar con el torneo ya empezado mientras quede tiempo.
  requireThat(t.status === 'waiting' || (isArena(t) && t.status === 'playing' && now < t.endsAt), 'Las inscripciones están cerradas.');
  name = account ? account.nick : cleanName(name, isPresencial(t) ? PRESENCIAL_NAME : 28);
  requireThat(name.length >= 2, 'Escribe un nombre de al menos 2 caracteres.');
  requireThat(!t.players.some(p => p.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es')), 'Ya hay un jugador con ese nombre. Añade un apellido.');
  requireThat(t.players.length < t.capacity, 'El torneo está completo.');
  const rating = Number.isInteger(account?.elo) && account.elo > 0 ? account.elo : null;
  const p = { id: crypto.randomUUID(), hash: playerHash, name, active: true, seed: t.players.length + 1, joinedAt: now, rating, ...(account ? { accountId: account.id } : {}) };
  t.players.push(p);
  return p;
}

function newGame(t, a, b, now) {
  if (isPresencial(t)) return { id: crypto.randomUUID(), round: t.round, white: a.id, black: b?.id || null,
    moves: [], result: null, reason: '', bye: !b, startedAt: now, finishedAt: null,
    ...(t.format === 'swiss' && t.pairing === 'fide' ? { pairingCode: 'FIDE_DUTCH_2025' } : {}) };
  return { id: crypto.randomUUID(), round: t.round, white: a.id, black: b?.id || null,
    fen: INITIAL_FEN, moves: [], turn: 'w', whiteMs: t.minutes * 60000, blackMs: t.minutes * 60000,
    lastAt: now, result: null, reason: '', offer: null, bye: !b, finishedAt: null,
    ...(t.segments ? { segment: t.segment, minutes: t.minutes, increment: t.increment } : {}) };
}
// Suizo: sistema holandés de la FIDE con bbpPairings. Si el motor no está o no encuentra emparejamiento
// (por ejemplo, más rondas de las posibles sin repetir rival), se usa el emparejamiento de club.
function swissPairs(t) {
  if (swissEngine && t.players.filter(p => p.active).length >= 2) {
    try { return { ...parsePairs(t, swissEngine(toTrf(t))), repeated: false, fide: true }; }
    catch (error) { console.warn('Emparejamiento FIDE no disponible:', error.message); }
  }
  return { ...pairRound(t), fide: false };
}
// Reto entre dos cuentas: el color de la primera partida lo decide quien reta (o el azar), no el emparejador;
// en un match a varias partidas los colores se alternan en cada una.
function beginChallengeRound(t, now) {
  const [a, b] = t.players, first = t.players.find(p => p.id === t.challenge.white) || a, second = first === a ? b : a;
  t.round++;
  if (t.segments) {
    // El reloj del tramo arranca con su primera partida; las pausas entre partidas también gastan tiempo del tramo.
    const s = t.segments[t.segment];
    t.minutes = s.minutes; t.increment = s.increment;
    t.segmentEndsAt ??= now + s.duration * 60000;
  }
  t.nextRoundAt = null; t.status = 'playing'; t.notice = ''; t.pairing = null;
  t.games.push(t.round % 2 ? newGame(t, first, second, now) : newGame(t, second, first, now));
}
export function beginRound(t, now) {
  if (t.challenge) return beginChallengeRound(t, now);
  if (isClosed(t)) return beginClosedRound(t, now);
  const { pairs, bye, repeated, fide } = swissPairs(t);
  if (!pairs.length) { finishTournament(t, now); return; }
  t.round++;
  t.nextRoundAt = null;
  t.status = 'playing';
  t.pairing = fide ? 'fide' : 'club';
  t.notice = repeated ? 'Con los participantes disponibles ha sido necesario repetir algún enfrentamiento.' : '';
  for (const [a, b] of pairs) t.games.push(newGame(t, a, b, now));
  if (bye) {
    const g = newGame(t, bye, null, now);
    g.result = '1-0'; g.reason = 'Descanso: un punto'; g.finishedAt = now;
    t.games.push(g);
  }
}
export function prepareTournamentStart(t, now = Date.now(), minimum = 2) {
  requireThat(t.status === 'waiting' && !t.launchAt, 'El torneo ya ha comenzado o está a punto de empezar.');
  requireThat(t.players.filter(p => p.active && !p.paused).length >= minimum, `Se necesitan al menos ${minimum} jugadores.`);
  t.launchAt = now + WELCOME_MS; t.launchMinimum = minimum; t.notice = '';
}
export function startTournament(t, now = Date.now()) {
  requireThat(t.status === 'waiting', 'El torneo ya ha comenzado.');
  requireThat(t.players.length >= 2, 'Se necesitan al menos dos jugadores.');
  delete t.launchAt; delete t.launchMinimum;
  delete t.requests; // las solicitudes sin aprobar se quedan fuera al empezar
  const n = t.players.length;
  // Se conserva la configuración del suizo por si se borran las rondas y se reabre la inscripción.
  if (isPresencial(t) && t.format === 'swiss') t.plannedRounds = t.rounds;
  // Doble vuelta: las dos partidas de cada emparejamiento se juegan en la misma ronda, seguidas.
  if (isClosed(t)) t.rounds = n % 2 ? n : n - 1;
  // Un reto (también a varias partidas) enfrenta siempre a los mismos dos: no se limitan las rondas.
  else if (!isArena(t) && !t.challenge) t.rounds = Math.min(t.rounds, n % 2 ? n : n - 1);
  if (isArena(t) || isClosed(t)) {
    // Sorteo de los números iniciales, independiente del orden de inscripción.
    const random = new Uint32Array(n); crypto.getRandomValues(random);
    t.players.map((p, i) => ({ p, r: random[i] })).sort((a, b) => a.r - b.r).forEach(({ p }, i) => { p.seed = i + 1; });
  } else {
    // Suizo, como en la FIDE: números por Elo de mayor a menor; sin Elo, detrás y por orden alfabético.
    orderByRating(t.players).forEach((p, i) => { p.seed = i + 1; });
  }
  if (isArena(t)) {
    // Los emparejamientos los hace pairArena con los jugadores conectados en ese momento.
    t.status = 'playing'; t.notice = ''; t.endsAt = now + t.duration * 60000;
    return;
  }
  beginRound(t, now);
}
function finishTournament(t, now) {
  t.status = 'finished'; t.finishedAt = now; t.nextRoundAt = null;
  t.expiresAt = now + RETENTION_MS;
}
// Doble vuelta online: en cuanto una pareja acaba la primera partida de la ronda empieza la revancha, con los
// colores cambiados y sin esperar a las demás mesas. Si el rival ya se ha retirado, el punto es para quien sigue.
function startRematches(t, now) {
  if (isPresencial(t) || t.format !== 'double-closed' || t.status !== 'playing') return;
  const active = new Set(t.players.filter(p => p.active).map(p => p.id)), byId = new Map(t.players.map(p => [p.id, p]));
  // También la partida que ya se dio por ganada al empezar la ronda (rival retirado): son dos puntos. El descanso no.
  for (const g of t.games.filter(g => g.round === t.round && g.result && !g.rest && !g.rematch)) {
    if (t.games.some(x => x.round === t.round && x.rematch === g.id)) continue;
    const a = byId.get(g.black), b = byId.get(g.white);
    const present = [a, b].filter(p => p && active.has(p.id));
    if (!present.length) continue;
    const r = newGame(t, present[0], present.length === 2 ? present[1] : null, now);
    r.rematch = g.id;
    if (present.length < 2) { r.result = '1-0'; r.reason = 'Rival retirado: un punto'; r.finishedAt = now; }
    t.games.push(r);
  }
}
export function afterResults(t, now) {
  startRematches(t, now);
  if (isArena(t)) {
    // Al cumplirse el tiempo se espera a las partidas en juego: todas cuentan para la clasificación final.
    if (t.status === 'playing' && (now >= t.endsAt || t.players.filter(p => p.active).length < 2) && !t.games.some(g => !g.result)) finishTournament(t, now);
    return;
  }
  if (isPresencial(t) && isClosed(t)) {
    // El calendario ya está sorteado: no hay que volver a emparejar entre rondas.
    // Si una ronda solo tiene descansos o rivales retirados, pasa también a la siguiente.
    while (['playing', 'between'].includes(t.status) && !t.games.some(g => g.round === t.round && !g.result)) {
      if (t.round >= t.rounds || t.players.filter(p => p.active).length < 2) { finishTournament(t, now); break; }
      beginRound(t, now);
    }
    return;
  }
  if (t.status !== 'playing' || t.games.some(g => g.round === t.round && !g.result)) return;
  if (t.segments) {
    const last = t.segment >= t.segments.length - 1, over = now + MATCH_BREAK_MS >= t.segmentEndsAt;
    if ((over && last) || t.games.length >= MAX_SEGMENT_GAMES) { t.segmentEndsAt = null; finishTournament(t, now); return; }
    if (over) { t.segment++; t.segmentEndsAt = null; }
    // Pausa más larga al cambiar de tramo, para prepararse para el ritmo nuevo.
    t.status = 'between'; t.nextRoundAt = now + (over ? BREAK_MS : MATCH_BREAK_MS);
    return;
  }
  if (t.round >= t.rounds || t.players.filter(p => p.active).length < 2) finishTournament(t, now);
  else { t.status = 'between'; t.nextRoundAt = isPresencial(t) ? null : now + (t.challenge ? MATCH_BREAK_MS : BREAK_MS); }
}
function chessFor(g) {
  const cached = engines.get(g);
  if (cached && cached.length === g.moves.length) return cached.chess;
  const c = new Chess();
  for (const san of g.moves) c.move(san);
  engines.set(g, { length: g.moves.length, chess: c });
  return c;
}
function endGame(g, result, reason, now) {
  if (g.fen) {
    const key = g.turn === 'w' ? 'whiteMs' : 'blackMs';
    g[key] = Math.max(0, g[key] - Math.max(0, now - g.lastAt));
    g.lastAt = now;
  }
  g.result = result; g.reason = reason; g.offer = null; g.finishedAt = now;
}
export function canPossiblyMate(chess, color) {
  const pieces = chess.board().flat().filter(Boolean), own = pieces.filter(p => p.color === color && p.type !== 'k');
  if (!own.length) return false;
  if (own.some(p => 'pqr'.includes(p.type))) return true;
  if (own.length >= 2 && own.some(p => p.type === 'n')) return true;
  const bishopColors = own.filter(p => p.type === 'b').map(p => (p.square.charCodeAt(0) + Number(p.square[1])) % 2);
  if (new Set(bishopColors).size > 1) return true;
  const opposing = pieces.filter(p => p.color !== color && p.type !== 'k');
  if (!opposing.length) return false;
  if (own.every(p => p.type === 'b') && opposing.every(p => p.type === 'b') && opposing.every(p => (p.square.charCodeAt(0) + Number(p.square[1])) % 2 === bishopColors[0])) return false;
  return true;
}
export function expireGames(t, now = Date.now()) {
  if (isPresencial(t) || t.hold?.since) return false;
  let changed = false;
  for (const g of t.games) {
    if (g.result) continue;
    const key = g.turn === 'w' ? 'whiteMs' : 'blackMs';
    const flagAt = g.lastAt + g[key];
    if (now < flagAt) continue;
    const other = g.turn === 'w' ? 'b' : 'w';
    g[key] = 0;
    const possible = canPossiblyMate(chessFor(g), other);
    endGame(g, possible ? (g.turn === 'w' ? '0-1' : '1-0') : '1/2-1/2', possible ? 'Tiempo agotado' : 'Tiempo agotado; rival sin material para dar mate', now);
    g.finishedAt = Math.min(now, flagAt); // la bandera cae cuando se agota el reloj, aunque se detecte un poco después
    changed = true;
  }
  if (changed) afterResults(t, now);
  return changed;
}
export function advance(t, now = Date.now()) {
  let resumed = false;
  if (t.hold?.since) {
    if (now < holdEnd(t)) return false;
    releaseHold(t, holdEnd(t)); resumed = true;
  } else if (t.hold && now >= t.hold.until) { delete t.hold; resumed = true; }
  let changed = expireGames(t, now) || resumed;
  if (t.status === 'waiting' && t.launchAt) {
    if (now < t.launchAt) return changed;
    const minimum = t.launchMinimum || 2;
    delete t.launchAt; delete t.launchMinimum;
    if (t.players.filter(p => p.active && !p.paused).length >= minimum) startTournament(t, now);
    else t.notice = `Inicio aplazado: hacen falta al menos ${minimum} jugadores. La inscripción vuelve a estar abierta.`;
    return true;
  }
  // Recupera también los Round-Robin que quedaron entre rondas antes de este cambio.
  if (isPresencial(t) && isClosed(t) && ['playing', 'between'].includes(t.status)) {
    const round = t.round, status = t.status;
    afterResults(t, now);
    changed ||= round !== t.round || status !== t.status;
  }
  // Online con hora de inicio: se empareja con al menos 4 inscritos. Si a la hora no los hay, se esperan
  // hasta 10 minutos (empieza en cuanto llega el cuarto); pasado ese margen, se cancela.
  if (t.challenge && t.status === 'waiting' && t.startsAt && now >= t.startsAt) { // reto: empieza a la hora con los dos
    if (t.players.length >= 2) startTournament(t, now);
    else { t.status = 'cancelled'; t.notice = 'Cancelado: no se alcanzaron dos inscritos.'; t.finishedAt = now; t.autoCancelled = true; t.expiresAt = now; }
    changed = true;
  } else if (!isPresencial(t) && t.status === 'waiting' && t.startsAt && now >= t.startsAt - WELCOME_MS) {
    if (t.players.filter(p => !p.paused).length >= MIN_SCHEDULED_PLAYERS) {
      // Una fecha compartida para todos: a la hora prevista si ya hay inscritos,
      // o cinco segundos después de que llegue el cuarto si se ha retrasado.
      prepareTournamentStart(t, now, MIN_SCHEDULED_PLAYERS);
      t.launchAt = Math.max(t.startsAt, t.launchAt);
      changed = true;
    }
    else if (now >= t.startsAt + START_GRACE_MS) {
      t.status = 'cancelled'; t.finishedAt = now; changed = true;
      t.notice = `Cancelado: a los 10 minutos de la hora de inicio no había al menos ${MIN_SCHEDULED_PLAYERS} inscritos.`;
      // Sin jugadores suficientes el torneo no se guarda: la sala se borra en la alarma siguiente (ver index.js).
      t.autoCancelled = true; t.expiresAt = now;
    }
  }
  if (t.status === 'between' && t.nextRoundAt && now >= t.nextRoundAt) { beginRound(t, now); changed = true; }
  if (isArena(t) && t.status === 'playing' && now >= t.endsAt) { afterResults(t, now); changed ||= t.status !== 'playing'; }
  return changed;
}
// Inicio programado (online): mínimo de inscritos para emparejar y margen de espera antes de cancelar.
export const MIN_SCHEDULED_PLAYERS = 4, START_GRACE_MS = 10 * 60000;
export function nextAlarm(t, now = Date.now()) {
  const times = [t.expiresAt];
  if (t.hold?.since) return Math.min(t.expiresAt, holdEnd(t));
  if (t.hold) times.push(t.hold.until);
  if (t.status === 'waiting' && t.launchAt) times.push(t.launchAt);
  else if (!isPresencial(t) && t.status === 'waiting' && t.startsAt) {
    times.push(t.challenge ? t.startsAt : now < t.startsAt - WELCOME_MS ? t.startsAt - WELCOME_MS : now < t.startsAt ? t.startsAt : t.startsAt + START_GRACE_MS);
  }
  if (t.status === 'between' && t.nextRoundAt) times.push(t.nextRoundAt);
  if (isArena(t) && t.status === 'playing') {
    if (t.endsAt > now) times.push(t.endsAt);
    // Despertar cuando termine la pausa de quien acaba de jugar. Solo instantes futuros: si no, la alarma se repetiría sin parar.
    for (const p of t.players) { const ready = arenaReadyAt(t, p.id); if (p.active && ready > now && ready < arenaPairingsCloseAt(t)) times.push(ready); }
  }
  if (!isPresencial(t)) for (const g of t.games) if (!g.result) times.push(g.lastAt + (g.turn === 'w' ? g.whiteMs : g.blackMs));
  return Math.min(...times);
}

const canChangeInitialRoster = t => isPresencial(t) && ['playing', 'between'].includes(t.status) && !t.games.some(g => !g.bye && g.result);
function resetPresencialPairings(t, now) {
  t.rounds = isClosed(t) ? 0 : (t.plannedRounds || t.rounds);
  t.games = []; t.round = 0; t.status = 'waiting';
  t.nextRoundAt = null; t.endsAt = null; t.finishedAt = null; t.pairing = null; t.notice = '';
  t.expiresAt = now + RETENTION_MS;
  t.players.forEach((p, i) => { p.active = true; p.seed = i + 1; });
}
function regenerateInitialPairings(t, now) {
  resetPresencialPairings(t, now);
  if (t.players.length >= 2) startTournament(t, now);
}
export function act(t, playerId, host, action, now = Date.now()) {
  const p = t.players.find(p => p.id === playerId);
  if (['presencial-player', 'presencial-players', 'presencial-edit', 'presencial-active', 'presencial-approve', 'presencial-reject', 'presencial-result', 'presencial-next', 'presencial-reset', 'presencial-drop-round', 'presencial-births'].includes(action.type)) {
    requireThat(host && isPresencial(t), 'Solo el organizador del torneo presencial puede realizar esta acción.', 403);
    // Suizo ya empezado: quien llega tarde entra en la ronda siguiente (las rondas que no jugó, sin puntos).
    const lateEntry = t.format === 'swiss' && ['playing', 'between'].includes(t.status);
    const initialRoster = canChangeInitialRoster(t);
    if (action.type === 'presencial-births') {
      // Completa el año de nacimiento y el sexo de quien no los tiene (inscritos antes de que las listas los trajeran).
      const thisYear = new Date().getFullYear();
      for (const [id, value] of Object.entries(action.years || {})) {
        const p = t.players.find(p => p.id === id), year = Number(value);
        if (p && !p.birth && Number.isInteger(year) && year >= 1900 && year <= thisYear) p.birth = year;
      }
      for (const [id, sex] of Object.entries(action.sexes || {})) {
        const p = t.players.find(p => p.id === id);
        if (p && !p.sex && (sex === 'M' || sex === 'F')) p.sex = sex;
      }
    } else if (action.type === 'presencial-reset') {
      requireThat(['playing', 'between', 'finished'].includes(t.status) && t.round > 0 && t.games.length > 0, 'No hay rondas que borrar.', 409);
      resetPresencialPairings(t, now);
    } else if (action.type === 'presencial-drop-round') {
      // Suizo: se borra la última ronda emparejada para poder corregir la anterior y volver a emparejar.
      requireThat(t.format === 'swiss', 'En Round-Robin los resultados de cualquier ronda se corrigen directamente.');
      requireThat(['playing', 'between', 'finished'].includes(t.status) && t.round > 0 && t.games.length > 0, 'No hay rondas que borrar.', 409);
      requireThat(Number(action.round) === t.round, 'Solo se puede borrar la última ronda.', 409);
      if (t.round === 1) resetPresencialPairings(t, now);
      else {
        t.games = t.games.filter(g => g.round !== t.round);
        t.round--; t.status = 'between'; t.nextRoundAt = null; t.finishedAt = null; t.notice = '';
        t.expiresAt = now + RETENTION_MS;
      }
    } else if (action.type === 'presencial-player') {
      requireThat(t.status === 'waiting' || initialRoster || lateEntry, 'Las inscripciones están cerradas.');
      addPresencial(t, presencialEntry(action), now);
      if (initialRoster) regenerateInitialPairings(t, now);
    } else if (action.type === 'presencial-players') {
      // Lista pegada: se valida entera antes de inscribir a nadie.
      requireThat(t.status === 'waiting' || initialRoster || lateEntry, 'Las inscripciones están cerradas.');
      requireThat(Array.isArray(action.players) && action.players.length > 0 && action.players.length <= MAX_PLAYERS, 'La lista está vacía.');
      const entries = action.players.map(presencialEntry);
      const names = [...t.players.map(p => p.name), ...entries.map(e => e.name)].map(n => n.toLocaleLowerCase('es'));
      const repeated = entries.find((e, i) => names.indexOf(e.name.toLocaleLowerCase('es')) !== t.players.length + i);
      requireThat(!repeated, `«${repeated?.name}» está repetido o ya inscrito.`);
      requireThat(t.players.length + entries.length <= t.capacity, `Solo quedan ${t.capacity - t.players.length} plazas.`);
      for (const e of entries) addPresencial(t, e, now);
      if (initialRoster) regenerateInitialPairings(t, now);
    } else if (action.type === 'presencial-active') {
      // Retirar a un jugador de las próximas rondas (o volver a incluirlo). Su partida en curso se anota aparte.
      requireThat(['playing', 'between'].includes(t.status), 'Solo se puede retirar a un jugador con el torneo en marcha.');
      const p = t.players.find(p => p.id === action.playerId);
      requireThat(p, 'No se encuentra a ese jugador.', 404);
      p.active = action.active === true;
    } else if (action.type === 'presencial-edit') {
      requireThat(!['finished', 'cancelled'].includes(t.status), 'El torneo ya ha terminado.');
      const p = t.players.find(p => p.id === action.playerId);
      requireThat(p, 'No se encuentra a ese jugador.', 404);
      const e = presencialEntry(action);
      requireThat(!t.players.some(x => x !== p && sameKey(x.name, e.name)), `Ya hay un jugador llamado «${e.name}».`);
      p.name = e.name; p.rating = e.rating;
      for (const k of ['fide', 'fada', 'fadaId']) if (Object.hasOwn(e, k)) p[k] = e[k];
      if (e.source) p.source = e.source; else delete p.source;
      if (e.fideId) p.fideId = e.fideId; else delete p.fideId;
      if (e.fed) p.fed = e.fed; else delete p.fed;
      if (e.title) p.title = e.title; else delete p.title;
      if (e.birth) p.birth = e.birth; else delete p.birth;
      if (e.sex) p.sex = e.sex; else delete p.sex;
      if (Object.hasOwn(action, 'club')) { if (e.club) p.club = e.club; else delete p.club; }
    } else if (action.type === 'presencial-approve' || action.type === 'presencial-reject') {
      const r = (t.requests || []).find(r => r.id === action.requestId);
      requireThat(r, 'Esa solicitud ya no está pendiente.', 404);
      if (action.type === 'presencial-approve') {
        requireThat(t.status === 'waiting', 'Las inscripciones están cerradas.');
        addPresencial(t, r, now, { hash: r.hash, accountId: r.accountId });
      }
      t.requests = t.requests.filter(x => x !== r);
    } else if (action.type === 'presencial-next') {
      requireThat(t.status !== 'finished', `El torneo ya ha terminado: se han jugado sus ${t.rounds} rondas.`);
      requireThat(t.format === 'swiss', 'En Round-Robin las rondas avanzan automáticamente.');
      requireThat(t.status === 'between', 'Completa todos los resultados antes de la siguiente ronda.');
      beginRound(t, now);
    } else {
      const g = t.games.find(g => g.id === action.game);
      // Round-Robin: el calendario no depende de los resultados, así que se corrige cualquier ronda jugada.
      // Suizo: solo la ronda en curso (los resultados anteriores ya decidieron los emparejamientos).
      const earlier = isClosed(t) && g && g.round < t.round;
      requireThat(g && !g.bye && (g.round === t.round || earlier), 'Solo se puede corregir un resultado de la ronda actual.', 409);
      requireThat(['playing', 'between', 'finished'].includes(t.status), 'No puedes anotar resultados ahora.');
      requireThat(action.result === null || validResults(t).includes(action.result), 'Elige un resultado válido.');
      requireThat(!earlier || action.result !== null, 'En una ronda anterior, cambia el resultado por otro: no se puede dejar sin resultado.');
      const wasComplete = !t.games.some(x => x.round === t.round && !x.result);
      g.result = action.result; g.reason = action.result ? 'Resultado anotado por la organización' : ''; g.finishedAt = action.result ? now : null;
      if (earlier) return; // la ronda en curso y el estado del torneo no cambian; la clasificación se recalcula sola
      t.status = 'playing'; t.finishedAt = null; t.nextRoundAt = null;
      afterResults(t, now);
      // Suizo: al anotar el último resultado que faltaba se empareja sola la ronda siguiente.
      // Corregir una ronda ya completa (p. ej. tras borrar la última) no empareja: para eso está el botón.
      if (t.format === 'swiss' && t.status === 'between' && !wasComplete) beginRound(t, now);
    }
    return;
  }
  if (action.type === 'start') {
    requireThat(host, 'Solo el organizador puede iniciar el torneo.', 403);
    if (isPresencial(t) || t.challenge) startTournament(t, now);
    else prepareTournamentStart(t, now);
    return;
  }
  if (action.type === 'cancel') {
    requireThat(host, 'Solo el organizador puede cancelar el torneo.', 403);
    requireThat(!['finished', 'cancelled'].includes(t.status), 'El torneo ya ha terminado.');
    for (const g of t.games) if (!g.result) endGame(g, '1/2-1/2', 'Torneo cancelado', now);
    t.status = 'cancelled'; t.finishedAt = now; t.nextRoundAt = null; delete t.launchAt; delete t.launchMinimum; t.notice = 'El organizador ha cancelado el torneo.'; return;
  }
  if (action.type === 'join-key') {
    requireThat(host, 'Solo el organizador puede cambiar la clave.', 403);
    requireThat(!['finished', 'cancelled'].includes(t.status), 'El torneo ya ha terminado.');
    t.joinKey = cleanJoinKey(action.key); return;
  }
  if (action.type === 'remove') {
    requireThat(!t.launchAt, 'El torneo está a punto de empezar.');
    const initialRoster = canChangeInitialRoster(t);
    requireThat(host && (t.status === 'waiting' || initialRoster), 'Solo se pueden quitar inscritos antes de anotar resultados.', 403);
    requireThat(t.players.some(p => p.id === action.playerId), 'No se encuentra a ese jugador.', 404);
    t.players = t.players.filter(p => p.id !== action.playerId);
    if (initialRoster) regenerateInitialPairings(t, now);
    return;
  }
  requireThat(!isPresencial(t), 'Los resultados presenciales los anota el organizador.', 403);
  requireThat(p, 'Primero debes inscribirte en el torneo.', 403);
  if (action.type === 'pause' || action.type === 'resume') {
    requireThat(isArena(t) && ['waiting', 'playing'].includes(t.status) && p.active, 'Ahora no se puede pausar.');
    p.paused = action.type === 'pause'; return;
  }
  if (action.type.startsWith('hold-')) {
    requireThat(t.segments && p.active && ['playing', 'between'].includes(t.status), 'Ahora no se puede pausar.');
    const asked = t.hold && !t.hold.since;
    if (action.type === 'hold-ask') {
      requireThat(!t.hold, 'La pausa ya está pedida.', 409);
      requireThat(now >= (t.holdWait?.[p.id] || 0), 'Espera un momento antes de volver a pedir la pausa.', 429);
      t.hold = { by: p.id, until: now + HOLD_ASK_MS };
    } else if (action.type === 'hold-accept') {
      requireThat(asked && t.hold.by !== p.id, 'Tu rival ya no pide la pausa.', 409);
      t.hold = { by: t.hold.by, since: now };
    } else if (action.type === 'hold-decline') {
      requireThat(asked, 'La pausa ya no está pedida.', 409);
      t.holdWait = { ...t.holdWait, [t.hold.by]: now + (t.hold.by === p.id ? 10000 : HOLD_ASK_MS) };
      delete t.hold;
    } else if (action.type === 'hold-resume') {
      requireThat(t.hold?.since, 'El match no está en pausa.', 409);
      t.hold.resumeAt ??= now + HOLD_RESUME_MS;
    } else throw new GameError('Acción no válida.');
    return;
  }
  // En pausa solo se puede abandonar o retirarse: entonces los relojes se ajustan y la pausa termina.
  if (t.hold?.since) {
    requireThat(['resign', 'withdraw'].includes(action.type), 'El match está en pausa.', 409);
    releaseHold(t, now);
  }
  if (action.type === 'withdraw') {
    if (t.status === 'waiting') { t.players = t.players.filter(x => x !== p); return; }
    requireThat(['playing', 'between'].includes(t.status) && p.active, 'No puedes retirarte ahora.');
    p.active = false;
    for (const g of t.games) if (!g.result && (g.white === p.id || g.black === p.id)) endGame(g, g.white === p.id ? '0-1' : '1-0', 'Retirada del torneo', now);
    afterResults(t, now); return;
  }
  const g = t.games.find(g => g.id === action.game);
  requireThat(g && !g.bye, 'No se encuentra esa partida.', 404);
  requireThat(!g.result, 'La partida ya ha terminado.');
  requireThat(g.white === p.id || g.black === p.id, 'Solo pueden jugar los participantes de esta partida.', 403);
  const color = g.white === p.id ? 'w' : 'b';
  if (action.type === 'berserk') {
    // Como en Lichess: antes de tu primera jugada, juegas con la mitad del tiempo y sin incremento.
    const flag = color === 'w' ? 'berserkW' : 'berserkB', key = color === 'w' ? 'whiteMs' : 'blackMs';
    requireThat(isArena(t), 'Berserk solo existe en el modo arena.');
    requireThat(!g[flag], 'Ya has activado Berserk.');
    requireThat(g.moves.length < (color === 'w' ? 1 : 2), 'Berserk solo se puede activar antes de tu primera jugada.');
    g[flag] = true;
    // Excepción de Lichess: 1+2 se convierte en 1+0, sin reducir el minuto inicial.
    if (!(t.minutes === 1 && t.increment === 2)) g[key] = Math.max(1000, g[key] - t.minutes * 30000);
  } else if (action.type === 'resign') endGame(g, color === 'w' ? '0-1' : '1-0', 'Abandono', now);
  else if (action.type === 'offer-draw') { requireThat(g.offer !== p.id, 'Ya has ofrecido tablas.'); g.offer = p.id; }
  else if (action.type === 'decline-draw') { requireThat(g.offer && g.offer !== p.id, 'No hay una oferta de tablas del rival.'); g.offer = null; }
  else if (action.type === 'accept-draw') {
    requireThat(g.offer && g.offer !== p.id, 'No hay una oferta de tablas del rival.');
    endGame(g, '1/2-1/2', 'Tablas acordadas', now);
  } else if (action.type === 'move') {
    requireThat(color === g.turn, 'Es el turno de tu rival.');
    requireThat(Number.isInteger(action.ply) && action.ply === g.moves.length, 'La posición ha cambiado. Espera a que se actualice el tablero.', 409);
    requireThat(/^[a-h][1-8]$/.test(action.from) && /^[a-h][1-8]$/.test(action.to), 'Casilla no válida.');
    requireThat(!action.promotion || /^[qrbn]$/.test(action.promotion), 'Promoción no válida.');
    const key = color === 'w' ? 'whiteMs' : 'blackMs';
    const remaining = g[key] - Math.max(0, now - g.lastAt);
    requireThat(remaining > 0, 'Se ha agotado tu tiempo.');
    const chess = chessFor(g);
    let move; try { move = chess.move({ from: action.from, to: action.to, promotion: action.promotion || 'q' }); } catch { throw new GameError('Esa jugada no es legal.'); }
    g[key] = remaining + ((color === 'w' ? g.berserkW : g.berserkB) ? 0 : t.increment * 1000);
    g.lastAt = now; g.moves.push(move.san); g.turn = chess.turn(); g.fen = chess.fen();
    g.lastMove = { from: move.from, to: move.to };
    engines.set(g, { length: g.moves.length, chess });
    if (g.offer && g.offer !== p.id) g.offer = null;
    if (chess.isCheckmate()) endGame(g, color === 'w' ? '1-0' : '0-1', 'Jaque mate', now);
    else if (chess.isStalemate()) endGame(g, '1/2-1/2', 'Ahogado', now);
    else if (chess.isInsufficientMaterial()) endGame(g, '1/2-1/2', 'Material insuficiente', now);
    else if (chess.isThreefoldRepetition()) endGame(g, '1/2-1/2', 'Triple repetición automática', now);
    else if (chess.isDrawByFiftyMoves()) endGame(g, '1/2-1/2', 'Regla automática de los 50 movimientos', now);
  } else throw new GameError('Acción no válida.');
  afterResults(t, now);
}

// Marcador del reto con los identificadores de jugador de la sala (la web no conoce los de las cuentas).
function duelScore(t) {
  const s = t.challenge.score || { wins: {}, draws: 0 };
  return { draws: s.draws || 0, wins: Object.fromEntries(t.players.map(p => [p.id, s.wins?.[p.accountId] || 0])) };
}
export function summary(t) {
  return { id: t.id, title: t.title, status: t.status, mode: t.mode || 'online', format: t.format || 'swiss', duration: t.duration || null, endsAt: t.endsAt || null,
    pairingsCloseAt: isArena(t) && t.endsAt ? arenaPairingsCloseAt(t) : null,
    minutes: t.minutes, increment: t.increment,
    ...(t.segments ? { segments: t.segments, segment: t.segment, segmentEndsAt: t.segmentEndsAt || null } : {}),
    rounds: t.rounds, round: t.round, capacity: t.capacity, count: t.players.length,
    // Inscritos que se muestran: sin los que han salido del torneo (al terminar, todos).
    listed: t.status === 'finished' ? t.players.length : t.players.filter(p => !p.paused).length, startsAt: t.startsAt, launchAt: t.launchAt || null, createdAt: t.createdAt, locked: !!t.joinKey,
    pairing: t.pairing || null, challenge: !!t.challenge, tiebreaks: tiebreaksOf(t), scoring: scoringOf(t), duel: t.challenge ? duelScore(t) : null,
    // Presencial emparejado pero sin resultados: aún se puede editar.
    editable: canChangeInitialRoster(t) };
}
// Tarjeta del lobby (solo la lista de torneos, no cada jugada): iniciales de los primeros inscritos (hasta 16; la web pone los que caben) y,
// con partidas ya jugadas, los tres primeros de la clasificación. accountId: la cuenta que mira, para «Estás inscrito».
export function lobbySummary(t, accountId) {
  return { ...summary(t),
    faces: t.players.filter(p => t.status === 'finished' || !p.paused).slice(0, 16).map(p => ({ name: p.name, acc: p.accountId || null, fid: p.fideId || null })),
    top: t.games.some(g => g.result) ? standings(t).slice(0, 3).map(p => ({ name: p.name, points: isArena(t) ? p.points : (p.score ?? p.points) })) : [],
    joined: !!accountId && t.players.some(p => p.accountId === accountId && p.active !== false) };
}
// Jugadas legales de una partida en curso, calculadas una sola vez por posición.
function legalFor(g) {
  if (!g || g.result || g.bye) return [];
  const chess = chessFor(g), cached = engines.get(g);
  if (!cached.legal) cached.legal = chess.moves({ verbose: true }).map(m => ({ from: m.from, to: m.to, promotion: m.promotion || null }));
  return cached.legal;
}
// La partida que ve cada conexión: la elegida, si no la propia y si no la última del torneo.
export function selectedGame(t, playerId, gameId) {
  if (isPresencial(t)) return null;
  const own = playerId ? [...t.games].reverse().find(g => !g.bye && (isArena(t) || g.round === t.round) && (g.white === playerId || g.black === playerId)) : null;
  // Un jugador sin partida (esperando rival o descansando) no recibe la de otros: solo si la pide.
  // Al espectador se le enseña la última partida.
  const player = playerId && t.players.some(p => p.id === playerId);
  return t.games.find(g => g.id === gameId && !g.bye) || own || (player ? null : [...t.games].reverse().find(g => !g.bye)) || null;
}
export function gameDetail(g) { return g ? { ...g, legal: legalFor(g) } : null; }
// Parte común del estado: igual para todos, se calcula una vez por envío (como Lichess, que no
// recalcula la clasificación para cada espectador).
export function sharedSnapshot(t, now = Date.now()) {
  return { type: 'state', ...summary(t), revision: t.revision, serverNow: now, nextRoundAt: t.nextRoundAt,
    finishedAt: t.finishedAt, notice: t.notice, ...(t.segments ? { hold: ['playing', 'between'].includes(t.status) && t.hold || null } : {}),
    standings: standings(t).map(({ opponents, colors, seed, ...p }) => p),
    schedule: closedSchedule(t),
    games: t.games.map(g => ({ id: g.id, round: g.round, white: g.white, black: g.black, result: g.result, reason: g.reason, bye: g.bye, ...(g.rest ? { rest: true } : {}), ...(t.segments ? { segment: g.segment } : {}),
      berserkW: !!g.berserkW, berserkB: !!g.berserkB,
      // Suizo y cerrado: las terminadas de la ronda en curso llevan su posición final, para seguir
      // viéndolas en la página de tableros hasta que empiece la ronda siguiente.
      ...(g.result && !g.bye && !isArena(t) && !isPresencial(t) && g.round === t.round ? { fen: g.fen, lastMove: g.lastMove || null } : {}),
      ...(g.result || g.bye || isPresencial(t) ? {} : { fen: g.fen, lastMove: g.lastMove || null, turn: g.turn, whiteMs: g.whiteMs, blackMs: g.blackMs, lastAt: g.lastAt, ply: g.moves.length }) })) };
}
// Parte de cada conexión: quién es, si organiza y su tablero.
// Presencial: el organizador ve las solicitudes pendientes y quien pidió plaza, la suya.
export function personalPart(t, playerId, host, gameId, playerHash = null) {
  const requests = t.requests || [], pending = !playerId && playerHash ? requests.find(r => r.hash === playerHash) : null;
  return { me: playerId || null, host: !!host, ...(host ? { joinKey: t.joinKey || '' } : {}),
    ...(host && isPresencial(t) ? { requests: requests.map(({ hash, accountId, ...r }) => r) } : {}),
    ...(pending ? { myRequest: { name: pending.name, rating: pending.rating } } : {}),
    game: gameDetail(selectedGame(t, playerId, gameId)) };
}
export function snapshot(t, playerId, host, gameId, now = Date.now(), playerHash = null) {
  return { ...sharedSnapshot(t, now), ...personalPart(t, playerId, host, gameId, playerHash) };
}
// ---- Chat del torneo ----
// Solo escriben los inscritos; el organizador (creador o administrador) puede borrar cualquier mensaje.
// Se guardan los últimos CHAT_KEEP y se borran con el torneo. Viajan aparte del estado, como las jugadas.
export const CHAT_MAX = 140, CHAT_KEEP = 100;
export function chatList(t) { return (t.chat || []).map(m => ({ id: m.id, at: m.at, by: m.by, name: m.name, text: m.text, ...(m.system ? { system: true } : {}) })); }
// Aviso de la sala en el chat (sin autor): «morenoalberti ha salido del torneo», «… ha vuelto al torneo».
export function systemChat(t, text, now = Date.now()) {
  const m = { id: crypto.randomUUID(), at: now, by: null, name: '', text: String(text).slice(0, CHAT_MAX), system: true };
  t.chat = [...(t.chat || []), m].slice(-CHAT_KEEP);
  return m;
}
export function addChat(t, playerId, text, now = Date.now()) {
  requireThat(!isPresencial(t), 'Los torneos presenciales no tienen chat.');
  const p = playerId && t.players.find(x => x.id === playerId);
  requireThat(p, 'Solo los jugadores inscritos pueden escribir en el chat.', 403);
  // Quien ha salido del torneo (pausa) o se ha retirado puede leer el chat, pero no escribir.
  requireThat(p.active && !p.paused, 'Has salido del torneo: vuelve a entrar para escribir en el chat.', 403);
  // Sin saltos de línea ni caracteres de control; espacios repetidos, uno solo.
  const clean = String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  requireThat(clean.length > 0, 'Escribe un mensaje.');
  requireThat(clean.length <= CHAT_MAX, `El mensaje no puede pasar de ${CHAT_MAX} caracteres.`);
  const m = { id: crypto.randomUUID(), at: now, by: p.id, name: p.name, text: clean };
  t.chat = [...(t.chat || []), m].slice(-CHAT_KEEP);
  return m;
}
export function deleteChat(t, host, id) {
  requireThat(host, 'Solo el organizador o el administrador pueden borrar mensajes.', 403);
  const before = (t.chat || []).length;
  t.chat = (t.chat || []).filter(m => m.id !== id);
  requireThat(t.chat.length < before, 'Ese mensaje ya no está.', 404);
}
// Una jugada sin final de partida viaja sola, en unos cientos de bytes, en lugar del torneo entero.
export function moveMessage(t, g, now = Date.now()) {
  return { type: 'move', revision: t.revision, serverNow: now, game: { id: g.id, ply: g.moves.length, san: g.moves[g.moves.length - 1],
    fen: g.fen, lastMove: g.lastMove || null, turn: g.turn, whiteMs: g.whiteMs, blackMs: g.blackMs, lastAt: g.lastAt, offer: g.offer || null, legal: legalFor(g) } };
}
export function exportPgn(t, gameId) {
  requireThat(!isPresencial(t), 'Los torneos presenciales no registran las jugadas.', 404);
  const games = t.games.filter(g => !g.bye && (!gameId || g.id === gameId));
  requireThat(games.length > 0, 'No hay partidas para descargar.', 404);
  requireThat(games.every(g => g.result), 'Las partidas se pueden descargar cuando hayan terminado.', 403);
  const name = id => t.players.find(p => p.id === id)?.name || 'Jugador';
  return games.map(g => {
    const c = chessFor(g), date = new Date(g.lastAt).toISOString().slice(0, 10).replaceAll('-', '.');
    c.header('Event', t.title, 'Site', 'Apejupo', 'Date', date, 'Round', String(g.round), 'White', name(g.white), 'Black', name(g.black), 'Result', g.result, 'TimeControl', `${(g.minutes ?? t.minutes) * 60}+${g.increment ?? t.increment}`, 'Termination', g.reason);
    return c.pgn();
  }).join('\n\n');
}
