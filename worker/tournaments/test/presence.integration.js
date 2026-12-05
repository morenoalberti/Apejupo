// Requiere wrangler dev local con CUENTAS_DESARROLLO=1. No usa producción.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import WebSocket from 'ws';
import { organizerSession } from './organizador.js';

const BASE=process.env.PRESENCE_TEST_BASE || 'http://127.0.0.1:8789';
const ORIGIN='http://127.0.0.1:8087';
assert.ok(['127.0.0.1','localhost'].includes(new URL(BASE).hostname));
test('presencia: entrada, varias pestañas, cierre, reconexión y espectador', {timeout:30000}, async()=>{
  const account=await organizerSession(BASE,ORIGIN), token=randomBytes(32).toString('hex');
  const api=(path,data)=>fetch(BASE+'/api/tournaments'+path,{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json',Authorization:'Bearer '+account.session},body:JSON.stringify(data)});
  const created=await api('',{title:'Prueba de presencia local',format:'swiss',minutes:5,increment:3,rounds:3,capacity:8,hostToken:randomBytes(32).toString('hex')});
  assert.equal(created.status,201);
  const {id}=await created.json(), sockets=[];
  try {
    const joined=await api('/'+id+'/join',{token,name:account.user.nick});
    assert.equal(joined.status,201);
    const {playerId}=await joined.json();
    const connect=credentials=>new Promise((resolve,reject)=>{
      const ws=new WebSocket(BASE.replace('http','ws')+'/api/tournaments/'+id+'/socket',{origin:ORIGIN});
      const client={ws,online:[],messages:[]}; sockets.push(client);
      const timer=setTimeout(()=>reject(new Error('No llegó hello')),5000);
      ws.on('error',reject);
      ws.on('open',()=>ws.send(JSON.stringify({type:'hello',...credentials})));
      ws.on('message',data=>{
        const m=JSON.parse(String(data)); client.messages.push(m);
        if (m.online) client.online=m.online;
        if (m.type==='state' && (credentials?.token ? m.me===playerId : true)) {clearTimeout(timer);resolve(client);}
      });
    });
    const wait=async(client,predicate)=>{
      const deadline=Date.now()+5000;
      while (!predicate(client)) {assert.ok(Date.now()<deadline,'No llegó el cambio de presencia');await new Promise(r=>setTimeout(r,25));}
    };
    const spectator=await connect();
    assert.deepEqual(spectator.online,[],'Un espectador no representa al jugador');
    const first=await connect({token});
    await wait(spectator,c=>c.online.includes(playerId));
    const duplicate=await connect({token});
    first.ws.close();
    duplicate.ws.send(JSON.stringify({type:'presence'}));
    await wait(duplicate,c=>c.messages.some(m=>m.type==='presence'));
    assert.deepEqual(duplicate.online,[playerId],'Otra pestaña mantiene la conexión');
    duplicate.ws.close();
    await wait(spectator,c=>!c.online.includes(playerId));
    const resumed=await connect({token});
    await wait(spectator,c=>c.online.includes(playerId));
    assert.deepEqual(resumed.online,[playerId]);
    const byAccount=await connect({session:account.session});
    resumed.ws.close();
    byAccount.ws.send(JSON.stringify({type:'presence'}));
    await wait(byAccount,c=>c.messages.some(m=>m.type==='presence'));
    assert.deepEqual(byAccount.online,[playerId],'La sesión de cuenta recupera la presencia');
    byAccount.ws.close();
    await wait(spectator,c=>c.online.length===0);
    assert.ok(spectator.messages.every(m=>!JSON.stringify(m).includes(token)),'No se exponen credenciales');
  } finally {for(const c of sockets)c.ws.close();await api('/'+id+'/delete',{});}
});
