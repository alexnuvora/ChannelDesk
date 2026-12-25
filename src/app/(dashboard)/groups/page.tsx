import Link from 'next/link';
import {createClient} from '@/lib/supabase/server';
import {chooseGroupWorkspace,groupEditorRoles,loadGroupPosts} from '@/lib/group-publications';
import {logFailure} from '@/lib/config';
import {FacebookSetup} from './facebook-setup';
import {GroupSharingClient} from './group-sharing-client';

export default async function GroupSharingPage({searchParams}:{searchParams:Promise<{workspace?:string}>}){
 const s=await createClient();
 const {data:{user}}=await s.auth.getUser();
 if(!user)return null;
 const {data:members,error:memberError}=await s.from('workspace_members').select('workspace_id,role').eq('user_id',user.id).order('workspace_id');
 if(memberError||!members)return <p role="alert">Your workspace could not be loaded. Refresh and try again.</p>;
 const eligible=members.filter(m=>groupEditorRoles.includes(m.role));
 if(!eligible.length)return <p className="notice">An owner, admin or editor can prepare group shares.</p>;
 const {workspace}=await searchParams;
 const member=chooseGroupWorkspace(eligible,workspace);
 const {data:workspaces,error:workspaceError}=await s.from('workspaces').select('id,name').in('id',eligible.map(m=>m.workspace_id));
 if(workspaceError)return <p role="alert">Workspace names could not be loaded. Refresh and try again.</p>;
 const names=new Map((workspaces||[]).map(w=>[w.id,w.name]));
 const label=(id:string)=>names.get(id)||'Workspace '+id.slice(0,8);
 const header=<div className="page-title"><div><h1>Facebook groups</h1><p className="muted">Save groups, prepare shares and track your posts.</p></div><a className="button secondary-button" href="https://www.facebook.com/groups/joins/" target="_blank" rel="noreferrer">My Facebook groups</a></div>;
 const workspacePicker=<div className="cd-group-context">{member&&<p>Workspace: <strong>{label(member.workspace_id)}</strong></p>}{eligible.length>1||!member?<details open={!member||undefined}><summary>Switch workspace</summary><div className="planner-export-actions">{eligible.map(m=><Link key={m.workspace_id} className="button secondary-button" aria-current={member?.workspace_id===m.workspace_id?'page':undefined} href={'/groups?workspace='+encodeURIComponent(m.workspace_id)}>{label(m.workspace_id)}</Link>)}</div></details>:null}{!member&&<p role="status">{workspace?'This workspace is not available. Select another workspace.':'Select the workspace with your Facebook posts.'}</p>}</div>;
 if(!member)return <>{header}{workspacePicker}</>;
 let result;
 try{result=await loadGroupPosts(s,user.id,member.workspace_id);}
 catch(e){logFailure('groups.publications.failed',e);return <>{header}{workspacePicker}<p role="alert" className="notice error">Facebook publications could not be loaded. Refresh and try again. No posts have been changed.</p></>;}
 return <>{header}{workspacePicker}
 {!result.pageCount?<div className="notice"><strong>Connect a Facebook Page to share posts.</strong> <Link href="/connections">Manage accounts</Link></div>:!result.posts.length?<div className="notice">Publish a Facebook Page post before preparing a share. <Link href="/create">Create post</Link></div>:null}
 {member.role==='owner'&&<details className="cd-group-details"><summary>Connect Facebook browser</summary><p>Optional private browser for manual Facebook sign-in. Approved share handoffs also work on your own signed-in device; Facebook controls actual submission.</p><FacebookSetup workspaceId={member.workspace_id}/></details>}
 <div className="cd-group-workflow"><GroupSharingClient key={user.id+':'+member.workspace_id} storageKey={'channeldesk:group-sharing:v1:'+user.id+':'+member.workspace_id} posts={result.posts}/></div>
 <details className="cd-group-details"><summary>Connection details</summary><p>{result.pageCount} connected Facebook Pages · {result.posts.length} confirmed published posts</p><Link href="/connections">Manage connected accounts</Link></details></>;

}
