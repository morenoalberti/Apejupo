import { Chess } from '../assets/chess/chess.js';
import { api, currentUser, openAuth } from './cuenta.js?v=20261124-inscribete1';
import { availableDaily, dailyPuzzle, madridDay } from './reto-diario-core.js?v=20261205-reto1';

const $=id=>document.getElementById(id),root=$('reto-del-dia'),board=$('rd-board');
const names={k:'rey',q:'dama',r:'torre',b:'alfil',n:'caballo',p:'peón'},images=new Map();
let day,puzzle,chess,side,step=0,selected=null,cursor=null,last=[],hint=[],hintLevel=0,timer=null,drag=null;
let locked=false,solved=false,revealing=false,replaying=false,assisted=false,mistakes=0,played=[],record={},generation=0,identity='',syncing=false,savedFor='';
const english=()=>document.documentElement.lang==='en';
const API=(window.APEJUPO_TORNEOS_API||'').replace(/\/$/,'');
let author='',listRequest=0;
function status(message,kind=''){ $('rd-status').textContent=message;$('rd-status').className=kind; }
function localKey(){return `apejupoReto:${day}:${puzzle.i}`;}
function persist(patch={}){
  record={...record,...(!record.solved?{assisted,mistakes}:{}),...patch};
  try{localStorage.setItem(localKey(),JSON.stringify(record));}catch{}
}
function paint(canvas,key){
  let img=images.get(key);if(!img){img=new Image();img.src=`assets/pieces/${key}.png`;images.set(key,img);}
  const draw=()=>{if(!canvas.isConnected)return;canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;canvas.getContext('2d').drawImage(img,0,0);};
  if(img.complete&&img.naturalWidth)draw();else img.addEventListener('load',draw,{once:true});
}
function squares(){
  const cells=[];for(let row=0;row<8;row++)for(let col=0;col<8;col++)cells.push('abcdefgh'[side==='w'?col:7-col]+(side==='w'?8-row:row+1));return cells;
}
function renderBoard(){
  const cells=squares();
  board.translate=false;
  board.setAttribute('aria-label',english()?'Daily puzzle chessboard':'Tablero del reto diario');
  if(board.dataset.side!==side){
    board.dataset.side=side;board.replaceChildren();
    cells.forEach((sq,i)=>{
      const b=document.createElement('button');b.type='button';b.dataset.square=sq;b.className='rd-square';b.tabIndex=-1;
      if(i%8===0){const n=document.createElement('span');n.className='rd-coordinate rank';n.textContent=sq[1];b.append(n);}
      if(i>=56){const n=document.createElement('span');n.className='rd-coordinate file';n.textContent=sq[0];b.append(n);}
      board.append(b);
    });
  }
  const legal=selected&&!locked?chess.moves({square:selected,verbose:true}).map(m=>m.to):[];
  if(!cursor||!cells.includes(cursor))cursor=cells.find(sq=>chess.get(sq)?.color===side)||cells[0];
  [...board.children].forEach((b,i)=>{
    const sq=b.dataset.square,piece=chess.get(sq),key=piece?piece.color+piece.type.toUpperCase():'';
    b.className='rd-square'+((Math.floor(i/8)+i%8)%2?' dark':'')+(last.includes(sq)?' last':'')+(selected===sq?' selected':'')+(legal.includes(sq)?' destination':'')+(hint.includes(sq)?' hint':'');
    const pieceName=english()?({k:'king',q:'queen',r:'rook',b:'bishop',n:'knight',p:'pawn'})[piece?.type]:names[piece?.type];
    b.setAttribute('aria-label',`${sq}${piece?`, ${piece.color==='w'?(english()?'white':'blancas'):(english()?'black':'negras')}: ${pieceName}`:english()?', empty':', vacía'}`);
    b.setAttribute('aria-pressed',String(selected===sq));b.tabIndex=sq===cursor?0:-1;
    if(b.dataset.piece!==key){b.querySelector('canvas')?.remove();b.dataset.piece=key;if(key){const canvas=document.createElement('canvas');canvas.setAttribute('aria-hidden','true');b.append(canvas);paint(canvas,key);}}
  });
  board.setAttribute('aria-busy','false');
  $('rd-turn').textContent=solved?'Completado':revealing?'Solución':locked?'Juega el rival':'Tu turno';
  const done=solved?Math.ceil(puzzle.s.length/2):Math.ceil(step/2);
  $('rd-progress').innerHTML=Array.from({length:Math.ceil(puzzle.s.length/2)},(_,i)=>`<i class="${i<done?'done':''}" aria-hidden="true"></i>`).join('');
  $('rd-progress').setAttribute('aria-label',`${done} de ${Math.ceil(puzzle.s.length/2)} jugadas completadas`);
  $('rd-hint').disabled=locked||solved||revealing;$('rd-solution').disabled=locked||solved||revealing;
}
function accountUI(message){
  const user=currentUser(),saved=!!user&&savedFor===user.id;
  $('rd-save').hidden=!solved||saved||syncing;
  $('rd-save').textContent=user?'Guardar en mi cuenta':'Entrar y guardar resultado';
  $('rd-account-status').textContent=message||(saved?'Resultado guardado en tu cuenta.':solved?'Tu resultado está guardado en este dispositivo. Entra para conservarlo en tu cuenta.':'Gratis y sin registro para jugar.');
  publishUI();
}
function publishUI(){
  const today=day===madridDay(),user=currentUser(),input=$('rd-public-name');
  $('rd-publish').hidden=!solved||!today||!!record.publishedName;
  $('rd-published').hidden=!solved||!today||!record.publishedName;
  if(user){input.value=user.nick;input.readOnly=true;}else{if(input.readOnly)input.value='';input.readOnly=false;}
}
function showSolvers(data){
  if(data.day!==day)return;
  $('rd-solvers').replaceChildren();
  for(const entry of data.solvers||[]){
    const li=document.createElement('li'),check=document.createElement('span'),name=document.createElement('span'),time=document.createElement('time');check.className='rd-solver-check';check.textContent='✓';check.setAttribute('aria-hidden','true');name.className='rd-solver-name';name.translate=false;name.textContent=entry.name;
    time.className='rd-solver-time';time.translate=false;time.dateTime=new Date(entry.solvedAt).toISOString();time.textContent=new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(entry.solvedAt));li.append(check,name,time);$('rd-solvers').append(li);
  }
  $('rd-solvers-count').textContent=(data.solvers||[]).length;
  $('rd-solvers-note').textContent=data.solvers?.length?'':'Sé el primero en resolverlo y dejar tu nombre.';
}
async function refreshSolvers(){
  const target=day,request=++listRequest;
  $('rd-community').hidden=target!==madridDay();if($('rd-community').hidden)return;
  try{
    const response=await fetch(API+'/api/cuentas/reto-diario-resueltos?dia='+target,{cache:'no-store',signal:AbortSignal.timeout(window.APEJUPO_TORNEOS_TIMEOUT||15000)});
    if(!response.ok)throw Error();const data=await response.json();
    if(day===target&&request===listRequest)showSolvers(data);
  }catch{if(day===target&&request===listRequest)$('rd-solvers-note').textContent='No se puede actualizar la lista. Volveremos a intentarlo.';}
}
async function syncAccount(force=false){
  const user=currentUser(),requestDay=day;
  if(!user){generation++;savedFor='';identity='';syncing=false;accountUI();return;}
  const nextIdentity=`${user.id}:${day}`;
  if(!force&&identity===nextIdentity)return;
  const token=++generation;
  identity=nextIdentity;syncing=true;accountUI(solved?'Guardando tu resultado…':undefined);
  try{
    const hasProof=record.solved&&Array.isArray(record.moves)&&record.moves.length&&(!record.owner||record.owner===user.id);
    const result=await api(hasProof?'reto-diario-guardar':'reto-diario',{day:requestDay,...(hasProof?{moves:record.moves,assisted:!!record.assisted}:{})},{auth:true});
    if(token!==generation||day!==requestDay||currentUser()?.id!==user.id)return;
    if(result.result?.puzzleId===puzzle.i){
      savedFor=user.id;persist({owner:user.id,saved:true,solved:true,assisted:result.result.assisted,solvedAt:result.result.solvedAt});
      if(!solved&&!replaying&&!revealing){solved=true;locked=true;$('rd-result').hidden=false;$('rd-replay').hidden=false;$('rd-result-detail').textContent=result.result.assisted?'Completado con ayuda.':'Completado sin ayuda.';status('Ya has resuelto este reto. ¡Mañana te espera otro!', 'success');renderBoard();}
    }
    accountUI(savedFor===user.id?`Resultado guardado en tu cuenta. Retos guardados: ${result.total}.`:undefined);
  }catch{
    if(token===generation){identity='';accountUI(solved?'Tu resultado está guardado en este dispositivo. Pulsa «Guardar en mi cuenta» para reintentarlo.':undefined);}
  }finally{if(token===generation){syncing=false;$('rd-save').hidden=!solved||savedFor===currentUser()?.id;}}
}
function finish(){
  solved=true;locked=true;selected=null;hint=[];
  if(!record.solved)persist({solved:true,moves:[...played],owner:currentUser()?.id||'',solvedAt:Date.now()});
  $('rd-result').hidden=false;$('rd-replay').hidden=false;
  $('rd-result-detail').textContent=assisted?'Completado con ayuda.':'Completado sin ayuda.';
  status('¡Bien jugado! Has encontrado la solución.', 'success');renderBoard();accountUI();syncAccount(true);
}
function tryMove(from,to){
  if(locked||solved||revealing||from===to)return false;
  const legal=chess.moves({square:from,verbose:true}).find(m=>m.to===to);if(!legal)return false;
  const move={from,to,...(legal.promotion?{promotion:'q'}:{})};
  const actual=from+to+(move.promotion||'');chess.move(move);
  if(actual!==puzzle.s[step]&&!chess.isCheckmate()){
    chess.undo();mistakes++;assisted=true;persist();hint=[];status('Esa jugada no resuelve el reto. Prueba otra.', 'error');renderBoard();return true;
  }
  played.push(actual);step++;last=[from,to];selected=null;hint=[];hintLevel=0;
  if(chess.isCheckmate()||step>=puzzle.s.length){finish();return true;}
  locked=true;status('¡Bien! El rival responde…');renderBoard();
  const expectedDay=day;
  timer=setTimeout(()=>{
    if(day!==expectedDay)return;
    const reply=puzzle.s[step];chess.move({from:reply.slice(0,2),to:reply.slice(2,4),promotion:reply[4]});played.push(reply);step++;last=[reply.slice(0,2),reply.slice(2,4)];locked=false;
    status('Tu turno. Encuentra la continuación.');renderBoard();
  },450);
  return true;
}
function choose(square){
  if(!square||locked||solved||revealing)return;
  cursor=square;
  if(selected&&tryMove(selected,square))return;
  selected=chess.get(square)?.color===side?(selected===square?null:square):null;hint=[];renderBoard();
}
function reset(replay=false){
  clearTimeout(timer);drag?.ghost?.remove();drag=null;
  chess=new Chess(puzzle.f);side=chess.turn();step=0;selected=null;hint=[];hintLevel=0;last=[puzzle.l.slice(0,2),puzzle.l.slice(2,4)];played=[];locked=false;solved=false;revealing=false;replaying=replay;
  assisted=!!record.assisted;mistakes=record.mistakes||0;
  $('rd-line').hidden=true;$('rd-result').hidden=true;$('rd-replay').hidden=true;$('rd-copy').hidden=true;
  $('rd-side').textContent=side==='w'?'Juegan blancas':'Juegan negras';
  $('rd-share').disabled=false;status('Encuentra la mejor jugada para empezar.');renderBoard();accountUI();
}
function loadDay(next){
  generation++;identity='';savedFor='';syncing=false;day=next;puzzle=dailyPuzzle(day);record={};
  try{record=JSON.parse(localStorage.getItem(localKey())||'{}');if(!record||typeof record!=='object'||(record.owner&&record.owner!==currentUser()?.id))record={};}catch{record={};}
  root.dataset.day=day;root.dataset.puzzleId=puzzle.i;
  $('rd-public-name').value='';$('rd-publish-status').textContent='';$('rd-solvers').replaceChildren();$('rd-solvers-count').textContent='—';$('rd-solvers-note').textContent='Cargando participantes…';
  dateLabel();
  $('rd-level').textContent=puzzle.r<1200?'Iniciación':'Intermedio';
  reset();
  if(record.solved){solved=true;locked=true;$('rd-result').hidden=false;$('rd-replay').hidden=false;$('rd-result-detail').textContent=record.assisted?'Completado con ayuda.':'Completado sin ayuda.';status('Ya has resuelto este reto. ¡Mañana te espera otro!', 'success');renderBoard();accountUI();}
  syncAccount();
  refreshSolvers();
}
function dateLabel(){
  $('rd-date').translate=false;
  $('rd-date').textContent=new Intl.DateTimeFormat(english()?'en-GB':'es-ES',{day:'numeric',month:'long',...(day.slice(0,4)!==madridDay().slice(0,4)?{year:'numeric'}:{}),timeZone:'Europe/Madrid'}).format(new Date(day+'T12:00:00Z'));
}
$('rd-hint').addEventListener('click',()=>{
  if(locked||solved||revealing)return;assisted=true;persist();hintLevel++;
  const move=puzzle.s[step],from=move.slice(0,2),to=move.slice(2,4);hint=hintLevel===1?[from]:[from,to];
  status(hintLevel===1?`Fíjate en la pieza de ${from}.`:`Prueba la jugada ${from}–${to}.`);renderBoard();
});
$('rd-solution').addEventListener('click',()=>{
  clearTimeout(timer);assisted=true;persist();revealing=true;locked=true;selected=null;hint=[];chess=new Chess(puzzle.f);step=0;last=[];
  const preview=new Chess(puzzle.f),figure={K:'♔',Q:'♕',R:'♖',B:'♗',N:'♘'};
  $('rd-moves').replaceChildren();puzzle.s.forEach((u,i)=>{
    const m=preview.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),li=document.createElement('li'),who=document.createElement('small'),notation=document.createElement('b');
    who.textContent=i%2?'Rival':'Tú';notation.translate=false;notation.textContent=m.san.replace(/[KQRBN]/g,p=>figure[p]);li.append(who,notation);$('rd-moves').append(li);
  });
  $('rd-line').hidden=false;$('rd-replay').hidden=false;status('Observa la solución, paso a paso.');renderBoard();
  const show=()=>{const u=puzzle.s[step];if(!u){status('Solución mostrada. Vuelve a jugar para practicar.');return;}chess.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});step++;last=[u.slice(0,2),u.slice(2,4)];renderBoard();timer=setTimeout(show,650);};
  timer=setTimeout(show,400);
});
$('rd-replay').addEventListener('click',()=>reset(true));
$('rd-save').addEventListener('click',()=>currentUser()?syncAccount(true):openAuth('entrar'));
$('rd-publish').addEventListener('submit',async event=>{
  event.preventDefault();if(!solved||day!==madridDay())return;
  const button=event.currentTarget.querySelector('button'),target=day;
  button.disabled=true;$('rd-publish-status').textContent='Publicando tu nombre…';
  try{
    if(!author){try{author=localStorage.getItem('apejupoRetoAutor')||'';}catch{}if(!/^[a-f0-9]{32,64}$/.test(author)){author=[...crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join('');try{localStorage.setItem('apejupoRetoAutor',author);}catch{}}}
    const data=await api('reto-diario-publicar',{day:target,name:$('rd-public-name').value,author,moves:record.moves,assisted:!!record.assisted,solvedAt:record.solvedAt},{auth:!!currentUser()});
    if(day!==target)return;listRequest++;persist({publishedName:data.name});showSolvers(data);publishUI();$('rd-publish-status').textContent='';
  }catch(error){if(day===target)$('rd-publish-status').textContent=error.message||'No se pudo publicar el nombre. Vuelve a intentarlo.';}
  finally{button.disabled=false;}
});
$('rd-share').addEventListener('click',async()=>{
  const url=`https://apejupo.com/?reto=${day}#reto-del-dia`,text=english()?(solved?'I solved the Apejupo challenge. Can you?':'Can you find the best move? Try the Apejupo challenge.'):(solved?'He resuelto el reto de Apejupo. ¿Puedes tú?':'¿Encuentras la mejor jugada? Prueba el reto de Apejupo.');
  try{if(navigator.share){await navigator.share({title:english()?'Daily challenge · Apejupo':'Reto del día · Apejupo',text,url});return;}await navigator.clipboard.writeText(text+'\n'+url);status('Enlace copiado. ¡Reta a tus amigos!', 'success');}
  catch(error){if(error.name==='AbortError')return;$('rd-copy').hidden=false;$('rd-link').value=url;$('rd-link').focus();$('rd-link').select();status('Copia este enlace para compartir el reto.');}
});
board.addEventListener('pointerdown',event=>{
  if(event.button!==0||locked||solved||revealing||event.isPrimary===false)return;
  const button=event.target.closest('[data-square]');if(!button)return;
  drag={from:button.dataset.square,x:event.clientX,y:event.clientY,id:event.pointerId,active:false,ghost:null};board.setPointerCapture(event.pointerId);
});
board.addEventListener('pointermove',event=>{
  if(!drag||drag.id!==event.pointerId)return;
  if(!drag.active&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>6&&chess.get(drag.from)?.color===side){
    drag.active=true;selected=drag.from;renderBoard();const tile=board.querySelector(`[data-square="${drag.from}"]`),piece=tile.querySelector('canvas');
    if(piece){const ghost=document.createElement('canvas'),size=tile.getBoundingClientRect().width;ghost.width=piece.width;ghost.height=piece.height;ghost.getContext('2d').drawImage(piece,0,0);ghost.className='rd-drag';ghost.style.width=ghost.style.height=size+'px';document.body.append(ghost);drag.ghost=ghost;drag.size=size;tile.classList.add('drag-source');}
  }
  if(drag.ghost){drag.ghost.style.left=event.clientX-drag.size/2+'px';drag.ghost.style.top=event.clientY-drag.size/2+'px';}
});
board.addEventListener('pointerup',event=>{
  if(!drag||drag.id!==event.pointerId)return;const from=drag.from,wasDragging=drag.active;
  drag.ghost?.remove();drag=null;board.releasePointerCapture(event.pointerId);
  const to=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-square]')?.dataset.square;
  if(wasDragging){if(!to||!tryMove(from,to))renderBoard();}else choose(to);
});
board.addEventListener('pointercancel',()=>{drag?.ghost?.remove();drag=null;renderBoard();});
board.addEventListener('click',event=>{if(event.detail===0)choose(event.target.closest('[data-square]')?.dataset.square);});
board.addEventListener('keydown',event=>{
  const offset={ArrowLeft:-1,ArrowRight:1,ArrowUp:-8,ArrowDown:8}[event.key];if(!offset)return;
  event.preventDefault();const cells=squares(),index=cells.indexOf(event.target.dataset.square),next=index+offset;
  if(next<0||next>=64||(Math.abs(offset)===1&&Math.floor(index/8)!==Math.floor(next/8)))return;
  cursor=cells[next];renderBoard();board.querySelector(`[data-square="${cursor}"]`).focus();
});
addEventListener('apejupo:cuenta',()=>record.owner&&record.owner!==currentUser()?.id?loadDay(day):syncAccount());
const requested=new URL(location.href).searchParams.get('reto');
loadDay(availableDaily(requested)?requested:madridDay());
if(requested&&!availableDaily(requested))status('Ese reto no está disponible. Puedes jugar el de hoy.');
setInterval(()=>{if(!document.hidden&&!requested&&madridDay()!==day)loadDay(madridDay());},15000);
setInterval(()=>{if(!document.hidden)refreshSolvers();},30000);
document.addEventListener('visibilitychange',()=>{if(document.hidden)return;if(!requested&&madridDay()!==day)loadDay(madridDay());else refreshSolvers();});
new MutationObserver(()=>{renderBoard();dateLabel();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
