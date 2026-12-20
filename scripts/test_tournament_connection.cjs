// Red bloqueada: Cloudflare apunta a una dirección que no contesta (se queda colgado, como pasa de verdad) y se usa Render.
// Prueba la elección de conexión con los archivos locales bajo el origen de la web. No escribe nada en el servidor.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const { chromium } = createRequire(path.join(root, 'worker/tournaments/package.json'))('playwright-core');
const origin = 'https://apejupo.com', direct = 'https://apejupo-torneos.chessrival-worker.workers.dev', relay = 'https://apejupo-conexion.onrender.com';
(async () => {
  await Promise.all([false, true].map(async blocked => {
    const browser = await chromium.launch({ channel: 'msedge', headless: true, args: blocked ? ['--host-resolver-rules=MAP ' + new URL(direct).hostname + ' 10.255.255.1'] : [] });
    try {
      const context = await browser.newContext({ viewport: { width: blocked ? 390 : 1280, height: 1000 } });
      const hits = { direct: 0, relay: 0, writes: 0 }, sockets = [], errors = [];
      await context.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin === direct || url.origin === relay) {
          const viaRelay = url.origin === relay; hits[viaRelay ? 'relay' : 'direct']++;
          if (url.pathname === '/api/cuentas/entrar' && req.method() === 'POST') { hits.writes++; return route.fulfill({ status: 503, json: { error: 'Prueba' }, headers: { 'Access-Control-Allow-Origin': origin } }); }
          if (req.method() === 'POST') return route.abort();
          return route.continue();
        }
        if (url.origin !== origin) return route.fulfill({ json: {} });
        const file = path.resolve(root, '.' + url.pathname);
        if (url.pathname === '/js/analytics.js' ) return route.fulfill({ contentType: 'application/javascript', body: '' });
        if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
        return route.fulfill({ body: fs.readFileSync(file), contentType: { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream' });
      });
      const page = await context.newPage(); let states = 0;
      page.on('pageerror', e => errors.push(e.message));
      page.on('websocket', s => { sockets.push(s.url()); s.on('framereceived', ({ payload }) => { try { if (JSON.parse(String(payload)).type === 'state') states++; } catch {} }); });
      await page.goto(origin + '/jugar-torneo.html', { waitUntil: 'domcontentloaded' });
      await page.locator('.to-event').first().waitFor({ state: 'visible', timeout: 30000 });
      const status = await page.evaluate(async () => {
        const src = performance.getEntriesByType('resource').map(r => r.name).find(n => n.includes('/js/cuenta.js')) || './js/cuenta.js';
        try { await (await import(src)).api('entrar', { login: 'prueba-local', password: 'no-se-envia' }); } catch (e) { return e.status; }
      });
      assert.equal(status, 503); assert.equal(hits.writes, 1, 'una escritura no se repite');
      const room = await page.locator('.to-event-actions a').first().getAttribute('href');
      await page.goto(origin + '/' + room, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.getElementById('to-title').textContent.trim().length > 0, null, { timeout: 30000 });
      for (let i = 0; i < 50 && !states; i++) await page.waitForTimeout(200);
      assert.ok(states > 0, 'estado por WebSocket');
      const used = sockets.filter(u => u.includes('/api/tournaments/')).at(-1);
      assert.ok(used.startsWith((blocked ? relay : direct).replace('https', 'wss')), used);
      if (!blocked) assert.equal(hits.relay, 0);
      // Primera visita directa a la sala: el socket colgado se cierra y se reintenta enseguida.
      await page.evaluate(() => sessionStorage.clear()); states = 0; const began = Date.now();
      const fresh = await context.newPage(); let opened = 0;
      fresh.on('websocket', s => s.on('framereceived', ({ payload }) => { try { if (JSON.parse(String(payload)).type === 'state') opened ||= Date.now() - began; } catch {} }));
      await fresh.goto(origin + '/' + room, { waitUntil: 'domcontentloaded' });
      for (let i = 0; i < 100 && !opened; i++) await fresh.waitForTimeout(150);
      assert.ok(opened && opened < 12000, 'sala en la primera visita: ' + opened); console.log('primera visita', blocked ? 'bloqueada' : 'directa', opened + ' ms');
      assert.deepEqual(errors, []);
      console.log('OK', blocked ? 'Cloudflare bloqueado: usa Render' : 'directo a Cloudflare: listado y sala', JSON.stringify(hits));
      await context.close();
    } finally { await browser.close(); }
  }));
})().catch(e => { console.error(e); process.exitCode = 1; });
