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
 const header=<div className="page-title"><div><p className="eyebrow">GROW & ENGAGE</p><h1>Facebook group sharing</h1><p className="muted">Share your existing Page posts in relevant groups using Facebook&apos;s own sharing controls.</p></div><a className="button secondary-button" href="https://www.facebook.com/groups/joins/" target="_blank" rel="noreferrer">Open my Facebook groups</a></div>;
 const workspacePicker=<section className="panel"><div className="panelhead"><h2>Workspace</h2></div>{member&&<p>Viewing <strong>{label(member.workspace_id)}</strong> · {member.role}</p>}{eligible.length>1||!member?<div className="planner-export-actions">{eligible.map(m=><Link key={m.workspace_id} className="button secondary-button" aria-current={member?.workspace_id===m.workspace_id?'page':undefined} href={'/groups?workspace='+encodeURIComponent(m.workspace_id)}>{label(m.workspace_id)}</Link>)}</div>:null}{!member&&<p role="status" className="muted">{workspace?'That workspace is not available for group sharing. Select an authorised workspace.':'Select the workspace containing your published Facebook posts.'}</p>}</section>;
 if(!member)return <>{header}{workspacePicker}</>;
 let result;
 try{result=await loadGroupPosts(s,user.id,member.workspace_id);}
 catch(e){logFailure('groups.publications.failed',e);return <>{header}{workspacePicker}<p role="alert" className="notice error">Facebook publications could not be loaded. Refresh and try again. No posts have been changed.</p></>;}
 return <>{header}{workspacePicker}{member.role==='owner'&&<FacebookSetup workspaceId={member.workspace_id}/>}<p className="muted" role="status">{result.pageCount} Facebook Page connections · {result.posts.length} confirmed published posts</p>{!result.pageCount&&<p className="notice">No Facebook Page connections were found in this workspace. Verify you are signed in to the same ChannelDesk account used for publishing, or <Link href="/connections">check connected accounts</Link>.</p>}{result.pageCount>0&&!result.posts.length&&<p className="notice">No confirmed Facebook delivery records were found in this workspace. Check your <Link href="/planner">content calendar</Link> and account.</p>}<GroupSharingClient key={user.id+':'+member.workspace_id} storageKey={'channeldesk:group-sharing:v1:'+user.id+':'+member.workspace_id} posts={result.posts}/></>;
}
