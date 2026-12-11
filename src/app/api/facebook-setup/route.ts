import {createClient} from '@/lib/supabase/server';
import {admin,assertWorkspaceAccess} from '@/lib/mcp-oauth';
import {appOrigin,logFailure} from '@/lib/config';
import {readBoundedBody} from '@/lib/read-bounded-body';
import {setupPublicKey,setupUserCommand} from '@/lib/facebook-setup';
export const runtime='nodejs';
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
export async function POST(request:Request){
 if(request.headers.get('origin')!==appOrigin())return reply({error:'Forbidden'},403);
 try{
  const db=await createClient();const {data:{user}}=await db.auth.getUser();
  if(!user)return reply({error:'Sign in to ChannelDesk first'},401);
  const parsed=setupUserCommand.safeParse(JSON.parse(await readBoundedBody(request,20000)));
  if(!parsed.success)return reply({error:'Invalid setup request'},400);
  const c=parsed.data;
  if(await assertWorkspaceAccess(user.id,c.workspaceId).catch(()=>null)!=='owner')return reply({error:'Workspace owner required'},403);
  const key=setupPublicKey();
  if(c.action==='config')return reply({publicKey:key});
  if(c.action!=='revoke'&&!key)return reply({error:'Remote setup is not configured'},503);
  const a=admin();
  if(c.action==='current'){
   const {error:cleanup}=await a.rpc('cleanup_facebook_setup');if(cleanup)throw cleanup;
   const {data,error}=await a.from('facebook_setup_sessions').select('id,state,seq,expires_at').eq('workspace_id',c.workspaceId).eq('user_id',user.id).in('state',['queued','running','ready','saved']).order('created_at',{ascending:false}).limit(1).maybeSingle();
   if(error)throw error;
   // Only the signed-in owner's quota history; no other browser's identity or activity.
   const {data:recent,error:quotaError}=await a.from('facebook_setup_sessions').select('created_at').eq('user_id',user.id).gt('created_at',new Date(Date.now()-3600000).toISOString()).order('created_at',{ascending:true}).limit(4);
   if(quotaError)throw quotaError;
   const oldest=recent?.[0]?.created_at;
   const retryAt=recent?.length===4&&oldest&&Number.isFinite(Date.parse(oldest))?new Date(Date.parse(oldest)+3600000).toISOString():null;
   return reply({session:data,retryAt,serverNow:new Date().toISOString()});
  }
  if(c.action==='start'){
   const {error}=await a.rpc('start_facebook_setup',{p_id:c.id,p_workspace:c.workspaceId,p_user:user.id,p_wrapped:c.wrappedKey});
   if(error){
    if(error.message==='Browser busy')return reply({error:'The remote browser is currently busy. Check for an existing setup or try again shortly.'},409);
    if(error.message==='Setup limit reached'){
     const {data:oldest}=await a.from('facebook_setup_sessions').select('created_at').eq('user_id',user.id).gt('created_at',new Date(Date.now()-3600000).toISOString()).order('created_at',{ascending:true}).limit(1).maybeSingle();
     const retryAt=oldest&&Number.isFinite(Date.parse(oldest.created_at))?new Date(Date.parse(oldest.created_at)+3600000).toISOString():null;
     return reply({error:'You have reached the four setups per hour safety limit.',retryAt,serverNow:new Date().toISOString()},429);
    }
    logFailure('facebook.setup.start.failed',error);return reply({error:'Could not start the remote browser. Check the connection and try again.'},503);
   }
   return reply({id:c.id,state:'queued',seq:0});
  }
  if(c.action==='step'){
   const {data,error}=await a.rpc('queue_facebook_setup_step',{p_id:c.id,p_workspace:c.workspaceId,p_user:user.id,p_seq:c.seq,p_kind:c.kind,p_command:c.command});
   if(error||!data)return reply({error:'Setup changed or expired. Check status before another action.'},409);
   return reply({id:c.id,state:'queued',seq:c.seq});
  }
  if(c.action==='revoke'){
   const {data,error}=await a.rpc('revoke_facebook_setup',{p_id:c.id,p_workspace:c.workspaceId,p_user:user.id});
   if(error||!data)return reply({error:'Session is no longer active'},409);
   return reply({state:'revoked'});
  }
  const {error:cleanup}=await a.rpc('cleanup_facebook_setup');if(cleanup)throw cleanup;
  const {data,error}=await a.from('facebook_setup_sessions').select('id,state,seq,frame,expires_at').eq('id',c.id).eq('workspace_id',c.workspaceId).eq('user_id',user.id).maybeSingle();
  if(error)throw error;if(!data)return reply({error:'Setup not found'},404);
  return reply(data);
 }catch(e){logFailure('facebook.setup.request.failed',e);return reply({error:'Setup unavailable'},503);}
}
