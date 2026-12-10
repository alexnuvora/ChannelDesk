'use client';
import {useEffect,useState,type FormEvent} from 'react';
import {CheckCircle,ExternalLink,Users,Link2} from 'lucide-react';
import {changeShareStatus,emptyShareState,enqueueShare,groupUrl,loadShareState,sameShareGroup,type SharePost,type ShareState,type ShareStatus} from '@/lib/group-sharing';

export function GroupSharingClient({storageKey,posts}:{storageKey:string;posts:SharePost[]}){
 const [state,setState]=useState<ShareState>(emptyShareState),[ready,setReady]=useState(false);
 const [postId,setPostId]=useState(posts[0]?.id||''),[selected,setSelected]=useState<string[]>([]);
 const [name,setName]=useState(''),[url,setUrl]=useState(''),[rules,setRules]=useState(''),[approved,setApproved]=useState(false),[message,setMessage]=useState('');
 const [filter,setFilter]=useState<'pending'|'all'>('pending');
 useEffect(()=>{
  try{setState(loadShareState(localStorage.getItem(storageKey)));setReady(true);}catch{setMessage('Browser storage is unavailable. Enable it before preparing shares.');}
  const update=(event:StorageEvent)=>{if(event.key===storageKey)setState(loadShareState(event.newValue));};
  window.addEventListener('storage',update);return()=>window.removeEventListener('storage',update);
 },[storageKey]);
 // Read the latest local copy before each change. Never store Facebook credentials.
 function save(change:(previous:ShareState)=>ShareState){
  if(!ready)return false;
  try{const next=change(loadShareState(localStorage.getItem(storageKey)));localStorage.setItem(storageKey,JSON.stringify(next));setState(next);return true;}
  catch{setMessage('Could not save locally. No change was recorded.');return false;}
 }
 function addGroup(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const canonical=groupUrl(url);
  if(!canonical){setMessage('Paste a Facebook group link copied from the app, or a direct HTTPS Facebook group URL.');return;}
  if(!name.trim()){setMessage('Enter a group name.');return;}
  const candidate={url:canonical,name:name.trim(),rules:rules.trim(),approved};
  if(state.groups.some(g=>sameShareGroup(g,candidate))){setMessage('This group is already saved, or has the same name as a saved group with a share link. Review existing groups.');return;}
  if(save(old=>old.groups.some(g=>sameShareGroup(g,candidate))?old:{...old,groups:[...old.groups,candidate]})){
   setName('');setUrl('');setRules('');setApproved(false);setMessage('Group saved. Only groups you have approved for relevant promotions can be queued.');
  }
 }
 function queuePost(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const post=posts.find(p=>p.id===postId);if(!post||!selected.length){setMessage('Select a published Facebook post and at least one eligible group.');return;}
  let count=0;if(save(old=>{const next=enqueueShare(old,post,selected,new Date().toISOString());count=next.queue.length-old.queue.length;return next;})){
   setSelected([]);setMessage(count?count+' share'+(count===1?'':'s')+' prepared. Open and review each group before sharing.':'No new shares: already queued or not approved.');
  }
 }
 function mark(id:string,status:ShareStatus){let changed=false;if(save(old=>{const next=changeShareStatus(old,id,status,new Date().toISOString());changed=next.queue.some((item,index)=>item!==old.queue[index]);return next;}))setMessage(changed?'Manual status recorded. Facebook has not independently confirmed it.':'Status unchanged. Review the current queue and group permissions.');}
 const post=posts.find(p=>p.id===postId),visible=state.queue.filter(i=>filter==='all'||i.status==='pending'||i.status==='submitted');
 return <>
  <p className="muted">Shares are submitted manually in Facebook. Check each group’s rules before posting.</p><details className="cd-group-details"><summary>About sharing and privacy</summary><p>Saved groups and share records are stored in this browser only, not synced to other devices. ChannelDesk does not request Facebook credentials or cookies for group sharing.</p></details>
  {message&&<p role="status" aria-live="polite" className="notice">{message}</p>}
  <section className="panel">
   <div className="panelhead"><h2><Users size={18}/> Saved groups</h2><span className="muted">{state.groups.length} saved</span></div>
   <details open={state.groups.length===0||undefined}><summary className="cd-group-add">Add a group</summary><form onSubmit={addGroup}>
    <label>Group name<input required maxLength={160} value={name} onChange={e=>setName(e.target.value)}/></label>
    <label>Facebook group URL<input required type="url" maxLength={2048} value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://www.facebook.com/share/g/…"/></label>
    <p className="muted">Confirm the link opens the right group before saving.</p>
    <label>Group rules / permitted topics<textarea maxLength={1000} rows={2} value={rules} onChange={e=>setRules(e.target.value)} placeholder="e.g. recruitment posts on Fridays only"/></label>
    <label><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/> I have checked the rules and this group permits relevant promotional posts.</label>
    <button className="button" disabled={!ready}>Save group</button>
   </form></details>
   {state.groups.length>0&&<div className="record-list">{state.groups.map(g=><article className="record-row" key={g.url}><div><b>{g.name}</b><small>{g.rules||'No rules recorded'}</small><small>{g.approved?'Approved by you':'Not approved for sharing'}</small></div><a href={g.url} target="_blank" rel="noreferrer" aria-label={'Open '+g.name}><ExternalLink size={18}/></a><button type="button" className="secondary-button" onClick={()=>{save(old=>({...old,groups:old.groups.map(item=>item.url===g.url?{...item,approved:!item.approved}:item)}));setSelected(old=>old.filter(x=>x!==g.url));}}>{g.approved?'Pause':'Approve'}</button></article>)}</div>}
  </section>
  <section className="panel">
   <div className="panelhead"><h2><Link2 size={18}/> Prepare a share</h2></div>
   <form onSubmit={queuePost}>
    <label>Published Facebook post<select value={postId} onChange={e=>{setPostId(e.target.value);setSelected([]);}} disabled={!posts.length}>{!posts.length&&<option value="">No confirmed Page posts found</option>}{posts.map(p=><option key={p.id} value={p.id}>{p.page} — {(p.caption||'Image post').slice(0,100)}</option>)}</select></label>
    {post&&<><p className="muted">{post.caption.slice(0,350)}</p><a href={post.url} target="_blank" rel="noreferrer">Review original post <ExternalLink size={14}/></a></>}
    <p>Choose relevant groups. Check the rules for this specific post.</p>
    {state.groups.filter(g=>g.approved).map(g=><label key={g.url}><input type="checkbox" checked={selected.includes(g.url)} onChange={e=>setSelected(old=>e.target.checked?[...old,g.url]:old.filter(x=>x!==g.url))}/>{g.name}{g.rules?' — '+g.rules:''}</label>)}
    {!state.groups.some(g=>g.approved)&&<p className="muted">Save and approve an eligible group first.</p>}
    <button className="button" disabled={!ready||!post||!selected.length}>Prepare shares</button>
   </form>
  </section>
  <section className="panel">
   <div className="panelhead"><h2><CheckCircle size={18}/> Sharing queue</h2><span className="muted">{state.queue.filter(i=>i.status==='pending').length} pending</span></div>
   <label>Show<select value={filter} onChange={e=>setFilter(e.target.value==='all'?'all':'pending')}><option value="pending">Pending / submitted</option><option value="all">All records</option></select></label>
   {!visible.length&&<p className="muted">No shares to display.</p>}
   {visible.map(item=>{const group=state.groups.find(g=>g.url===item.groupUrl);return <article className="panel" key={item.id}><h3>{item.groupName}</h3><p className="muted">{item.post.page} · {item.status==='submitted'?'Submitted for admin review':item.status==='published'?'Reported published by you':item.status}</p><p>{item.post.caption.slice(0,220)||'Image post'}</p><p className="muted">{group?.rules||'Check group rules before posting.'}</p>{group?.approved?<><p>Open the original Page post, choose Share → Share to a group, select this exact group and submit only if the rules allow it. Check Manage posts for existing pending or approved copies before submitting. If sharing is unavailable, skip.</p><a className="button secondary-button" href={item.groupUrl} target="_blank" rel="noreferrer">Review group</a>{item.status==='pending'&&<a className="button" href={item.post.url} target="_blank" rel="noreferrer">Open original post</a>}</>:<p className="notice">Group is paused. Do not share.</p>}
    <div className="planner-export-actions">{item.status==='pending'&&group?.approved&&<><button type="button" className="secondary-button" onClick={()=>mark(item.id,'submitted')}>I submitted for review</button><button type="button" className="secondary-button" onClick={()=>mark(item.id,'published')}>I confirmed it is published</button></>}{item.status==='submitted'&&<button type="button" className="secondary-button" onClick={()=>mark(item.id,'published')}>I confirmed it is published</button>}{(item.status==='pending'||item.status==='submitted')&&<button type="button" className="secondary-button" onClick={()=>mark(item.id,'skipped')}>Skip / not accepted</button>}</div></article>})}
  </section>
 </>;
}
