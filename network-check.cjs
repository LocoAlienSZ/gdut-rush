// Disposable end-to-end test. Never subscribe to or publish to the player namespace.
const http=require('node:http'),fs=require('node:fs');
const {chromium}=require('playwright-core');
const pair=process.env.LOCATION==='host',mixed=process.env.LAYOUT==='mixed',scope=(mixed?'aa':'bb')+process.env.SCOPE;
if(!/^[a-f0-9]{58}$/.test(scope))throw Error('Missing isolated test topic');
const source=fs.readFileSync('index.html','utf8').replace('gdut-rush/cv77/r5/','gdut-rush/qt/'+scope+'/').replace('  new wu();','  Object.assign(window,{app:new wu(),AirRooms,Lobby,LobbyUI,CampusLink});');
if(source.includes('gdut-rush/cv77/r5/')||!source.includes('gdut-rush/qt/'+scope+'/')||!source.includes('app:new wu()'))throw Error('Missing test instrumentation');
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(source)});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const pages=[];let browser,stage='boot',errors=0;
async function describe(p){
 return p.evaluate(async()=>{
  const s=AirRooms.state,l=LobbyUI.link,n=Lobby.match;
  const links=[];
  for(const e of l?._links.values()||[]){
   const pc=e.pc;if(!pc){if(e.routed)links.push({seat:e.seat,ready:e.ready,via:'teammate'});continue}
   const types=a=>Array.from(new Set(Array.from((a?.sdp||'').matchAll(/ typ (host|srflx|relay|prflx)/g),r=>r[1]))).sort();
   const addr=a=>Array.from((a?.sdp||'').matchAll(/a=candidate:\S+ \d+ udp \d+ (\S+) \d+ typ srflx/gi),r=>r[1]);
   const here=addr(pc.localDescription),there=addr(pc.remoteDescription);
   let via;
   const st=await pc.getStats();
   st.forEach(t=>{if(t.type==='transport'&&t.selectedCandidatePairId){
    const c=st.get(t.selectedCandidatePairId);
    if(c)via=[st.get(c.localCandidateId)?.candidateType,st.get(c.remoteCandidateId)?.candidateType]
   }});
   links.push({seat:e.seat,ready:e.ready,ice:pc.iceConnectionState,local:types(pc.localDescription),peer:types(pc.remoteDescription),via,distinctEgress:here.length&&there.length?!here.some(x=>there.includes(x)):null})
  }
  return {lobby:!!s?.send,rooms:s?.rooms.size,connected:!!l?.connected,peers:l?.peers,errors:!!LobbyUI.error,links,ready:n?.ready,frame:n?.frame,rx:n?.lastRx,mode:n?.mode,clock:app.race?.duel?.clock?.toFixed(2),events:window.netEv};
 })
}
async function snapshot(){
 for(const p of pages)console.log(stage,JSON.stringify(await describe(p).catch(()=>({closed:true}))));
}
const wait=(p,fn,timeout=85000)=>p.waitForFunction(fn,null,{timeout,polling:130});
const click=(p,key)=>p.locator('[data-lob="'+key+'"]').first().click({timeout:7000});
async function launch(){
 const ctx=await browser.newContext({viewport:{width:1280,height:720}});
 const p=await ctx.newPage();pages.push(p);
 p.on('pageerror',()=>errors++);
 await p.goto('http://127.0.0.1:'+server.address().port);
 await p.evaluate(inject=>{
   window.netEv={};
   const orig=AirRooms.tell;
   AirRooms.tell=function(s,id,d,...rest){
     netEv[d.t]=(netEv[d.t]||0)+1;
     if(inject&&d.t==='answer'&&!netEv.interrupted){
       netEv.interrupted=true;
       const l=LobbyUI.link,edge=l._links.get(0);
       queueMicrotask(()=>l._lost(edge,'test: interrupted during handshake'));
       return Promise.resolve();
     }
     return orig.call(this,s,id,d,...rest)
   };
   const conn=CampusLink.prototype._connection;
   CampusLink.prototype._connection=function(e){
     const key='ice-'+e.pc.iceConnectionState;
     netEv[key]=(netEv[key]||0)+1;return conn.call(this,e)
   };
   const remove=CampusLink.prototype._remove;
   CampusLink.prototype._remove=function(e){
     if(e?.pc&&!e.ready){
       const flags=d=>['host','relay','srflx','prflx'].filter(x=>d?.sdp?.includes(' typ '+x)).join('+')||'none';
       const why='end '+flags(e.pc.localDescription)+'/'+flags(e.pc.remoteDescription)+' '+e.pc.iceConnectionState+' '+e.pc.iceGatheringState+' checks '+JSON.stringify(e.stats||{});
       netEv[why]=(netEv[why]||0)+1;
     }
     return remove.call(this,e)
   };
   const create=CampusLink.prototype._create;
   CampusLink.prototype._create=function(...args){
     const e=create.apply(this,args);
     e.pc?.addEventListener('icecandidateerror',ev=>{const key='candidateErr-'+ev.errorCode;netEv[key]=(netEv[key]||0)+1});
     return e;
   };
   app.settings.sound=false;app.open('online');
 },process.env.LOCATION==='remote');
 return p;
}
async function join(p,min){
 await p.waitForFunction(m=>Array.from(AirRooms.state?.rooms.values()||[]).some(x=>x.count>=m),min,{timeout:110000,polling:180});
 await p.locator('[data-lob^="room-id-"]').first().click({timeout:5000});
}
async function run(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({executablePath:process.env.CHROME,headless:true,args:['--disable-webgl','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
 stage='lobby';
 const a=await launch();
 await wait(a,()=>!!AirRooms.state?.send,31000);
 if(pair){
   const b=mixed?await launch():null;
   if(b)await wait(b,()=>!!AirRooms.state?.send,31000);
   await click(a,'duel');await click(a,'room-new');stage='first remote';
   if(b){stage='same network';await join(b,1)}
   await wait(a,()=>LobbyUI.canStart,93000);await snapshot();
   stage='cross-network guest';
   await wait(a,()=>LobbyUI.canStart&&LobbyUI.link.full,119000);
   await delay(1300);await snapshot();
   const exits=await a.evaluate(()=>{
     const [b,c]=Array.from(LobbyUI.link._links.values());
     if(c.routed)return 'third via teammate';
     const s=[b.pc.localDescription,b.pc.remoteDescription,c.pc.remoteDescription];
     const list=s.map(d=>Array.from(d.sdp.matchAll(/a=candidate:\S+ \d+ udp \d+ (\S+) \d+ typ srflx/gi),r=>r[1]));
     return list.every((xs,i)=>xs.length>0&&xs.every(x=>!list.some((ys,j)=>j!==i&&ys.includes(x))));
   });
   console.log('NET_CHECK distinct egress for all three:',exits);await click(a,'start');
 }else{
   stage='wait for host';await join(a,process.env.LOCATION==='first'?1:2);stage='connecting from separate VM';
   await wait(a,()=>LobbyUI.online&&LobbyUI.link.peers.length===2,107000);await snapshot();
   if(process.env.LOCATION==='remote'&&!await a.evaluate(()=>netEv.interrupted&&netEv.answer>=2))throw Error('Fault not injected');
 }
 stage='load three';
 await Promise.all(pages.map(p=>wait(p,()=>Lobby.match?.ready,45000)));
 stage='play';
 await Promise.all(pages.map(p=>wait(p,()=>app.race?.duel?.clock>0,18000)));
 await a.keyboard.down('w');await a.keyboard.down('f');await delay(2400);await a.keyboard.up('f');await a.keyboard.up('w');
 await snapshot();
 for(const p of pages){
   if(!await p.evaluate(()=>Lobby.match?.peers.length===2&&Lobby.match.frame>=30&&(Lobby.match.host?[...Lobby.match.players.values()].every(q=>q.rx>8):Lobby.match.lastRx>8)))throw Error('state')
 }
 if(errors)throw Error('page');
 console.log('PASS',process.env.LOCATION);
 await delay(4800);
}
run().catch(async e=>{console.log('FAIL',stage,e.name,errors);await snapshot();process.exitCode=1}).finally(async()=>{await browser?.close();server.close()});
