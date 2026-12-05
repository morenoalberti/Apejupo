import { DAILY_START, DAILY_PUZZLES } from './reto-diario-datos-v1.js';
export { DAILY_START };
const madrid=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'});
export function madridDay(now=Date.now()){
  const p=Object.fromEntries(madrid.formatToParts(new Date(now)).map(p=>[p.type,p.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function dailyPuzzle(day){
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return null;
  const stamp=Date.parse(day+'T12:00:00Z');
  if(!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==day||day<DAILY_START)return null;
  const offset=Math.round((stamp-Date.parse(DAILY_START+'T12:00:00Z'))/86400000);
  return DAILY_PUZZLES[offset%DAILY_PUZZLES.length];
}
export const availableDaily=(day,now=Date.now())=>!!dailyPuzzle(day)&&day<=madridDay(now);
