import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {groupUrl,sameShareGroup,facebookPostUrl,emptyShareState,enqueueShare,changeShareStatus,loadShareState,type SharePost,type ShareState} from '../src/lib/group-sharing';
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
