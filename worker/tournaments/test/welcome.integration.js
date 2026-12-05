// Solo wrangler local con CUENTAS_DESARROLLO=1; no crea datos en producción.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import WebSocket from 'ws';
import { organizerSession } from './organizador.js';
const BASE=process.env.WELCOME_TEST_BASE || 'http://127.0.0.1:8789', ORIGIN='http://127.0.0.1:8087';
assert.ok(['127.0.0.1','localhost'].includes(new URL(BASE).hostname));
test('inicio real por WebSocket: jugadores y espectadores comparten los cinco segundos', {timeout:30000}, async()=>{
  const host=await organizerSession(BASE,ORIGIN), guest=await organizerSession(BASE,ORIGIN);
  const token=()=>randomBytes(32).toString('hex');
  const post=async(path,data,session=host.session)=>{
    const r=await fetch(BASE+'/api/tournaments'+path,{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json',Authorization:'Bearer '+session},body:JSON.stringify(data)});
    assert.ok(r.ok,'Operación local: '+r.status); return r.json();
  };
  const {id}=await post('',{title:'Bienvenida por voz local',format:'swiss',minutes:3,increment:2,rounds:3,capacity:8,hostToken:token()});
  const clients=[];
  const wait=async(c,fn)=>{
    const deadline=Date.now()+10000;
    while(!c.state||!fn(c.state)){assert.ok(Date.now()<deadline,'No llegó el estado esperado');await new Promise(r=>setTimeout(r,25));}
    return c.state;
  };
  const connect=async credentials=>{
    const ws=new WebSocket(BASE.replace('http','ws')+'/api/tournaments/'+id+'/socket',{origin:ORIGIN});
    const c={ws,state:null};clients.push(c);
    ws.on('open',()=>ws.send(JSON.stringify({type:'hello',...credentials})));
    ws.on('message',raw=>{const m=JSON.parse(String(raw));if(m.type==='state')c.state=m;});
    await wait(c,s=>credentials?.session?s.me&&(!credentials.host||s.host):!!s.standings);
    return c;
  };
  try{
    await post('/'+id+'/join',{token:token(),name:host.user.nick});
    await post('/'+id+'/join',{token:token(),name:guest.user.nick},guest.session);
    const owner=await connect({session:host.session,host:true});
    await connect({session:guest.session});await connect();await connect();
    owner.ws.send(JSON.stringify({type:'start'}));
    const pending=await Promise.all(clients.map(c=>wait(c,s=>!!s.launchAt)));
    const launchAt=pending[0].launchAt;
    for(const s of pending){assert.equal(s.launchAt,launchAt);assert.equal(s.status,'waiting');assert.equal(s.games.length,0);assert.ok(launchAt-s.serverNow>0&&launchAt-s.serverNow<=5000);}
    const active=await Promise.all(clients.map(c=>wait(c,s=>s.status==='playing')));
    for(const s of active){assert.equal(s.launchAt,null);assert.equal(s.games.length,1);assert.ok(s.games[0].lastAt>=launchAt);}
  }finally{for(const c of clients)c.ws.close();await post('/'+id+'/delete',{});}
});
