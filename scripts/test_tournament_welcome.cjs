// Voz simulada: comprueba tiempos y texto sin llamadas a producción ni servicios de voz.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {createRequire} = require('node:module');
const root = path.resolve(__dirname, '..');
const {chromium,webkit} = createRequire(path.join(root,'worker/tournaments/package.json'))('playwright-core');
const fixture = '<!doctype html><meta charset="utf-8"><div id="welcome" hidden><p data-welcome-text></p><button>Activar voz</button></div><script type="module">import {createTournamentWelcome} from "/js/torneo-bienvenida.js"; window.welcome=createTournamentWelcome(document.querySelector("#welcome"));</script>';
const server = http.createServer((req,res)=>{
  if(req.url==='/test')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(fixture);
  if(req.url==='/js/torneo-bienvenida.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end(fs.readFileSync(path.join(root,'js/torneo-bienvenida.js')));
  res.writeHead(404).end();
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const engines=[['Chromium',chromium,{channel:'msedge'}]];
  const wk=[webkit.executablePath(),path.join(root,'build/browser-check/webkit-test/Playwright.exe')].find(p=>fs.existsSync(p));
  if(wk)engines.push(['WebKit',webkit,{executablePath:wk}]);
  for(const [name,runner,options] of engines){
    const browser=await runner.launch({...options,headless:true});
    try{
      const context=await browser.newContext();
      await context.addInitScript(()=>{
        // El reloj controlado evita que la latencia del navegador consuma los seis segundos de la prueba.
        const fixedNow=Date.now(); Date.now=()=>fixedNow;
        window.__spoken=[];window.__blocked=false;
        Object.defineProperty(navigator,'userActivation',{value:{hasBeenActive:false},configurable:true});
        window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
        Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
          getVoices:()=>[{lang:'es-ES',localService:true,name:'Microsoft Alvaro Online (Natural)'},{lang:'es-ES',localService:true,name:'Microsoft Helena Desktop'},{lang:'es-ES',localService:false,name:'Microsoft Elvira Online (Natural)'}],resume(){},cancel(){},
          speak(u){window.__spoken.push({text:u.text,lang:u.lang,voice:u.voice?.name,rate:u.rate,at:performance.now()});if(window.__blocked)u.onerror?.({error:'not-allowed'});else{u.onstart?.();u.onend?.();}}
        }});
      });
      const page=await context.newPage(),errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      const open=async p=>{await p.goto(origin+'/test');await p.waitForFunction(()=>window.welcome);};
      const state={id:'welcome-1',title:'Abierto de Apejupo II',status:'waiting',mode:'online',format:'swiss',count:4,listed:4,startsAt:Date.now()+60000,launchAt:Date.now()+60000};
      const update=(p,s,left,connected=true)=>p.evaluate(({s,left,connected})=>window.welcome.update(s,connected,(s.launchAt||s.startsAt)-left),{s,left,connected});
      const messages=p=>p.evaluate(()=>window.__spoken.filter(u=>u.text.startsWith('Bienvenidos')));
      await open(page);
      await update(page,state,6000);
      assert.equal((await messages(page)).length,0,'No se anuncia seis segundos antes');
      await page.getByRole('button',{name:'Activar voz'}).click();
      assert.equal(await page.evaluate(()=>window.__spoken.length),0,'Activar no reproduce una prueba');
      assert.equal(await page.getByRole('button').isVisible(),false,'La voz activada no ofrece un botón de prueba');
      assert.equal(await page.locator('#welcome').isVisible(),false,'Con la voz activada desaparece la franja informativa');
      await update(page,state,5000);
      await page.waitForFunction(()=>window.__spoken.length===3);
      const greeting=await page.evaluate(()=>window.__spoken);
      assert.deepEqual(greeting.map(u=>u.text),['Bienvenidos todos al Abierto de Apejupo II.','El torneo comenzará en unos segundos.','Suerte a todos.']);
      assert.ok(greeting[1].at-greeting[0].at>=375,'Pausa de 0,4 segundos después del nombre');
      assert.ok(greeting[2].at-greeting[1].at>=375,'Pausa de 0,4 segundos antes de desear suerte');
      assert.equal(greeting[1].rate,1.05,'La frase del inicio no alarga las palabras');
      const spoken=await messages(page);
      assert.equal(spoken.length,1);
      assert.equal(spoken[0].text,'Bienvenidos todos al Abierto de Apejupo II.');
      assert.equal(spoken[0].lang,'es-ES');assert.equal(spoken[0].voice,'Microsoft Elvira Online (Natural)');
      assert.equal(spoken[0].rate,.92,'Ritmo más pausado');
      for(let i=0;i<5;i++)await update(page,state,4000);
      assert.equal((await messages(page)).length,1,'Solo una vez al recibir actualizaciones');
      const duplicate=await context.newPage();await open(duplicate);
      await update(duplicate,state,4000);await duplicate.locator('body').press('Enter');
      assert.equal((await messages(duplicate)).length,0,'Una sola voz entre varias pestañas');
      await page.reload();await page.waitForFunction(()=>window.welcome);
      await update(page,state,3000);await page.locator('body').press('Enter');
      assert.equal((await messages(page)).length,0,'Recargar no repite la bienvenida');
      // Si cambia la hora antes de comenzar, la nueva hora tiene su propio aviso.
      const later={...state,startsAt:state.startsAt+60000,launchAt:state.launchAt+60000};
      await update(page,later,5000);await page.waitForFunction(()=>window.__spoken.some(u=>u.text.startsWith('Bienvenidos')));
      assert.equal((await messages(page)).length,1);
      // Una llegada tardía, un torneo terminado o uno sin suficientes jugadores no anuncian un inicio falso.
      for(const [id,patch,left,online] of [['late',{},0,true],['few',{count:3,listed:3,launchAt:null},5000,true],['unprepared',{launchAt:null},5000,true],['offline',{},5000,false],['finished',{status:'finished'},5000,true],['challenge',{challenge:true},5000,true],['presencial',{mode:'presencial'},5000,true]]){
        await update(page,{...state,...patch,id},left,online);
      }
      assert.equal((await messages(page)).length,1);
      // Inicio manual: el timestamp del servidor sirve también con dos inscritos.
      const manual={...state,id:'manual',startsAt:null,launchAt:Date.now()+5000,count:2,listed:2};
      await update(page,manual,5000);
      await page.waitForFunction(()=>window.__spoken.filter(u=>u.text.startsWith('Bienvenidos')).length===2);
      await duplicate.close();await page.close();
      // Bloqueo del navegador: conserva texto y botón, permite reintentar dentro de los cinco segundos.
      const blocked=await context.newPage();await open(blocked);
      const retry={...state,id:'retry'};
      await blocked.evaluate(()=>window.__blocked=true);
      await update(blocked,retry,5000);await blocked.getByRole('button').click();
      await blocked.waitForFunction(()=>window.__spoken.length>=1);
      assert.equal((await messages(blocked)).length,1);
      assert.equal(await blocked.getByRole('button').isVisible(),true);
      await update(blocked,retry,4000);
      assert.equal((await messages(blocked)).length,1,'No se reintenta cada 100 ms');
      await blocked.evaluate(()=>window.__blocked=false);
      await blocked.getByRole('button').click();
      await blocked.waitForFunction(()=>window.__spoken.length===2);
      assert.equal((await messages(blocked)).length,2);
      assert.equal(await blocked.getByRole('button').isVisible(),false);
      assert.deepEqual(errors,[]);
      await context.close();
      const unsupported=await browser.newContext();
      await unsupported.addInitScript(()=>Object.defineProperty(window,'speechSynthesis',{value:undefined,configurable:true}));
      const fallback=await unsupported.newPage();await open(fallback);
      await update(fallback,{...state,id:'no-voice'},5000);
      assert.equal(await fallback.getByRole('button').isVisible(),false);
      assert.match(await fallback.locator('p').textContent(),/Bienvenidos todos al Abierto de Apejupo II/);
      await unsupported.close();
      console.log(`OK ${name}: activación sin prueba, voz femenina, tres frases, pausas, cinco segundos, repetición, varias pestañas y bloqueo de audio`);
    }finally{await browser.close();}
  }
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
