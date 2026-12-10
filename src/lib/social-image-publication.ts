import {admin,assertWorkspaceAccess,hashSecret} from './mcp-oauth';
import {facebookSchedulePayload,instagramSchedulePayload,pinterestSchedulePayload} from './scheduling';
import {publishMetaPost,publishPinterestPin} from './publishing';
import {appOrigin} from './config';

export async function publishImageNow(input:{connectionId:string;mediaId:string|null;network:string;payload:unknown;requestId:string},workspaceId:string,actorId:string){
 await assertWorkspaceAccess(actorId,workspaceId,true);
 const payload=input.network==='facebook'?facebookSchedulePayload.parse(input.payload):input.network==='instagram'?instagramSchedulePayload.parse(input.payload):pinterestSchedulePayload.parse(input.payload);
 const db=admin(),{data:claim,error}=await db.rpc('claim_image_publication',{p_workspace_id:workspaceId,p_actor_id:actorId,p_connection_id:input.connectionId,p_media_id:input.network==='facebook'?null:input.mediaId,p_payload:payload,p_request_id:input.requestId,p_request_hash:hashSecret(JSON.stringify({...input,payload}))});
 if(error)throw new Error(error.code==='22023'?error.message:'The post could not be claimed. Check the Planner before retrying.');
 if(claim.idempotentReplay)return claim as {publicationId:string;state:string};
 let externalId:string|null=null;
 try{
  const mediaUrl=input.mediaId?appOrigin()+'/media/'+input.mediaId:input.network==='facebook'?facebookSchedulePayload.parse(payload).mediaUrl:undefined;
  if(input.network==='pinterest'){const p=pinterestSchedulePayload.parse(payload);externalId=(await publishPinterestPin(input.connectionId,workspaceId,actorId,{...p,mediaUrl:mediaUrl!,requestId:input.requestId})).externalPostId;}
  else {const text=input.network==='facebook'?facebookSchedulePayload.parse(payload).message:instagramSchedulePayload.parse(payload).caption;externalId=(await publishMetaPost(input.connectionId,workspaceId,actorId,{text,mediaUrl,requestId:input.requestId})).externalPostId;}
  const {error:save}=await db.rpc('finish_scheduled_publication',{p_publication_id:claim.publicationId,p_target_id:claim.targetId,p_lease_id:claim.leaseId,p_state:'published',p_external_post_id:externalId,p_external_url:input.network==='pinterest'?'https://www.pinterest.com/pin/'+externalId+'/':null,p_error:null});if(save)throw new Error('Delivery succeeded but its saved status needs review.');
  return {publicationId:claim.publicationId as string,state:'published'};
 }catch(e){await db.rpc('finish_scheduled_publication',{p_publication_id:claim.publicationId,p_target_id:claim.targetId,p_lease_id:claim.leaseId,p_state:'needs_review',p_external_post_id:externalId,p_external_url:null,p_error:e instanceof Error?e.message:'Provider did not confirm delivery.'});return {publicationId:claim.publicationId as string,state:'needs_review'};}
}
