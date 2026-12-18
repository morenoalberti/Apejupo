// Match por tramos de principio a fin con dos cuentas de prueba (servidores locales: web 8080 y torneos 8789).
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{createRequire}=require('node:module');
const root=path.resolve(__dirname,'..'),out=path.join(root,'build/match-tramos-qa');fs.mkdirSync(out,{recursive:true});
const {chromium}=createRequire(path.join(root,'worker/tournaments/package.json'))('playwright-core');
const API='http://127.0.0.1:8789',WEB='http://localhost:8080',tail=Math.random().toString(36).slice(2,7);
const call=async(p,data={},session)=>{const r=await fetch(API+p,{method:'POST',headers:{Origin:WEB,'Content-Type':'application/json',...(session?{Authorization:'Bearer '+session}:{})},body:JSON.stringify(data)});const b=await r.json();assert.ok(r.ok,JSON.stringify(b));return b;};
const account=async nick=>{const r=await call('/api/cuentas/registro',{nick,email:nick.toLowerCase()+'@example.com',password:'clave-segura-1'});await call('/api/cuentas/confirmar',{token:new URL(r.enlace).searchParams.get('confirmar')});return r;};
(async()=>{
  const A=await account('TramA'+tail),B=await account('TramB'+tail),browser=await chromium.launch({channel:'msedge',headless:true}),errors=[];
  const open=async(u,lang,viewport,url)=>{const c=await browser.newContext({viewport});await c.addInitScript(([s,l])=>{localStorage.setItem('apejupoSesion',s);localStorage.setItem('apejupo-idioma',l);},[u.session,lang]);const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(WEB+url);return p;};
  try{
    const b=await open(B,'en',{width:390,height:844},'/elo.html');
    const a=await open(A,'es',{width:1280,height:950},'/match-tramos.html');
    await a.locator('#rt-conn.online').waitFor();
    assert.equal(await a.locator('#rt-segs li').count(),3);
    await a.click('#rt-seg-add');assert.equal(await a.locator('#rt-segs li').count(),4);
    await a.locator('.rt-seg-del').nth(3).click();await a.locator('.rt-seg-del').nth(2).click();
    const set=async(i,v)=>{for(let k=0;k<3;k++)await a.locator(`#rt-segs li:nth-child(${i}) input`).nth(k).fill(String(v[k]));};
    await set(1,[1,7,4]);await set(2,[1,3,1]);
    assert.match(await a.textContent('#rt-seg-total'),/2 min/);
    await a.screenshot({path:path.join(out,'pagina.png')});
    await a.setViewportSize({width:320,height:800});
    assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'sin desbordar a 320 px');
    await a.screenshot({path:path.join(out,'pagina-320.png')});await a.setViewportSize({width:1280,height:950});
    await b.waitForTimeout(1500);
    await a.fill('#rt-nick',B.user.nick);await a.check('input[value=w]',{force:true});await a.click('#rt-send');
    await b.locator('#rt-dialog[open]').waitFor();await b.waitForTimeout(1000);await b.screenshot({path:path.join(out,'reto-movil-en.png')});
    console.log('Aviso (en):',(await b.innerText('#rt-dialog')).replace(/\n+/g,' | '));console.log('Espera:',await a.innerText('#rt-wait-detail'));
    await b.click('#rt-yes');
    await Promise.all([a,b].map(p=>p.locator('#to-seg-clock:not([hidden])').waitFor({timeout:30000})));
    await a.waitForTimeout(1500);
    assert.match(await a.innerText('#to-player-bottom'),/7:0|6:5/);
    await a.screenshot({path:path.join(out,'sala.png')});await b.screenshot({path:path.join(out,'sala-movil-en.png'),fullPage:true});
    const resign=async p=>{const g=await p.evaluate(()=>new Promise(ok=>{const id=new URL(location).searchParams.get('id'),ws=new WebSocket('ws://127.0.0.1:8789/api/tournaments/'+id+'/socket');ws.onopen=()=>ws.send(JSON.stringify({type:'hello',token:localStorage.getItem('apejupoTorneoJugador:'+id)}));ws.onmessage=e=>{if(e.data==='pong')return;const m=JSON.parse(e.data);if(m.type==='state'){ws.send(JSON.stringify({type:'resign',game:m.game.id}));setTimeout(()=>{ws.close();ok(m.game.id);},500);}};}));return g;};
    // Se agota el tiempo del primer tramo: la partida sigue en juego y cuenta.
    await a.getByText('Última partida del tramo').waitFor({timeout:70000});
    await resign(b);await a.getByText(/El tramo 2 \(3\+1\) empieza en/).waitFor();await a.screenshot({path:path.join(out,'cambio.png')});
    console.log('Cambio (en):',(await b.innerText('#to-round-countdown')).replace(/\n+/g,' '));
    await a.locator('#to-seg-clock:not([hidden])').waitFor({timeout:40000});await a.waitForTimeout(1000);
    assert.match(await a.innerText('#to-player-bottom'),/3:0|2:5/);
    assert.match(await a.innerText('.to-seg-list li:first-child'),/1 – 0/);
    console.log('Panel (en):',(await b.innerText('#to-duel-body')).replace(/\n+/g,' | '));
    await a.getByText('Última partida del tramo').waitFor({timeout:70000});await resign(a);
    await a.getByText('El match termina en empate.').waitFor();await a.locator('#to-rematch').waitFor();
    await a.screenshot({path:path.join(out,'final.png')});
    await a.click('#to-rematch');await b.locator('#rt-dialog[open]').waitFor();
    console.log('Revancha:',(await b.innerText('#rt-dialog')).replace(/\n+/g,' | '));await b.click('#rt-no');
    assert.deepEqual(errors,[]);console.log('OK');
  }finally{await browser.close();for(const u of [A,B])await call('/api/cuentas/borrar',{password:'clave-segura-1'},u.session).catch(()=>{});}
})().catch(e=>{console.error(e);process.exitCode=1;});
