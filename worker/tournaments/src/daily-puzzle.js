import { Chess } from 'chess.js';
import { availableDaily, dailyPuzzle } from '../../../js/reto-diario-core.js';
import { requireThat } from './core.js';
export function validateDailyResult(input,now=Date.now()){
  requireThat(availableDaily(input.day,now),'Ese reto no está disponible.');
  const puzzle=dailyPuzzle(input.day),moves=input.moves;
  requireThat(Array.isArray(moves)&&moves.length>0&&moves.length<=puzzle.s.length,'La solución está incompleta.');
  const chess=new Chess(puzzle.f),side=chess.turn();
  for(let i=0;i<moves.length;i++){
    const u=moves[i];requireThat(typeof u==='string'&&/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u),'La jugada no es válida.');
    let m;try{m=chess.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});}catch{}
    requireThat(m,'La jugada no es legal.');
    const mate=chess.isCheckmate()&&m.color===side;
    requireThat(u===puzzle.s[i]||mate,'La solución no es correcta.');
    if(mate){requireThat(i===moves.length-1,'Sobran jugadas en la solución.');return puzzle;}
  }
  requireThat(moves.length===puzzle.s.length,'La solución está incompleta.');
  return puzzle;
}
