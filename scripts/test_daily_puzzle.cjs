// Navegador aislado: no consulta producción ni genera visitas de analítica.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {createRequire}=require('node:module'),{pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),{chromium,webkit}=createRequire(path.join(root,'worker/tournaments/package.json'))('playwright-core');
const output=path.join(root,'build/reto-diario-qa');fs.mkdirSync(output,{recursive:true});
const server=http.createServer((req,res)=>{const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/^\/$/,'/index.html'));if(!file.startsWith(root+path.sep))return res.writeHead(403).end();fs.readFile(file,(error,data)=>{res.writeHead(error?404:200,{'Content-Type':{'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml'}[path.extname(file)]||'application/octet-stream'});res.end(error?'':data);});});
(async()=>{
 const {dailyPuzzle}=await import(pathToFileURL(path.join(root,'js/reto-diario-core.js'))),{Chess}=await import(pathToFileURL(path.join(root,'assets/chess/chess.js')));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 const engines=[['Chromium',chromium,{channel:'msedge'}],['Chromium-force-dark',chromium,{channel:'msedge',args:['--enable-features=WebContentsForceDark']}]],wk=[webkit.executablePath(),path.join(root,'build/browser-check/webkit-test/Playwright.exe')].find(p=>fs.existsSync(p));
 if(wk)engines.push(['WebKit',webkit,{executablePath:wk}]);
 for(const [name,runner,options] of engines){
  const browser=await runner.launch({...options,headless:true});
  try{
   const context=await browser.newContext({viewport:{width:1280,height:960},colorScheme:'dark'}),errors=[],writes=[];
   const user={id:'a'.repeat(24),nick:'Reto_local',verified:true};let saved=null,failSave=false;const publicNames=[];
   await context.addInitScript(()=>{
    const NativeDate=Date;window.__dailyNow=NativeDate.parse('2026-12-10T12:00:00Z');
    window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[window.__dailyNow]));}static now(){return window.__dailyNow;}};
    localStorage.setItem('apejupo-idioma','es');Object.defineProperty(navigator,'share',{value:undefined,configurable:true});Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.__copied=text;}},configurable:true});
   });
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url()),action=url.pathname.split('/').pop();
    if(url.pathname==='/js/analytics.js')return route.fulfill({body:'',contentType:'text/javascript'});
    if(url.pathname==='/js/torneo-config.js')return route.fulfill({body:'window.APEJUPO_TORNEOS_API='+JSON.stringify(origin),contentType:'text/javascript'});
    if(action==='reto-diario-resueltos')return route.fulfill({json:{day:url.searchParams.get('dia'),solvers:url.searchParams.get('dia')==='2026-12-10'?publicNames:[]}});
    if(action==='reto-diario-publicar'){const body=route.request().postDataJSON();assert.deepEqual(body.moves,dailyPuzzle(body.day).s);assert.match(body.author,/^[a-f0-9]{32}$/);publicNames.push({name:body.name,solvedAt:body.solvedAt});return route.fulfill({json:{day:body.day,name:body.name,solvers:publicNames}});}
    if(action==='yo')return route.fulfill({json:{user}});
    if(action==='reto-diario-guardar'){
     if(failSave)return route.fulfill({status:503,json:{error:'Prueba sin conexión'}});
     const body=route.request().postDataJSON();writes.push(body);assert.equal(route.request().headers().authorization,'Bearer local-session');
     saved={day:body.day,puzzleId:dailyPuzzle(body.day).i,assisted:body.assisted,solvedAt:Date.now()};return route.fulfill({json:{result:saved,total:1}});
    }
    if(action==='reto-diario'){await new Promise(r=>setTimeout(r,80));return route.fulfill({json:{result:saved,total:saved?1:0}});}
    if(url.pathname.startsWith('/api/'))return route.fulfill({json:{tournaments:[],keyRequired:false}});
    if(url.origin!==origin)return route.fulfill({body:''});return route.continue();
   });
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
   const open=async(day='2026-12-10')=>{await page.goto(origin+'/?reto='+day+'#reto-del-dia');await page.locator('#rd-board button').first().waitFor();};
   const clickMove=async(from,to)=>{const tile=page.locator(`[data-square="${from}"]`);if(await tile.getAttribute('aria-pressed')!=='true')await tile.click();await page.locator(`[data-square="${to}"]`).click();};
   await open();const p=dailyPuzzle('2026-12-10');assert.equal(await page.locator('#reto-del-dia').getAttribute('data-puzzle-id'),p.i);
   const boardBefore=await page.locator('#rd-board').boundingBox();
   await page.evaluate(()=>{window.__boardFrames=[];window.__trackingBoard=true;const frame=()=>{if(!window.__trackingBoard)return;const r=document.getElementById('rd-board').getBoundingClientRect();window.__boardFrames.push({x:r.x,y:r.y,width:r.width,height:r.height});requestAnimationFrame(frame);};requestAnimationFrame(frame);});
   const position=async()=>page.locator('#rd-board button').evaluateAll(nodes=>nodes.map(n=>n.dataset.square+':'+n.dataset.piece));
   const before=await position(),chess=new Chess(p.f),wrong=chess.moves({verbose:true}).find(m=>m.from+m.to!==p.s[0]);
   await clickMove(wrong.from,wrong.to);assert.equal(await page.locator('#rd-status.error').count(),1);assert.deepEqual(await position(),before);
   await page.locator('#rd-hint').click();assert.ok(await page.locator('.rd-square.hint').count()>0);
   for(let i=0;i<p.s.length;i+=2){
    const u=p.s[i];await page.waitForFunction(()=>!document.querySelector('#rd-hint').disabled);
    if(i===0){
     const from=await page.locator(`[data-square="${u.slice(0,2)}"]`).boundingBox(),to=await page.locator(`[data-square="${u.slice(2,4)}"]`).boundingBox();
     await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();await page.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:10});await page.mouse.up();
    }else if(i===p.s.length-1){
     const from=page.locator(`[data-square="${u.slice(0,2)}"]`);await from.focus();if(await from.getAttribute('aria-pressed')!=='true')await from.press('Enter');await page.locator(`[data-square="${u.slice(2,4)}"]`).press('Enter');
    }else await clickMove(u.slice(0,2),u.slice(2,4));
   }
   await page.locator('#rd-result').waitFor({state:'visible'});const boardAfter=await page.locator('#rd-board').boundingBox();const frames=await page.evaluate(()=>{window.__trackingBoard=false;return window.__boardFrames;});assert.ok(frames.length>0);for(const sample of [...frames,boardAfter])for(const key of ['x','y','width','height'])assert.ok(Math.abs(sample[key]-boardBefore[key])<.5,`El tablero permanece fijo durante jugadas y resultado: ${key}`);assert.match(await page.locator('#rd-result-detail').textContent(),/con ayuda/);assert.equal(writes.length,0,'El invitado no intenta guardar sin sesión');
   await page.locator('#rd-publish').waitFor({state:'visible'});await page.locator('#rd-public-name').fill('Visitante de prueba');await page.locator('#rd-publish button').click();await page.locator('#rd-published').waitFor({state:'visible'});assert.deepEqual(await page.locator('#rd-solvers .rd-solver-name').allTextContents(),['Visitante de prueba']);assert.match(await page.locator('#rd-solvers time').textContent(),/^\d{2}:\d{2}:\d{2}$/);
   await page.locator('#rd-share').click();assert.match(await page.evaluate(()=>window.__copied),/reto=2026-12-10#reto-del-dia/);
   await page.locator('#rd-replay').click();assert.equal(await page.locator('#rd-result').isVisible(),false);assert.equal(await page.locator('#rd-hint').isEnabled(),true);
   await page.reload();await page.locator('#rd-result').waitFor({state:'visible'});
   failSave=true;
   await page.evaluate(user=>{localStorage.setItem('apejupoSesion','local-session');localStorage.setItem('apejupoCuenta',JSON.stringify(user));dispatchEvent(new CustomEvent('apejupo:cuenta'));},user);
   await page.locator('#rd-save').waitFor({state:'visible'});assert.match(await page.locator('#rd-account-status').textContent(),/reintentarlo/);
   failSave=false;await page.locator('#rd-save').click();await page.waitForFunction(()=>document.querySelector('#rd-account-status').textContent.includes('Resultado guardado en tu cuenta'));
   assert.equal(writes.length,1);assert.deepEqual(writes[0].moves,p.s);assert.equal(writes[0].assisted,true);
   await page.evaluate(()=>{localStorage.removeItem('apejupoSesion');localStorage.removeItem('apejupoCuenta');dispatchEvent(new CustomEvent('apejupo:cuenta'));});
   assert.equal(await page.locator('#rd-result').isVisible(),false,'Salir de la cuenta no muestra su resultado como invitado');
   assert.equal(await page.locator('#rd-solution, #rd-line').count(),0,'El reto no ofrece mostrar la solución');
   const blackDay=Array.from({length:6},(_,i)=>'2026-12-'+String(i+5).padStart(2,'0')).find(day=>new Chess(dailyPuzzle(day).f).turn()==='b');
   assert.ok(blackDay);await open(blackDay);assert.equal(await page.locator('#rd-board button').first().getAttribute('data-square'),'h1');
   await page.evaluate(()=>{window.__dailyNow=Date.parse('2026-12-11T12:00:00Z');document.dispatchEvent(new Event('visibilitychange'));});
   assert.equal(await page.locator('#reto-del-dia').getAttribute('data-day'),blackDay,'Un enlace compartido conserva su reto');
   await page.goto(origin+'/');await page.locator('#rd-board button').first().waitFor();
   await page.evaluate(()=>{window.__dailyNow=Date.parse('2026-12-11T12:00:00Z');document.dispatchEvent(new Event('visibilitychange'));});
   assert.equal(await page.locator('#reto-del-dia').getAttribute('data-day'),'2026-12-11','La portada cambia de reto con el día de Madrid');await page.waitForFunction(()=>document.querySelector('#rd-solvers-count').textContent==='0');assert.equal(await page.locator('#rd-solvers li').count(),0,'El nuevo reto empieza sin los nombres de ayer');
   assert.deepEqual(errors,[]);await context.close();
   for(const width of [320,390,768,1280])for(const theme of ['dark','light']){
    const c=await browser.newContext({viewport:{width,height:960},colorScheme:theme});
    await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.fulfill({body:''}));
    const view=await c.newPage();await view.goto(origin+'/');await view.locator('#rd-board button').first().waitFor();
    const palette=await view.locator('#rd-board').evaluate(board=>{
     const canvas=board.querySelector('.rd-board-bg'),g=canvas?.getContext('2d');
     return {scheme:getComputedStyle(board).colorScheme,supportsAdjust:CSS.supports('forced-color-adjust','none'),adjust:getComputedStyle(board).forcedColorAdjust,squares:[...board.querySelectorAll('button')].map((tile,i)=>({last:tile.classList.contains('last'),dark:tile.classList.contains('dark'),background:getComputedStyle(tile).backgroundColor,pixel:g?[...g.getImageData(i%8*64+32,Math.floor(i/8)*64+32,1,1).data]:null}))};
    });
    assert.equal(palette.scheme,'light only');if(palette.supportsAdjust)assert.equal(palette.adjust,'none');
    for(const tile of palette.squares){assert.equal(tile.background,'rgba(0, 0, 0, 0)');if(!tile.last)assert.deepEqual(tile.pixel,tile.dark?[118,150,86,255]:[238,238,210,255],`${name} ${width}px ${theme}: color de casilla independiente del tema`);}
    assert.equal(await view.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${name} ${width}px ${theme}`);
    await view.locator('#rd-card').screenshot({path:path.join(output,`${name}-tarjeta-${width}-${theme}.png`)});
    await c.close();
   }
   console.log(`OK ${name}: arrastre, teclado, errores, pistas, repetición sin mostrar solución, guardado, sesión, compartir, cambio de día y diseño responsive`);
  }finally{await browser.close();}
 }
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
