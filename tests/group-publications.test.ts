import test from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {chooseGroupWorkspace,loadGroupPosts,resolveGroupPosts,type GroupConnection,type GroupPublication,type GroupTarget} from '../src/lib/group-publications';
const W='workspace-a',OTHER='workspace-b',U='user-a';
const page:GroupConnection={id:'connection-a',workspace_id:W,network:'facebook',display_name:'Recruitment page'};
const pub:GroupPublication={id:'publication-a',workspace_id:W,text:'Published image caption',created_at:'2026-12-10T08:54:00Z'};
const target:GroupTarget={id:'target-a',publication_id:pub.id,connection_id:page.id,state:'published',external_post_id:'123_456',published_at:'2026-12-10T08:55:00Z'};

test('explicit workspace choice cannot silently select another workspace or an ineligible role',()=>{
 const a={workspace_id:W,role:'owner'},b={workspace_id:OTHER,role:'editor'},c={workspace_id:'analyst-only',role:'analyst'};
 assert.equal(chooseGroupWorkspace([a,c]),a);
 assert.equal(chooseGroupWorkspace([a,b]),null);
 assert.equal(chooseGroupWorkspace([a,b],OTHER),b);
 assert.equal(chooseGroupWorkspace([a,c],c.workspace_id),null);
 assert.equal(chooseGroupWorkspace([a],'unrelated'),null);
});
test('confirmed target is the source of truth; other networks, workspaces, uncertain deliveries and duplicates are rejected',()=>{
 const otherPage={...page,id:'other-page',workspace_id:OTHER};
 const otherPub={...pub,id:'other-pub',workspace_id:OTHER};
 const instagram={...page,id:'ig',network:'instagram'};
 const targets=[target,{...target,id:'duplicate'},{...target,id:'cross-page',connection_id:otherPage.id,external_post_id:'123_457'},{...target,id:'cross-pub',publication_id:otherPub.id,external_post_id:'123_458'},{...target,id:'instagram',connection_id:instagram.id,external_post_id:'123_459'},{...target,id:'uncertain',state:'needs_review',external_post_id:'123_460'},{...target,id:'missing',external_post_id:null},{...target,id:'bad',external_post_id:'https://example.com'}];
 assert.deepEqual(resolveGroupPosts(W,[page,otherPage,instagram],targets,[pub,otherPub]),[{id:target.id,url:'https://www.facebook.com/123/posts/456',caption:pub.text,page:page.display_name,createdAt:target.published_at}]);
});
function fixture(options:{role?:string;errorTable?:string;noPages?:boolean}={}){
 const calls:URL[]=[];
 const db=createClient('https://example.supabase.co','test-key',{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:async(input)=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);calls.push(url);
  const table=url.pathname.split('/').pop();
  if(table===options.errorTable)return new Response(JSON.stringify({message:'query failed',code:'42501'}),{status:403,headers:{'content-type':'application/json'}});
  const rows=table==='workspace_members'?{workspace_id:W,role:options.role||'owner'}:table==='social_connections'?options.noPages?[]:[page]:table==='publication_targets'?[target]:table==='publications'?[pub]:[];
  return new Response(JSON.stringify(rows),{headers:{'content-type':'application/json'}});
 }}});
 return {db,calls};
}
test('loader checks membership and reads flat scoped records using actual Supabase client query syntax',async()=>{
 const {db,calls}=fixture();
 const result=await loadGroupPosts(db,U,W);
 assert.equal(result.pageCount,1);
 assert.equal(result.posts[0].url,'https://www.facebook.com/123/posts/456');
 assert.deepEqual(calls.map(c=>c.pathname.split('/').pop()),['workspace_members','social_connections','publication_targets','publications']);
 assert.equal(calls[0].searchParams.get('user_id'),'eq.'+U);
 assert.equal(calls[0].searchParams.get('workspace_id'),'eq.'+W);
 assert.equal(calls[1].searchParams.get('workspace_id'),'eq.'+W);
 assert.equal(calls[1].searchParams.get('network'),'eq.facebook');
 assert.equal(calls[2].searchParams.get('connection_id'),'in.('+page.id+')');
 assert.equal(calls[2].searchParams.get('state'),'eq.published');
 assert.equal(calls[2].searchParams.get('external_post_id'),'not.is.null');
 assert.equal(calls[3].searchParams.get('workspace_id'),'eq.'+W);
 assert.equal(calls[3].searchParams.get('state'),null);
});
test('loader stops before reading delivery records when membership is insufficient or no Facebook pages exist',async()=>{
 const denied=fixture({role:'analyst'});await assert.rejects(()=>loadGroupPosts(denied.db,U,W),/Workspace publishing role required/);assert.equal(denied.calls.length,1);
 const empty=fixture({noPages:true});assert.deepEqual(await loadGroupPosts(empty.db,U,W),{posts:[],pageCount:0});assert.equal(empty.calls.length,2);
 const failed=fixture({errorTable:'publication_targets'});await assert.rejects(()=>loadGroupPosts(failed.db,U,W),e=>typeof e==='object'&&e!==null&&'code'in e&&e.code==='42501');
 assert.equal(failed.calls.length,3);
});
