// Colector de torneos en directo de fuentes que el navegador no puede leer (sin CORS).
// Chess.com, FIDE y jugadores/clasificaciones de Lichess. Cada fuente tiene su propia caché.

const SOURCES = [chesscom];

async function chesscom() {
  const r = await fetch("https://www.chess.com/callback/events/upcoming-streams", {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; ApejupoChessClub/1.0)", Accept: "application/json" },
  });
  if (!r.ok) throw new Error("chess.com " + r.status);
  const j = await r.json();
  const byTitle = new Map();
  for (const s of j.streams || []) {
    const start = Date.parse(s.startAt), end = Date.parse(s.endAt);
    if (!s.title || isNaN(start) || isNaN(end)) continue;
    const channel = typeof s.channel === "string" ? s.channel.trim() : "";
    const valid = s.type === "youtube" ? /^[\w-]{11}$/.test(channel)
                : s.type === "twitch" ? /^[A-Za-z0-9_]{1,25}$/.test(channel)
                : s.type === "kick" ? /^[A-Za-z0-9_-]{1,100}$/.test(channel) : false;
    if (!valid) continue; // Sin plataforma y canal válidos no hay un reproductor que abrir en Apejupo.
    const key = s.type + "|" + channel + "|" + s.title + "|" + s.startAt;
    if (byTitle.has(key)) continue; // el mismo directo viene repetido por cada sección del torneo
    const url = s.type === "twitch" ? "https://www.twitch.tv/" + channel
              : s.type === "youtube" ? "https://www.youtube.com/watch?v=" + channel
              : "https://kick.com/" + channel;
    byTitle.set(key, { source: "Chess.com", id: "cc-" + (s.eventId || "") + "|" + key, eventId: s.eventId, language: s.language?.locale, title: s.title, short: s.shortTitle || s.title, start, end, url, via: s.type });
  }
  return [...byTitle.values()];
}

