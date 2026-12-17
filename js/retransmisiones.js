// Retransmisiones en directo (retransmisiones.html?idioma=es|en): todas las emisiones de ajedrez que se están
// viendo ahora en ese idioma, en mosaico como en «Canal de YouTube». Pulsar una la reproduce arriba.
// Fuentes generales (nada a mano por torneo):
// - Chess.com: su lista de emisiones de eventos (la trae el Worker de eventos, porque Chess.com no permite CORS).
// - YouTube: los directos de una lista fija de canales de ajedrez de cada idioma (Chess.com ES, Chess.com, FIDE…), que mira el Worker.
// - Lichess: los streamers que están emitiendo ahora, con el idioma que declara cada uno.
// Reproductores oficiales de YouTube, Twitch y Kick; no se cargan hasta aceptar el aviso de contenidos de terceros.
(function () {
  var box = document.getElementById("rt-player"); if (!box) return;
  var grid = document.getElementById("rt-grid"), msg = document.getElementById("rt-msg");
  var up = document.getElementById("rt-up"), upMsg = document.getElementById("rt-up-msg"), upBox = document.getElementById("rt-up-sec");
  var tabs = document.querySelectorAll("[data-idioma]"), abrir = document.getElementById("rt-open"), titulo = document.getElementById("rt-now");
  var EVENTOS = "https://apejupo-eventos.chessrival-worker.workers.dev/";
  // En local se usa el Worker de eventos local (npx wrangler dev, puerto 8787) si está arrancado; si no, el publicado.
  // También se puede elegir otro con ?eventos=http://127.0.0.1:8787
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? "http://127.0.0.1:8787/" : "";
  try { var otro = new URLSearchParams(location.search).get("eventos"); if (otro && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(otro)) LOCAL = otro.replace(/\/?$/, "/"); } catch (_) {}
  var eventosListo = !LOCAL ? Promise.resolve() : fetch(LOCAL + "?yt=es", { signal: AbortSignal.timeout(20000) })
    .then(function (r) { return r.json(); }).then(function (d) { if (Array.isArray(d)) EVENTOS = LOCAL; }).catch(function () {});
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var qs = new URLSearchParams(location.search), idioma = qs.get("idioma") === "en" ? "en" : "es";
  var lista = [], actual = -1, cargado = false, seq = 0;

  // ---- Cada emisión: plataforma, canal, reproductor, miniatura y enlace ----
  function deUrl(url) {
    var m;
    if ((m = /twitch\.tv\/([A-Za-z0-9_]{1,25})/i.exec(url))) return { via: "twitch", canal: m[1] };
    if ((m = /kick\.com\/([A-Za-z0-9_-]{1,100})/i.exec(url))) return { via: "kick", canal: m[1] };
    if ((m = /youtube\.com\/watch\?v=([\w-]{11})/i.exec(url))) return { via: "youtube", video: m[1] };
    if ((m = /youtube\.com\/channel\/(UC[\w-]{22})/i.exec(url))) return { via: "youtube", canalYt: m[1] };
    return null;
  }
  // Reproductor de YouTube en español; en las emisiones en inglés se piden además subtítulos en español
  // (salen si YouTube los ofrece para ese vídeo; en muchos directos no los hay y se ve igual que sin ellos).
  function opcionesYt() {
    return "autoplay=1&rel=0&playsinline=1&hl=es" + (idioma === "en" ? "&cc_load_policy=1&cc_lang_pref=es" : "");
  }
  function reproductor(s) {
    if (s.via === "twitch") return "https://player.twitch.tv/?channel=" + encodeURIComponent(s.canal) + "&parent=" + encodeURIComponent(location.hostname) + "&autoplay=true";
    if (s.via === "kick") return "https://player.kick.com/" + encodeURIComponent(s.canal) + "?autoplay=true";
    if (s.video) return "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(s.video) + "?" + opcionesYt();
    return "https://www.youtube-nocookie.com/embed/live_stream?channel=" + encodeURIComponent(s.canalYt) + "&" + opcionesYt();
  }
  function miniatura(s) {
    if (s.via === "twitch") return "https://static-cdn.jtvnw.net/previews-ttv/live_user_" + s.canal.toLowerCase() + "-440x248.jpg";
    if (s.video) return "https://i.ytimg.com/vi/" + encodeURIComponent(s.video) + "/mqdefault_live.jpg";
    return s.imagen || "";
  }
  function enlace(s) {
    if (s.via === "twitch") return "https://www.twitch.tv/" + s.canal;
    if (s.via === "kick") return "https://kick.com/" + s.canal;
    if (s.video) return "https://www.youtube.com/watch?v=" + s.video;
    return "https://www.youtube.com/channel/" + s.canalYt + "/live";
  }
  var PLAT = { twitch: "Twitch", kick: "Kick", youtube: "YouTube" };
  function clave(s) { return s.via + "|" + (s.canal || s.video || s.canalYt || "").toLowerCase(); }

  // ---- Fuentes ----
  function deChesscom() {
    return eventosListo.then(function () { return fetch(EVENTOS); }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      var mio = function (e) { return String(e.language || "").slice(0, 2).toLowerCase() === idioma; };
      var vivo = (d.live || []).filter(mio).map(function (e) {
        var s = deUrl(e.url || ""); if (!s) return null;
        s.titulo = e.title; s.quien = "Chess.com"; return s;
      }).filter(Boolean);
      var prox = (d.upcoming || []).filter(mio).map(function (e) {
        var s = deUrl(e.url || ""); if (!s) return null;
        s.titulo = e.title; s.quien = "Chess.com"; s.empieza = e.start; return s;
      }).filter(Boolean);
      return { vivo: vivo, prox: prox };
    });
  }
  function deYoutube() {
    return eventosListo.then(function () { return fetch(EVENTOS + "?yt=" + idioma); }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      return (Array.isArray(d) ? d : []).map(function (e) { if (!/^[\w-]{11}$/.test(e.video || "")) return null; return { via: "youtube", video: e.video, titulo: e.title || e.channel, quien: e.channel }; }).filter(Boolean);
    });
  }
  function deLichess() {
    return fetch("https://lichess.org/api/streamer/live").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      return (d || []).filter(function (u) { return u.stream && String(u.stream.lang || "").slice(0, 2).toLowerCase() === idioma; }).map(function (u) {
        var st = u.streamer || {}, url = u.stream.service === "youtube" ? st.youtube : st.twitch;
        var s = deUrl(url || ""); if (!s) return null;
        s.titulo = u.stream.status || st.headline || u.name; s.quien = u.name + " · Lichess"; s.imagen = st.image; return s;
      }).filter(Boolean);
    });
  }

  // ---- Reproductor ----
  function pon() {
    var s = lista[actual]; if (!s) return;
    box.innerHTML = '<iframe src="' + esc(reproductor(s)) + '" title="' + esc(s.titulo) + '" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
  }
  function elige(i) {
    actual = i; var s = lista[i];
    if (titulo) { titulo.textContent = s ? s.titulo : ""; titulo.hidden = !s; }
    if (abrir) { abrir.hidden = !s; if (s) { abrir.href = enlace(s); abrir.lastChild.textContent = "Abrir en " + PLAT[s.via]; } }
    Array.prototype.forEach.call(grid.querySelectorAll("[data-i]"), function (c) { c.classList.toggle("on", +c.dataset.i === i); });
    if (cargado) pon();
  }
  function arranca() {
    U.aviso(box, {
      titulo: "Retransmisiones en directo",
      quien: "YouTube (Google), Twitch o Kick",
      boton: "Ver la retransmisión",
      icono: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="M10 9l5 3-5 3z"/>'
    }, function () { cargado = true; pon(); });
  }

  // ---- Mosaico ----
  function tarjeta(s, i) {
    var img = miniatura(s);
    return '<button type="button" class="yt-v" data-i="' + i + '">'
      + '<span class="yt-thumb' + (img ? "" : " rx-sin") + '">' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" width="320" height="180" onerror="this.remove()">' : "")
      + '<span class="rx-live">EN DIRECTO</span><span class="rx-plat">' + PLAT[s.via] + '</span><span class="yt-play" aria-hidden="true"></span></span>'
      + '<span class="yt-title" translate="no">' + esc(s.titulo) + "</span>"
      + '<span class="yt-date" translate="no">' + esc(s.quien) + "</span></button>";
  }
  function hora(t) { return new Intl.DateTimeFormat(idioma, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(t)); }
  function carga() {
    var my = ++seq; cargado = false; box.innerHTML = "";
    msg.textContent = "Buscando retransmisiones…"; grid.innerHTML = ""; up.innerHTML = ""; upBox.hidden = true;
    Promise.allSettled([deChesscom(), deLichess(), deYoutube()]).then(function (r) {
      if (my !== seq) return;
      var cc = r[0].status === "fulfilled" ? r[0].value : { vivo: [], prox: [] }, li = r[1].status === "fulfilled" ? r[1].value : [], yt = r[2].status === "fulfilled" ? r[2].value : [];
      var visto = {};
      // Primero los canales de ajedrez de YouTube y los eventos de Chess.com, después los streamers de Lichess; sin repetir el mismo canal
      lista = yt.concat(cc.vivo, li).filter(function (s) { var k = clave(s); if (visto[k]) return false; visto[k] = true; return true; });
      if (!lista.length) {
        msg.textContent = r.every(function (x) { return x.status === "rejected"; }) ? "No se pudieron cargar las retransmisiones. Inténtalo de nuevo en unos minutos." : (idioma === "es" ? "Ahora mismo no hay retransmisiones en español." : "Ahora mismo no hay retransmisiones en inglés.");
        box.innerHTML = '<p class="rx-vacio muted">' + esc(msg.textContent) + "</p>";
        elige(-1);
      } else {
        msg.textContent = lista.length + " en directo";
        grid.innerHTML = lista.map(tarjeta).join("");
        elige(0); arranca();
      }
      var prox = cc.prox.filter(function (s, i, a) { return a.findIndex(function (x) { return x.titulo === s.titulo && x.empieza === s.empieza; }) === i; }).slice(0, 12);
      if (prox.length) {
        upBox.hidden = false; upMsg.textContent = "";
        up.innerHTML = prox.map(function (s) {
          return '<li><time>' + esc(hora(s.empieza)) + '</time><span translate="no">' + esc(s.titulo) + '</span><small>' + PLAT[s.via] + "</small></li>";
        }).join("");
      }
    });
  }
  grid.addEventListener("click", function (e) {
    var c = e.target.closest("[data-i]"); if (!c) return;
    elige(+c.dataset.i); box.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  // ---- Idioma: pestañas Español / Inglés (también en la dirección, para el menú y para compartir) ----
  function marca() {
    Array.prototype.forEach.call(tabs, function (t) { t.setAttribute("aria-selected", String(t.dataset.idioma === idioma)); });
    var cc = document.getElementById("rt-cc"); if (cc) cc.hidden = idioma !== "en";
    var h = document.getElementById("rt-h1"); if (h) h.textContent = idioma === "es" ? "Retransmisiones en directo en español" : "Retransmisiones en directo en inglés";
  }
  Array.prototype.forEach.call(tabs, function (t) {
    t.addEventListener("click", function () {
      if (t.dataset.idioma === idioma) return;
      idioma = t.dataset.idioma; qs.set("idioma", idioma); history.replaceState(null, "", "?" + qs.toString());
      marca(); carga();
    });
  });
  var recargar = document.getElementById("rt-reload"); if (recargar) recargar.addEventListener("click", carga);
  marca(); carga();
})();
