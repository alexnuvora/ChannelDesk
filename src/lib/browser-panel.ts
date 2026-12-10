import {appOrigin} from './config';
import {admin,assertWorkspaceAccess} from './mcp-oauth';
import {getBrowserInspection} from './oracle-browser';
import {setupPublicKey} from './facebook-setup';

export const browserPanelUri='ui://channeldesk/browser-panel-v1.html';
export const browserPanelMime='text/html;profile=mcp-app';

// Only non-sensitive connection state and public, unauthenticated inspection images.
// Never select a private frame, command, wrapped key, cookie or credential.
export async function browserPanel(userId:string,workspaceId:string,jobId?:string){
 const role=await assertWorkspaceAccess(userId,workspaceId);
 if(role!=='owner'&&role!=='admin')throw new Error('Browser panel requires a workspace owner or administrator.');
 const configured=role==='owner'&&!!setupPublicKey();
 let state=role==='owner'?'not_configured':'owner_required',expiresAt:string|null=null;
 if(configured){
  const {data,error}=await admin().from('facebook_setup_sessions').select('state,expires_at,updated_at').eq('workspace_id',workspaceId).eq('user_id',userId).in('state',['queued','running','ready','saved']).order('created_at',{ascending:false}).limit(1).maybeSingle();
  if(error)throw new Error('Facebook connection status unavailable.');
  state='not_connected';
  if(data){
   const expired=Date.parse(data.expires_at)<=Date.now()||(data.state==='ready'&&Date.parse(data.updated_at)<Date.now()-180000);
   state=expired?'expired':data.state;expiresAt=data.expires_at;
  }
 }
 let inspection:null|{state:string;path?:string;viewport?:string;message?:string}=null;
 let publicJpeg:string|undefined;
 if(jobId){
  const job=await getBrowserInspection(userId,workspaceId,jobId);
  inspection={state:job.state};
  if(job.result?.ok){publicJpeg=job.result.screenshotJpegBase64;inspection.path=job.result.path;inspection.viewport=job.result.viewport.width+' × '+job.result.viewport.height;}
  else if(job.result&&!job.result.ok)inspection.message=job.result.error;
 }
 const result={workspaceId,jobId:jobId||null,state,expiresAt,setupUrl:new URL('/groups?workspace='+encodeURIComponent(workspaceId),appOrigin()).href,inspection,automaticGroupPosting:false};
 return {content:[{type:'text' as const,text:JSON.stringify(result)}],structuredContent:{result},_meta:publicJpeg?{publicJpeg}:{}};
}

