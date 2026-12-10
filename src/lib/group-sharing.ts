export type SharePost={id:string;url:string;caption:string;page:string;createdAt:string};
export type ShareGroup={url:string;name:string;rules:string;approved:boolean};
export type ShareStatus='pending'|'submitted'|'published'|'skipped';
export type ShareItem={id:string;post:SharePost;groupUrl:string;groupName:string;status:ShareStatus;updatedAt:string};
export type ShareState={groups:ShareGroup[];queue:ShareItem[]};
const fbHosts=new Set(['facebook.com','www.facebook.com','m.facebook.com','web.facebook.com']);
export function groupUrl(raw:string):string|null{
 try{
  const u=new URL(raw.trim());
  if(u.protocol!=='https:'||u.username||u.password||u.port||!fbHosts.has(u.hostname))return null;
  // Facebook's mobile app commonly copies a case-sensitive group share link.
  // Only retain the exact Facebook group-share path; never resolve it server-side.
  const shared=u.pathname.match(/^\/share\/g\/([A-Za-z0-9_-]{6,160})\/?$/);
  if(shared)return 'https://www.facebook.com/share/g/'+shared[1]+'/';
  const match=u.pathname.match(/^\/groups\/([A-Za-z0-9._-]{1,160})\/?$/);
  if(!match||['feed','discover','joins','create','search','your_groups','notifications'].includes(match[1].toLowerCase())||!/[A-Za-z0-9]/.test(match[1]))return null;
  return 'https://www.facebook.com/groups/'+match[1].toLowerCase()+'/';
 }catch{return null;}
}
const shortGroup=(url:string)=>url.startsWith('https://www.facebook.com/share/g/');
const normalName=(name:string)=>name.trim().replace(/\s+/g,' ').toLowerCase();
// A short link is not a stable group ID. Conservatively treat matching names
// as duplicates when either record uses a share link, until reviewed manually.
export function sameShareGroup(a:Pick<ShareGroup,'url'|'name'>,b:Pick<ShareGroup,'url'|'name'>){
 return a.url===b.url||((shortGroup(a.url)||shortGroup(b.url))&&normalName(a.name)===normalName(b.name));
}
export function facebookPostUrl(externalId:string):string|null{
 if(/^\d{1,30}_\d{1,30}$/.test(externalId)){const [page,post]=externalId.split('_');return 'https://www.facebook.com/'+page+'/posts/'+post;}
 if(/^\d{1,30}$/.test(externalId))return 'https://www.facebook.com/'+externalId;
 return null;
}
export function enqueueShare(state:ShareState,post:SharePost,groupUrls:string[],now:string):ShareState{
 if(!validPostUrl(post.url))return state;
 const existing=new Set(state.queue.map(item=>item.id));const added:ShareItem[]=[];
 for(const group of state.groups){
  if(!group.approved||groupUrl(group.url)!==group.url||!groupUrls.includes(group.url))continue;
  // Use the source permalink rather than a local publication record to prevent duplicate shares.
  const id=post.url+'|'+group.url;
  if(existing.has(id)||[...state.queue,...added].some(item=>item.post.url===post.url&&sameShareGroup(group,{url:item.groupUrl,name:item.groupName})))continue;
  existing.add(id);added.push({id,post,groupUrl:group.url,groupName:group.name,status:'pending',updatedAt:now});
 }
 return {...state,queue:[...state.queue,...added]};
}
export function changeShareStatus(state:ShareState,id:string,status:ShareStatus,now:string):ShareState{
 return {...state,queue:state.queue.map(item=>{
  if(item.id!==id)return item;
  const allowed=item.status==='pending'?['submitted','published','skipped']:item.status==='submitted'?['published','skipped']:[];
  if(!allowed.includes(status))return item;
  if(item.status==='pending'&&status!=='skipped'&&!state.groups.some(g=>g.url===item.groupUrl&&g.approved))return item;
  return {...item,status,updatedAt:now};
 })};
}
function validPostUrl(url:string){return /^https:\/\/www\.facebook\.com\/\d{1,30}(?:\/posts\/\d{1,30})?$/.test(url);}
export function emptyShareState():ShareState{return {groups:[],queue:[]};}
export function loadShareState(raw:string|null):ShareState{
 if(!raw)return emptyShareState();
 try{
  const data:unknown=JSON.parse(raw);
  if(!data||typeof data!=='object'||!('groups' in data)||!('queue' in data)||!Array.isArray(data.groups)||!Array.isArray(data.queue))return emptyShareState();
  const seenGroups=new Set<string>();const seenItems=new Set<string>();
  const groups:ShareGroup[]=data.groups.filter((g):g is ShareGroup=>!!g&&typeof g==='object'&&typeof g.url==='string'&&groupUrl(g.url)===g.url&&typeof g.name==='string'&&typeof g.rules==='string'&&typeof g.approved==='boolean').filter(g=>{if(seenGroups.has(g.url))return false;seenGroups.add(g.url);return true;});
  const queue:ShareItem[]=data.queue.filter((i):i is ShareItem=>{
   if(!i||typeof i!=='object'||typeof i.id!=='string'||typeof i.groupUrl!=='string'||groupUrl(i.groupUrl)!==i.groupUrl||typeof i.groupName!=='string'||typeof i.updatedAt!=='string'||!['pending','submitted','published','skipped'].includes(i.status))return false;
   const p=i.post;if(!p||typeof p.id!=='string'||typeof p.url!=='string'||typeof p.caption!=='string'||typeof p.page!=='string'||typeof p.createdAt!=='string')return false;
   if(!validPostUrl(p.url)||i.id!==p.url+'|'+i.groupUrl||seenItems.has(i.id))return false;
   seenItems.add(i.id);return true;
  });
  return {groups,queue};
 }catch{return emptyShareState();}
}
