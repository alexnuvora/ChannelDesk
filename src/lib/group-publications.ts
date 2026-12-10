import type {SupabaseClient} from '@supabase/supabase-js';
import {facebookPostUrl,type SharePost} from './group-sharing';

export type GroupWorkspace={workspace_id:string;role:string};
export const groupEditorRoles=['owner','admin','editor'];
export function chooseGroupWorkspace(members:GroupWorkspace[],requested?:string){
 const eligible=members.filter(m=>groupEditorRoles.includes(m.role));
 if(requested)return eligible.find(m=>m.workspace_id===requested)||null;
 return eligible.length===1?eligible[0]:null;
}
export type GroupConnection={id:string;workspace_id:string;network:string;display_name:string};
export type GroupTarget={id:string;publication_id:string;connection_id:string;state:string;external_post_id:string|null;published_at:string|null};
export type GroupPublication={id:string;workspace_id:string;text:string|null;created_at:string};
export function resolveGroupPosts(workspaceId:string,connections:GroupConnection[],targets:GroupTarget[],publications:GroupPublication[]):SharePost[]{
 const pages=new Map(connections.filter(c=>c.workspace_id===workspaceId&&c.network==='facebook').map(c=>[c.id,c]));
 const parents=new Map(publications.filter(p=>p.workspace_id===workspaceId).map(p=>[p.id,p]));
 const seen=new Set<string>();const posts:SharePost[]=[];
 for(const target of targets){
  if(target.state!=='published'||!target.external_post_id)continue;
  const page=pages.get(target.connection_id),pub=parents.get(target.publication_id),url=facebookPostUrl(target.external_post_id);
  if(!page||!pub||!url||seen.has(url))continue;
  seen.add(url);posts.push({id:target.id,url,caption:pub.text||'',page:page.display_name,createdAt:target.published_at||pub.created_at});
 }
 return posts;
}
// All reads use the authenticated user's RLS-protected client, not the service role.
// Read membership before accessing the workspace, and recheck both ends of each target.
export async function loadGroupPosts(db:SupabaseClient,userId:string,workspaceId:string){
 const membership=await db.from('workspace_members').select('workspace_id,role').eq('user_id',userId).eq('workspace_id',workspaceId).maybeSingle();
 if(membership.error)throw membership.error;
 if(!membership.data||!groupEditorRoles.includes(membership.data.role))throw new Error('Workspace publishing role required.');
 const pages=await db.from('social_connections').select('id,workspace_id,network,display_name').eq('workspace_id',workspaceId).eq('network','facebook');
 if(pages.error)throw pages.error;
 const connections:GroupConnection[]=pages.data||[];
 if(!connections.length)return {posts:[],pageCount:0};
 const targets=await db.from('publication_targets').select('id,publication_id,connection_id,state,external_post_id,published_at').in('connection_id',connections.map(c=>c.id)).eq('state','published').not('external_post_id','is',null).order('published_at',{ascending:false,nullsFirst:false}).order('id',{ascending:false}).limit(200);
 if(targets.error)throw targets.error;
 const deliveries:GroupTarget[]=targets.data||[];
 if(!deliveries.length)return {posts:[],pageCount:connections.length};
 const parents=await db.from('publications').select('id,workspace_id,text,created_at').eq('workspace_id',workspaceId).in('id',[...new Set(deliveries.map(t=>t.publication_id))]);
 if(parents.error)throw parents.error;
 return {posts:resolveGroupPosts(workspaceId,connections,deliveries,parents.data||[]),pageCount:connections.length};
}
