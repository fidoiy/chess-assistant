// Read rendered boards only. Never interact with site controls.
(() => {
 const files='abcdefgh';
 const mode=(url=location.href)=>globalThis.ChessRecognitionMode(url);
 let drawn=null; // the last reading of a board drawn on a canvas
 function read(board, site) {
  const pieces={};
  const black=site==='lichess' ? !!board.closest('.orientation-black') : board.dataset.orientation==='black'||board.dataset.orientation==='b'||board.classList.contains('flipped') || !!board.closest('.flipped,.orientation-black');
  const rect=board.getBoundingClientRect();
  if(rect.width<80 || rect.height<80) return null;
  // With piece animation on, chess.com may draw the pieces on a canvas: then only the move list tells the position.
  if(site==='chesscom' && !board.querySelector('.piece') && board.querySelector('canvas')) {
   // The Chat and Info tabs take the move list off the page: until it is back, the last position read stands.
   if(!document.querySelector('wc-simple-move-list,vertical-move-list')) return drawn?.board===board&&drawn.url===location.href?drawn.data:null;
   const {moves,ply,count}=readMoves(site);
   if(count&&!moves.length) return null; // the list is there but cannot be read: do not guess the starting position
   // A drawn board may carry no flipped mark: then the clock under the board says whose side is at the bottom.
   const under=document.querySelector('.board-layout-bottom .clock-component, .clock-bottom');
   const bottomBlack=black||!!under?.matches('.clock-black')||!!under?.querySelector('.clock-black');
   const data={pieces:null,orientation:bottomBlack?'b':'w',history:moves,ply,fen:null};
   drawn={board,url:location.href,data};
   return data;
  }
  for(const el of board.querySelectorAll(site==='lichess'?'piece':'.piece')) {
   if(el.matches('.ghost,.dragging,.anim,.fading') || el.closest('.promotion-choice')) return null;
   const cls=[...el.classList]; let code,sq;
   if(site==='lichess') {
    const color=cls.includes('white')?'w':cls.includes('black')?'b':null;
    const type=['pawn','knight','bishop','rook','queen','king'].find(x=>cls.includes(x));
    if(!color||!type) continue;
    code=color+({knight:'N',pawn:'P',bishop:'B',rook:'R',queen:'Q',king:'K'}[type]);
    sq=el.cgKey;
    if(!/^[a-h][1-8]$/.test(sq||'')) {
     const r=el.getBoundingClientRect(); const x=(r.left+r.width/2-rect.left)/rect.width*8, y=(r.top+r.height/2-rect.top)/rect.height*8;
     const f=Math.floor(x), rank=Math.floor(y);
     if(f<0||f>7||rank<0||rank>7||Math.abs(x-f-.5)>.18||Math.abs(y-rank-.5)>.18) return null;
     sq=files[black?7-f:f]+(black?rank+1:8-rank);
    }
   } else {
    const p=cls.find(x=>/^[wb][pnbrqk]$/.test(x)); const s=cls.find(x=>/^square-[1-8][1-8]$/.test(x));
    if(!p||!s) continue;
    code=p[0]+p[1].toUpperCase(); sq=files[Number(s[7])-1]+s[8];
   }
   if(pieces[sq]) return null; pieces[sq]=code;
  }
  if(Object.values(pieces).filter(x=>x==='wK').length!==1||Object.values(pieces).filter(x=>x==='bK').length!==1) return null;
  const history=readHistory(site);
  const fen=board.getAttribute('data-fen');
  return {pieces,orientation:black?'b':'w',history,fen:fen||null};
 }
 function readHistory(site){return readMoves(site).moves;}
 /** moves — the move list; ply — how many of them the board shows (the selected move); count — nodes found at all. */
 function readMoves(site){
  let count=0;
  const selectors=site==='chesscom'?['wc-simple-move-list .node.main-line-ply','wc-simple-move-list .node','vertical-move-list .node.main-line-ply','vertical-move-list .node']:['.analyse__moves move','dv2x aux8','app z7yx','l4x kwdb','.round__app .moves move'];
  for(const selector of selectors){
   const nodes=[...document.querySelectorAll(selector)].filter(n=>!n.closest('interrupt,lines,line,inline')); if(!nodes.length||nodes.length>1200)continue;
   count=Math.max(count,nodes.length);
   const read=nodes.map(n=>{
    const raw=n.getAttribute('data-san')||n.querySelector('san,.node-highlight-content')?.textContent||n.textContent||'';
    const figurine=n.querySelector('[data-figurine]')?.getAttribute('data-figurine');
    let san=raw.trim().replace(/\s*½\?\s*$/,'').replace(/^[0-9]+\.(?:\.\.)?\s*/,'').replace(/[!?]+$/,'').replace(/[♔♚]/g,'K').replace(/[♕♛]/g,'Q').replace(/[♖♜]/g,'R').replace(/[♗♝]/g,'B').replace(/[♘♞]/g,'N');
    if(figurine&&/^[KQRBN]$/i.test(figurine)&&!/^[KQRBN]/.test(san))san=figurine.toUpperCase()+san;
    return {san,on:n.matches('.selected')||!!n.querySelector('.selected')};
   }).filter(m=>!/^(?:…|\.\.\.|\*|1-0|0-1|½-½|1\/2-1\/2)?$/.test(m.san)); // placeholders and the final result are not moves
   const moves=read.map(m=>m.san), on=read.findIndex(m=>m.on);
   if(moves.length&&moves.every(m=>/^(?:[KQRBN]?[a-h1-8]{0,2}x?[a-h][1-8](?:=?[QRBN])?|[O0]-[O0](?:-[O0])?)[+#]?$/.test(m)))return {moves,ply:on<0?moves.length:on+1,count};
  }
  return {moves:[],ply:0,count};
 }
 // The end of a game as the site writes it: a result in the move list, a line in the game-over window.
 const ENDS={chesscom:['[class*="game-over"]','.game-result','wc-simple-move-list .result,vertical-move-list .result'],lichess:['.result-wrap']};
 // The Chat tab keeps the results of earlier games: they say nothing about the game on the board.
 const shown=el=>el.getClientRects().length>0&&!el.closest('[class*="chat" i]');
 function readEnd(site){
  const text=ENDS[site].flatMap(s=>[...document.querySelectorAll(s)]).filter(shown).map(el=>el.textContent).join(' ').replace(/\s+/g,' ');
  if(!text.trim())return null;
  const result=/\b1-0\b|white (?:won|wins|is victorious)/i.test(text)?'1-0':/\b0-1\b|black (?:won|wins|is victorious)/i.test(text)?'0-1':/½-½|1\/2-1\/2|draw|stalemate/i.test(text)?'1/2-1/2':null;
  const reason=/checkmate/i.test(text)?'checkmate':/resign/i.test(text)?'resign':/time ?out|on time|timeout|flag/i.test(text)?'timeout'
   :/abandon|left the game/i.test(text)?'abandon':/abort/i.test(text)?'abort':/stalemate/i.test(text)?'stalemate':/repetition/i.test(text)?'repetition'
   :/insufficient/i.test(text)?'material':/agree/i.test(text)?'agreement':/fifty|50[- ]move/i.test(text)?'fifty':null;
  if(!result&&reason!=='abort')return null;
  // Lichess names who resigned or left; chess.com names who won.
  const loser=(text.match(/\b(white|black) (?:resigned|left the game|ran out of time|abandoned)/i)?.[1]||'')[0]?.toLowerCase()||null;
  return {result,reason,loser};
 }
 // Рейтинги игроков у имён: сверху доски — соперник, снизу — тот, к кому доска повёрнута.
 const PLAYERS={chesscom:{top:'#board-layout-player-top,.board-layout-top,.player-top',bottom:'#board-layout-player-bottom,.board-layout-bottom,.player-bottom'},lichess:{top:'.ruser-top',bottom:'.ruser-bottom'}};
 function readRating(selector){
  for(const box of document.querySelectorAll(selector)){
   for(const el of box.querySelectorAll('rating,[class*="rating"]')){
    const m=el.textContent.trim().match(/^\(?(\d{3,4})\??\)?$/);
    if(m&&shown(el))return Number(m[1]);
   }
  }
  return null;
 }
 function readRatings(site){const p=PLAYERS[site];return {opponent:readRating(p.top),mine:readRating(p.bottom)};}
 // Lichess signs its computer «Stockfish level N» in plain text; a person has a link to the profile there.
 function readComputer(site){return site==='lichess'&&[...document.querySelectorAll('.ruser-top,.ruser-bottom')].some(b=>/\bStockfish\b/.test(b.querySelector('name')?.textContent||'')&&!b.querySelector('a'));}
 // Lichess opens a finished game on its analysis board under the address of the game itself.
 function readArchive(site){return site==='lichess'&&mode()==='live'&&!!document.querySelector('.analyse__moves');}
 globalThis.ChessRecognition={mode,readEnd,readRatings,readComputer,readArchive,allowed:()=>!!mode(),read,site:board=>board.matches('cg-board')?'lichess':'chesscom',find:()=>[...document.querySelectorAll('cg-board,wc-chess-board,chess-board')].find(b=>b.getBoundingClientRect().width>=80&&b.getBoundingClientRect().height>=80)||null};
})();
