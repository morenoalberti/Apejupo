// Pruebas aisladas: los estados de torneo se generan en memoria y no se llama a producción.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const { chromium } = createRequire(path.join(root, 'worker/tournaments/package.json'))('playwright-core');
const output = path.join(root, 'build/torneo-rondas-qa');
const server = http.createServer((req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (err, body) => {
    res.writeHead(err ? 404 : 200, { 'Content-Type': { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.png':'image/png', '.svg':'image/svg+xml' }[path.extname(file)] || 'application/octet-stream' });
    res.end(err ? '' : body);
  });
});
(async () => {
  const core = await import(pathToFileURL(path.join(root, 'worker/tournaments/src/core.js')));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ channel:'msedge', headless:true });
  fs.mkdirSync(output, { recursive:true });
  try {
    for (const width of [320, 390, 1280]) {
      const context = await browser.newContext({ viewport:{ width, height:800 }, colorScheme:'dark' });
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/js/analytics.js') return route.fulfill({ body:'', contentType:'text/javascript' });
        if (url.pathname === '/js/torneo-config.js') return route.fulfill({ body:'window.APEJUPO_TORNEOS_API='+JSON.stringify(origin), contentType:'text/javascript' });
        if (url.pathname.startsWith('/api/')) return route.fulfill({ json:{ tournaments:[], keyRequired:false } });
        if (url.pathname.includes('/stockfish/')) return route.fulfill({ body:'self.onmessage=()=>{}', contentType:'text/javascript' });
        if (url.origin !== origin) return route.fulfill({ body:'' });
        return route.continue();
      });
      await context.addInitScript(() => {
        window.__sockets=[];
        window.WebSocket=class {
          static OPEN=1;
          constructor(){this.readyState=1;window.__sockets.push(this);setTimeout(()=>this.onopen?.(),0);}
          send(){} close(){this.readyState=3;} addEventListener(){}
        };
      });
      const page = await context.newPage(), errors=[];
      page.on('pageerror', e => errors.push(e.message));
      const push = state => page.evaluate(s => window.__sockets[0].onmessage({ data:JSON.stringify(s) }), state);
      const open = async (id, boards=false) => {
        await page.goto(origin+'/jugar-torneo.html?id='+id+(boards ? '&vista=tableros' : ''));
        await page.waitForFunction(()=>window.__sockets[0]?.onmessage);
      };
      const centered = async () => {
        const value = await page.locator('#to-round-countdown > div').evaluate(el => {
          const r=el.getBoundingClientRect();
          return { x:r.x+r.width/2, y:r.y+r.height/2, width:innerWidth, height:innerHeight, font:parseFloat(getComputedStyle(el.querySelector('strong')).fontSize) };
        });
        assert.ok(Math.abs(value.x-value.width/2)<2 && Math.abs(value.y-value.height/2)<2, 'Cuenta atrás centrada en la pantalla');
        assert.ok(value.font>=80, 'Segundos en tamaño grande');
        const overflow=await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1&&el.getBoundingClientRect().width>0).slice(0,12).map(el=>({tag:el.tagName,id:el.id,class:el.className,width:el.getBoundingClientRect().width,right:el.getBoundingClientRect().right})));
        if (overflow.length) await page.screenshot({path:path.join(output,`desbordamiento-${width}.png`)});
        assert.deepEqual(overflow,[],'Sin desbordamiento');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Sin desplazamiento horizontal');
      };
      for (const format of ['swiss','closed','double-closed']) {
        const now = Date.now();
        const t = core.createTournament({ title:'Prueba de conexión y rondas', format, minutes:5, increment:3, rounds:3, capacity:8 }, 'a'.repeat(24), 'host', now);
        for (let i=0;i<4;i++) core.joinTournament(t, 'Jugador '+i, 'token-'+i, now);
        const snap = () => ({ ...core.snapshot(t,null,false,null,Date.now()), revision:++t.revision, online:[t.players[0].id] });
        await open(t.id); await push(snap());
        assert.equal(await page.locator('#to-standings .to-presence.online').count(),1);
        assert.equal(await page.locator('#to-standings .to-presence.offline').count(),3);
        await push({ type:'presence', online:t.players.map(p=>p.id) });
        assert.equal(await page.locator('#to-standings .to-presence.online').count(),4,'Actualización de presencia sin cambiar revisión');
        core.startTournament(t,now);
        await push(snap());
        assert.equal(await page.locator('#to-round-countdown').isVisible(),false);
        // Completar también las revanchas que nacen dentro de la primera ronda.
        while (t.status==='playing') {
          const g=t.games.find(g=>!g.result&&!g.bye);
          assert.ok(g);
          core.act(t,g.white,false,{type:'resign',game:g.id},now+1000);
        }
        assert.equal(t.status,'between');
        const between=snap();
        await push(between);
        await centered();
        assert.match(await page.locator('#to-round-countdown-label').textContent(),/ronda 2/);
        const first=Number(await page.locator('#to-round-countdown-value').textContent());
        await page.waitForTimeout(1100);
        assert.ok(Number(await page.locator('#to-round-countdown-value').textContent())<first,'Los segundos avanzan');
        await page.screenshot({path:path.join(output,`${format}-cuenta-${width}.png`)});
        await open(t.id,true); await push(between); await centered();
        const previous=t.games.filter(g=>g.round===1&&!g.bye).map(g=>g.id);
        assert.equal(await page.locator('#to-boards-grid > button').count(),previous.length,'Terminadas visibles hasta la siguiente ronda');
        await page.locator('#to-boards-grid > button').first().click();
        assert.equal(await page.locator('#to-boards-grid.has-zoom').count(),1);
        core.advance(t,t.nextRoundAt);
        assert.equal(t.round,2);
        const next=snap();
        // Incluso si el servidor conserva posiciones antiguas, solo se pinta la ronda actual.
        for (const g of next.games) if (g.round===1) g.fen=between.games.find(x=>x.id===g.id).fen;
        await push(next);
        assert.equal(await page.locator('#to-round-countdown').isVisible(),false,'Desaparece al empezar');
        const shown=await page.locator('#to-boards-grid > button').evaluateAll(nodes=>nodes.map(n=>n.dataset.watch));
        assert.deepEqual(shown,next.games.filter(g=>g.round===2&&!g.bye&&g.fen).map(g=>g.id));
        assert.ok(shown.every(id=>!previous.includes(id)),'Ningún tablero anterior');
        assert.equal(await page.locator('#to-boards-grid.has-zoom').count(),0,'Se cierra la ampliación anterior');
        // Reconexionar o recibir otra vez el estado conserva únicamente la nueva ronda.
        await push(next);
        assert.equal(await page.locator('#to-boards-grid > button').count(),shown.length);
        await page.screenshot({path:path.join(output,`${format}-ronda-2-${width}.png`)});
        await push({...between,revision:next.revision+1,mode:'presencial',nextRoundAt:null});
        assert.equal(await page.locator('#to-round-countdown').isVisible(),false,'Presencial sin contador automático');
        await push({...between,revision:next.revision+2,status:'finished'});
        assert.equal(await page.locator('#to-round-countdown').isVisible(),false,'Finalizado sin contador');
      }
      assert.deepEqual(errors,[]);
      await context.close();
      console.log(`OK ${width}px: conexión, suizo, Round-Robin y doble vuelta, contador y sustitución de ronda`);
    }
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
