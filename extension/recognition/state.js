import { Chess } from '../js/chess.js';
import { boardField, START_FEN, checkFen } from '../js/position.js';
export function reconcile(previous,pieces,history=[],explicitFen=null,ply=history?.length){
 // The board is a picture without pieces in the page (chess.com with piece animation): the move list is all there is.
 if(!pieces){
  if(!Array.isArray(history)||history.length>1200)return {};
  try{const chess=new Chess(),line=[];
   for(const san of history){const m=chess.move(san);line.push(m.from+m.to+(m.promotion||''));}
   const shown=Math.max(0,Math.min(line.length,Number.isInteger(ply)?ply:line.length)),at=new Chess();
   for(const san of history.slice(0,shown))at.move(san);
   return {fen:at.fen(),start:START_FEN,moves:line.slice(0,shown),line};
  }catch{return {};}
 }
 const field=boardField(pieces);
 // A validated move list gives the exact position, even when joining midway.
 // line is the whole recorded game, even when the page shows an earlier position.
 if(Array.isArray(history)&&history.length&&history.length<=1200){
  try{const chess=new Chess(),line=[];let match=field===START_FEN.split(' ')[0]?{fen:START_FEN,start:START_FEN,moves:[]}:null;
   for(const san of history){const m=chess.move(san);line.push(m.from+m.to+(m.promotion||''));
    if(chess.fen().split(' ')[0]===field)match={fen:chess.fen(),start:START_FEN,moves:line.slice()};}
   if(match)return {...match,line};
  }catch{/* A partial or nonstandard history is not authoritative. */}
 }
 if(typeof explicitFen==='string'&&explicitFen.trim().split(/\s+/).length===6){
  try{const c=new Chess(explicitFen);if(c.fen().split(' ')[0]===field&&checkFen(c.fen()).fen)return {fen:c.fen()};}catch{}
 }
 if(previous?.split(' ')[0]===field)return {fen:previous};
 if(previous){
  const c=new Chess(previous);const matches=c.moves({verbose:true}).filter(m=>m.after.split(' ')[0]===field);
  if(matches.length===1)return {fen:matches[0].after,move:matches[0]};
 }
 if(field===START_FEN.split(' ')[0])return {fen:START_FEN,start:START_FEN,moves:[]};
 return {field};
}

/**
 * Началась ли на странице новая партия. now и seen — { session, total }: номер подключения к странице и длина
 * записи партии, сейчас и в прошлый раз. Шаги назад по старой партии запись не укорачивают, поэтому её не выдают за новую.
 */
export function isNewGame({url,start,session,total},seen){
 const path=new URL(url).pathname;
 if(start!==START_FEN||total>2||/^\/(analysis|study)(\/|$)/.test(path))return false;
 const other=!seen||seen.session!==session;
 if(!other&&seen.total>2)return true; // реванш на той же странице
 // Пустая доска бывает и до начала игры: верим ей только на странице самой партии.
 if(total===0)return other&&!/^\/(play|live|game\/computer)(\/online|\/computer)?\/?$/.test(path);
 return other||seen.total===0;
}

/** Партия с компьютером: на Chess.com это видно по адресу, на Lichess — по имени соперника (computer). */
export function isBotGame(url,computer){return !!computer||/^\/(?:play|game)\/computer(?:\/|$)/.test(new URL(url).pathname);}

/** В партии known сделан следующий ход (или несколько): запись line её продолжает. */
export function isNextMove(line,known){return !!line&&known.length>0&&line.length>known.length&&known.every((m,i)=>m===line[i]);}

/**
 * Запись line — уже другая партия, а не продолжение известной known. Нужна, когда начало новой партии пропущено:
 * её увидели только через несколько ходов. Возврат хода (до двух полуходов) — та же партия.
 */
export function isOtherGame(line,known){
 if(!line?.length||!known.length)return false;
 const common=Math.min(line.length,known.length);
 return line.slice(0,common).some((m,i)=>m!==known[i])||known.length-line.length>2;
}
