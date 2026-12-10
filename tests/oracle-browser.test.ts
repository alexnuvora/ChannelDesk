import test from 'node:test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {inspectionSchema,browserResultSchema,authenticateBrowserRelay} from '../src/lib/oracle-browser';

test('remote browser accepts only fixed same-origin paths and bounded scroll',()=>{
 assert.deepEqual(inspectionSchema.parse({path:'/groups',viewport:'mobile'}),{path:'/groups',viewport:'mobile',scrollY:0});
 for(const path of ['https://example.com','//evil.test','/api/oauth','/groups?token=x','/groups#token','/auth/callback','/../login'])assert.equal(inspectionSchema.safeParse({path,viewport:'mobile'}).success,false);
 assert.equal(inspectionSchema.safeParse({path:'/login',viewport:'desktop',scrollY:4001}).success,false);
 assert.equal(inspectionSchema.safeParse({path:'/login',viewport:'desktop',password:'x'}).success,false);
 assert.equal(browserResultSchema.safeParse({ok:false,error:'relay_failed',token:'secret'}).success,false);
});

test('relay secret must be configured and match exactly',()=>{
 const previous=process.env.ORACLE_BROWSER_RELAY_TOKEN_SHA256;
 try{
  delete process.env.ORACLE_BROWSER_RELAY_TOKEN_SHA256;
  assert.equal(authenticateBrowserRelay(null),false);
  const token='a'.repeat(43);const verifier=createHash('sha256').update(token,'ascii').digest('hex');
  process.env.ORACLE_BROWSER_RELAY_TOKEN_SHA256=verifier;
  assert.equal(authenticateBrowserRelay('Bearer '+token),true);
  assert.equal(authenticateBrowserRelay('Bearer '+'b'.repeat(43)),false);
  assert.equal(authenticateBrowserRelay('Bearer '+token+'x'),false);
  assert.equal(authenticateBrowserRelay('Bearer '+verifier),false);
  process.env.ORACLE_BROWSER_RELAY_TOKEN_SHA256=token;
  assert.equal(authenticateBrowserRelay('Bearer '+token),false);
 }finally{if(previous===undefined)delete process.env.ORACLE_BROWSER_RELAY_TOKEN_SHA256;else process.env.ORACLE_BROWSER_RELAY_TOKEN_SHA256=previous;}
});

test('browser job queue enforces ownership, atomic leases and result expiry',async()=>{
 const db=new PGlite();
 const user='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',workspace='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',otherWorkspace='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 try{
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create table public.workspaces(id uuid primary key);create table public.workspace_members(workspace_id uuid,user_id uuid,role text);grant usage on schema public to service_role,authenticated,anon;grant select on public.workspace_members to service_role;");
  const schema=await readFile('oracle-browser/queue-schema.sql','utf8');
  const migration=await readFile('supabase/migrations/20261210101628_oracle_browser_jobs.sql','utf8');
  assert.equal(migration,schema);
  await db.exec(migration);
  await db.exec(`insert into workspaces values('${workspace}'),('${otherWorkspace}');insert into workspace_members values('${workspace}','${user}','owner'),('${workspace}','${other}','analyst'),('${otherWorkspace}','${other}','owner');`);
  await db.exec('set role authenticated');
  await assert.rejects(()=>db.query('select * from oracle_browser_jobs'),/permission denied/);
  await assert.rejects(()=>db.query('select claim_oracle_browser_job()'),/permission denied/);
  await db.exec('reset role;set role service_role');
  const request=JSON.stringify({path:'/login',viewport:'desktop',scrollY:0});
  await assert.rejects(()=>db.query('select enqueue_oracle_browser_job($1,$2,$3)',[workspace,other,request]),/owner or administrator/);
  await assert.rejects(()=>db.query('select enqueue_oracle_browser_job($1,$2,$3)',[otherWorkspace,user,request]),/owner or administrator/);
  for(const invalid of [{path:'/login',viewport:'desktop',scrollY:0,password:'x'},{path:'/api/oauth',viewport:'desktop',scrollY:0},{path:'/login',viewport:'desktop',scrollY:4001},{path:'/login',viewport:'desktop',scrollY:null}]){
   await assert.rejects(()=>db.query('select enqueue_oracle_browser_job($1,$2,$3)',[workspace,user,JSON.stringify(invalid)]),/Invalid browser inspection request/);
  }
  const queued=await db.query<{id:string}>('select enqueue_oracle_browser_job($1,$2,$3) as id',[workspace,user,request]);
  const id=queued.rows[0].id;
  await assert.rejects(()=>db.query('select enqueue_oracle_browser_job($1,$2,$3)',[workspace,user,request]),/already pending/);
  const claim=await db.query<{job:{id:string,leaseToken:string}}>('select claim_oracle_browser_job() as job');
  assert.equal(claim.rows[0].job.id,id);
  assert.equal((await db.query<{job:null}>('select claim_oracle_browser_job() as job')).rows[0].job,null);
  const finish=async(token:string)=>(await db.query<{ok:boolean}>('select finish_oracle_browser_job($1,$2,$3) as ok',[id,token,JSON.stringify({ok:false,error:'relay_failed'})])).rows[0].ok;
  assert.equal(await finish(other),false);
  assert.equal(await finish(claim.rows[0].job.leaseToken),true);
  assert.equal(await finish(claim.rows[0].job.leaseToken),false);
  await db.exec("update oracle_browser_jobs set completed_at=now()-interval '11 minutes'");
  await db.query('select cleanup_oracle_browser_jobs()');
  assert.equal((await db.query<{result:null}>('select result from oracle_browser_jobs')).rows[0].result,null);
  const next=await db.query<{id:string}>('select enqueue_oracle_browser_job($1,$2,$3) as id',[workspace,user,request]);
  const nextClaim=await db.query<{job:{id:string,leaseToken:string}}>('select claim_oracle_browser_job() as job');
  assert.equal(nextClaim.rows[0].job.id,next.rows[0].id);
  await db.exec('reset role');
  await db.query('delete from workspace_members where workspace_id=$1 and user_id=$2',[workspace,user]);
  await db.exec('set role service_role');
  assert.equal((await db.query<{ok:boolean}>('select finish_oracle_browser_job($1,$2,$3) as ok',[next.rows[0].id,nextClaim.rows[0].job.leaseToken,JSON.stringify({ok:false,error:'relay_failed'})])).rows[0].ok,false);
  await db.query('select cleanup_oracle_browser_jobs()');
  assert.equal((await db.query<{state:string}>('select state from oracle_browser_jobs where id=$1',[next.rows[0].id])).rows[0].state,'expired');
 }finally{await db.close();}
});