// Canales de ajedrez de YouTube por idioma (retransmisiones.html). Es una lista de canales, no de torneos:
// cuando cualquiera de ellos emite en directo, sale solo. Chess.com no marca sus emisiones en español en su lista de eventos.
const YT_DIRECTOS = {
  es: [["UC3Pi-wg_YPjnd3RSEDQ2V8w", "Chess.com ES"], ["UCTzRQxC3i7GOT4jtiTq4e0w", "Chess.com Eventos en Español"],
       ["UCja7EBIlv6EVTZ8olt_IR8A", "Maestro Luisón"], ["UCSXyKzNEIDVXnvWRcrwTBTg", "Ajedrez con Miguelito"],
       ["UC8Qy2QszaX9rZf9IUAPrngA", "GM Spider Ibarra"], ["UCyXPeJgcUAnyvqHhXClVu5g", "Rey Enigma"],
       ["UChYUSBLmIMhRpujm4rsvN9g", "Sissa Chess"], ["UC9AHJ5HBjQpcUbgKA-PMZKg", "Cálculo letal"]],
  en: [["UC5kS0l76kC0xOzMPtOmSFGw", "Chess.com"], ["UC9B47GnzCRFHTT1BIBWvStQ", "FIDE chess"], ["UCfzie26GjWKx46MXXE5P36A", "ChessBase India"],
       ["UCr6RfQga70yMM9-nuzAYTsA", "Lichess"], ["UCQHX6ViZmPsWiYSFAyS0a3Q", "GothamChess"], ["UCX_tAmRRY4yniFKRMZ4h1hg", "Norway Chess"]],
};
// La página /live de un canal lleva a su directo si está emitiendo (si no, se queda en el canal).
// Desde los servidores de Cloudflare YouTube sirve la página sin el enlace canónico ni el título en <meta>: se leen sus datos
// internos (el vídeo que se está viendo y el contador «usuarios viéndolo ahora», que solo lleva isLive en un directo).
export function directoDePagina(html) {
  const video = (/"currentVideoEndpoint":\{[^]{0,400}?"videoId":"([\w-]{11})"/.exec(html) || [])[1]
    || (/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/.exec(html) || [])[1];
  if (!video || !/"videoViewCountRenderer":\{[^]{0,300}?"isLive":true/.test(html)) return null;
  let title = (/"playerOverlayVideoDetailsRenderer":\{"title":\{"simpleText":"((?:[^"\\]|\\.)*)"/.exec(html) || [])[1];
  if (title) { try { title = JSON.parse('"' + title + '"'); } catch (_) {} }
  else title = ((/<meta name="title" content="([^"]*)"/.exec(html) || [])[1] || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  return { video, title };
}
async function directosYoutube(lang) {
  const headers = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36", "Accept-Language": lang === "es" ? "es-ES,es;q=0.9" : "en-US,en;q=0.9", Cookie: "CONSENT=YES+1; SOCS=CAI" };
  const out = await Promise.all(YT_DIRECTOS[lang].map(async ([id, name]) => {
    try {
      const r = await fetch(`https://www.youtube.com/channel/${id}/live`, { headers });
      const d = r.ok ? directoDePagina(await r.text()) : null;
      return d ? { ...d, channel: name, url: "https://www.youtube.com/watch?v=" + d.video } : null;
    } catch (_) { return null; }
  }));
  return out.filter(Boolean);
}

async function collect() {
  const out = [], errors = [];
  // Las fuentes se piden a la vez; si una falla, las demás siguen saliendo.
  for (const r of await Promise.allSettled(SOURCES.map((src) => src()))) {
    if (r.status === "fulfilled") out.push(...r.value); else errors.push(String(r.reason?.message || r.reason));
  }
  const now = Date.now();
  const live = out.filter((e) => (e.start <= now && now <= e.end)).map((e) => ({ ...e, status: "live" }));
  const upcoming = out.filter((e) => e.start > now).sort((a, b) => a.start - b.start).slice(0, 20).map((e) => ({ ...e, status: "soon" }));
  return { updated: now, live, upcoming, errors };
}

const CORS = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300" };

// Estadísticas de partidas de un jugador (blancas/negras, victorias, tablas y derrotas por ritmo) de la FIDE.
// El navegador no puede pedirlas directamente (la FIDE no permite CORS), así que el Worker las trae: /?fide=1503014
async function fideStats(id) {
  const r = await fetch(`https://ratings.fide.com/a_data_stats.php?id1=${id}&id2=0`, {
    headers: { "X-Requested-With": "XMLHttpRequest", Referer: `https://ratings.fide.com/profile/${id}/statistics`, "User-Agent": "Mozilla/5.0 ApejupoBot/1.0" },
  });
  if (!r.ok) throw new Error("FIDE " + r.status);
  const txt = (await r.text()).trim().replace(/^﻿/, "").trim();
  if (!txt) return {}; // la FIDE no tiene partidas registradas de este jugador
  const j = JSON.parse(txt);
  return j[0] || {};
}

// ───────── Galería de fotos del club (/fotos) ─────────
// Las fotos se guardan en el bucket R2 «FOTOS»: f/<id> es la foto y t/<id> la miniatura (con ancho, alto y álbum).
// Ver la galería es público; subir exige la clave del club (FOTOS_CLAVE) y borrar, la de administración (FOTOS_ADMIN).
// Las dos claves son secretos del Worker: no están en el repositorio.
const FOTO_CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS", "Access-Control-Allow-Headers": "X-Clave, Content-Type", "Access-Control-Max-Age": "86400" };
const FOTO_MAX = 4 * 1024 * 1024, MINI_MAX = 400 * 1024, INTENTOS_MAX = 8;
const FOTO_ID = /^[0-9a-z]{9}-[0-9a-f]{8}$/;
const fjson = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...FOTO_CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

function igual(a, b) { // comparación en tiempo constante
  if (!a || !b) return false;
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < y.length; i++) d |= (x[i % x.length] || 0) ^ y[i];
  return d === 0;
}

// Freno a quien pruebe claves al azar: tras varios fallos desde la misma IP se bloquea 15 minutos.
async function fallos(request, sumar) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  if (!cache) return 0;
  const key = new Request("https://apejupo.invalid/fotos-intentos/" + encodeURIComponent(request.headers.get("CF-Connecting-IP") || "local"));
  const hit = await cache.match(key);
  let n = hit ? parseInt(await hit.text(), 10) || 0 : 0;
  if (sumar) { n++; await cache.put(key, new Response(String(n), { headers: { "Cache-Control": "max-age=900" } })); }
  return n;
}

async function rol(request, env) {
  if ((await fallos(request)) >= INTENTOS_MAX) return "bloqueado";
  const c = request.headers.get("X-Clave") || "";
  if (igual(c, env.FOTOS_ADMIN)) return "admin";
  if (igual(c, env.FOTOS_CLAVE)) return "socio";
  await fallos(request, true);
  return null;
}

