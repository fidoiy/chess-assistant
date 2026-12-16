(() => {
 if(globalThis.__chessObserverInstalled)return; globalThis.__chessObserverInstalled=true;
 const api=globalThis.ChessRecognition; let timer, last='', board=null, local=null, snapshot=null;
 const send=(data)=>chrome.runtime.sendMessage({type:'recognition:update',data}).catch(()=>{});
 function scan(){
  try {
   const next=api.allowed()?api.find():null;
   if(next!==board){local?.disconnect();board=next;last=''; if(board){local=new MutationObserver(schedule);local.observe(board,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','data-fen','data-square','data-piece','data-orientation']});}}
   const data=board?api.read(board,api.site(board)):null;
   const payload=data?{...data,url:location.href,mode:api.mode()}:board?{pending:true,url:location.href}:null;
   const key=JSON.stringify([location.href,payload]);
   if(key!==last){last=key;snapshot=payload;send(snapshot);}
  }catch(e){console.debug('[Chess recognition]',e);last='';snapshot=board?{pending:true,url:location.href}:null;send(snapshot);}
 }
 function schedule(){clearTimeout(timer);timer=setTimeout(scan,75);}
 const root=new MutationObserver(records=>{if(!board||!board.isConnected||records.some(r=>r.type==='childList'?!board.contains(r.target):r.target.contains(board)))schedule();});
 root.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['class','data-orientation']});
 window.addEventListener('popstate',schedule);window.addEventListener('resize',schedule);
 chrome.runtime.onMessage.addListener((m,s,reply)=>{if(m.type==='recognition:read'){scan();reply(snapshot);}});
 // Low-frequency lifecycle check for SPA navigation; no screenshots or polling of pixels.
 setInterval(()=>{if(!api.allowed()||!board?.isConnected||snapshot?.url!==location.href||snapshot==null||snapshot?.pending)scan();},1000);
 scan();
})();
