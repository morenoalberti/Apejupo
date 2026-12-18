// Torneos, cuentas y retos. La web habla con el Worker de Cloudflare, que conserva todos los datos. Si la red
// del visitante no llega a Cloudflare, usa la puerta de Render, que reenvía las peticiones al mismo Worker.
(function () {
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  // El servicio gratuito de Render puede necesitar alrededor de un minuto en la primera conexión.
  window.APEJUPO_TORNEOS_TIMEOUT = local ? 15000 : 75000;
  if (local) { window.APEJUPO_TORNEOS_API = 'http://127.0.0.1:8789'; return; }

  var DIRECT = 'https://apejupo-torneos.chessrival-worker.workers.dev', RELAY = 'https://apejupo-conexion.onrender.com';
  var KEY = 'apejupoConexion', saved = '';
  try { saved = sessionStorage.getItem(KEY) || ''; } catch (e) { /* sin almacenamiento */ }
  var base = saved === 'render' ? RELAY : DIRECT;
  window.APEJUPO_TORNEOS_API = base;

  // Una comprobación por página, antes de la primera petición: así ninguna escritura se envía dos veces.
  var nativeFetch = window.fetch.bind(window), NativeSocket = window.WebSocket, ready = null;
  function choose() {
    if (!ready) {
      var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, 6000);
      ready = nativeFetch(DIRECT + '/api/conexion', { mode: 'no-cors', cache: 'no-store', signal: ctl.signal })
        .then(function () { return true; }, function () { return false; })
        .then(function (ok) {
          clearTimeout(timer);
          base = ok ? DIRECT : RELAY;
          try { sessionStorage.setItem(KEY, ok ? 'directa' : 'render'); } catch (e) { /* sin almacenamiento */ }
        });
    }
    return ready;
  }
  function path(url) {
    url = String(url);
    return url.indexOf(DIRECT + '/') === 0 ? url.slice(DIRECT.length) : url.indexOf(RELAY + '/') === 0 ? url.slice(RELAY.length) : '';
  }
  window.fetch = function (input, options) {
    var rest = typeof input === 'string' || input instanceof URL ? path(input) : '';
    return rest ? choose().then(function () { return nativeFetch(base + rest, options); }) : nativeFetch(input, options);
  };
  // Los sockets se vuelven a conectar solos: si el primero falla, el siguiente ya usa la vía elegida.
  window.WebSocket = new Proxy(NativeSocket, {
    construct: function (Target, args) {
      var rest = path(String(args[0]).replace(/^ws/, 'http'));
      if (rest) { args = Array.prototype.slice.call(args); args[0] = base.replace(/^http/, 'ws') + rest; }
      return Reflect.construct(Target, args);
    }
  });
  choose();
})();