async function tipoImagen(file) { // se comprueba el contenido real, no lo que diga el navegador
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

const BLOQUEO = "Demasiados intentos. Prueba dentro de 15 minutos.";
const PIE_MAX = 200, PIE_PLAZO = 24 * 3600 * 1000; // un socio puede escribir o corregir el pie de su foto durante 24 h; la administración, siempre
const limpio = (v, max) => String(v || "").replace(/\s+/g, " ").trim().slice(0, max);
function texto(v) { try { return decodeURIComponent(v || ""); } catch (e) { return ""; } }

async function fotos(request, env, url) {
  if (request.method === "OPTIONS") return new Response(null, { headers: FOTO_CORS });
  if (!env.FOTOS) return fjson({ error: "La galería todavía no está activada" }, 503);
  const ruta = url.pathname.replace(/\/+$/, "");

  if (request.method === "GET" && ruta === "/fotos") { // lista completa, de la más reciente a la más antigua
    const out = [];
    let cursor;
    do {
      const l = await env.FOTOS.list({ prefix: "t/", cursor, include: ["customMetadata"] });
      for (const o of l.objects) {
        const m = o.customMetadata || {};
        out.push({ id: o.key.slice(2), w: +m.w || 4, h: +m.h || 3, album: texto(m.album), pie: texto(m.pie), ts: +m.ts || o.uploaded.getTime() });
      }
      cursor = l.truncated ? l.cursor : undefined;
    } while (cursor);
    // Orden elegido por la administración (orden.json). Las fotos que no están en él (las nuevas) van primero, de la más reciente a la más antigua.
    let orden = [];
    try { const o = await env.FOTOS.get("orden.json"); if (o) orden = await o.json(); } catch (e) {}
    const pos = new Map(Array.isArray(orden) ? orden.map((id, i) => [id, i]) : []);
    out.sort((a, b) => {
      const pa = pos.has(a.id), pb = pos.has(b.id);
      if (pa !== pb) return pa ? 1 : -1;
      return pa ? pos.get(a.id) - pos.get(b.id) : b.ts - a.ts;
    });
    return fjson({ fotos: out });
  }

  if (request.method === "POST" && ruta === "/fotos/orden") { // la administración guarda el orden de la galería
    const r = await rol(request, env);
    if (r === "bloqueado") return fjson({ error: BLOQUEO }, 429);
    if (r !== "admin") return fjson({ error: "Solo la administración puede ordenar las fotos" }, r ? 403 : 401);
    let body;
    try { body = await request.json(); } catch (e) { return fjson({ error: "Envío no válido" }, 400); }
    const ids = body && Array.isArray(body.ids) ? body.ids : null;
    if (!ids || ids.length > 20000 || !ids.every((id) => typeof id === "string" && FOTO_ID.test(id))) return fjson({ error: "Orden no válido" }, 400);
    await env.FOTOS.put("orden.json", JSON.stringify([...new Set(ids)]), { httpMetadata: { contentType: "application/json" } });
    return fjson({ ok: true });
  }

  const img = /^\/fotos\/([ft])\/([^/]+)$/.exec(ruta);
  if (request.method === "GET" && img && FOTO_ID.test(img[2])) {
    const o = await env.FOTOS.get(img[1] + "/" + img[2]);
    if (!o) return new Response("", { status: 404, headers: FOTO_CORS });
    return new Response(o.body, { headers: { ...FOTO_CORS, "Content-Type": (o.httpMetadata && o.httpMetadata.contentType) || "image/webp", "Cache-Control": "public, max-age=31536000, immutable", ETag: o.httpEtag } });
  }

  if (request.method === "POST" && ruta === "/fotos/acceso") { // comprueba la clave antes de empezar a subir
    const r = await rol(request, env);
    if (r === "bloqueado") return fjson({ error: BLOQUEO }, 429);
    return r ? fjson({ ok: true, admin: r === "admin" }) : fjson({ error: "Clave incorrecta" }, 401);
  }

  if (request.method === "POST" && ruta === "/fotos") {
    const r = await rol(request, env);
    if (r === "bloqueado") return fjson({ error: BLOQUEO }, 429);
    if (!r) return fjson({ error: "Clave incorrecta" }, 401);
    if (+request.headers.get("Content-Length") > FOTO_MAX + MINI_MAX + 4096) return fjson({ error: "La foto pesa demasiado" }, 413);
    let form;
    try { form = await request.formData(); } catch (e) { return fjson({ error: "Envío no válido" }, 400); }
    const foto = form.get("foto"), mini = form.get("mini");
    if (!foto || !mini || typeof foto === "string" || typeof mini === "string") return fjson({ error: "Falta la foto" }, 400);
    if (foto.size > FOTO_MAX || mini.size > MINI_MAX) return fjson({ error: "La foto pesa demasiado" }, 413);
    const tf = await tipoImagen(foto), tm = await tipoImagen(mini);
    if (!tf || !tm) return fjson({ error: "El archivo no es una imagen válida" }, 415);
    const w = parseInt(form.get("w"), 10), h = parseInt(form.get("h"), 10);
    if (!(w > 0 && w <= 8000 && h > 0 && h <= 8000)) return fjson({ error: "Medidas no válidas" }, 400);
    const album = limpio(form.get("album"), 60), pie = limpio(form.get("pie"), PIE_MAX);
    const ts = Date.now();
    const id = ts.toString(36).padStart(9, "0") + "-" + [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await env.FOTOS.put("f/" + id, await foto.arrayBuffer(), { httpMetadata: { contentType: tf } });
    // la miniatura se guarda al final: una foto solo aparece en la galería cuando está completa
    await env.FOTOS.put("t/" + id, await mini.arrayBuffer(), { httpMetadata: { contentType: tm }, customMetadata: { w: String(w), h: String(h), album: encodeURIComponent(album), pie: encodeURIComponent(pie), ts: String(ts) } });
    return fjson({ id, w, h, album, pie, ts }, 201);
  }

  const pieRuta = /^\/fotos\/([^/]+)\/pie$/.exec(ruta);
  if (request.method === "POST" && pieRuta && FOTO_ID.test(pieRuta[1])) { // escribir o cambiar el pie de foto
    const r = await rol(request, env);
    if (r === "bloqueado") return fjson({ error: BLOQUEO }, 429);
    if (!r) return fjson({ error: "Clave incorrecta" }, 401);
    let body;
    try { body = await request.json(); } catch (e) { return fjson({ error: "Envío no válido" }, 400); }
    const o = await env.FOTOS.get("t/" + pieRuta[1]);
    if (!o) return fjson({ error: "La foto ya no existe" }, 404);
    const m = o.customMetadata || {};
    if (r !== "admin" && Date.now() - (+m.ts || 0) > PIE_PLAZO) return fjson({ error: "Pasadas 24 horas, solo la administración puede cambiar el pie" }, 403);
    const pie = limpio(body && body.pie, PIE_MAX);
    // R2 no permite cambiar solo los metadatos: se vuelve a guardar la miniatura (pocos KB) con el pie nuevo
    await env.FOTOS.put("t/" + pieRuta[1], await o.arrayBuffer(), { httpMetadata: o.httpMetadata, customMetadata: { ...m, pie: encodeURIComponent(pie) } });
    return fjson({ ok: true, pie });
  }

  const del = /^\/fotos\/([^/]+)$/.exec(ruta);
  if (request.method === "DELETE" && del && FOTO_ID.test(del[1])) {
    const r = await rol(request, env);
    if (r === "bloqueado") return fjson({ error: BLOQUEO }, 429);
    if (r !== "admin") return fjson({ error: "Solo la administración puede borrar fotos" }, r ? 403 : 401);
    await env.FOTOS.delete(["t/" + del[1], "f/" + del[1]]);
    return fjson({ ok: true });
  }

  return fjson({ error: "No encontrado" }, 404);
}

// Últimos vídeos del canal de YouTube del club (@clubtrabajosos), leídos de su RSS público. Se guarda una hora en caché.
const YT_CANAL = "UC8plnnMoRVrig9Q-iP9Q8kw";
// La administración puede cambiar el título que se muestra en la web (se guarda en R2; el de YouTube no se toca).
const YT_TITULOS = "videos/titulos.json", YT_TITULO_MAX = 150;
async function titulosVideo(env) {
  const o = env.FOTOS ? await env.FOTOS.get(YT_TITULOS) : null;
  try { return o ? await o.json() : {}; } catch (e) { return {}; }
}
const YT_OCULTOS = "videos/ocultos.json";
async function ocultosVideo(env) {
  const o = env.FOTOS ? await env.FOTOS.get(YT_OCULTOS) : null;
  try { const a = o ? await o.json() : []; return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
// La lista se guarda también en R2: el RSS solo da los 15 últimos, así los más antiguos no se pierden cuando el canal crezca.
const YT_LISTA = "videos/lista.json";
async function listaGuardada(env) {
  const o = env.FOTOS ? await env.FOTOS.get(YT_LISTA) : null;
  try { const a = o ? await o.json() : []; return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
// El RSS solo trae los 15 últimos. Con la flecha se mira además la lista completa de subidas del canal (hasta 100)
// y se añaden los que falten. De cada uno se comprueba que es del canal del club antes de aceptarlo. Si algo falla, no se añade nada.
async function subidasCompletas(conocidos) {
  const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
  try {
    const r = await fetch("https://www.youtube.com/playlist?list=UU" + YT_CANAL.slice(2), { headers: { "User-Agent": UA, "Accept-Language": "es", Cookie: "SOCS=CAI" } });
    if (!r.ok) return [];
    const ids = [...new Set([...(await r.text()).matchAll(/"videoId":"([\w-]{11})"/g)].map((m) => m[1]))].filter((id) => !conocidos.has(id)).slice(0, 30);
    const out = await Promise.all(ids.map(async (id) => {
      try {
        const o = await fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + id), { headers: { "User-Agent": UA } });
        if (!o.ok) return null;
        const j = await o.json();
        if (!/@clubtrabajosos\/?$/i.test(j.author_url || "")) return null; // no es del canal del club
        return { id, titulo: limpio(j.title, 200), fecha: "" };
      } catch (e) { return null; }
    }));
    return out.filter(Boolean);
  } catch (e) { return []; }
}
// Devuelve { lista, nuevos }. Con forzar se salta la caché de una hora y se pregunta a YouTube ahora mismo.
async function listaYoutube(request, env, ctx, forzar) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const key = new Request(new URL(request.url).origin + "/videos-cache/v3/" + YT_CANAL);
  if (cache && !forzar) { const hit = await cache.match(key); if (hit) return { lista: await hit.json(), nuevos: 0 }; }
  const guardada = await listaGuardada(env);
  let rss = null;
  try {
    const r = await fetch("https://www.youtube.com/feeds/videos.xml?channel_id=" + YT_CANAL, { headers: { "User-Agent": "Mozilla/5.0 (compatible; ApejupoChessClub/1.0; +https://apejupo.com)" } });
    if (!r.ok) throw new Error("YouTube " + r.status);
    const xml = await r.text();
    const txt = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();
    rss = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => {
      const e = m[1], g = (re) => (e.match(re) || [, ""])[1];
      return { id: g(/<yt:videoId>([\w-]{11})<\/yt:videoId>/), titulo: txt(g(/<title>([\s\S]*?)<\/title>/)), fecha: g(/<published>([^<]+)<\/published>/) };
    }).filter((v) => v.id);
  } catch (e) {
    if (!guardada.length) throw e; // sin YouTube y sin copia: no hay nada que enseñar
    return { lista: guardada, nuevos: 0 };
  }
  // se añaden los que no estaban y se actualizan título y fecha de los que sí
  const porId = new Map(guardada.map((v) => [v.id, v]));
  let nuevos = 0;
  // solo se añaden los que no estaban: a los que ya están no se les toca el título (como mucho se completa una fecha que faltara)
  for (const v of rss) {
    const ya = porId.get(v.id);
    if (!ya) { nuevos++; porId.set(v.id, v); }
    else if (!ya.fecha && v.fecha) porId.set(v.id, { ...ya, fecha: v.fecha });
  }
  if (forzar) for (const v of await subidasCompletas(porId)) { nuevos++; porId.set(v.id, v); }
  const lista = [...porId.values()].sort((x, y) => (y.fecha || "").localeCompare(x.fecha || ""));
  if (env.FOTOS && JSON.stringify(lista) !== JSON.stringify(guardada)) await env.FOTOS.put(YT_LISTA, JSON.stringify(lista), { httpMetadata: { contentType: "application/json" } });
  if (cache) ctx.waitUntil(cache.put(key, new Response(JSON.stringify(lista), { headers: { "Cache-Control": "public, max-age=3600" } })));
  return { lista, nuevos: guardada.length ? nuevos : 0 };
}
async function videos(request, env, ctx) {
  const ruta = new URL(request.url).pathname.replace(/\/+$/, "");
  if (request.method === "POST" && ruta === "/videos/titulo") {
    if (!env.FOTOS) return fjson({ error: "La galería todavía no está activada" }, 503);
    const r = await rol(request, env);
    if (r === "bloqueado") return fjson({ error: BLOQUEO }, 429);
    if (r !== "admin") return fjson({ error: "Solo la administración puede cambiar el título" }, r ? 403 : 401);
    let b; try { b = await request.json(); } catch (e) { return fjson({ error: "Datos no válidos" }, 400); }
    const id = String(b.id || ""), titulo = limpio(b.titulo, YT_TITULO_MAX);
    if (!/^[\w-]{11}$/.test(id)) return fjson({ error: "Vídeo no válido" }, 400);
    const t = await titulosVideo(env);
    if (titulo) t[id] = titulo; else delete t[id]; // vacío = volver al título de YouTube
    await env.FOTOS.put(YT_TITULOS, JSON.stringify(t), { httpMetadata: { contentType: "application/json" } });
    return fjson({ ok: true, id, titulo });
  }
  if (request.method === "POST" && ruta === "/videos/oculto") { // «borrar» un vídeo = dejar de mostrarlo en la web (en YouTube sigue)
    if (!env.FOTOS) return fjson({ error: "La galería todavía no está activada" }, 503);
    const r = await rol(request, env);
    if (r === "bloqueado") return fjson({ error: BLOQUEO }, 429);
    if (r !== "admin") return fjson({ error: "Solo la administración puede borrar vídeos" }, r ? 403 : 401);
    let b; try { b = await request.json(); } catch (e) { return fjson({ error: "Datos no válidos" }, 400); }
    const id = String(b.id || "");
    if (!/^[\w-]{11}$/.test(id)) return fjson({ error: "Vídeo no válido" }, 400);
    const o = (await ocultosVideo(env)).filter((x) => x !== id);
    if (b.oculto) o.push(id);
    await env.FOTOS.put(YT_OCULTOS, JSON.stringify(o), { httpMetadata: { contentType: "application/json" } });
    return fjson({ ok: true, id, oculto: !!b.oculto });
  }
  // La flecha circular de la página: pregunta a YouTube ahora mismo (como mucho una vez cada 30 s) y trae los vídeos que falten
  const refrescar = request.method === "POST" && ruta === "/videos/actualizar";
  if (!refrescar && (request.method !== "GET" || ruta !== "/videos")) return fjson({ error: "No encontrado" }, 404);
  try {
    let forzar = false;
    const cache = typeof caches !== "undefined" ? caches.default : null;
    if (refrescar) {
      const freno = new Request(new URL(request.url).origin + "/videos-freno/" + YT_CANAL);
      forzar = !(cache && (await cache.match(freno)));
      if (forzar && cache) ctx.waitUntil(cache.put(freno, new Response("1", { headers: { "Cache-Control": "public, max-age=30" } })));
    }
    const [yt, t, o] = await Promise.all([listaYoutube(request, env, ctx, forzar), titulosVideo(env), ocultosVideo(env)]);
    // los ocultos solo se envían (marcados) a la administración, para que pueda restaurarlos
    const esAdmin = igual(request.headers.get("X-Clave") || "", env.FOTOS_ADMIN);
    const todos = yt.lista.map((v) => ({ ...v, original: v.titulo, titulo: t[v.id] || v.titulo, ...(o.includes(v.id) ? { oculto: true } : {}) }));
    return fjson({ canal: "https://www.youtube.com/@clubtrabajosos", videos: esAdmin ? todos : todos.filter((v) => !v.oculto), nuevos: yt.nuevos });
  } catch (e) {
    return fjson({ error: "No se pudieron leer los vídeos", videos: [] }, 502);
  }
}

// Reenvío de las listas de Elo para GitHub Actions: los servidores de GitHub no llegan a ratings.fide.com
// (y quizá algún día tampoco a la FADA), pero Cloudflare sí. Solo se aceptan las listas FIDE y la web de la
// FADA, para que nadie use el Worker como pasarela hacia otros sitios. Se reenvía tal cual, sin guardar nada.
const ELO_FIDE = /^\/download\/(players_list_xml|standard_rating_list_xml|rapid_rating_list_xml|blitz_rating_list_xml)\.zip$/;
function eloPermitida(texto) {
  let u; try { u = new URL(texto); } catch (e) { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  if (u.hostname === "ratings.fide.com" && ELO_FIDE.test(u.pathname) && !u.search) return u;
  if (u.hostname === "fadajedrez.com" || u.hostname === "www.fadajedrez.com") return u;
  return null;
}
async function eloFuente(request) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Método no permitido", { status: 405 });
  const destino = eloPermitida(new URL(request.url).searchParams.get("url") || "");
  if (!destino) return new Response("Solo se reenvían las listas de Elo de la FIDE y de la FADA", { status: 403 });
  const cabeceras = { "User-Agent": "ApejupoBot/1.0 (+https://apejupo.com/)" };
  const rango = request.headers.get("Range");
  if (rango) cabeceras.Range = rango;
  let r;
  try { r = await fetch(destino.href, { method: request.method, headers: cabeceras, redirect: "follow", cf: { cacheTtl: 0 } }); }
  catch (e) { return new Response("No se pudo conectar con " + destino.hostname, { status: 502 }); }
  if (!eloPermitida(r.url || destino.href)) return new Response("Redirección no permitida", { status: 403 });
  const h = new Headers();
  for (const k of ["Content-Type", "Content-Length", "Content-Range", "Last-Modified", "Accept-Ranges"]) { const v = r.headers.get(k); if (v) h.set(k, v); }
  h.set("Cache-Control", "no-store");
  return new Response(request.method === "HEAD" ? null : r.body, { status: r.status, headers: h });
}


// ───────── Traducción de la web (banderas de la cabecera, js/idioma.js) ─────────
// La página manda sus textos en español y recibe la traducción, hecha con la IA de Cloudflare
// (Workers AI, modelo Llama 3.3 70B con un glosario de ajedrez). Cada texto traducido se guarda en caché
// 30 días, así que los textos fijos de la web solo se traducen una vez. Solo se aceptan peticiones desde la web.
const IDIOMAS = { en: "English" };
const TR_MODELO = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const TR_MAX_TEXTOS = 40, TR_MAX_LARGO = 1200, TR_MAX_TOTAL = 16000;
const TR_SISTEMA = 'You translate texts from the website of a Spanish chess club into natural, concise English. ' +
  'Chess and site terms: "en directo" = "live", "Torneos en directo" = "Live tournaments", "Inscríbete" = "Sign up", "Entrar" = "Sign in", ' +
  '"Clasificación" = "Standings", "Ronda" = "Round", "tablas" = "draw", "Abandonar" = "Resign", "Emparejamientos" = "Pairings", ' +
  '"partida" = "game", "ritmo" = "time control", "Sistema suizo" = "Swiss system", "Desempates" = "Tiebreaks", "inscritos" = "registered players", ' +
  '"final"/"finales" (chess) = "endgame"/"endgames", "medio juego" = "middlegame", "apertura" = "opening", "táctica" = "tactics", ' +
  '"patrones de mate" = "checkmate patterns", "jaque" = "check", "jaque mate" = "checkmate", "alfil" = "bishop", "caballo" = "knight", "torre" = "rook", "dama" = "queen", "peón" = "pawn". ' +
  'Short labels (one to three words) written entirely in capitals: translate them and keep them in capitals ("HOY" = "TODAY", "EN DIRECTO" = "LIVE", "EN CURSO" = "IN PROGRESS", "PRÓXIMAMENTE" = "COMING SOON"). ' +
  'Longer texts in capitals are usually tournament or club names: keep those unchanged. Everything else keeps normal sentence capitalization ("Ajedrez en directo" = "Live chess"). ' +
  'In time controls, "a finish" or "/ final" means "to finish" ("90 min + 30 min a finish" = "90 min + 30 min to finish"). ' +
  'Keep placeholders such as {0} or {1} exactly as they are. Never translate proper names of people, clubs, places or tournaments, nor the word "Apejupo". Keep numbers, symbols, punctuation and capitalization style. ' +
  'Answer ONLY with a JSON array of strings with exactly the same length and order as the input array.';
function trOrigen(request) {
  const o = request.headers.get("Origin") || "";
  return /^https:\/\/(www\.)?apejupo\.com$/.test(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) ? o : "";
}
async function huella(texto) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function trModelo(env, textos) {
  const r = await env.AI.run(TR_MODELO, { messages: [{ role: "system", content: TR_SISTEMA }, { role: "user", content: JSON.stringify(textos) }], max_tokens: 4000, temperature: 0 });
  let out = r?.response ?? r;
  if (typeof out === "string") out = JSON.parse(out.slice(out.indexOf("["), out.lastIndexOf("]") + 1));
  if (!Array.isArray(out) || out.length !== textos.length) throw new Error("respuesta no válida");
  return out.map((x) => (typeof x === "string" && x.trim() ? x : null));
}
// Si el modelo se descuadra con un lote (devuelve otra cantidad de textos), se parte en mitades.
async function trSeguro(env, textos) {
  try { return await trModelo(env, textos); } catch (e) {
    console.warn("traducir: " + textos.length + " textos: " + String(e?.message || e).slice(0, 200));
    if (textos.length === 1) return [null];
    const mitad = Math.ceil(textos.length / 2);
    return [...(await trSeguro(env, textos.slice(0, mitad))), ...(await trSeguro(env, textos.slice(mitad)))];
  }
}
async function traducir(request, env, ctx) {
  const origen = trOrigen(request);
  const cors = { "Access-Control-Allow-Origin": origen || "https://apejupo.com", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" };
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST" || !origen) return json({ error: "No permitido" }, 403);
  if (!env.AI) return json({ error: "Traducción no disponible" }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Datos no válidos" }, 400); }
  const textos = Array.isArray(body?.texts) ? body.texts : null;
  if (!IDIOMAS[body?.to] || !textos || textos.length > TR_MAX_TEXTOS || textos.some((t) => typeof t !== "string" || t.length > TR_MAX_LARGO) || textos.join("").length > TR_MAX_TOTAL) return json({ error: "Datos no válidos" }, 400);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const claves = await Promise.all(textos.map(async (t) => new Request("https://apejupo.invalid/traducir/l33f/" + body.to + "/" + (await huella(t))))); // l33: modelo actual (cambiarlo vacía la caché)
  const salida = await Promise.all(textos.map(async (t, i) => {
    if (!t.trim()) return t;
    if (cache) { const hit = await cache.match(claves[i]); if (hit) return hit.text(); }
    return undefined;
  }));
  // Lo que no estaba en caché se traduce de una vez; si el modelo falla, esos textos se quedan en español.
  const faltan = salida.map((v, i) => (v === undefined ? i : -1)).filter((i) => i >= 0);
  if (faltan.length) {
    let nuevas = faltan.map(() => null);
    nuevas = await trSeguro(env, faltan.map((i) => textos[i]));
    faltan.forEach((i, k) => {
      salida[i] = nuevas[k];
      if (nuevas[k] && cache) ctx.waitUntil(cache.put(claves[i], new Response(nuevas[k], { headers: { "Cache-Control": "max-age=2592000" } })));
    });
  }
  return json({ translations: salida });
}

export default {
  async fetch(request, env, ctx) {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/traducir") return traducir(request, env, ctx);
    if (pathname === "/elo-fuente") return eloFuente(request);
    if (pathname === "/fotos" || pathname.startsWith("/fotos/")) return fotos(request, env, new URL(request.url));
    if (pathname === "/videos" || pathname.startsWith("/videos/")) return request.method === "OPTIONS" ? new Response(null, { headers: FOTO_CORS }) : videos(request, env, ctx);
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    // La lista pública de jugadores de Lichess no permite CORS desde otra web.
    // Solo se admite un ID de torneo; no se aceptan direcciones arbitrarias.
    const players = new URL(request.url).searchParams.get("players");
    if (players !== null) {
      const headers = { ...CORS, "Cache-Control": "public, max-age=60" };
      if (!/^[a-zA-Z0-9]{8}$/.test(players)) return new Response("[]", { status: 400, headers });
      const cache = typeof caches !== "undefined" ? caches.default : null;
      const key = new Request(new URL(request.url).origin + "/players/" + players);
      if (cache) { const hit = await cache.match(key); if (hit) return hit; }
      try {
        const upstream = await fetch(`https://lichess.org/broadcast/${players}/players`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; ApejupoChessClub/1.0; +https://apejupo.com)" } });
        if (!upstream.ok) return new Response(JSON.stringify({ error: "Lichess no está disponible", upstreamStatus: upstream.status }), { status: upstream.status === 429 ? 429 : 502, headers: { ...headers, "Cache-Control": "no-store" } });
        const data = await upstream.json();
        if (!Array.isArray(data)) throw new Error("Formato de jugadores no válido");
        const res = new Response(JSON.stringify(data), { headers });
        if (cache) ctx.waitUntil(cache.put(key, res.clone()));
        return res;
      } catch (e) {
        return new Response(JSON.stringify({ error: "No se pudieron obtener los jugadores" }), { status: 502, headers: { ...headers, "Cache-Control": "no-store" } });
      }
    }
    // Foto de un torneo de Lichess (/?img=https://image.lichess.org/...). Lichess no permite leerla desde otra web
    // y hace falta para dibujar la tarjeta que se comparte. Solo se admiten sus servidores de imágenes.
    const img = new URL(request.url).searchParams.get("img");
    if (img !== null) {
      let src;
      try { src = new URL(img); } catch (_) { return new Response("", { status: 400, headers: CORS }); }
      if (src.protocol !== "https:" || !/^image\.lichess1?\.org$/.test(src.hostname)) return new Response("", { status: 400, headers: CORS });
      const cache = typeof caches !== "undefined" ? caches.default : null;
      const key = new Request(new URL(request.url).origin + "/img/" + encodeURIComponent(src.href));
      if (cache) { const hit = await cache.match(key); if (hit) return hit; }
      try {
        const up = await fetch(src.href, { headers: { "User-Agent": "Mozilla/5.0 (compatible; ApejupoChessClub/1.0; +https://apejupo.com)" } });
        const type = up.headers.get("content-type") || "";
        if (!up.ok || !/^image\//.test(type)) return new Response("", { status: 502, headers: { "Access-Control-Allow-Origin": "*" } });
        const res = new Response(up.body, { headers: { "Access-Control-Allow-Origin": "*", "Content-Type": type, "Cache-Control": "public, max-age=86400" } });
        if (cache) ctx.waitUntil(cache.put(key, res.clone()));
        return res;
      } catch (e) {
        return new Response("", { status: 502, headers: { "Access-Control-Allow-Origin": "*" } });
      }
    }
    const foto = new URL(request.url).searchParams.get("foto");
    if (foto !== null) { // foto del perfil público de la FIDE: /?foto=2256657 (imagen). Solo se usa cuando otros servidores no la tienen.
      if (!/^\d{1,10}$/.test(foto)) return new Response("", { status: 400, headers: CORS });
      const cache = typeof caches !== "undefined" ? caches.default : null;
      const key = new Request(new URL(request.url).origin + "/foto/" + foto);
      if (cache) { const hit = await cache.match(key); if (hit) return hit; }
      try {
        const html = await (await fetch(`https://ratings.fide.com/profile/${foto}`, { headers: { "User-Agent": "Mozilla/5.0 ApejupoBot/1.0" } })).text();
        const m = /profile-top__photo"\s+src="data:image\/(jpeg|png|webp);base64,([^"]+)"/.exec(html);
        if (!m) return new Response("", { status: 404, headers: { "Access-Control-Allow-Origin": "*" } });
        const bin = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
        const res = new Response(bin, { headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "image/" + m[1], "Cache-Control": "public, max-age=86400" } });
        if (cache) ctx.waitUntil(cache.put(key, res.clone()));
        return res;
      } catch (e) {
        return new Response("", { status: 502, headers: { "Access-Control-Allow-Origin": "*" } });
      }
    }
    const yt = new URL(request.url).searchParams.get("yt");
    if (yt !== null) { // directos de YouTube de los canales de ajedrez de un idioma: /?yt=es (retransmisiones.html)
      if (!YT_DIRECTOS[yt]) return new Response("[]", { status: 400, headers: CORS });
      const cache = typeof caches !== "undefined" ? caches.default : null;
      const key = new Request(new URL(request.url).origin + "/yt-live/" + yt);
      if (cache) { const hit = await cache.match(key); if (hit) return hit; }
      const res = new Response(JSON.stringify(await directosYoutube(yt)), { headers: { ...CORS, "Cache-Control": "public, max-age=120" } });
      if (cache) ctx.waitUntil(cache.put(key, res.clone()));
      return res;
    }
    const fide = new URL(request.url).searchParams.get("fide");
    if (fide !== null) {
      if (!/^\d{1,10}$/.test(fide)) return new Response("{}", { status: 400, headers: CORS });
      const cache = typeof caches !== "undefined" ? caches.default : null;
      const key = new Request(new URL(request.url).origin + "/fide/" + fide);
      if (cache) { const hit = await cache.match(key); if (hit) return hit; }
      try {
        const res = new Response(JSON.stringify({ id: fide, stats: await fideStats(fide) }), { headers: { ...CORS, "Cache-Control": "public, max-age=21600" } });
        if (cache) ctx.waitUntil(cache.put(key, res.clone()));
        return res;
      } catch (e) {
        return new Response(JSON.stringify({ error: String(e) }), { status: 502, headers: CORS });
      }
    }
    const cache = typeof caches !== "undefined" ? caches.default : null;
    const key = new Request(new URL(request.url).origin + "/events");
    if (cache) { const hit = await cache.match(key); if (hit) return hit; }
    const res = new Response(JSON.stringify(await collect()), { headers: CORS });
    if (cache) ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  },
};

export { collect };
