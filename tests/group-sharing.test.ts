import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {groupUrl,sameShareGroup,facebookPostUrl,emptyShareState,enqueueShare,changeShareStatus,loadShareState,canonicalPostUrl,importExternalPost,dueShare,claimShareHandoff,groupHandoffManifest,claimGroupHandoff,type SharePost,type ShareState} from '../src/lib/group-sharing';
const post:SharePost={id:'post-1',url:'https://www.facebook.com/123/posts/456',caption:'Hiring?',page:'Vorlen',createdAt:'2026-12-10T09:00:00Z'};
const a='https://www.facebook.com/groups/recruitment/';
const b='https://www.facebook.com/groups/other/';
const now='2026-12-10T09:00:00Z';
test('group URLs are canonical and reject non-group destinations',()=>{
 assert.equal(groupUrl('https://m.facebook.com/groups/Recruitment/?ref=share'),a);
 assert.equal(groupUrl('https://facebook.com/groups/1234'), 'https://www.facebook.com/groups/1234/');
 for(const raw of ['https://facebook.com.evil.example/groups/test','http://facebook.com/groups/test','https://facebook.com/groups/feed/','https://facebook.com/groups/test/posts/1','https://user@facebook.com/groups/test','javascript:alert(1)'])assert.equal(groupUrl(raw),null);
});
test('post links are limited to confirmed numeric Facebook provider IDs',()=>{
 assert.equal(facebookPostUrl('123_456'),post.url);
 assert.equal(facebookPostUrl('456'),'https://www.facebook.com/456');
 assert.equal(facebookPostUrl('https://example.com'),null);
});
test('queue respects per-post selection and group permission, deduplicates by permalink and retains history',()=>{
 const state:ShareState={groups:[{url:a,name:'Approved',rules:'Friday only',approved:true},{url:b,name:'Not approved',rules:'No adverts',approved:false}],queue:[]};
 const queued=enqueueShare(state,post,[a,b],now);
 assert.equal(queued.queue.length,1);
 assert.equal(queued.queue[0].status,'pending');
 const published=changeShareStatus(queued,queued.queue[0].id,'published',now);
 assert.equal(enqueueShare(published,{...post,id:'another-record'},[a],now).queue.length,1);
 assert.deepEqual(loadShareState(JSON.stringify(published)),published);
 assert.deepEqual(loadShareState('invalid'),emptyShareState());
 const corrupted={...published,queue:[{...published.queue[0],post:{...post,url:'https://example.com'}}]};
 assert.equal(loadShareState(JSON.stringify(corrupted)).queue.length,0);
});
test('dashboard has no automated Facebook posting or credential capture',()=>{
 const page=readFileSync('src/app/(dashboard)/groups/page.tsx','utf8');
 const client=readFileSync('src/app/(dashboard)/groups/group-sharing-client.tsx','utf8');
 const loader=readFileSync('src/lib/group-publications.ts','utf8');
 assert.match(page,/loadGroupPosts\(s,user.id,member.workspace_id\)/);
 assert.match(loader,/eq\('workspace_id',workspaceId\)/);
 assert.match(loader,/target.state!=='published'/);
 assert.doesNotMatch(loader,/admin\(|service_role/);
 assert.match(client,/Share → Share to a group/);
 assert.match(client,/I confirmed it is published/);
 assert.doesNotMatch(client,/graph\.facebook\.com|fetch\(|document\.cookie|chrome\.scripting/);
});

test('paused groups cannot be marked newly submitted and terminal outcomes cannot regress',()=>{
 const state:ShareState={groups:[{url:a,name:'Approved',rules:'',approved:true}],queue:[]};
 const queued=enqueueShare(state,post,[a],now),id=queued.queue[0].id;
 const paused={...queued,groups:queued.groups.map(g=>({...g,approved:false}))};
 assert.equal(changeShareStatus(paused,id,'submitted',now).queue[0].status,'pending');
 assert.equal(changeShareStatus(paused,id,'skipped',now).queue[0].status,'skipped');
 const submitted=changeShareStatus(queued,id,'submitted',now);
 assert.equal(changeShareStatus(submitted,id,'pending',now).queue[0].status,'submitted');
 const published=changeShareStatus(submitted,id,'published',now);
 assert.equal(changeShareStatus(published,id,'skipped',now).queue[0].status,'published');
 assert.equal(enqueueShare(state,{...post,url:'https://example.com'},[a],now).queue.length,0);
 assert.deepEqual(loadShareState(JSON.stringify({groups:[...queued.groups,...queued.groups],queue:[...queued.queue,...queued.queue]})),queued);
});

test('mobile group share links preserve case and accept only group-specific URLs',()=>{
 const short='https://www.facebook.com/share/g/1EZgmCCczo/';
 assert.equal(groupUrl(short),short);
 assert.equal(groupUrl('https://m.facebook.com/share/g/1EZgmCCczo/?mibextid=foo'),short);
 for(const url of ['https://facebook.com/share/p/1EZgmCCczo/','https://facebook.com/share/g/1EZgmCCczo/extra','https://facebook.com.evil.test/share/g/1EZgmCCczo/','http://facebook.com/share/g/1EZgmCCczo/'])assert.equal(groupUrl(url),null);
 const group={name:'Small businesses UK community group',url:short,approved:true,rules:'Recruitment promotions permitted'};
 const alias={...group,url:a,name:'  SMALL businesses UK community group  '};
 assert.equal(sameShareGroup(group,alias),true);
 const state:ShareState={groups:[group,alias],queue:[]};
 const queued=enqueueShare(state,post,[short,a],now);
 assert.equal(queued.queue.length,1);
 assert.deepEqual(loadShareState(JSON.stringify(queued)),queued);
 assert.equal(enqueueShare(queued,post,[a],now).queue.length,1);
 assert.equal(enqueueShare(queued,post,[short],now).queue.length,1);
});

test('external Page post import accepts only direct Facebook links and explicit owner confirmation',()=>{
 const url='https://m.facebook.com/122128888683512377/posts/122128891017512377?ref=share';
 const canonical='https://www.facebook.com/122128888683512377/posts/122128891017512377';
 assert.equal(canonicalPostUrl(url),canonical);
 assert.equal(canonicalPostUrl('https://www.facebook.com/reel/2388693008572229'),'https://www.facebook.com/reel/2388693008572229/');
 for(const bad of ['https://example.com/123/posts/456','https://facebook.com/groups/123','https://facebook.com/share/p/Abc123','https://user@facebook.com/123/posts/456','http://facebook.com/123/posts/456'])assert.equal(canonicalPostUrl(bad),null);
 const empty=emptyShareState();assert.equal(importExternalPost(empty,url,'Vorlen','Caption',false,now),empty);
 const state=importExternalPost(empty,url,'Vorlen','Caption',true,now);assert.equal(state.externalPosts?.[0].url,canonical);assert.equal(state.externalPosts?.[0].source,'confirmed_external');
 assert.deepEqual(loadShareState(JSON.stringify(state)),state);
 assert.equal(importExternalPost(state,canonical,'Vorlen','Another caption',true,now),state);
});
test('due handoffs enforce scheduling, group approval, one open share and explicit outcome',()=>{
 const state:ShareState={groups:[{url:a,name:'Approved',rules:'Allowed',approved:true},{url:b,name:'Other',rules:'Allowed',approved:true}],queue:[]};
 const future='2026-12-10T10:00:00Z';
 const queued=enqueueShare(state,post,[a,b],now,future);assert.equal(queued.queue.length,2);
 assert.equal(dueShare(queued,now),null);assert.equal(claimShareHandoff(queued,queued.queue[0].id,now),queued);
 const claimed=claimShareHandoff(queued,queued.queue[0].id,future);assert.equal(claimed.queue[0].status,'review_required');
 assert.equal(dueShare(claimed,future),null);assert.equal(claimShareHandoff(claimed,queued.queue[1].id,future),claimed);
 const confirmed=changeShareStatus(claimed,queued.queue[0].id,'published',future);assert.equal(dueShare(confirmed,future)?.id,queued.queue[1].id);
 assert.equal(enqueueShare(confirmed,{...post,url:'https://www.facebook.com/999/posts/456'},[a],future).queue.length,2);
 const paused={...queued,groups:queued.groups.map(g=>({...g,approved:false}))};assert.equal(dueShare(paused,future),null);assert.equal(groupHandoffManifest(paused,now).items.length,0);
});
test('device manifest is scoped to approved pending shares and claim blocks duplicate batch exports',()=>{
 const state:ShareState={groups:[{url:a,name:'Approved',rules:'Allowed',approved:true},{url:b,name:'Paused',rules:'No ads',approved:true}],queue:[]};
 const queue=enqueueShare(state,post,[a,b],now),paused={...queue,groups:queue.groups.map(g=>g.url===b?{...g,approved:false}:g)};
 const m=groupHandoffManifest(paused,now);assert.equal(m.items.length,1);assert.equal(m.items[0].groupUrl,a);assert.equal(m.items[0].postUrl,post.url);
 assert.doesNotMatch(JSON.stringify(m),/credential|token|cookie/i);
 const claimed=claimGroupHandoff(paused,now);assert.equal(claimed.queue[0].status,'review_required');assert.equal(claimed.queue[1].status,'pending');assert.equal(groupHandoffManifest(claimed,now).items.length,0);
 assert.equal(claimGroupHandoff(claimed,now),claimed);
 const checked=changeShareStatus(claimed,claimed.queue[0].id,'pending',now);assert.equal(groupHandoffManifest(checked,now).items.length,1);
});
