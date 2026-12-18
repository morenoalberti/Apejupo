import { DurableObject } from 'cloudflare:workers';
export { AccountStore } from './accounts.js';
export { ChallengeHub } from './retos.js';
import bbpWasm from './bbp/bbp.wasm';
import { loadBbp, runDutch } from './bbp-engine.js';
import { youtubeVideos } from './youtube.js';
import { PRIZE_BODY_LIMIT, prizeResults, prizeYear, savedPrizes, validatePrizes } from './prizes.js';
import { TRF_BODY_LIMIT, trfAvailability, validateTrfReport, trfView } from './trf.js';
import { GameError, requireThat, isArena, setSwissEngine, startTournament, createTournament, editTournament, joinTournament, requestPresencial, isPresencial, act, advance, pairArena, nextAlarm, snapshot, sharedSnapshot, personalPart, moveMessage, summary, lobbySummary, exportPgn, addChat, deleteChat, chatList, systemChat, tournamentTrfDetails, RETENTION_MS } from './core.js';

// El navegador manda "ping" cada 30 s; sin señal en este margen, el jugador no se considera presente.
const PRESENCE_MS = 75000;
// El estado completo se manda como mucho una vez por este intervalo: si hay varios cambios seguidos
// (resultados, inscripciones, emparejamientos) se agrupan en un solo envío, como hace Lichess.
const BROADCAST_MS = 300;
// Jugadores, espectadores y pestañas de tableros conectados a la vez a un mismo torneo.
const MAX_SOCKETS = 400;

