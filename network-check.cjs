
// Isolated room with one process per runner. Never log addresses, SDP or topics.
const fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright-core');
const {LOCATION:side,SCOPE:key,PROFILE:profile}=process.env;
const host=side==='host',prefix='gdut-rush/qt/'+key+'-'+profile+'/';
if(!/^[a-f0-9]{56}$/.test(key)||!['pilot','rough','detour'].includes(profile))throw Error('No isolated scope');
const src=fs.readFileSync('index.html','utf8').replace('gdut-rush/cv77/r5/',prefix)
 .replace('  new wu();','  Object.assign(window,{app:new wu(),Lobby,LobbyUI,AirRooms,CampusLink});');
if(!src.includes(prefix)||src.includes('gdut-rush/cv77/r5/')||!src.includes('app:new wu()'))throw Error('Unexpected game build');
const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(src)});
const sleep=n=>new Promise(r=>setTimeout(r,n));
let browser,p,nErrors=0,stage='boot';
async function snap(){
  if(p)console.log(stage,JSON.stringify(await p.evaluate(()=>{
    const s=AirRooms.state,l=LobbyUI.link,n=Lobby.match;
    return {lobby:!!s?.send,online:!!l?.connected,peers:l?.peers,slot:l?.id,queued:s?.wait?.length,roomCount:s?.rooms.size,
      ready:n?.ready,frame:n?.frame,rx:n?.lastRx,phase:s?.phase,info:window.audit?.events,
      routes:Array.from(l?._links.values()||[],e=>e.routed?'wing':e.route||e.pc?.iceConnectionState),
      clocks:app?.race?.duel?.clock?.toFixed(2),rtt:l?.latency};
  }).catch(()=>({closed:true}))));
}
async function run(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const win=process.platform==='win32';
 const path=win?['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe'].find(f=>fs.existsSync(f)):'/usr/bin/google-chrome';
 if(!path)throw Error('Browser missing');
 browser=await chromium.launch({executablePath:path,headless:true,args:['--disable-webgl','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
 console.log('BROWSER',side,profile,win?'Windows':'Linux',path.includes('edge')?'Edge':'Chrome',browser.version());
 p=await browser.newPage({viewport:{width:1440,height:850}});
 p.on('pageerror',()=>nErrors++);
 await p.goto('http://127.0.0.1:'+server.address().port+'/');
 const wait=(fn,timeout=55000)=>p.waitForFunction(fn,null,{timeout,polling:140});
 await p.evaluate(async({profile,side,key})=>{
   const a=window.audit={events:{},proofs:new Map(),side,seq:0,proof:[]};
   const add=k=>a.events[k]=(a.events[k]||0)+1;
   // Test-only latch so that runners starting in a different order still
   // exercise a stalled FIRST seat, never an unrelated third-seat timeout.
   if(profile==='detour'){
     const receive=AirRooms.receive;
     AirRooms.receive=function(s,d,...args){
       if(d?.testPair===1&&d.list)a.testReady=true;
       if(d?.testRemote===1&&d.scan)a.remoteHere=true;
       return receive.call(this,s,d,...args);
     };
     if(side==='remote')setInterval(()=>{
       const s=AirRooms.state;
       if(s?.send&&!s.target&&!a.testReady&&s.rooms.size)s.send('list',{id:s.id,scan:1,testRemote:1});
     },880);
     let sent=0;
     if(side==='host')setInterval(()=>{
       const s=AirRooms.state;
       if(s?.host&&s.send&&s.pendingEdge?.accepted&&s.pendingEdge.seat===1&&sent++<12)
         s.send('list',{id:s.id,list:1,mode:LobbyUI.mode,count:1,testPair:1});
     },730);
   }
   // An independent ICE probe uses exactly the game's own discovery servers.
   // Only test-scoped opaque tags are exchanged to compare the three exits.
   const server=new CampusLink().configure({stun:true});
   const probe=new RTCPeerConnection(server._opts);
   probe.createDataChannel('check');
   probe.onicecandidate=async ev=>{
     const c=ev.candidate;
     if(c?.type!=='srflx'||!c.address)return;
     const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key+'|'+c.address)))).slice(0,12).join('-');
     if(!a.proof.includes(id))a.proof.push(id)
   };
   probe.setLocalDescription(await probe.createOffer()).catch(()=>{});setTimeout(()=>probe.close(),12500);
   const orig=AirRooms.tell;
   AirRooms.tell=async function(s,id,d,local){
     const k=add(d.t);
     if(profile==='rough'&&side==='remote'&&d.t==='answer'&&k===1){add('dropAnswer');return}
     if(profile==='rough'&&side==='first'&&d.t==='request'&&k===1){add('dropKnock');return}
     if(profile==='rough')await new Promise(r=>setTimeout(r,65+(k*129)%165));
     return orig.call(this,s,id,d,local);
   };
   const C=CampusLink.prototype,create=C._create,remove=C._remove;
   C._create=function(...args){
     const e=create.apply(this,args);
     if(profile==='detour'&&(side==='first'||side==='host'&&e.seat===1)){
       // Suppress only the first peer pair in the controlled test room.
       const set=e.pc.setRemoteDescription.bind(e.pc);
       e.pc.setRemoteDescription=({type,sdp})=>set({type,sdp:sdp.replace(/^a=candidate:.+$/gm,'a=candidate:1 1 udp 2130706431 127.0.0.1 9 typ host').replace(/^a=end-of-candidates\r?\n/gm,'')});
       e.pc.addIceCandidate=()=>Promise.resolve();
       add('blockedFirstPair');
     }
     return e
   };
   C._remove=function(e){
     if(!e.ready&&e.stats){
       add('checks-'+e.stats.requests+'-replies-'+e.stats.replies);
     }
     return remove.call(this,e);
   };
   const send=C._send;
   C._send=function(e,text,fast){
      if(profile==='rough'&&fast&&e.ready&&Lobby.match?.ready){
        const n=++a.seq;
        if(n%10===0){add('droppedPose');return true}
        setTimeout(()=>{if(this._live(e))send.call(this,e,text,fast)},(side==='first'?90:38)+(n*103%57));
        return true;
      }
      return send.call(this,e,text,fast);
   };
   const open=LobbyUI.connect;
   LobbyUI.connect=function(...args){
     const l=open.apply(this,args);
     if(l.audited)return l;
     l.audited=true;
     const on=l.onPacket;
     l.onPacket=(id,o)=>{
       if(o?.exitProof&&Array.isArray(o.exitProof)){a.proofs.set(id,o.exitProof);return}
       on(id,o);
     };
     return l;
   };
   setInterval(()=>{
     const l=LobbyUI.link;
     if(l?.connected&&a.proof.length&&!Lobby.match)l.send({exitProof:a.proof});
   },450);
   app.settings.sound=false;app.open('online');
 },{profile,side,key});
 const click=k=>p.locator('[data-lob="'+k+'"]').first().click({timeout:7000});
 stage='lobby';await wait(()=>!!AirRooms.state?.send,32000);
 if(host){
   await click('duel');await click('room-new');
 }else{
   stage='discover';await wait(()=>AirRooms.state?.rooms.size>0,100000);
   if(profile==='detour'&&side==='first')await wait(()=>audit.remoteHere,77000);
   if(profile==='detour'&&side==='remote'){
     await wait(()=>audit.testReady,95000);
   }
   await p.locator('[data-lob^="room-id-"]').first().click({timeout:7000});
 }
 stage='join';await wait(()=>LobbyUI.link?.peers.length===2,105000);
 await snap();
 if(host){
   stage='egress';
   await wait(()=>audit.proof.length&&audit.proofs.size===2&&LobbyUI.canStart,13000);
   const proof=await p.evaluate(()=>{
     const tags=[audit.proof,...audit.proofs.values()];
     const ok=tags.length===3&&tags.every((xs,i)=>xs.length>0&&xs.every(x=>!tags.some((ys,j)=>i!==j&&ys.includes(x))));
     return {distinct:ok,via:Array.from(LobbyUI.link._links.values(),e=>e.routed?'wing':'rtc')};
   });
   console.log('EXITS',JSON.stringify(proof));
   if(!proof.distinct||profile==='detour'&&!proof.via.includes('wing'))throw Error('proof');
   await sleep(850);await click('start');
 }
 stage='load';await wait(()=>Lobby.match?.ready&&app.race?.duel?.clock>0,55000);
 stage='play';await p.keyboard.down('w');await p.keyboard.down('f');await sleep(5500);await p.keyboard.up('f');await p.keyboard.up('w');
 const ok=await p.evaluate(()=>{
  const n=Lobby.match;
  return n?.peers.length===2&&n.frame>=30&&(n.host?[...n.players.values()].every(v=>v.rx>18):n.lastRx>18);
 });
 await snap();
 if(!ok||nErrors)throw Error('game');
 console.log('PASS',profile,side);
 await sleep(4800);
}
run().catch(async err=>{console.log('FAIL',profile,side,stage,err.name,nErrors);await snap();process.exitCode=1}).finally(async()=>{await browser?.close();server.close()});
