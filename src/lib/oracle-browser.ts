import {createHash,timingSafeEqual} from 'node:crypto';
import * as z from 'zod/v4';
import {admin,assertWorkspaceAccess} from './mcp-oauth';

export const browserPaths=['/','/login','/groups','/planner','/connections'] as const;
export const inspectionSchema=z.object({path:z.enum(browserPaths),viewport:z.enum(['desktop','mobile']),scrollY:z.number().int().min(0).max(4000).default(0)}).strict();
export const browserResultSchema=z.discriminatedUnion('ok',[
 z.object({ok:z.literal(false),error:z.enum(['invalid_request','browser_operation_failed','response_too_large','relay_failed'])}).strict(),
 z.object({ok:z.literal(true),httpStatus:z.number().int().min(100).max(599).nullable(),path:z.string().max(256),title:z.string().max(200),viewport:z.object({width:z.number().int().min(1).max(2000),height:z.number().int().min(1).max(2000),scrollWidth:z.number().int().min(1).max(20000)}).strict(),horizontalOverflow:z.boolean(),screenshotJpegBase64:z.string().min(4).max(1200000).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).strict()
]);
export function browserRelayConfigured(){return /^[a-f0-9]{64}$/.test(process.env.ORACLE_BROWSER_RELAY_TOKEN_SHA256||'');}
export function authenticateBrowserRelay(header:string|null){
 const expected=process.env.ORACLE_BROWSER_RELAY_TOKEN_SHA256||'';
 if(!browserRelayConfigured()||!header?.startsWith('Bearer '))return false;
 const supplied=header.slice(7);
 return /^[A-Za-z0-9_-]{43}$/.test(supplied)&&timingSafeEqual(createHash('sha256').update(supplied,'ascii').digest(),Buffer.from(expected,'hex'));
}
async function owner(userId:string,workspaceId:string){
 const role=await assertWorkspaceAccess(userId,workspaceId);
 if(role!=='owner'&&role!=='admin')throw new Error('Browser inspection requires a workspace owner or administrator.');
}
export async function queueBrowserInspection(userId:string,workspaceId:string,input:unknown){
 await owner(userId,workspaceId);
 if(!browserRelayConfigured())throw new Error('Oracle browser relay is not configured.');
 const request=inspectionSchema.parse(input);
 const {data,error}=await admin().rpc('enqueue_oracle_browser_job',{p_user:userId,p_workspace:workspaceId,p_request:request});
 if(error||!data)throw new Error('Could not queue browser inspection. Check deployment, outstanding jobs and hourly quota.');
 return {jobId:data,state:'queued',mode:'public-read-only',note:'Use get_browser_inspection to retrieve the result. Authentication and website mutations are not supported.'};
}
export async function getBrowserInspection(userId:string,workspaceId:string,jobId:string){
 await owner(userId,workspaceId);
 const {data,error}=await admin().from('oracle_browser_jobs').select('id,state,request,result,created_at,expires_at,lease_until,completed_at').eq('id',jobId).eq('workspace_id',workspaceId).eq('user_id',userId).maybeSingle();
 if(error||!data)throw new Error('Browser inspection not found or unavailable.');
 const expired=(data.state==='queued'&&Date.parse(data.expires_at)<=Date.now())||(data.state==='running'&&Date.parse(data.lease_until)<=Date.now());
 const fresh=data.completed_at&&Date.parse(data.completed_at)>Date.now()-600000;
 const result=fresh&&data.result?browserResultSchema.parse(data.result):null;
 return {jobId:data.id,state:expired?'expired':data.state,request:data.request,result,completedAt:data.completed_at};
}
export async function claimBrowserInspection(){
 const {data,error}=await admin().rpc('claim_oracle_browser_job');
 if(error)throw new Error('Browser queue unavailable.');
 return data;
}
export async function finishBrowserInspection(id:string,leaseToken:string,input:unknown){
 const result=browserResultSchema.parse(input);
 const {data,error}=await admin().rpc('finish_oracle_browser_job',{p_id:id,p_lease:leaseToken,p_result:result});
 if(error)throw new Error('Browser queue unavailable.');
 return data===true;
}
