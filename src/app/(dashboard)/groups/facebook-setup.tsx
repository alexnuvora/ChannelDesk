'use client';
import {useEffect,useRef,useState} from 'react';
import {remainingSetupSeconds,formatSetupCountdown} from '@/lib/facebook-setup-countdown';
import {ArrowLeft,ArrowRight,Lock,Monitor,RefreshCw} from 'lucide-react';
type SetupState='queued'|'running'|'ready'|'saved'|'failed'|'revoked'|'expired';
type Session={id:string;state:SetupState;seq:number;frame?:string|null;expires_at?:string;created_at?:string;updated_at?:string};
type BrowserAction={op:'click';x:number;y:number}|{op:'text';text:string}|{op:'key';key:string}|{op:'scroll';dy:number}|{op:'refresh'}|{op:'save'};
const encode=(bytes:Uint8Array)=>{let out='';for(let i=0;i<bytes.length;i+=8192)out+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(out);};
const decode=(value:string)=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const aad=(id:string,seq:number,direction:string)=>new TextEncoder().encode(id+':'+seq+':'+direction);
async function encrypt(key:CryptoKey,id:string,seq:number,action:BrowserAction){
 const nonce=crypto.getRandomValues(new Uint8Array(12));
 const clear=new TextEncoder().encode(JSON.stringify(action));
 try{const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:aad(id,seq,'command')},key,clear));const out=new Uint8Array(12+encrypted.length);out.set(nonce);out.set(encrypted,12);return encode(out);}finally{clear.fill(0);}
}
async function decryptFrame(key:CryptoKey,id:string,seq:number,frame:string){
 const packed=decode(frame);const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:packed.slice(0,12),additionalData:aad(id,seq,'frame')},key,packed.slice(12));
 const data=JSON.parse(new TextDecoder().decode(clear));
 if(typeof data.jpeg!=='string'||typeof data.origin!=='string'||!/^https:\/\/(?:www\.|m\.|web\.|mbasic\.|accountscenter\.|auth\.)?facebook\.com$/.test(data.origin))throw new Error('Unexpected provider origin');
 return {url:URL.createObjectURL(new Blob([decode(data.jpeg)],{type:'image/jpeg'})),origin:data.origin as string};
}
export function FacebookSetup({workspaceId}:{workspaceId:string}){
 const [session,setSession]=useState<Session|null>(null),[publicKey,setPublicKey]=useState<string|null>(null),[frame,setFrame]=useState<string|null>(null),[origin,setOrigin]=useState(''),[error,setError]=useState(''),[working,setWorking]=useState(false),[confirmed,setConfirmed]=useState(false),[loaded,setLoaded]=useState(false),[ownsKey,setOwnsKey]=useState(false),[retryAt,setRetryAt]=useState<string|null>(null),[serverOffset,setServerOffset]=useState(0),[now,setNow]=useState(()=>Date.now()),[startupAt,setStartupAt]=useState<number|null>(null),[lastTap,setLastTap]=useState<{x:number;y:number}|null>(null);
 const key=useRef<CryptoKey|null>(null),guard=useRef(false),input=useRef<HTMLInputElement>(null),frameRef=useRef<string|null>(null),imageRef=useRef<HTMLImageElement>(null),pointer=useRef<{id:number;x:number;y:number}|null>(null),displayedFrame=useRef<{id:string;seq:number}|null>(null),pending=useRef<{seq:number;until:number}|null>(null);
 async function api(body:Record<string,unknown>){
  const r=await fetch('/api/facebook-setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,workspaceId}),cache:'no-store',signal:AbortSignal.timeout(15000)});
  const data=await r.json();if(!r.ok){if(r.status===429&&typeof data.retryAt==='string'){setRetryAt(data.retryAt);setNow(Date.now());if(Number.isFinite(Date.parse(data.serverNow)))setServerOffset(Date.parse(data.serverNow)-Date.now());}throw new Error(typeof data.error==='string'?data.error:'Setup request failed');}return data;
 }
 function clearFrame(){frameRef.current=null;displayedFrame.current=null;pointer.current=null;setLastTap(null);setFrame(null);setOrigin('');}
 // Release the previous object URL only after React commits its replacement.
 useEffect(()=>()=>{if(frame)URL.revokeObjectURL(frame);},[frame]);
 useEffect(()=>{
  let alive=true;
  (async()=>{try{
   const call=async(action:string)=>{const r=await fetch('/api/facebook-setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({workspaceId,action}),cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error('Could not check setup');return r.json();};
   const c=await call('config');if(!alive)return;setPublicKey(c.publicKey);
   if(c.publicKey){const s=await call('current');if(alive){setSession(s.session);setRetryAt(s.retryAt||null);setNow(Date.now());if(Number.isFinite(Date.parse(s.serverNow)))setServerOffset(Date.parse(s.serverNow)-Date.now());}}
  }catch{if(alive)setError('Could not check the remote browser. Refresh to try again.');}finally{if(alive)setLoaded(true);}})();
  return()=>{alive=false;key.current=null;frameRef.current=null;displayedFrame.current=null;pending.current=null;};
 },[workspaceId]);
 useEffect(()=>{
  if(!session||!ownsKey||!['queued','running','ready'].includes(session.state))return;
  const id=session.id;let alive=true;let timer:ReturnType<typeof setTimeout>;
  const poll=async()=>{try{
   const response=await fetch('/api/facebook-setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({workspaceId,action:'status',id}),cache:'no-store',signal:AbortSignal.timeout(15000)});
   if(response.status===404){if(!alive)return;clearFrame();key.current=null;setOwnsKey(false);setSession(null);setStartupAt(null);setError('This setup is no longer available. Start a new connection.');return;}if(!response.ok)throw new Error('Setup connection interrupted');
   const s:Session=await response.json();if(!alive)return;
   if(pending.current&&s.seq<pending.current.seq&&Date.now()<pending.current.until){timer=setTimeout(poll,1800);return;}
   if(pending.current&&s.seq>=pending.current.seq)pending.current=null;
   if(s.state==='ready'&&s.frame&&key.current){
    // Keep the last image until a genuinely new frame has been decrypted.
    if(displayedFrame.current?.id!==id||displayedFrame.current.seq!==s.seq){
     const view=await decryptFrame(key.current,id,s.seq,s.frame);
     if(!alive||(pending.current&&s.seq<pending.current.seq)){URL.revokeObjectURL(view.url);if(alive)timer=setTimeout(poll,600);return;}
     displayedFrame.current={id,seq:s.seq};frameRef.current=view.url;setFrame(view.url);setOrigin(view.origin);
    }
   }else if(!['queued','running','ready'].includes(s.state)){clearFrame();key.current=null;setOwnsKey(false);setStartupAt(null);}
   setSession(s);if(s.state==='failed'){pending.current=null;setError(s.seq===0?'The remote browser could not open Facebook. The worker reported a launch failure.':'The remote browser could not complete your last action. Start a new setup if needed.');}else if(s.state==='expired'){pending.current=null;setError('The browser session expired or did not respond in time. Start a new setup.');}else if(s.state==='revoked'){pending.current=null;setError('This browser setup was cancelled.');}else if(pending.current&&s.seq<pending.current.seq){pending.current=null;setError('Previous action was not acknowledged. Review the current view before trying again.');}else setError('');if(s.state==='ready'&&s.frame)setStartupAt(null);
   if(['queued','running','ready'].includes(s.state))timer=setTimeout(poll,s.state==='ready'?5000:1800);
  }catch{if(alive){setError('Remote connection interrupted. Checking again; do not repeat the previous action.');timer=setTimeout(poll,3500);}}};
  timer=setTimeout(poll,600);return()=>{alive=false;clearTimeout(timer);};
 },[workspaceId,session?.id,session?.state,session?.seq,ownsKey]);
 const remaining=remainingSetupSeconds(retryAt,serverOffset,now);
 useEffect(()=>{if(!retryAt&&!startupAt)return;const tick=()=>setNow(Date.now());tick();const timer=setInterval(tick,1000);return()=>clearInterval(timer);},[retryAt,startupAt]);
 const elapsed=startupAt?Math.max(0,Math.floor((now-startupAt)/1000)):0;
 const starting=ownsKey&&session?.seq===0&&['queued','running','ready'].includes(session.state)&&!frame;
 async function start(){
  if(guard.current||!publicKey||!crypto.subtle||remainingSetupSeconds(retryAt,serverOffset,Date.now())>0)return;guard.current=true;setWorking(true);setError('');setRetryAt(null);clearFrame();
  const id=crypto.randomUUID();const raw=crypto.getRandomValues(new Uint8Array(32));
  try{
   const host=await crypto.subtle.importKey('spki',decode(publicKey),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
   key.current=await crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);
   const wrapped=await crypto.subtle.encrypt({name:'RSA-OAEP'},host,raw);
   // Set local state before the request so an ambiguous network response can be checked.
   // Begin polling only after the start has been acknowledged or recovered.
   const created=Date.now();setNow(created);setStartupAt(created);
   await api({action:'start',id,wrappedKey:encode(new Uint8Array(wrapped))});
   setSession({id,state:'queued',seq:0});setOwnsKey(true);setConfirmed(false);
  }catch(e){setError(e instanceof Error?e.message:'Unable to start');
   // Recover the original session and key if the start succeeded but its response was lost.
   let recovered=false;
   try{const current=await api({action:'current'});if(current.session){setSession(current.session);recovered=current.session.id===id&&!!key.current&&['queued','running','ready'].includes(current.session.state);}else setSession(null);setRetryAt(current.retryAt||null);setNow(Date.now());if(Number.isFinite(Date.parse(current.serverNow)))setServerOffset(Date.parse(current.serverNow)-Date.now());}catch{/* preserve the original error */}
   setOwnsKey(recovered);if(!recovered){key.current=null;setStartupAt(null);}else{setConfirmed(false);setError('Setup accepted. Checking the remote browser.');}
  }
  finally{raw.fill(0);guard.current=false;setWorking(false);}
 }
 async function step(action:BrowserAction){
  if(guard.current||session?.state!=='ready'||!key.current)return;
  guard.current=true;setWorking(true);setError('');
  const id=session.id,seq=session.seq+1;
  try{
   const command=await encrypt(key.current,id,seq,action);
   pending.current={seq,until:Date.now()+15000};setSession({...session,state:'queued',seq,frame:null});
   await api({action:'step',id,seq,kind:action.op==='save'?'save':'step',command});
  }catch{setError('Action acknowledgement unavailable. Checking current state; do not repeat it.');}
  finally{guard.current=false;setWorking(false);}
 }
 async function revoke(){
  if(!session||guard.current)return;guard.current=true;setWorking(true);
  try{await api({action:'revoke',id:session.id});clearFrame();key.current=null;setOwnsKey(false);setSession({...session,state:'revoked'});setStartupAt(null);setError('');}
  catch{setError('Could not disconnect. Reload and check session status.');}finally{guard.current=false;setWorking(false);}
 }
 const active=session&&['queued','running','ready','saved'].includes(session.state);
 const enabled=session?.state==='ready'&&ownsKey&&!!frame&&!working&&displayedFrame.current?.id===session.id&&displayedFrame.current.seq===session.seq;
 const updating=!!frame&&!enabled;
 function tapAt(clientX:number,clientY:number){
  if(!enabled||guard.current||!imageRef.current)return;
  const r=imageRef.current.getBoundingClientRect();
  if(r.width<=0||r.height<=0||clientX<r.left||clientX>r.right||clientY<r.top||clientY>r.bottom)return;
  const x=Math.max(0,Math.min(959,Math.floor((clientX-r.left)/r.width*960))),y=Math.max(0,Math.min(699,Math.floor((clientY-r.top)/r.height*700)));
  setLastTap({x,y});void step({op:'click',x,y});
 }
 function keyStep(k:string){setLastTap(null);void step({op:'key',key:k});}
 return <section className="panel">
  <div className="panelhead"><h2><Monitor size={19}/> Facebook browser connection</h2><span className="muted">{session?.state==='saved'?'Session saved':active?'Setup in progress':publicKey?'Not connected':'Not enabled'}</span></div>
  <p>Open a private remote browser and sign in directly to Facebook. Complete any verification yourself. ChannelDesk does not request your Facebook password or cookies as account settings. Browser inputs and images use an encrypted transport; saved sessions stay on Oracle.</p>
  <p className="muted"><Lock size={14}/> Manual sign-in only. Automatic posting is not enabled. Setup expires after 15 minutes; saved session expires after 24 hours.</p>
  {error&&<p role="alert" className="notice error">{error}</p>}
  {remaining>0&&<div className="notice error"><strong>Setup limit reached</strong><p style={{margin:'6px 0'}}>You can start another setup in <strong role="timer" aria-live="off" style={{fontVariantNumeric:'tabular-nums'}}>{formatSetupCountdown(remaining)}</strong>.</p><span>Four setups per hour. Connect Facebook becomes available automatically.</span></div>}
  {retryAt&&remaining===0&&!active&&<p role="status" className="notice">You can try connecting again now.</p>}
  {!loaded?<p>Checking connection…</p>:!publicKey?<p className="notice">The private Oracle sign-in worker is not configured yet.</p>:!active?<button className="button" type="button" onClick={start} disabled={working||remaining>0}>{remaining>0?'Try again in '+formatSetupCountdown(remaining):'Connect Facebook'}</button>:session?.state==='saved'?<><p role="status">Browser session saved on Oracle. This does not confirm permission to publish automatically.</p><button className="secondary-button" type="button" onClick={revoke} disabled={working}>Disconnect and delete session</button></>:!ownsKey?<><p className="notice">This setup was opened in another tab or interrupted. Cancel it and begin a new session.</p><button className="secondary-button" type="button" onClick={revoke} disabled={working}>Cancel previous setup</button></>:<>
   <p role="status" style={{minHeight:'1.5em'}}>{enabled?'Remote Facebook browser ready':updating?'Updating remote browser…':session?.state==='queued'?'Waiting for the browser worker…':session?.state==='running'?'Opening Facebook securely…':'Receiving browser image…'}</p>
   {starting&&<div className="notice" role="status"><strong>{formatSetupCountdown(elapsed)} elapsed</strong><p style={{margin:'6px 0'}}>{elapsed>=75?'The browser is taking longer than expected. Cancel this setup if it does not respond; do not repeatedly reconnect.':session?.state==='queued'?'Your request has been accepted. Waiting for the Oracle worker.':'The worker is preparing your private browser.'}</p></div>}
   {frame&&<p className="muted"><Lock size={14}/> {origin} · Private remote browser</p>}
   {frame&&<div style={{position:'relative'}}><button type="button" aria-label="Tap the remote Facebook browser to select a field. Keyboard navigation is available below." disabled={!enabled} aria-busy={updating} style={{display:'block',padding:0,border:0,width:'100%',background:'transparent',lineHeight:0,opacity:1,cursor:enabled?'crosshair':'wait',touchAction:'pan-y pinch-zoom',transform:'none'}}
    onPointerDown={e=>{if(enabled&&e.isPrimary&&e.button===0)pointer.current={id:e.pointerId,x:e.clientX,y:e.clientY};}}
    onPointerCancel={()=>{pointer.current=null;}} onPointerLeave={()=>{pointer.current=null;}}
    onPointerUp={e=>{const p=pointer.current;pointer.current=null;if(!p||p.id!==e.pointerId||Math.hypot(e.clientX-p.x,e.clientY-p.y)>12)return;tapAt(e.clientX,e.clientY);}}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img ref={imageRef} src={frame} draggable={false} alt="Private remote Facebook browser. Tap a field, or use Previous and Next field below." style={{width:'100%',height:'auto',aspectRatio:'960 / 700',display:'block',userSelect:'none',pointerEvents:'none'}}/>
   </button>{lastTap&&<span aria-hidden="true" style={{position:'absolute',left:(lastTap.x/960*100)+'%',top:(lastTap.y/700*100)+'%',width:22,height:22,transform:'translate(-50%,-50%)',border:'2px solid #2563eb',borderRadius:'50%',boxShadow:'0 0 0 2px #fff',pointerEvents:'none'}}/>}</div>}
   {frame&&<><p className="muted" style={{margin:'8px 0'}}>Tap a field in the browser, or use Previous/Next field. Wait until the browser is ready, then type below.</p>
   <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:8,margin:'8px 0'}}><button type="button" className="secondary-button" style={{minHeight:44}} disabled={!enabled} onClick={()=>keyStep('Shift+Tab')}><ArrowLeft size={16}/> Previous field</button><button type="button" className="secondary-button" style={{minHeight:44}} disabled={!enabled} onClick={()=>keyStep('Tab')}>Next field <ArrowRight size={16}/></button></div>
   <div style={{display:'flex',flexDirection:'column',gap:8,marginTop:12}}><label style={{display:'flex',flexDirection:'column',gap:6}}>Type into the focused field<input ref={input} type="password" autoComplete="off" spellCheck={false} maxLength={1000} disabled={!enabled} placeholder="Private text — sent to remote browser" style={{width:'100%',minWidth:0,minHeight:44,fontSize:16}}/></label>
   <button type="button" className="button" style={{minHeight:44,width:'100%'}} disabled={!enabled} onClick={()=>{const value=input.current?.value||'';if(input.current)input.current.value='';if(value)void step({op:'text',text:value});}}>Send text</button></div>
   <div className="planner-export-actions"><button type="button" className="secondary-button" disabled={!enabled} onClick={()=>keyStep('Enter')}>Submit / Enter</button><button type="button" className="secondary-button" disabled={!enabled} onClick={()=>keyStep('Backspace')}>Delete character</button><details><summary>More keyboard controls</summary><div className="planner-export-actions">{['Escape','ArrowDown','ArrowUp'].map(k=><button type="button" key={k} className="secondary-button" disabled={!enabled} onClick={()=>keyStep(k)}>{k}</button>)}</div></details><button type="button" className="secondary-button" disabled={!enabled} onClick={()=>step({op:'scroll',dy:450})}>Scroll down</button><button type="button" className="secondary-button" disabled={!enabled} onClick={()=>step({op:'scroll',dy:-450})}>Scroll up</button><button type="button" className="secondary-button" disabled={!enabled} onClick={()=>step({op:'refresh'})}><RefreshCw size={14}/> Refresh view</button></div>
   <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I have signed in and verified the correct Facebook account in the remote browser.</label>
   <div className="planner-export-actions"><button type="button" className="button" disabled={!enabled||!confirmed} onClick={()=>step({op:'save'})}>Save browser session</button></div></>}
   <button type="button" className="secondary-button" onClick={revoke} disabled={working}>Cancel setup</button>
  </>}
 </section>;
}
