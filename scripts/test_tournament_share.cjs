// Prueba del cartel y del PNG realmente copiado, con torneos simulados y sin escribir en producción.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const { chromium } = createRequire(path.join(root, 'worker/tournaments/package.json'))('playwright-core');
const output = path.join(root, 'build/torneos-compartir-qa');
const tournaments = [
  { id: 'a'.repeat(24), title: 'Abierto de Apejupo I', status: 'waiting', mode: 'online', format: 'double-closed', minutes: 3, increment: 2, rounds: 0, capacity: 32, listed: 1, count: 1, startsAt: Date.parse('2026-12-04T21:00:00+01:00'), tiebreaks: ['de', 'sb', 'win', 'koya'], scoring: '1' },
  { id: 'b'.repeat(24), title: 'Arena con un nombre muy largo para comprobar todos los datos del cartel', status: 'waiting', mode: 'presencial', format: 'arena', minutes: 5, increment: 3, duration: 60, rounds: 0, capacity: 128, listed: 12, count: 12, startsAt: null, locked: true }
];
const server = http.createServer((req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (error, body) => {
    res.writeHead(error ? 404 : 200, { 'Content-Type': { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream' });
    res.end(error ? '' : body);
  });
});
(async () => {
  let browser;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    fs.mkdirSync(output, { recursive: true });
    for (const width of [1280, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/Madrid', permissions: ['clipboard-read', 'clipboard-write'] });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/js/analytics.js') return route.fulfill({ contentType: 'application/javascript', body: '' });
        if (url.pathname === '/api/tournaments') return route.fulfill({ json: { tournaments, keyRequired: false } });
        if (url.origin === base) return route.continue();
        return route.fulfill({ json: {} });
      });
      await page.goto(base + '/jugar-torneo.html');
      await page.locator('.to-ev-share').first().click();
      await page.waitForFunction(() => document.getElementById('to-share-copy')?.disabled === false);
      const image = page.locator('#to-share-image');
      const alt = await image.getAttribute('alt');
      for (const value of ['Torneo semanal Apejupo', 'Abierto de Apejupo I', 'VIERNES', '4 de diciembre de 2026', '21:00', '3 min + 2 s/jugada', '1 inscrito / 32 plazas', 'Round-Robin', 'Sonneborn-Berger']) assert.ok(alt.includes(value), value);
      assert.equal(await page.locator('#to-share-link, #to-share-dialog a[href^="https:"]').count(), 0);
      const blobBytes = await image.evaluate(async img => [...new Uint8Array(await (await fetch(img.src)).arrayBuffer())]);
      if (width === 1280) fs.writeFileSync(path.join(output, 'cartel.png'), Buffer.from(blobBytes));
      await page.screenshot({ path: path.join(output, `dialogo-${width}.png`) });
      await page.locator('#to-share-copy').click();
      await page.waitForFunction(() => document.getElementById('to-share-status').textContent.includes('Imagen copiada'));
      // Compara los píxeles del PNG del portapapeles con los de la vista previa, incluso si el navegador lo recodifica.
      const sameImage = await page.evaluate(async () => {
        const preview = await (await fetch(document.getElementById('to-share-image').src)).blob();
        const items = await navigator.clipboard.read();
        const copied = await items.find(item => item.types.includes('image/png')).getType('image/png');
        const fingerprint = async blob => {
          const bitmap = await createImageBitmap(blob), canvas = document.createElement('canvas');
          canvas.width = bitmap.width; canvas.height = bitmap.height;
          const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0); bitmap.close();
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          return { width: canvas.width, height: canvas.height, hash: [...new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))].join(',') };
        };
        return { preview: await fingerprint(preview), copied: await fingerprint(copied), types: items.map(item => [...item.types]) };
      });
      assert.deepEqual(sameImage.preview, sameImage.copied);
      assert.deepEqual(sameImage.types, [['image/png']]);
      assert.equal(sameImage.preview.width, 1080);
      await page.keyboard.press('Escape');
      await page.locator('.to-ev-share').nth(1).click();
      await page.waitForFunction(() => document.getElementById('to-share-copy')?.disabled === false);
      const manualAlt = await image.getAttribute('alt');
      for (const value of ['A cargo del organizador', 'Presencial', '1 h', 'Inscripción con clave', '12 inscritos / 128 plazas']) assert.ok(manualAlt.includes(value), value);
      assert.equal(await page.locator('#to-share-copy').textContent(), 'Copiar');
      // Si se deniega copiar, no se afirma que se ha copiado y se ofrece el mismo PNG como descarga.
      await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: () => Promise.reject(new Error('Permiso denegado')) } }));
      await page.locator('#to-share-copy').click();
      await page.locator('#to-share-download').waitFor({ state: 'visible' });
      assert.match(await page.locator('#to-share-status').textContent(), /No se pudo copiar/);
      assert.equal(await page.locator('#to-share-download').getAttribute('href'), await image.getAttribute('src'));
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`OK ${width}px: cartel con día y datos, PNG idéntico en portapapeles, reapertura y permiso denegado`);
    }
  } finally { if (browser) await browser.close(); if (server.listening) await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