const TOKEN = /^[a-f0-9]{64}$/;
const ROOM_ID = /^[a-f0-9]{24}$/;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const failure = error => json({ error: error instanceof GameError ? error.message : 'No se pudo completar la operación. Vuelve a intentarlo.' }, error.status || 500);
export async function hash(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function randomHex(size = 12) { return [...crypto.getRandomValues(new Uint8Array(size))].map(b => b.toString(16).padStart(2, '0')).join(''); }
function bearer(request) { return (request.headers.get('Authorization') || '').replace(/^Bearer /, ''); }
async function body(request, limit = 4096) {
  requireThat(Number(request.headers.get('Content-Length') || 0) <= limit, 'La petición es demasiado grande.', 413);
  const text = await request.text();
  requireThat(new TextEncoder().encode(text).length <= limit, 'La petición es demasiado grande.', 413);
  try { const b = JSON.parse(text); requireThat(b && typeof b === 'object' && !Array.isArray(b), 'Datos no válidos.'); return b; }
  catch { throw new GameError('Datos no válidos.'); }
}

export class TournamentDirectory extends DurableObject {
  async fetch(request) {
    return this.ctx.blockConcurrencyWhile(async () => {
      try {
        const url = new URL(request.url), now = Date.now();
        const storedEvents = await this.ctx.storage.get('events') || [];
        // Un torneo programado puede crearse meses antes o aplazarse: manda la caducidad de la sala.
        const keep = await Promise.all(storedEvents.map(async e => {
          if (now - e.createdAt < RETENTION_MS) return true;
          try {
            const r = await this.env.TOURNAMENTS.getByName(e.id).fetch('https://room/summary');
            return r.status !== 404 && r.status !== 410;
          } catch { return true; }
        }));
        let events = storedEvents.filter((e, i) => keep[i]);
        if (events.length !== storedEvents.length) await this.ctx.storage.put('events', events);
        if (request.method === 'GET') {
          const accountId = request.headers.get('X-Account-Id');
          const results = await Promise.all(events.map(async e => {
            try {
              const r = await this.env.TOURNAMENTS.getByName(e.id).fetch('https://room/summary', { headers: { 'X-Account-Id': accountId || '' } });
              return r.ok ? { ...await r.json(), mine: !!accountId && e.host === accountId } : null;
            } catch { return null; }
          }));
          // Círculos de inscritos: la foto de la cuenta si la tiene (una sola consulta para toda la lista).
          // El identificador interno de la cuenta solo sale como parte de la dirección de su foto, como en el resto de la web.
          const accs = [...new Set(results.flatMap(r => (r?.faces || []).map(f => f.acc).filter(Boolean)))];
          let photos = {};
          if (accs.length) { try { photos = (await (await this.env.ACCOUNTS.getByName('cuentas').fetch('https://cuentas/fotos', { method: 'POST', body: JSON.stringify({ ids: accs }) })).json()).photos || {}; } catch {} }
          for (const r of results) if (r?.faces) r.faces = r.faces.map(f => ({ name: f.name, photo: f.acc && photos[f.acc] ? `${f.acc}?v=${photos[f.acc]}` : null, fid: f.fid || null }));
          // Torneos ya terminados que aún no pasaron por «Partidas jugadas» (de antes de existir): se archivan una vez.
          const pending = events.filter((e, i) => !e.archived && results[i]?.status === 'finished');
          if (pending.length) {
            await Promise.all(pending.map(async e => {
              try { if ((await this.env.TOURNAMENTS.getByName(e.id).fetch('https://room/archivar', { method: 'POST' })).ok) e.archived = true; } catch {}
            }));
            await this.ctx.storage.put('events', events);
          }
          return json({ tournaments: results.filter(Boolean).sort((a, b) => b.createdAt - a.createdAt), keyRequired: false, accountRequired: true });
        }
        // Solo el administrador (el router ya comprobó su clave): borra los torneos terminados o cancelados.
        // La propia sala lo vuelve a comprobar, así que un torneo por jugar o en juego nunca se borra por aquí.
        if (request.method === 'POST' && url.pathname === '/borrar-finalizados') {
          let deleted = 0, kept = 0;
          for (const e of events) {
            try {
              const r = await this.env.TOURNAMENTS.getByName(e.id).fetch('https://room/delete', { method: 'POST', body: JSON.stringify({ admin: true, onlyEnded: true }) });
              if (r.ok) { deleted++; e.deleted = true; } else if (r.status === 409) kept++;
            } catch {}
          }
          events = events.filter(e => !e.deleted);
          await this.ctx.storage.put('events', events);
          return json({ deleted, kept });
        }
        if (request.method === 'POST') {
          const b = await body(request);
          // Como en Lichess, cualquier cuenta confirmada organiza; con un tope por cuenta y otro general.
          const host = b.hostAccount;
          requireThat(host && /^[a-f0-9]{24}$/.test(host.id), 'Entra con tu cuenta para organizar un torneo.', 401);
          requireThat(events.filter(e => e.host === host.id && now - e.createdAt < 86400000).length < 5, 'Has creado 5 torneos en las últimas 24 horas. Espera un poco para crear otro.', 429);
          requireThat(events.length < (Number(this.env.TORNEOS_MAX_MES) || 200), 'Se ha alcanzado el límite de torneos de este mes. Contacta con la organización.', 429);
          requireThat(TOKEN.test(b.hostToken), 'Identificación del organizador no válida.');
          const id = randomHex(), hostHash = await hash(b.hostToken);
          // El match (a varias partidas o por tramos) es solo para los retos personales: aquí nunca se acepta.
          const t = createTournament({ ...b, match: false, segments: null }, id, hostHash, now);
          t.hostAccountId = host.id; t.hostNick = host.nick;
          const res = await this.env.TOURNAMENTS.getByName(id).fetch('https://room/init', { method: 'POST', body: JSON.stringify(t) });
          requireThat(res.ok, 'No se pudo crear el torneo.', 503);
          events.push({ id, createdAt: now, host: host.id });
          await this.ctx.storage.put('events', events);
          return json({ id }, 201);
        }
        throw new GameError('No encontrado.', 404);
      } catch (error) { return failure(error); }
    });
  }
  async alarm() {
    const now = Date.now(), entries = await this.ctx.storage.list({ prefix: 'attempts:' });
    const expired = [...entries].filter(([, r]) => r.until <= now).map(([key]) => key);
    if (expired.length) await this.ctx.storage.delete(expired);
    const next = [...entries.values()].filter(r => r.until > now).map(r => r.until);
    if (next.length) await this.ctx.storage.setAlarm(Math.min(...next));
  }
}

export class TournamentRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.t = null;
    ctx.blockConcurrencyWhile(async () => {
      this.t = await ctx.storage.get('state') || null;
      // Motor FIDE del suizo: se carga una vez por sala; si falla, el suizo usa el emparejamiento de club.
      try { await loadBbp(bbpWasm); setSwissEngine(runDutch); } catch (error) { console.warn('bbpPairings no disponible:', error.message); }
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  // Cada partida terminada de un reto (o de un match) se anota una sola vez en el marcador de las dos cuentas y se trae el total.
  async recordDuel() {
    const c = this.t.challenge;
    if (!c) return;
    const done = new Set(c.recordedRounds || (c.recorded ? [1] : []));
    const account = id => this.t.players.find(p => p.id === id)?.accountId;
    for (const g of this.t.games) {
      if (g.bye || !g.result || done.has(g.round)) continue;
      // La primera partida usa el id de la sala, como los retos de una sola partida; las siguientes, sala-ronda.
      const room = g.round === 1 ? this.t.id : `${this.t.id}-${g.round}`;
      try {
        const res = await this.env.ACCOUNTS.getByName('cuentas').fetch('https://cuentas/duelo-anotar', { method: 'POST', body: JSON.stringify({ room, white: account(g.white), black: account(g.black), result: g.result }) });
        if (res.ok) { c.score = await res.json(); done.add(g.round); }
      } catch (error) { console.warn('No se pudo anotar el reto:', error.message); }
    }
    c.recordedRounds = [...done];
  }
  // ELO del club: cada partida terminada entre dos cuentas (torneos y retos) se anota una sola vez (K = 20) y el ELO
  // nuevo pasa a la clasificación y a los tableros. Con un invitado (sin cuenta) el ELO no cambia; los presenciales no cuentan.
  async recordElo() {
    if (isPresencial(this.t)) return;
    const byId = new Map(this.t.players.map(p => [p.id, p]));
    for (const g of this.t.games) {
      if (g.bye || !g.result || g.eloDone || !['1-0', '0-1', '1/2-1/2'].includes(g.result)) continue;
      const w = byId.get(g.white), b = byId.get(g.black);
      if (!w?.accountId || !b?.accountId) { g.eloDone = true; continue; }
      try {
        const res = await this.env.ACCOUNTS.getByName('cuentas').fetch('https://cuentas/elo-anotar', { method: 'POST', body: JSON.stringify({ game: `${this.t.id}:${g.id}`, white: w.accountId, black: b.accountId, result: g.result }) });
        if (!res.ok) continue; // se vuelve a intentar en el siguiente guardado
        const after = await res.json();
        w.rating = after.white; b.rating = after.black; g.eloDone = true;
      } catch (error) { console.warn('No se pudo anotar el ELO:', error.message); }
    }
  }
  // «Partidas jugadas»: cada partida terminada (con jugadas) de un torneo online o de un reto se guarda para
  // siempre en el archivo del club, con el ELO que tenían los jugadores al empezarla (por eso va antes del ELO).
  async recordArchive() {
    if (isPresencial(this.t)) return;
    const byId = new Map(this.t.players.map(p => [p.id, p]));
    for (const g of this.t.games) {
      if (g.bye || !g.result || g.archived || !['1-0', '0-1', '1/2-1/2'].includes(g.result)) continue;
      if (!g.moves?.length) { g.archived = true; continue; } // sin jugadas no hay partida que ver
      const w = byId.get(g.white), b = byId.get(g.black);
      let pgn = exportPgn(this.t, g.id);
      const elo = [w?.rating ? `[WhiteElo "${w.rating}"]` : '', b?.rating ? `[BlackElo "${b.rating}"]` : ''].filter(Boolean).join('\n');
      if (elo) pgn = pgn.replace(/(\[Black "[^"]*"\])/, `$1\n${elo}`);
      const game = { id: `${this.t.id}_${g.id}`, room: this.t.id, kind: this.t.challenge ? 'reto' : 'torneo', title: this.t.title,
        white: w?.name || 'Jugador', black: b?.name || 'Jugador', whiteElo: w?.rating || null, blackElo: b?.rating || null,
        result: g.result, reason: g.reason || '', plies: g.moves.length, tc: `${g.minutes ?? this.t.minutes}+${g.increment ?? this.t.increment}`, pgn, fen: g.fen, lastMove: g.lastMove ? g.lastMove.from + g.lastMove.to : null, at: g.finishedAt || g.lastAt || Date.now() };
      try {
        const res = await this.env.ACCOUNTS.getByName('cuentas').fetch('https://cuentas/partida-anotar', { method: 'POST', body: JSON.stringify({ game }) });
        if (res.ok) g.archived = true; // si falla, se reintenta en el siguiente guardado
      } catch (error) { console.warn('No se pudo archivar la partida:', error.message); }
    }
  }
  async save() {
    await this.recordDuel();
    await this.recordArchive();
    await this.recordElo();
    this.t.revision++;
    try {
      await this.ctx.storage.transaction(async storage => {
        await storage.put('state', this.t);
        await storage.setAlarm(Math.max(Date.now() + 1, nextAlarm(this.t)));
      });
    } catch (error) {
      // Nunca anunciar ni seguir usando una jugada que no se pudo guardar.
      try { this.t = await this.ctx.storage.get('state') || null; }
      catch { this.t = null; }
      if (!this.t) for (const ws of this.ctx.getWebSockets()) { try { ws.close(1011, 'No se pudo guardar la partida.'); } catch {} }
      throw error;
    }
  }
  // Organizador: el navegador que creó el torneo o, con su cuenta, cualquier otro dispositivo (ver «hello»).
  isHost(h) { return !!h && (h === this.t.hostHash || (this.t.hostHashes || []).includes(h)); }
  prizeAccess(accountId, admin) {
    if (this.t.challenge || this.t.status === 'cancelled') return null;
    if (accountId && accountId === this.t.hostAccountId) return 'creator';
    return admin === true ? 'admin' : null;
  }
  capabilities(playerHash, hostHash, accountId = null, admin = false) {
    const registered = accountId && this.t.players.find(p => p.accountId === accountId);
    const host = this.isHost(hostHash) || !!(accountId && accountId === this.t.hostAccountId) || admin === true;
    return { playerId: registered?.id || this.t.players.find(p => p.hash === playerHash)?.id || null, host };
  }
  send(ws) {
    const a = ws.deserializeAttachment() || {};
    const c = this.capabilities(a.playerHash, a.hostHash, a.accountId, a.admin);
    ws.send(JSON.stringify({ ...snapshot(this.t, c.playerId, c.host, a.game, Date.now(), a.playerHash),
      online: [...this.online()],
      prizeAccess: this.prizeAccess(a.accountId, a.admin),
      ...(c.host && isPresencial(this.t) ? { trf: trfAvailability(this.t) } : {}) }));
  }
  broadcast() {
    if (this.flushTimer) return;
    const wait = (this.lastFlush || 0) + BROADCAST_MS - Date.now();
    if (wait <= 0) { this.flush(); return; }
    this.flushTimer = setTimeout(() => { this.flushTimer = null; this.flush(); }, wait);
  }
  // La parte común se calcula y se convierte a texto una sola vez; a cada conexión solo se le añade lo suyo.
  flush() {
    this.lastFlush = Date.now();
    if (!this.t) return;
    const shared = JSON.stringify({ ...sharedSnapshot(this.t, this.lastFlush), online: [...this.online(this.lastFlush)] }).slice(0, -1), players = new Map(this.t.players.map(p => [p.hash, p.id])), accounts = new Map(this.t.players.filter(p => p.accountId).map(p => [p.accountId, p.id])), details = new Map();
    let trf;
    for (const ws of this.ctx.getWebSockets()) {
      try {
        const a = ws.deserializeAttachment() || {};
        const { host } = this.capabilities(a.playerHash, a.hostHash, a.accountId, a.admin);
        const playerId = accounts.get(a.accountId) || players.get(a.playerHash) || null;
        // Quien espera a que aprueben su solicitud presencial recibe también la suya.
        const pending = !playerId && a.playerHash && this.t.requests?.some(r => r.hash === a.playerHash) ? a.playerHash : null;
        const prizeAccess = this.prizeAccess(a.accountId, a.admin);
        const key = `${playerId}|${host}|${a.game}|${pending}|${prizeAccess}`;
        let personal = details.get(key);
        if (!personal) {
          personal = JSON.stringify({ ...personalPart(this.t, playerId, host, a.game, pending), prizeAccess,
            ...(host && isPresencial(this.t) ? { trf: trf ??= trfAvailability(this.t) } : {}) }).slice(1);
          details.set(key, personal);
        }
        ws.send(shared + ',' + personal);
      } catch { try { ws.close(1011, 'Reconecta para recuperar la partida.'); } catch {} }
    }
  }
  sendMove(g) { this.sendAll(JSON.stringify(moveMessage(this.t, g))); }
  // El chat viaja aparte del estado: un mensaje nuevo o borrado no reenvía el torneo entero.
  // Solo lo ven los inscritos y el organizador (creador o administrador); quien solo mira la partida, no.
  canChat(a) { const c = this.capabilities(a.playerHash, a.hostHash, a.accountId, a.admin); return !isPresencial(this.t) && (!!c.playerId || c.host); }
  sendChat(ws) { if (this.canChat(ws.deserializeAttachment() || {})) ws.send(JSON.stringify({ type: 'chat', list: chatList(this.t) })); }
  sendChatAll(message) {
    for (const ws of this.ctx.getWebSockets()) {
      try { if (this.canChat(ws.deserializeAttachment() || {})) ws.send(message); } catch { try { ws.close(1011, 'Reconecta para recuperar la partida.'); } catch {} }
    }
  }
  sendAll(message) {
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(message); } catch { try { ws.close(1011, 'Reconecta para recuperar la partida.'); } catch {} }
    }
  }
  // Jugadores con la página abierta: en el modo arena solo se empareja a quien está presente.
  online(now = Date.now()) {
    const ids = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      try {
        if (ws.readyState !== WebSocket.OPEN) continue;
        const a = ws.deserializeAttachment() || {};
        if (!a.playerHash && !a.accountId) continue;
        const ping = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() || 0;
        if (now - Math.max(ping, a.seenAt || 0) > PRESENCE_MS) continue;
        const id = this.capabilities(a.playerHash, a.hostHash, a.accountId).playerId;
        if (id) ids.add(id);
      } catch {}
    }
    return ids;
  }
  // Solo el arena empareja sobre la marcha; en el suizo no hace falta repasar quién está conectado.
  pair(now = Date.now()) { return isArena(this.t) && this.t.status === 'playing' && pairArena(this.t, now, this.online(now)); }
  progress(now = Date.now()) {
    const advanced = advance(this.t, now);
    return this.pair(now) || advanced;
  }
  async checkTime() {
    requireThat(this.t, 'No se encuentra el torneo.', 404);
    requireThat(Date.now() < this.t.expiresAt, 'Este torneo ha caducado.', 410);
    if (this.progress()) { await this.save(); this.broadcast(); }
  }
  async fetch(request) {
    return this.ctx.blockConcurrencyWhile(async () => {
      try {
        const url = new URL(request.url);
        if (url.pathname === '/init' && request.method === 'POST') {
          requireThat(!this.t, 'Este torneo ya existe.', 409);
          this.t = await request.json(); await this.save(); return json({ ok: true });
        }
        await this.checkTime();
        if (url.pathname === '/summary') {
          // «Estás inscrito» en la tarjeta del lobby: la cuenta la pone el propio Worker (nunca el navegador).
          return json(lobbySummary(this.t, request.headers.get('X-Account-Id')));
        }
        // Partidas terminadas antes de existir «Partidas jugadas»: se archivan ahora (solo el archivo; el ELO no se toca).
        if (url.pathname === '/archivar') {
          if (this.t.games.some(g => !g.bye && g.result && !g.archived)) { await this.recordArchive(); await this.ctx.storage.put('state', this.t); }
          return json({ ok: true });
        }
        if (url.pathname === '/socket') {
          requireThat(request.headers.get('Upgrade')?.toLowerCase() === 'websocket', 'Se necesita una conexión WebSocket.', 426);
          requireThat(this.ctx.getWebSockets().length < MAX_SOCKETS, 'La sala está llena. Inténtalo más tarde.', 429);
          const pair = new WebSocketPair(), [client, server] = Object.values(pair);
          this.ctx.acceptWebSocket(server);
          server.serializeAttachment({ playerHash: null, accountId: null, hostHash: null, admin: false, ip: request.headers.get('CF-Connecting-IP') || 'local', game: null, window: Date.now(), count: 0, seenAt: Date.now() });
          this.send(server);
          return new Response(null, { status: 101, webSocket: client });
        }
        if (url.pathname === '/pgn') {
          const text = exportPgn(this.t, url.searchParams.get('game'));
          return new Response(text, { headers: { 'Content-Type': 'application/x-chess-pgn; charset=utf-8', 'Content-Disposition': `attachment; filename="apejupo-${this.t.id}.pgn"`, 'Cache-Control': 'no-store' } });
        }
        if (request.method === 'GET') return json(snapshot(this.t, null, false, url.searchParams.get('game')));
        const b = await body(request, url.pathname === '/trf' ? TRF_BODY_LIMIT : url.pathname === '/prizes' ? PRIZE_BODY_LIMIT : undefined);
        if (url.pathname === '/trf') {
          requireThat(b.admin === true || !!(b.actorId && b.actorId === this.t.hostAccountId) || (TOKEN.test(b.hostToken) && this.isHost(await hash(b.hostToken))), 'Solo el organizador o el administrador pueden exportar TRF.', 403);
          requireThat(isPresencial(this.t), 'TRF está disponible para torneos presenciales.');
          requireThat(this.t.format !== 'double-closed', 'La exportación TRF está deshabilitada en doble vuelta.');
          requireThat(['load', 'preview', 'save', 'download'].includes(b.action), 'Acción TRF no válida.');
          if (b.action === 'load') return json(trfView(this.t));
          const report = validateTrfReport(this.t, b.report);
          const view = trfView(this.t, report);
          if (b.action === 'save' || b.action === 'download') {
            requireThat(b.version === (this.t.trfVersion || 0), 'Los datos TRF cambiaron en otra sesión. Cierra y vuelve a abrir TRF.', 409);
            if (b.action === 'download') requireThat(!view.errors.length, view.errors.join('\n'));
            this.t.trfReport = report; this.t.trfVersion = (this.t.trfVersion || 0) + 1;
            await this.save(); this.broadcast();
            return json({ ...view, version: this.t.trfVersion, revision: this.t.revision });
          }
          return json(view);
        }
        if (url.pathname === '/prizes') {
          requireThat(this.prizeAccess(b.actorId, b.admin), 'Solo el creador o el administrador pueden configurar los premios.', 403);
          const saved = savedPrizes(this.t);
          if (Object.hasOwn(b, 'config')) {
            requireThat(!Object.hasOwn(b, 'preview'), 'Guarda los premios o solicita una vista previa en consultas separadas.');
            requireThat(b.version === saved.version, 'Los premios cambiaron en otra sesión. Cierra y vuelve a abrir la pantalla para cargar la versión actual.', 409);
            this.t.prizes = validatePrizes(b.config, this.t.players);
            this.t.prizeVersion = saved.version + 1;
            await this.save();
          }
          const config = savedPrizes(this.t);
          const preview = Object.hasOwn(b, 'preview') ? validatePrizes(b.preview, this.t.players) : config;
          return json({ config, results: prizeResults(this.t, preview), status: this.t.status, round: this.t.round,
            // Con ELO, año de nacimiento y sexo, la pantalla solo ofrece a quien cumple las condiciones de cada premio.
            year: prizeYear(this.t),
            players: this.t.players.map(({ id, name, club, rating, birth, sex }) => ({ id, name, club: club || '', rating: rating || null, birth: birth || null, sex: sex || null })) });
        }
        if (url.pathname === '/config' || url.pathname === '/edit') {
          // El router verifica la identidad del creador o la clave de administrador.
          requireThat(b.admin === true || !!(b.actorId && b.actorId === this.t.hostAccountId) || (TOKEN.test(b.hostToken) && this.isHost(await hash(b.hostToken))), 'Solo el creador o el administrador pueden editar el torneo.', 403);
          if (url.pathname === '/edit') { editTournament(this.t, { ...b, match: false, segments: null }, Date.now()); await this.save(); this.broadcast(); }
          // Ya emparejado, el formulario muestra las rondas que se pidieron (no las limitadas por los inscritos).
          return json({ ...summary(this.t), ...(this.t.plannedRounds ? { rounds: this.t.plannedRounds } : {}),
            ...(isPresencial(this.t) ? { trfDetails: tournamentTrfDetails(this.t) } : {}), joinKey: this.t.joinKey || '' });
        }
        if (url.pathname === '/delete') {
          // El router comprueba la clave antes de conceder el permiso de administrador.
          requireThat(b.admin === true || !!(b.actorId && b.actorId === this.t.hostAccountId) || (TOKEN.test(b.hostToken) && this.isHost(await hash(b.hostToken))), 'Solo el organizador o el administrador pueden borrar el torneo.', 403);
          // Borrado en bloque del administrador: nunca toca un torneo que no haya terminado.
          if (b.onlyEnded === true) requireThat(['finished', 'cancelled'].includes(this.t.status), 'Este torneo no ha terminado: no se borra.', 409);
          const reason = b.admin === true ? 'El administrador ha borrado el torneo.' : 'El organizador ha borrado el torneo.';
          for (const ws of this.ctx.getWebSockets()) { try { ws.close(1000, reason); } catch {} }
          await this.ctx.storage.deleteAll(); this.t = null;
          return json({ ok: true });
        }
        if (url.pathname === '/join') {
          requireThat(TOKEN.test(b.token), 'Identificación no válida.');
          const playerHash = await hash(b.token), now = Date.now();
          // Freno a quien prueba claves a ciegas: 10 fallos y espera 10 minutos.
          if (!this.keyFails || this.keyFails.until <= now) this.keyFails = { count: 0, until: now + 600000 };
          requireThat(this.keyFails.count < 10, 'Demasiados intentos con la clave. Espera unos minutos.', 429);
          if (isPresencial(this.t)) {
            const r = requestPresencial(this.t, b, playerHash, now, b.account || null);
            await this.save(); this.broadcast();
            return json(r.player ? { playerId: r.player.id } : { requested: true }, r.player ? 200 : 202);
          }
          // Torneos online: solo juegan usuarios registrados (mirar sigue abierto a todos).
          requireThat(b.account, 'Para jugar un torneo online necesitas una cuenta. Entra o créala gratis.', 401);
          let p;
          try { p = joinTournament(this.t, b.name, playerHash, now, b.joinKey, b.account || null); }
          catch (error) { if (/clave/.test(error.message)) this.keyFails.count++; throw error; }
          this.progress(now); // pasada la hora de inicio, el cuarto inscrito pone en marcha el torneo
          await this.save(); this.broadcast();
          return json({ playerId: p.id }, 201);
        }
        throw new GameError('No encontrado.', 404);
      } catch (error) { return failure(error); }
    });
  }
  async webSocketMessage(ws, message) {
    return this.ctx.blockConcurrencyWhile(async () => {
      try {
        requireThat(typeof message === 'string' && message.length <= 24576, 'Mensaje no válido.');
        let b; try { b = JSON.parse(message); } catch { throw new GameError('Mensaje no válido.'); }
        requireThat(b && typeof b === 'object', 'Mensaje no válido.');
        await this.checkTime();
        const a = ws.deserializeAttachment() || {}, now = Date.now();
        a.seenAt = now;
        if (!a.window || now - a.window >= 5000) { a.window = now; a.count = 0; }
        a.count++;
        ws.serializeAttachment(a);
        requireThat(a.count <= 24, 'Estás enviando demasiadas acciones. Espera unos segundos.', 429);
        if (b.type === 'presence') {
          ws.send(JSON.stringify({ type: 'presence', online: [...this.online(now)] }));
          return;
        }
        if (b.type === 'hello') {
          a.playerHash = TOKEN.test(b.token) ? await hash(b.token) : null;
          a.hostHash = TOKEN.test(b.hostToken) ? await hash(b.hostToken) : null;
          a.accountId = null;
          a.admin = false;
          ws.serializeAttachment(a);
          // Nunca se aceptan roles declarados por el cliente: la clave se comprueba en cuentas.
          // Solo se guarda el permiso verificado en esta conexión, nunca la clave ni un token de organizador.
          if (typeof b.adminKey === 'string' && b.adminKey.length > 0 && b.adminKey.length <= 256) {
            const checked = await this.env.ACCOUNTS.getByName('cuentas').fetch('https://cuentas/admin/comprobar', { method: 'POST', body: JSON.stringify({ key: b.adminKey, ip: a.ip || 'local' }) });
            a.admin = checked.ok && (await checked.json()).ok === true;
          }
          // La sesión identifica al jugador desde cualquier dispositivo, sin volver a inscribirse
          // ni sustituir la credencial del navegador donde se apuntó. Nunca se confía en un id o nick del cliente.
          if (TOKEN.test(String(b.session || ''))) {
            const { user } = await (await this.env.ACCOUNTS.getByName('cuentas').fetch('https://cuentas/sesion', { method: 'POST', body: JSON.stringify({ session: b.session }) })).json();
            a.accountId = user?.id || null;
            // El organizador recupera además sus controles en el nuevo dispositivo.
            if (user && user.id === this.t.hostAccountId && !this.isHost(a.hostHash)) {
              const fresh = randomHex(32);
              this.t.hostHashes = [...(this.t.hostHashes || []).slice(-9), await hash(fresh)];
              a.hostHash = await hash(fresh); await this.save();
              ws.send(JSON.stringify({ type: 'host-token', token: fresh }));
            }
          }
          ws.serializeAttachment(a);
          // Reto: la partida empieza en cuanto los dos jugadores tienen el tablero abierto.
          if (this.t.challenge && this.t.status === 'waiting' && this.online(now).size === 2) { startTournament(this.t, now); await this.save(); this.broadcast(); }
          // Quien entra (o vuelve) puede completar una pareja en el modo arena.
          else if (this.pair(now)) { await this.save(); this.broadcast(); }
          else {
            this.send(ws);
            if (this.capabilities(a.playerHash, a.hostHash, a.accountId).playerId) this.broadcast();
          }
          this.sendChat(ws);
          return;
        }
        if (b.type === 'watch') {
          requireThat(typeof b.game === 'string' && this.t.games.some(g => g.id === b.game && !g.bye), 'Partida no válida.');
          a.game = b.game; ws.serializeAttachment(a); this.send(ws); return;
        }
        const c = this.capabilities(a.playerHash, a.hostHash, a.accountId, a.admin);
        if (b.type === 'chat-sync') { this.sendChat(ws); return; }
        if (b.type === 'chat') {
          // Como mucho un mensaje cada 2 segundos por conexión.
          requireThat(!a.chatAt || now - a.chatAt >= 2000, 'Espera un momento antes de enviar otro mensaje.', 429);
          const m = addChat(this.t, c.playerId, b.text, now);
          a.chatAt = now; ws.serializeAttachment(a);
          await this.save(); this.sendChatAll(JSON.stringify({ type: 'chat', add: m })); return;
        }
        if (b.type === 'chat-delete') {
          deleteChat(this.t, c.host, String(b.id || ''));
          await this.save(); this.sendChatAll(JSON.stringify({ type: 'chat', remove: String(b.id) })); return;
        }
        const moved = b.type === 'move' ? this.t.games.find(g => g.id === b.game) : null;
        const me = c.playerId && this.t.players.find(p => p.id === c.playerId), wasPaused = !!me?.paused;
        act(this.t, c.playerId, c.host, b, now);
        // Salir del torneo (pausa) o volver: aviso en el chat para los demás jugadores.
        const note = me && !isPresencial(this.t) && (b.type === 'pause' || b.type === 'resume') && wasPaused !== !!me.paused
          ? systemChat(this.t, `${me.name} ${me.paused ? 'ha salido del torneo' : 'ha vuelto al torneo'}`, now) : null;
        const paired = this.pair(now);
        await this.save();
        // Una jugada normal solo viaja como jugada; si cierra la partida o empareja a alguien, va el estado completo.
        if (moved && !moved.result && !paired) this.sendMove(moved); else this.broadcast();
        if (note) this.sendChatAll(JSON.stringify({ type: 'chat', add: note }));
      } catch (error) {
        try { ws.send(JSON.stringify({ type: 'error', message: error instanceof GameError ? error.message : 'No se pudo guardar la acción. Reconecta antes de continuar.' })); this.send(ws); } catch {}
      }
    });
  }
  disconnect(ws, code, reason = '') {
    // Puede seguir en getWebSockets durante el cierre. Quitar su identidad evita
    // anunciarlo conectado; otra pestaña del mismo jugador mantiene su presencia.
    try { ws.serializeAttachment({}); ws.close(code, reason); } catch {}
    if (this.t) this.broadcast();
  }
  webSocketClose(ws, code) { this.disconnect(ws, code === 1005 ? 1000 : code); }
  webSocketError(ws) { this.disconnect(ws, 1011, 'Conexión interrumpida.'); }
  async alarm() {
    return this.ctx.blockConcurrencyWhile(async () => {
      if (!this.t) return;
      if (Date.now() >= this.t.expiresAt) {
        const reason = this.t.autoCancelled ? 'Cancelado y borrado: no hubo jugadores suficientes.' : 'El torneo ha caducado.';
        for (const ws of this.ctx.getWebSockets()) ws.close(1000, reason);
        await this.ctx.storage.deleteAll(); this.t = null; return;
      }
      if (this.progress()) { await this.save(); this.broadcast(); }
      else await this.ctx.storage.setAlarm(Math.max(Date.now() + 1, nextAlarm(this.t)));
    });
  }
}

// ---- Página para compartir un torneo (vista previa de WhatsApp y otras apps) ----
const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const hoursLabel = m => m % 60 ? (m > 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`) : `${m / 60} h`;
// Mismos nombres que en la web (js/torneo-online.js: systemLabel)
function shareSystem(t) {
  if (t.challenge) return t.segments ? 'Match por tramos' : t.rounds > 1 ? `Match a ${t.rounds} partidas` : 'Reto';
  if (t.format === 'arena') return `Arena de ${hoursLabel(t.duration || 60)}`;
  if (t.format === 'double-closed') return 'Round-Robin doble vuelta';
  if (t.format === 'closed') return 'Round-Robin' + (t.rounds ? ` · ${t.rounds} rondas` : ' (todos contra todos)');
  return `Sistema suizo · ${t.rounds} ${t.rounds === 1 ? 'ronda' : 'rondas'}`;
}
// «22 nov, 17:00 h.» en hora de España (el Worker funciona en UTC)
const shareDate = ms => new Intl.DateTimeFormat('es', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(ms) + ' h.';
async function sharePage(env, id) {
  const site = (env.SITE_URL || 'https://apejupo.com').replace(/\/+$/, '');
  const room = `${site}/jugar-torneo.html?id=${id}`;
  let t = null;
  try { const r = await env.TOURNAMENTS.getByName(id).fetch('https://room/summary'); if (r.ok) t = await r.json(); } catch (_) {}
  const title = t ? t.title : 'Torneo de ajedrez · Apejupo Chess Club';
  const desc = t ? [t.startsAt ? shareDate(t.startsAt) : 'Inicio a cargo del organizador', shareSystem(t), (t.segments || [t]).map(s => `${s.minutes}+${s.increment}`).join(', '), t.mode === 'presencial' ? 'Presencial' : 'Online'].join(' · ') : 'Torneo de ajedrez del Apejupo Chess Club';
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(title)}</title><meta name="description" content="${escHtml(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Apejupo Chess Club"><meta property="og:locale" content="es_ES">
<meta property="og:title" content="${escHtml(title)}"><meta property="og:description" content="${escHtml(desc)}"><meta property="og:url" content="${escHtml(room)}">
<meta property="og:image" content="${site}/assets/og-apejupo.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0;url=${escHtml(room)}"><link rel="canonical" href="${escHtml(room)}">
</head><body style="font-family:system-ui,sans-serif;background:#0B1422;color:#E8EEF7;padding:24px">
<p><a style="color:#3B82F6" href="${escHtml(room)}">Ir al torneo «${escHtml(title)}»</a></p>
<script>location.replace(${JSON.stringify(room)});</script></body></html>`;
  return new Response(html, { status: t ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url), origin = request.headers.get('Origin');
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim());
    const cors = { 'Access-Control-Allow-Origin': origin && allowed.includes(origin) ? origin : allowed[0] || '', 'Vary': 'Origin',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' };
    const withCors = res => {
      if (res.status === 101) return res;
      const headers = new Headers(res.headers); for (const [k, v] of Object.entries(cors)) headers.set(k, v);
      return new Response(res.body, { status: res.status, headers });
    };
    try {
      requireThat(!origin || allowed.includes(origin), 'Este origen no está autorizado.', 403);
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      requireThat(['GET', 'POST'].includes(request.method), 'Método no permitido.', 405);
      const path = url.pathname.replace(/\/+$/, '') || '/';
      const directory = env.DIRECTORY.getByName('public');
      const accounts = env.ACCOUNTS.getByName('cuentas');
      const askAccounts = async (action, data) => accounts.fetch('https://cuentas/' + action, { method: 'POST', body: JSON.stringify(data) });
      const checkAdmin = () => askAccounts('admin/comprobar', { key: bearer(request), ip: request.headers.get('CF-Connecting-IP') || 'local' });
      // Retos: una conexión en vivo por pestaña; la sesión viaja en el primer mensaje, nunca en la URL.
      if (path === '/api/retos/jugadores' && request.method === 'GET') return withCors(await env.RETOS.getByName('retos').fetch('https://retos/jugadores'));
      if (path === '/api/retos/socket') {
        requireThat(request.method === 'GET' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket', 'Se necesita una conexión WebSocket.', 426);
        requireThat(origin && allowed.includes(origin), 'Conexión no autorizada.', 403);
        return env.RETOS.getByName('retos').fetch(new Request('https://retos/socket', request));
      }
      // Fotos de perfil: se ven sin sesión (GET) y se suben como bytes JPEG con la sesión (POST).
      const photo = /^\/api\/cuentas\/foto\/([a-f0-9]{24})$/.exec(path);
      if (photo && request.method === 'GET') return withCors(await accounts.fetch('https://cuentas/foto/' + photo[1]));
      if (path === '/api/cuentas/foto' && request.method === 'POST') {
        requireThat(Number(request.headers.get('Content-Length') || 0) <= 64 * 1024, 'La foto es demasiado grande.', 413);
        const bytes = await request.arrayBuffer();
        requireThat(bytes.byteLength <= 64 * 1024, 'La foto es demasiado grande.', 413);
        return withCors(await accounts.fetch('https://cuentas/foto-subir', { method: 'POST', headers: { 'X-Sesion': bearer(request) }, body: bytes }));
      }
      // Clasificación del club (página ELO): pública y de solo lectura; solo nick, ELO, partidas y foto.
      if (path === '/api/cuentas/ranking' && request.method === 'GET') return withCors(await askAccounts('ranking', {}));
      if (path === '/api/cuentas/reto-diario-resueltos' && request.method === 'GET') return withCors(await askAccounts('reto-diario-resueltos', { day: url.searchParams.get('dia') || '' }));
      // Administración de cuentas: la clave CUENTAS_ADMIN viaja en Authorization, nunca en la URL.
      const admin = /^\/api\/cuentas\/admin\/(lista|confirmar|reenviar|borrar)$/.exec(path);
      if (admin) {
        requireThat(request.method === 'POST', 'Método no permitido.', 405);
        const b = await body(request);
        return withCors(await askAccounts('admin/' + admin[1], { id: b.id, key: bearer(request), ip: request.headers.get('CF-Connecting-IP') || 'local' }));
      }
      const account = /^\/api\/cuentas\/(registro|entrar|reenviar|confirmar|recuperar|restablecer|yo|salir|borrar|foto-quitar|reto-diario|reto-diario-guardar|reto-diario-publicar)$/.exec(path);
      if (account) {
        requireThat(request.method === 'POST', 'Método no permitido.', 405);
        const b = await body(request);
        // La sesión viaja en la cabecera Authorization; la IP solo sirve para frenar intentos repetidos.
        return withCors(await askAccounts(account[1], { ...b, session: bearer(request), ip: request.headers.get('CF-Connecting-IP') || 'local' }));
      }
      // Enlace para compartir (/t/<id>): WhatsApp no ejecuta JavaScript, así que la vista previa con los datos del
      // torneo (día, hora, sistema y ritmo) tiene que venir ya en la página. Las personas pasan al momento a la sala.
      const share = /^\/t\/([a-f0-9]{24})$/.exec(path);
      if (share && request.method === 'GET') return sharePage(env, share[1]);
      // «Partidas jugadas»: lista pública con buscador por jugador y PGN de cada partida (sin sesión).
      // Canal de YouTube «Cálculo letal»: lista de vídeos para la página del canal (guardada una hora).
      if (path === '/api/tournaments/youtube' && request.method === 'GET') return withCors(await youtubeVideos());
      if (path === '/api/tournaments/partidas' && request.method === 'GET') {
        // La primera vez, se archivan también las partidas de los retos que siguen guardados (de antes de existir el archivo).
        try {
          const { rooms } = await (await accounts.fetch('https://cuentas/retos-sin-archivar', { method: 'POST', body: '{}' })).json();
          await Promise.all((rooms || []).map(id => env.TOURNAMENTS.getByName(id).fetch('https://room/archivar', { method: 'POST' }).catch(() => null)));
        } catch {}
        return withCors(await accounts.fetch('https://cuentas/partidas-lista', { method: 'POST', body: JSON.stringify({ q: url.searchParams.get('q') || '', player: url.searchParams.get('jugador') || '', before: url.searchParams.get('antes') || '' }) }));
      }
      // Borrar una partida del archivo: solo el administrador (clave CUENTAS_ADMIN en Authorization).
      const removeGame = /^\/api\/tournaments\/partidas\/([a-f0-9]{24}_[0-9a-f-]{36})\/borrar$/.exec(path);
      if (removeGame && request.method === 'POST') {
        const verified = await checkAdmin();
        if (!verified.ok) return withCors(verified);
        return withCors(await accounts.fetch('https://cuentas/partida-borrar', { method: 'POST', body: JSON.stringify({ id: removeGame[1] }) }));
      }
      const archived = /^\/api\/tournaments\/partidas\/([a-f0-9]{24}_[0-9a-f-]{36})$/.exec(path);
      if (archived && request.method === 'GET') {
        const res = await accounts.fetch('https://cuentas/partida-pgn', { method: 'POST', body: JSON.stringify({ id: archived[1] }) });
        if (!res.ok) return withCors(res);
        const { pgn } = await res.json();
        return new Response(pgn, { headers: { ...cors, 'Content-Type': 'application/x-chess-pgn; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
      }
      const room = /^\/api\/tournaments\/([a-f0-9]{24})(?:\/(join|socket|pgn|delete|config|edit|prizes|trf))?$/.exec(path);
      if (path === '/api/tournaments/admin/borrar-finalizados') {
        requireThat(request.method === 'POST', 'Método no permitido.', 405);
        const verified = await checkAdmin();
        if (!verified.ok) return withCors(verified);
        return withCors(await directory.fetch('https://directory/borrar-finalizados', { method: 'POST' }));
      }
      if (path === '/api/tournaments/admin/comprobar') {
        requireThat(request.method === 'POST', 'Método no permitido.', 405);
        return withCors(await checkAdmin());
      }
      if (path === '/api/tournaments' && request.method === 'GET') {
        const { user } = bearer(request) ? await (await askAccounts('sesion', { session: bearer(request) })).json() : {};
        return withCors(await directory.fetch('https://directory/', { headers: { 'X-Account-Id': user?.id || '' } }));
      }
      if (path === '/api/tournaments' && request.method === 'POST') {
        // Organizar pide la sesión de una cuenta con el correo confirmado (va en Authorization).
        const { user, unverified } = await (await askAccounts('sesion', { session: bearer(request) })).json();
        requireThat(!unverified, 'Confirma tu correo para organizar torneos: abre el enlace que te enviamos.', 403);
        requireThat(user, 'Entra con tu cuenta para organizar un torneo.', 401);
        const b = await body(request);
        return withCors(await directory.fetch('https://directory/', { method: 'POST', body: JSON.stringify({ ...b, hostAccount: { id: user.id, nick: user.nick } }) }));
      }
      requireThat(room && ROOM_ID.test(room[1]), 'No encontrado.', 404);
      const suffix = room[2] || '';
      requireThat(!['join', 'delete', 'config', 'edit', 'prizes', 'trf'].includes(suffix) || request.method === 'POST', 'Método no permitido.', 405);
      requireThat(!['socket', 'pgn', ''].includes(suffix) || request.method === 'GET', 'Método no permitido.', 405);
      if (suffix === 'socket') requireThat(origin && allowed.includes(origin), 'Conexión no autorizada.', 403);
      if (['delete', 'config', 'edit', 'prizes', 'trf'].includes(suffix)) {
        if (suffix === 'prizes') requireThat(bearer(request), 'Entra con tu cuenta para gestionar los premios.', 401);
        const b = await body(request, suffix === 'trf' ? TRF_BODY_LIMIT - 200 : suffix === 'prizes' ? PRIZE_BODY_LIMIT - 200 : undefined);
        // Se sobrescriben los permisos del cuerpo: solo cuentan la sesión o la clave verificadas.
        b.admin = false; b.actorId = null;
        if (bearer(request)) {
          const { user } = await (await askAccounts('sesion', { session: bearer(request) })).json();
          if (user) b.actorId = user.id;
          else {
            const verified = await checkAdmin();
            if (!verified.ok) return withCors(verified);
            b.admin = true;
          }
        }
        return withCors(await env.TOURNAMENTS.getByName(room[1]).fetch('https://room/' + suffix, { method: 'POST', body: JSON.stringify(b) }));
      }
      if (suffix === 'join') {
        // Con sesión, el jugador se inscribe con el nick de su cuenta; sin ella (solo presenciales), su alias no puede ser el nick de otra cuenta.
        const b = await body(request), session = bearer(request); delete b.account;
        if (session) {
          const { user, unverified } = await (await askAccounts('sesion', { session })).json();
          requireThat(!unverified, 'Confirma tu correo para jugar con tu cuenta: abre el enlace que te enviamos. Si no te llegó, pide otro desde «Mi cuenta».', 403);
          requireThat(user, 'Tu sesión ha caducado. Vuelve a entrar.', 401);
          b.account = user;
        } else {
          const { taken } = await (await askAccounts('nick', { name: b.name })).json();
          requireThat(!taken, 'Ese nombre es el nick de una cuenta registrada. Entra con tu cuenta o elige otro nombre.', 409);
        }
        return withCors(await env.TOURNAMENTS.getByName(room[1]).fetch('https://room/join', { method: 'POST', body: JSON.stringify(b) }));
      }
      const target = new URL('https://room/' + suffix); target.search = url.search;
      return withCors(await env.TOURNAMENTS.getByName(room[1]).fetch(new Request(target, request)));
    } catch (error) { return withCors(failure(error)); }
  }
};
