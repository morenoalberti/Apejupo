// Orden del listado en la página real con respuestas simuladas; no toca producción.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const { chromium } = createRequire(path.join(root, 'worker/tournaments/package.json'))('playwright-core');
const event = (id, when, status = 'waiting') => ({ id: id.repeat(24), title: 'Torneo ' + id, startsAt: when ? Date.parse(when) : null, status, mode: 'online', format: 'double-closed', minutes: 3, increment: 2, rounds: 2, round: 0, capacity: 32, count: 1, listed: 1, faces: [], top: [], createdAt: Date.now() });
const sample = [event('8', '2026-12-08T21:00:00+01:00'), event('4', '2026-12-04T21:00:00+01:00'), event('f', '2026-12-01T21:00:00+01:00', 'finished')];
sample[2].top = [{ name: 'Manolo_marquez', points: 5.5 }, { name: 'morenoalberti', points: 4 }, { name: 'ACasado', points: 2.5 }];
sample[2].count = sample[2].listed = 4;
const full = [event('a', '2027-01-01T00:00:00+01:00'), event('b', null), event('c', '2026-12-04T21:00:00+01:00'), event('d', '2026-12-04T09:00:00+01:00'), event('e', '2026-12-04T09:00:00+01:00'), event('f', '2026-12-01T12:00:00+01:00', 'finished'), event('7', '2026-12-02T12:00:00+01:00', 'cancelled'), { ...event('9', null), startsAt: 0 }];
const server = http.createServer((req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (error, body) => {
    res.writeHead(error ? 404 : 200, { 'Content-Type': { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream' }); res.end(error ? '' : body);
  });
});
(async () => {
  let browser;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 }, colorScheme: 'dark', timezoneId: 'Europe/Madrid' });
      const admin = width === 1280;
      const user = { id: 'a'.repeat(24), nick: 'Administrador de prueba', verified: true };
      let events = sample, requests = 0, bulkDeletes = 0, individualDeletes = 0;
      if (admin) await page.addInitScript(user => {
        localStorage.setItem('apejupoSesion', 'sesion-de-prueba');
        localStorage.setItem('apejupoCuenta', JSON.stringify(user));
        localStorage.setItem('apejupoAdminCuentas', 'clave-de-prueba');
      }, user);
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/js/analytics.js') return route.fulfill({ contentType: 'application/javascript', body: '' });
        if (url.pathname === '/api/cuentas/yo') return route.fulfill({ json: { user } });
        if (url.pathname === '/api/tournaments/admin/comprobar') return route.fulfill({ json: { ok: admin } });
        if (url.pathname === '/api/tournaments/admin/borrar-finalizados') {
          bulkDeletes++; events = events.filter(t => !['finished', 'cancelled'].includes(t.status));
          return route.fulfill({ json: { ok: true } });
        }
        if (/^\/api\/tournaments\/[a-f0-9]{24}\/delete$/.test(url.pathname)) {
          individualDeletes++; events = events.filter(t => !url.pathname.includes(t.id));
          return route.fulfill({ json: { ok: true } });
        }
        if (/^\/api\/tournaments\/[a-f0-9]{24}$/.test(url.pathname)) return route.fulfill({ json: { finishedAt: Date.parse('2026-12-02T00:30:00+01:00') } });
        if (url.pathname === '/api/tournaments') { requests++; return route.fulfill({ json: { tournaments: events, keyRequired: false } }); }
        if (url.origin === base) return route.continue();
        return route.fulfill({ json: {} });
      });
      const displayed = () => page.locator('.to-event h3').allTextContents();
      await page.goto(base + '/jugar-torneo.html');
      await page.locator('.to-event').first().waitFor();
      assert.deepEqual(await displayed(), ['Torneo 4', 'Torneo 8', 'Torneo f']);
      assert.deepEqual(await page.locator('#to-events h3').allTextContents(), ['Torneo 4', 'Torneo 8']);
      assert.deepEqual(await page.locator('#to-finished-events h3').allTextContents(), ['Torneo f']);
      assert.equal(await page.locator('#to-finished-events .to-ev-date').innerText(), '1 dic 2026');
      const dateAlignedRight = await page.locator('.to-ev-date').evaluate(date => {
        const distance = date.parentElement.getBoundingClientRect().right - date.getBoundingClientRect().right;
        return distance >= 0 && distance <= 11;
      });
      assert.ok(dateAlignedRight);
      assert.equal(await page.locator('#to-finished-heading').innerText(), 'Torneos finalizados');
      assert.equal(await page.locator('#to-finished #to-delete-ended').textContent(), 'Borrar todos los torneos');
      assert.equal(await page.locator('#to-delete-ended').isVisible(), admin);
      const sections = await page.locator('#to-lobby, #to-finished').evaluateAll(nodes => nodes.map(n => {
        const { top, bottom } = n.getBoundingClientRect(); return { top, bottom };
      }));
      assert.ok(sections[1].top > sections[0].bottom);
      assert.equal(await page.locator('.to-ev-meta').nth(0).innerText(), 'Round-Robin D. V · Viernes 4 de Dic., 21:00 h.');
      assert.match(await page.locator('.to-ev-meta').nth(1).innerText(), /Martes 8 de Dic\., 21:00 h\./);
      assert.equal(await page.locator('.to-ev-winner, .to-ev-rest').count(), 0);
      assert.deepEqual(await page.locator('.to-podium-player b').allTextContents(), sample[2].top.map(p => p.name));
      const steps = await page.locator('.to-podium-step').evaluateAll(nodes => nodes.map(node => {
        const { x, y, bottom } = node.getBoundingClientRect(); return { x, y, bottom };
      }));
      assert.ok(steps[1].x < steps[0].x && steps[0].x < steps[2].x);
      assert.ok(steps[0].y < steps[1].y && steps[1].y < steps[2].y);
      assert.ok(steps.every(step => step.bottom === steps[0].bottom));
      fs.mkdirSync(path.join(root, 'build/torneos-orden-qa'), { recursive: true });
      await page.screenshot({ path: path.join(root, `build/torneos-orden-qa/listado-${width}.png`), fullPage: true });
      events = full; await page.locator('#to-refresh').click();
      await page.waitForFunction(() => document.querySelectorAll('.to-event').length === 8);
      assert.deepEqual(await displayed(), ['Torneo d', 'Torneo e', 'Torneo c', 'Torneo a', 'Torneo b', 'Torneo 9', 'Torneo 7', 'Torneo f']);
      // Editar la fecha y actualizar debe volver a ordenar el listado.
      events = full.map(t => t.id.startsWith('a') ? { ...t, startsAt: Date.parse('2026-12-03T08:00:00+01:00') } : t);
      await page.locator('#to-refresh').click();
      await page.waitForFunction(() => document.querySelector('.to-event h3')?.textContent === 'Torneo a');
      assert.equal((await displayed())[0], 'Torneo a'); assert.ok(requests >= 3);
      if (admin) {
        // El borrado individual también funciona desde la nueva sección, solo contra la API simulada.
        await page.locator('#to-finished-events [data-delete]').first().click();
        await page.locator('#to-confirm-yes').click();
        await page.waitForFunction(() => document.querySelectorAll('#to-finished-events .to-event').length === 1);
        assert.equal(individualDeletes, 1);
        assert.equal(await page.locator('#to-events .to-event').count(), 6);
        await page.locator('#to-delete-ended').click();
        await page.locator('#to-confirm-no').click();
        assert.equal(bulkDeletes, 0);
        await page.locator('#to-delete-ended').click();
        await page.locator('#to-confirm-yes').click();
        await page.waitForFunction(() => document.getElementById('to-finished').hidden);
        assert.equal(bulkDeletes, 1);
        assert.equal(await page.locator('#to-events .to-event').count(), 6);
      }
      events = [{ ...sample[2], startsAt: null }]; await page.locator('#to-refresh').click();
      await page.waitForFunction(() => document.querySelectorAll('#to-events .to-event').length === 0 && !document.getElementById('to-finished').hidden);
      assert.equal(await page.locator('#to-finished-events .to-event').count(), 1);
      await page.waitForFunction(() => document.querySelector('#to-finished-events .to-ev-date')?.textContent === '2 dic 2026');
      // La fecha recuperada de un torneo manual también determina su posición.
      events = [{ ...sample[2], startsAt: null, finishedAt: null, createdAt: Date.parse('2026-12-05T12:00:00+01:00') }, event('6', '2026-12-03T21:00:00+01:00', 'finished')];
      await page.locator('#to-refresh').click();
      await page.waitForFunction(() => document.querySelectorAll('#to-finished-events .to-event').length === 2 && document.querySelector('#to-finished-events [data-tournament-id^="f"] .to-ev-date')?.textContent === '2 dic 2026');
      assert.deepEqual(await page.locator('#to-finished-events h3').allTextContents(), ['Torneo 6', 'Torneo f']);
      events = [{ ...sample[2], startsAt: null, finishedAt: Date.parse('2026-12-04T22:00:00+01:00') }, event('6', '2026-12-03T21:00:00+01:00', 'finished')];
      await page.locator('#to-refresh').click();
      await page.waitForFunction(() => document.querySelector('#to-finished-events .to-ev-date')?.textContent === '4 dic 2026');
      assert.deepEqual(await page.locator('#to-finished-events h3').allTextContents(), ['Torneo f', 'Torneo 6']);
      events = []; await page.locator('#to-refresh').click();
      await page.waitForFunction(() => document.getElementById('to-finished').hidden);
      assert.equal(await page.locator('.to-event').count(), 0);
      assert.deepEqual(errors, []); await page.close();
      console.log(`OK ${width}px: fechas, podio, sección de finalizados, permisos, borrado simulado y listas vacías`);
    }
  } finally { if (browser) await browser.close(); if (server.listening) await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
