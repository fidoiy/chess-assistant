(() => {
 if(globalThis.__chessObserverInstalled)return; globalThis.__chessObserverInstalled=true;
 const api=globalThis.ChessRecognition; let timer, tick, last='', board=null, local=null, snapshot=null;
 // After the extension is reloaded or updated, this copy stays in the page cut off from it: it stops and leaves room for the new one.
 const alive=()=>!!globalThis.chrome?.runtime?.id;
 function stop(){clearTimeout(timer);clearInterval(tick);root.disconnect();local?.disconnect();window.removeEventListener('popstate',schedule);window.removeEventListener('resize',schedule);globalThis.__chessObserverInstalled=false;}
 const send=(data)=>{if(!alive()){stop();return;}try{chrome.runtime.sendMessage({type:'recognition:update',data}).catch(()=>{});}catch{stop();}};
 function scan(){
  if(!alive()){stop();return;}
  try {
   const next=api.allowed()?api.find():null;
   if(next!==board){local?.disconnect();board=next;last=''; if(board){local=new MutationObserver(schedule);local.observe(board,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','data-fen','data-square','data-piece','data-orientation']});}}
   const data=board?api.read(board,api.site(board)):null;
   const payload=data?{...data,ended:api.readEnd(api.site(board)),ratings:api.readRatings(api.site(board)),computer:api.readComputer(api.site(board)),archive:api.readArchive(api.site(board)),url:location.href,mode:api.mode()}:board?{pending:true,url:location.href}:null;
   const key=JSON.stringify([location.href,payload]);
   if(key!==last){last=key;snapshot=payload;send(snapshot);}
  }catch(e){console.debug('[Chess recognition]',e);last='';snapshot=board?{pending:true,url:location.href}:null;send(snapshot);}
 }
 function schedule(){clearTimeout(timer);timer=setTimeout(scan,75);}
 const root=new MutationObserver(records=>{if(!board||!board.isConnected||records.some(r=>r.type==='childList'?!board.contains(r.target):r.target.contains(board)||!!r.target.closest?.('wc-simple-move-list,vertical-move-list')))schedule();}); // a picked move changes a drawn board only
 root.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['class','data-orientation']});
 window.addEventListener('popstate',schedule);window.addEventListener('resize',schedule);
 chrome.runtime.onMessage.addListener((m,s,reply)=>{if(m.type==='recognition:read'){scan();reply(snapshot);}});
 // Low-frequency lifecycle check for SPA navigation; no screenshots or polling of pixels.
 tick=setInterval(()=>{if(!api.allowed()||!board?.isConnected||snapshot?.url!==location.href||snapshot==null||snapshot?.pending)scan();},1000);
 scan();
})();
