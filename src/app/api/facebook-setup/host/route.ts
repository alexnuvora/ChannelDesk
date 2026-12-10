import {admin} from '@/lib/mcp-oauth';
import {logFailure} from '@/lib/config';
import {readBoundedBody} from '@/lib/read-bounded-body';
import {authenticateSetupHost,setupHostCommand} from '@/lib/facebook-setup';
export const runtime='nodejs';
const headers={'Cache-Control':'no-store'};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
export async function POST(request:Request){
 if(!authenticateSetupHost(request.headers.get('authorization')))return reply({error:'unauthorized'},401);
 try{
  const parsed=setupHostCommand.safeParse(JSON.parse(await readBoundedBody(request,1300000)));
  if(!parsed.success)return reply({error:'invalid_request'},400);
  const c=parsed.data;const a=admin();
  if(c.action==='claim'){
   const {data,error}=await a.rpc('claim_facebook_setup');if(error)throw error;
   return reply(data);
  }
  const {data,error}=await a.rpc('finish_facebook_setup',{p_id:c.id,p_lease:c.lease,p_seq:c.seq,p_state:c.state,p_frame:c.frame});
  if(error)throw error;return reply({accepted:data===true},data===true?200:409);
 }catch(e){logFailure('facebook.setup.host.failed',e);return reply({error:'unavailable'},503);}
}
