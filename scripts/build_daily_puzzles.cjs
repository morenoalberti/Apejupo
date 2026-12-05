// Selección estable de problemas de Lichess (CC0) ya incluidos en Apejupo.
// No regenerar una edición publicada: los enlaces antiguos deben conservar su posición.
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),{Chess}=createRequire(path.join(root,'worker/tournaments/package.json'))('chess.js');
const advanced=process.argv.includes('--advanced'),version=advanced?2:1,start=advanced?'2026-12-06':'2026-12-05';
const groups=advanced?[['mate3','mate'],['combinaciones','combination'],['finales','endgame'],...fs.readdirSync(path.join(root,'data/tactica')).filter(f=>/^t-.*\.json$/.test(f)).sort().map(f=>[f.slice(0,-5),f.slice(2,-5)])]:[['mate2','mate'],['combinaciones','combination'],['finales','endgame'],['t-fork','fork'],['t-pin','pin']];
const hash=id=>createHash('sha256').update('Apejupo-reto-v'+version+':'+id).digest('hex');
const buckets=groups.map(([file,theme])=>JSON.parse(fs.readFileSync(path.join(root,'data/tactica',file+'.json'),'utf8')).filter(p=>{
 if(p.r<(advanced?1900:1000)||p.r>(advanced?2400:1600)||p.s.length>(advanced?9:5)||advanced&&p.s.length<5||p.s.length%2!==1||p.s.some(m=>m.length!==4))return false;
 try{const c=new Chess(p.f),side=c.turn();for(const u of p.s)c.move({from:u.slice(0,2),to:u.slice(2,4)});return c.turn()!==side;}catch{return false;}
}).sort((a,b)=>hash(a.i).localeCompare(hash(b.i))).map(p=>({...p,t:theme})));
const pool=[],seen=new Set();
while(pool.length<730){let added=0;for(const bucket of buckets){while(bucket.length&&seen.has(bucket[0].i))bucket.shift();if(bucket.length){const p=bucket.shift();pool.push(p);seen.add(p.i);added++;if(pool.length===730)break;}}if(!added)throw Error('No hay suficientes problemas válidos.');}
const output=path.join(root,`js/reto-diario-datos-v${version}.js`);
if(fs.existsSync(output)&&!process.argv.includes('--replace'))throw Error(`La edición v${version} ya existe. No cambiar retos publicados.`);
fs.writeFileSync(output,`// Lichess puzzle database · CC0 · https://database.lichess.org/#puzzles\n// Edición inmutable v${version}: 730 retos desde ${start}.\nexport const DAILY_START = "${start}";\nexport const DAILY_PUZZLES = `+JSON.stringify(pool)+';\n');
console.log(`Seleccionados ${pool.length} problemas únicos y legales: ${advanced?'1900–2400 de táctica y entre tres y cinco jugadas del jugador':'nivel inicial/intermedio'}.`);
