import {dispatchDuePublications} from '@/lib/publishing';
import {admin,hashSecret} from '@/lib/mcp-oauth';
import {logFailure} from '@/lib/config';
import {runFlows} from '@/lib/flows';
export const runtime='nodejs';
export const maxDuration=300;
const headers={'Cache-Control':'no-store','X-ChannelDesk-Scheduler':'2'};
export async function GET(request:Request){
 const token=request.headers.get('authorization')?.replace(/^Bearer /,'')||'';
 if(!/^[A-Za-z0-9_-]{43}$/.test(token))return Response.json({error:'Unauthorized'},{status:401,headers});
 try{
  const {data,error}=await admin().rpc('consume_scheduler_ticket',{p_hash:hashSecret(token)});
  if(error)throw error;if(!data)return Response.json({error:'Unauthorized'},{status:401,headers});
  if(new URL(request.url).searchParams.get('dry_run')==='true')return Response.json({ok:true,dryRun:true},{headers});
  // Cleanup is independent of relay availability and must never interrupt publishing.
  if(process.env.ORACLE_BROWSER_RELAY_TOKEN){try{const {error:cleanupError}=await admin().rpc('cleanup_oracle_browser_jobs');if(cleanupError)logFailure('scheduler.browser_cleanup.failed',cleanupError);}catch(e){logFailure('scheduler.browser_cleanup.failed',e);}}
  const results=await dispatchDuePublications(3);let aiWorker:null|Record<string,unknown>=null;const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL,serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;if(supabaseUrl&&serviceKey){try{const wr=await fetch(supabaseUrl+'/functions/v1/job-worker',{method:'POST',headers:{Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(180000)});aiWorker=await wr.json().catch(()=>({ok:false,status:wr.status}));if(!wr.ok)logFailure('scheduler.ai_worker.failed',aiWorker);}catch(e){logFailure('scheduler.ai_worker.failed',e)}}const {data:scheduled}=await admin().from('automation_flows').select('workspace_id').eq('trigger_type','schedule').eq('active',true);const workspaces=[...new Set((scheduled||[]).map((x:any)=>x.workspace_id))];const flowResults=[];for(const workspaceId of workspaces)flowResults.push(...await runFlows({type:'schedule',workspaceId,payload:{firedAt:new Date().toISOString()}}));return Response.json({ok:true,processed:results.length,results,aiWorker,flows:flowResults},{headers});
 }catch(e){logFailure('scheduler.request.failed',e);return Response.json({ok:false,error:'Scheduler unavailable. Check saved delivery states before retrying.'},{status:503,headers});}
}
