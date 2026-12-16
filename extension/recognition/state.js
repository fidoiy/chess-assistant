import { Chess } from '../js/chess.js';
import { boardField, START_FEN, checkFen } from '../js/position.js';
export function reconcile(previous,pieces,history=[],explicitFen=null){
 const field=boardField(pieces);
 // A validated move list gives the exact position, even when joining midway.
 if(Array.isArray(history)&&history.length&&history.length<=1200){
  try{const chess=new Chess(),moves=[];let match=null;
   for(const san of history){const m=chess.move(san);moves.push(m.from+m.to+(m.promotion||''));
    if(chess.fen().split(' ')[0]===field)match={fen:chess.fen(),start:START_FEN,moves:moves.slice()};}
   if(match)return match;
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
