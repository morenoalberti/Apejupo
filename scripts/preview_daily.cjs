const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),port=8080,api=process.env.DAILY_LOCAL_API||'http://127.0.0.1:8789';
const target=new URL(api);if(target.protocol!=='http:'||!['localhost','127.0.0.1'].includes(target.hostname)||target.pathname!=='/'||target.username||target.password||target.search||target.hash)throw Error('La API de la vista previa debe ser local.');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2'};
http.createServer((req,res)=>{
 if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end();
 let name;try{name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);}catch{return res.writeHead(400).end();}
 if(name==='/')name='/index.html';
 const file=path.resolve(root,'.'+name),relative=path.relative(root,file);
 if(!file.startsWith(root+path.sep)||relative.split(path.sep).some(p=>p.startsWith('.'))||!(/^(?:assets|css|js|data)[\\/]/.test(relative)||/^[^\\/]+\.html$/.test(relative)))return res.writeHead(404).end();
 if(name==='/js/analytics.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end('/* Vista local: sin analítica. */');
 fs.readFile(file,(error,data)=>{
  if(error)return res.writeHead(404).end();
  if(name==='/js/torneo-config.js')data=Buffer.from(data.toString('utf8').replace("'http://127.0.0.1:8789'",JSON.stringify(api)));
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(req.method==='HEAD'?'':data);
 });
}).listen(port,'127.0.0.1',()=>console.log(`Vista local: http://127.0.0.1:${port}/#reto-del-dia`));
