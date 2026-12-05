// Requiere wrangler local con CUENTAS_DESARROLLO=1; no accede a producción.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import WebSocket from 'ws';
const BASE=process.env.USERS_TEST_BASE||'http://127.0.0.1:8789',ORIGIN='http://127.0.0.1:8087';
assert.ok(['localhost','127.0.0.1'].includes(new URL(BASE).hostname));
test('directorio público: todos los nicks, presencia real, varias pestañas y solo datos públicos', {timeout:30000}, async()=>{
  const suffix=randomBytes(4).toString('hex'),clients=[];
  const post=async(path,data)=>{const r=await fetch(BASE+'/api/cuentas/'+path,{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json'},body:JSON.stringify(data)});assert.ok(r.ok);return r.json();};
  const registered=[];
  for(const name of ['Conectado','Pendiente'])registered.push(await post('registro',{nick:name+suffix,email:name.toLowerCase()+suffix+'@usuarios.local',password:'clave-local-de-prueba'}));
  const [a,b]=registered;
  assert.ok(a.enlace);assert.ok(b.enlace);
  await post('confirmar',{token:new URL(a.enlace).searchParams.get('confirmar')});
  const jpeg=new Uint8Array([0xff,0xd8,0xff,0xe0,0,16,74,70,73,70,0,1,1,0,0,1,0,1,0,0,0xff,0xd9]);
  const upload=await fetch(BASE+'/api/cuentas/foto',{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'image/jpeg',Authorization:'Bearer '+a.session},body:jpeg});
  assert.equal(upload.status,200);const withPhoto=(await upload.json()).user;
  const list=async()=>{
    const r=await fetch(BASE+'/api/retos/jugadores',{headers:{Origin:ORIGIN}});
    assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
    const d=await r.json();
    assert.ok(d.players.every(p=>JSON.stringify(Object.keys(p).sort())===JSON.stringify(['nick','online','photo'])));
    assert.ok(!JSON.stringify(d).includes('@usuarios.local'));return d.players;
  };
  const find=(rows,user)=>rows.find(p=>p.nick===user.user.nick);
  const connect=()=>new Promise((resolve,reject)=>{
    const ws=new WebSocket(BASE.replace('http','ws')+'/api/retos/socket',{origin:ORIGIN});clients.push(ws);
    const timer=setTimeout(()=>reject(new Error('No llegó el saludo')),5000);
    ws.on('error',reject);ws.on('open',()=>ws.send(JSON.stringify({type:'hello',session:a.session})));
    ws.on('message',raw=>{const m=JSON.parse(String(raw));if(m.type==='hola'){clearTimeout(timer);resolve(ws);}});
  });
  try{
    const initial=await list();assert.equal(find(initial,a).online,false);assert.equal(find(initial,b).online,false,'La cuenta pendiente de confirmar también aparece');
    assert.equal(find(initial,a).photo,`${withPhoto.id}?v=${withPhoto.photo}`);
    assert.equal(find(initial,b).photo,null);
    const publicPhoto=await fetch(BASE+'/api/cuentas/foto/'+find(initial,a).photo,{headers:{Origin:ORIGIN}});
    assert.equal(publicPhoto.status,200);assert.equal(publicPhoto.headers.get('content-type'),'image/jpeg');
    const first=await connect(),second=await connect();
    assert.equal(find(await list(),a).online,true);
    await new Promise(resolve=>{first.once('close',resolve);first.close();});
    assert.equal(find(await list(),a).online,true,'La otra pestaña mantiene la conexión');
    await new Promise(resolve=>{second.once('close',resolve);second.close();});
    assert.equal(find(await list(),a).online,false,'Cerrar la última pestaña cambia el punto a rojo');
    assert.equal((await fetch(BASE+'/api/retos/jugadores',{method:'POST',headers:{Origin:ORIGIN}})).status,404,'La ruta pública es de solo lectura');
  }finally{for(const ws of clients)ws.close();}
});
