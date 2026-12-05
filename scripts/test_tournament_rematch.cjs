// Reproduce la última revancha de un Round-Robin de cinco jugadores sin acceder a producción.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {createRequire}=require('node:module');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..');
const {chromium,webkit}=createRequire(path.join(root,'worker/tournaments/package.json'))('playwright-core');
const server=http.createServer((req,res)=>{
  const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
  if(!file.startsWith(root+path.sep))return res.writeHead(403).end();
  fs.readFile(file,(error,body)=>{res.writeHead(error?404:200,{'Content-Type':{'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml'}[path.extname(file)]||'application/octet-stream'});res.end(error?'':body);});
});
(async()=>{
  const core=await import(pathToFileURL(path.join(root,'worker/tournaments/src/core.js')));
  const t=core.createTournament({title:'Última revancha de prueba',format:'double-closed',minutes:3,increment:2,capacity:8},'a'.repeat(24),'host',Date.now());
  let now=Date.now();
  for(let i=0;i<5;i++)core.joinTournament(t,'Jugador '+i,'token-'+i,now);
  core.startTournament(t,now);
  while(t.round<t.rounds){
    while(t.status==='playing'){
      const g=t.games.find(g=>!g.bye&&!g.result);
      core.act(t,g.white,false,{type:'resign',game:g.id},++now);
    }
    now=t.nextRoundAt;core.advance(t,now);
  }
  const first=t.games.find(g=>g.round===t.round&&!g.bye&&!g.result),me=first.white;
  const before=core.snapshot(t,me,false,first.id,now);
  core.act(t,first.black,false,{type:'resign',game:first.id},++now);
  const last=t.games.find(g=>g.rematch===first.id);
  while(t.games.some(g=>!g.bye&&!g.result&&g.id!==last.id)){
    const g=t.games.find(g=>!g.bye&&!g.result&&g.id!==last.id);
    core.act(t,g.white,false,{type:'resign',game:g.id},++now);
  }
  assert.equal(t.status,'playing');assert.equal(t.finishedAt,null);assert.equal(t.endsAt,null);
  assert.deepEqual(t.games.filter(g=>!g.bye&&!g.result).map(g=>g.id),[last.id]);
  const live=core.snapshot(t,me,false,null,now),pinned=core.snapshot(t,me,false,first.id,now);
  const pointsBefore=live.standings.find(p=>p.id===last.white).points;
  core.act(t,last.black,false,{type:'resign',game:last.id},++now);
  assert.equal(t.status,'finished');assert.equal(t.finishedAt,now);
  const final=core.snapshot(t,me,false,last.id,now);
  assert.equal(final.standings.find(p=>p.id===last.white).points,pointsBefore+1,'La última revancha suma a la clasificación');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const engines=[['Chromium',chromium,{channel:'msedge'}]];
  const wk=[webkit.executablePath(),path.join(root,'build/browser-check/webkit-test/Playwright.exe')].find(p=>fs.existsSync(p));
  if(wk)engines.push(['WebKit',webkit,{executablePath:wk}]);
  for(const [name,runner,options] of engines){
    const browser=await runner.launch({...options,headless:true});
    try{
      for(const scenario of ['reconexion','misma-ronda']){
        const context=await browser.newContext({viewport:{width:1280,height:900}}),errors=[];
        await context.route('**/*',route=>{
          const url=new URL(route.request().url());
          if(url.pathname==='/js/analytics.js')return route.fulfill({body:'',contentType:'text/javascript'});
          if(url.pathname==='/js/torneo-config.js')return route.fulfill({body:'window.APEJUPO_TORNEOS_API='+JSON.stringify(origin),contentType:'text/javascript'});
          if(url.pathname.startsWith('/api/'))return route.fulfill({json:{tournaments:[],keyRequired:false}});
          if(url.origin!==origin)return route.fulfill({body:''});
          return route.continue();
        });
        await context.addInitScript(()=>{
          window.__sockets=[];window.__sent=[];window.__frames={};
          window.WebSocket=class{
            static OPEN=1;
            constructor(){this.readyState=1;window.__sockets.push(this);setTimeout(()=>this.onopen?.(),0);}
            send(raw){
              if(raw==='ping')return;
              const m=JSON.parse(raw);window.__sent.push(m);
              if(m.type==='watch'&&window.__frames[m.game])setTimeout(()=>this.onmessage?.({data:JSON.stringify(window.__frames[m.game])}),0);
            }
            close(){this.readyState=3;}addEventListener(){}
          };
        });
        const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
        await page.goto(origin+'/jugar-torneo.html?id='+t.id);
        await page.waitForFunction(()=>window.__sockets[0]?.onmessage);
        await page.evaluate(({live,pinned})=>{window.__frames[live.game.id]=live;window.__frames[pinned.game.id]=pinned;},{live,pinned});
        const push=s=>page.evaluate(s=>window.__sockets[0].onmessage({data:JSON.stringify(s)}),s);
        if(scenario==='misma-ronda'){await push(before);await push(pinned);}else await push(live);
        await page.waitForTimeout(150);
        assert.equal(await page.locator('#to-board').getAttribute('data-result'),null,`${name} ${scenario}: se debe ver la revancha en juego, no el resultado anterior`);
        const watches=await page.evaluate(()=>window.__sent.filter(m=>m.type==='watch').map(m=>m.game));
        assert.ok(!watches.includes(first.id),`${name} ${scenario}: no volver al tablero terminado`);
        if(scenario==='misma-ronda')assert.ok(watches.includes(last.id),'Cambiar automáticamente a la revancha sin cambiar de ronda');
        assert.equal(await page.locator('#to-podium').isVisible(),false,'Sin podio hasta acabar la última partida');
        await push(final);
        assert.equal(await page.locator('#to-podium').isVisible(),true);
        assert.match(await page.locator('#to-standings-title').textContent(),/Clasificación final/);
        assert.deepEqual(errors,[]);
        await context.close();
      }
      console.log(`OK ${name}: última revancha, reconexión, misma ronda y resultado final contabilizado`);
    }finally{await browser.close();}
  }
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
