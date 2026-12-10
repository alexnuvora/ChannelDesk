import {createClient} from '@/lib/supabase/server';
import {facebookPostUrl,type SharePost} from '@/lib/group-sharing';
import {GroupSharingClient} from './group-sharing-client';

type Target={id:string;state:string;external_post_id:string|null;social_connections:{network:string;display_name:string}|null};
type Publication={text:string|null;created_at:string;publication_targets:Target[]};
export default async function GroupSharingPage(){
 const s=await createClient();
 const {data:{user}}=await s.auth.getUser();
 if(!user)return null;
 const {data:member,error:memberError}=await s.from('workspace_members').select('workspace_id,role').eq('user_id',user.id).limit(1).maybeSingle();
 if(memberError||!member)return <p role="alert">Your workspace could not be loaded.</p>;
 const {data,error}=await s.from('publications').select('text,created_at,publication_targets(id,state,external_post_id,social_connections(network,display_name))').eq('workspace_id',member.workspace_id).eq('state','published').order('created_at',{ascending:false}).limit(200);
 const posts:SharePost[]=[];
 for(const pub of (data||[]) as unknown as Publication[]){
  for(const target of pub.publication_targets||[]){
   if(target.state!=='published'||target.social_connections?.network!=='facebook'||!target.external_post_id)continue;
   const url=facebookPostUrl(target.external_post_id);
   if(url)posts.push({id:target.id,url,caption:pub.text||'',page:target.social_connections.display_name,createdAt:pub.created_at});
  }
 }
 return <><div className="page-title"><div><p className="eyebrow">GROW & ENGAGE</p><h1>Facebook group sharing</h1><p className="muted">Share your existing Page posts in relevant groups using Facebook&apos;s own sharing controls.</p></div><a className="button secondary-button" href="https://www.facebook.com/groups/joins/" target="_blank" rel="noreferrer">Open my Facebook groups</a></div>{error&&<p role="alert" className="notice error">Recent publications could not be loaded. Try refreshing this page.</p>}{['owner','admin','editor'].includes(member.role)?<GroupSharingClient key={user.id+':'+member.workspace_id} storageKey={'channeldesk:group-sharing:v1:'+user.id+':'+member.workspace_id} posts={posts}/>:<p className="notice">An owner, admin or editor can prepare group shares.</p>}</>;
}