export const browserPanelHtml=String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
:root{color-scheme:light dark;font:14px system-ui,sans-serif}*{box-sizing:border-box}body{margin:0;padding:12px;color:CanvasText;background:Canvas}main{border:1px solid color-mix(in srgb,CanvasText 18%,transparent);border-radius:14px;overflow:hidden}header,section,footer{padding:12px 14px}header{display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid color-mix(in srgb,CanvasText 15%,transparent)}h2{font-size:15px;margin:0}p{margin:7px 0;line-height:1.5}small{opacity:.75}.bar{display:flex;gap:8px;flex-wrap:wrap}button,a.action{font:inherit;border:1px solid color-mix(in srgb,CanvasText 25%,transparent);border-radius:8px;padding:9px 12px;background:Canvas;color:CanvasText;cursor:pointer;text-decoration:none}button:disabled{opacity:.5;cursor:default}a.primary{background:CanvasText;color:Canvas}img{display:block;max-width:100%;max-height:560px;margin:auto;object-fit:contain}#preview{background:color-mix(in srgb,CanvasText 5%,Canvas);border-top:1px solid color-mix(in srgb,CanvasText 15%,transparent)}[hidden]{display:none!important}#error{color:#b45309}
</style></head><body><main><header><h2>ChannelDesk Browser</h2><small id="status" role="status">Connecting…</small></header><section><p id="detail">Checking your Facebook browser connection.</p><p><small>Sign-in and verification take place in ChannelDesk, outside this chat. No passwords, private browser images or cookies are returned here.</small></p><div class="bar"><a id="login" class="action primary" target="_blank" rel="noopener noreferrer" hidden>Open secure sign-in</a><button id="refresh" disabled>Refresh status</button></div><p id="error" role="alert" hidden></p></section><section id="preview" hidden><p><strong>Public browser preview</strong> <small id="metrics"></small></p><img id="image" alt="Public, unauthenticated ChannelDesk browser screenshot" hidden></section><footer><small>Automatic Facebook group posting is not enabled.</small></footer></main>
<script>
const $=id=>document.getElementById(id);
let seq=0,ready=false,model=null,busy=false;
const pending=new Map();
function notify(method,params){parent.postMessage({jsonrpc:'2.0',method,params},'*')}
function request(method,params){return new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(Error('Connection timed out'));},20000);pending.set(id,{resolve,reject,timer});parent.postMessage({jsonrpc:'2.0',id,method,params},'*')})}
const labels={not_configured:'Not configured',owner_required:'Owner required',not_connected:'Not connected',queued:'Waiting for browser',running:'Browser starting',ready:'Sign-in in progress',saved:'Session saved',expired:'Session expired'};
function render(response){
 const value=response?.structuredContent?.result;if(!value||typeof value.workspaceId!=='string')return;
 model=value;$('status').textContent=labels[value.state]||'Unknown';
 $('detail').textContent=value.state==='saved'?'Browser session saved on Oracle. This is not permission to post automatically.':value.state==='not_configured'?'The private Oracle worker has not been configured.':value.state==='owner_required'?'Only the workspace owner can complete Facebook sign-in.':'Open the secure setup page to sign in or manage the saved session.';
 if(value.expiresAt&&value.state==='saved'){$('detail').textContent+=' Expires '+new Date(value.expiresAt).toLocaleString()+'.'}
 try{const u=new URL(value.setupUrl);if(u.protocol==='https:'&&u.pathname==='/groups'){ $('login').href=u.href;$('login').hidden=value.state==='owner_required';}}catch{}
 $('preview').hidden=!value.inspection;$('metrics').textContent=value.inspection?[value.inspection.state,value.inspection.path,value.inspection.viewport,value.inspection.message].filter(Boolean).join(' · '):'';
 const jpeg=response?._meta?.publicJpeg;
 $('image').hidden=!(typeof jpeg==='string'&&jpeg.length<=1200000&&/^[A-Za-z0-9+/]+={0,2}$/.test(jpeg));
 if(!$('image').hidden)$('image').src='data:image/jpeg;base64,'+jpeg;else $('image').removeAttribute('src');
 $('refresh').disabled=!ready||busy;
}
function fail(){ $('error').textContent='Could not update the browser panel. Try refreshing its status.';$('error').hidden=false; }
window.addEventListener('message',event=>{if(event.source!==parent)return;const m=event.data;if(!m||m.jsonrpc!=='2.0')return;
 if(typeof m.id==='number'&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(m.error):p.resolve(m.result);}
 if(m.method==='ui/notifications/tool-result')render(m.params);
});
$('refresh').onclick=async()=>{if(!ready||!model||busy)return;busy=true;$('refresh').disabled=true;$('error').hidden=true;try{const args={workspaceId:model.workspaceId};if(model.jobId)args.jobId=model.jobId;const r=await request('tools/call',{name:'refresh_browser_panel',arguments:args});if(r?.isError)throw Error('Tool failed');render(r);}catch{fail()}finally{busy=false;$('refresh').disabled=false;}};
$('login').onclick=async e=>{if(!ready)return;e.preventDefault();try{await request('ui/open-link',{url:$('login').href});}catch{fail();}};
request('ui/initialize',{appInfo:{name:'ChannelDesk Browser',version:'1.0.0'},appCapabilities:{},protocolVersion:'2026-01-26'}).then(()=>{ready=true;notify('ui/notifications/initialized',{});$('refresh').disabled=!model;}).catch(fail);
</script></body></html>`;
