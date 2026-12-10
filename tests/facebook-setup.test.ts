import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,publicEncrypt,privateDecrypt,constants} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {setupPublicKey,authenticateSetupHost,setupUserCommand,setupHostCommand} from '../src/lib/facebook-setup';
const id='11111111-1111-4111-8111-111111111111',owner='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333',workspace='44444444-4444-4444-8444-444444444444';
const wrap='A'.repeat(512),cipher='A'.repeat(40);
test('setup routes accept only encrypted envelopes and separate dedicated host credential',()=>{
 const prev=process.env.FACEBOOK_SETUP_PUBLIC_KEY,prevHash=process.env.FACEBOOK_SETUP_RELAY_SHA256;
 try{
  const pair=generateKeyPairSync('rsa',{modulusLength:3072});
  const pub=pair.publicKey.export({type:'spki',format:'der'}).toString('base64');
  const token='a'.repeat(43);const hash=createHash('sha256').update(token,'ascii').digest('hex');
  process.env.FACEBOOK_SETUP_PUBLIC_KEY=pub;process.env.FACEBOOK_SETUP_RELAY_SHA256=hash;
  assert.equal(setupPublicKey(),pub);assert.equal(authenticateSetupHost('Bearer '+token),true);
  assert.equal(authenticateSetupHost('Bearer '+hash),false);assert.equal(authenticateSetupHost('Bearer '+'b'.repeat(43)),false);
  const key=Buffer.alloc(32,7);const wrapped=publicEncrypt({key:pair.publicKey,oaepHash:'sha256',padding:constants.RSA_PKCS1_OAEP_PADDING},key);
  assert.equal(wrapped.toString('base64').length,512);
  assert.deepEqual(privateDecrypt({key:pair.privateKey,oaepHash:'sha256',padding:constants.RSA_PKCS1_OAEP_PADDING},wrapped),key);
  assert.equal(setupUserCommand.safeParse({action:'start',workspaceId:workspace,id,wrappedKey:wrap,password:'secret'}).success,false);
  assert.equal(setupUserCommand.safeParse({action:'step',workspaceId:workspace,id,seq:1,kind:'step',command:cipher}).success,true);
  assert.equal(setupUserCommand.safeParse({action:'step',workspaceId:workspace,id,seq:1,kind:'step',command:cipher,text:'password'}).success,false);
  assert.equal(setupHostCommand.safeParse({action:'finish',id,lease:id,seq:1,state:'saved',frame:null,cookies:[]}).success,false);
 }finally{if(prev===undefined)delete process.env.FACEBOOK_SETUP_PUBLIC_KEY;else process.env.FACEBOOK_SETUP_PUBLIC_KEY=prev;if(prevHash===undefined)delete process.env.FACEBOOK_SETUP_RELAY_SHA256;else process.env.FACEBOOK_SETUP_RELAY_SHA256=prevHash;}
});
test('setup queue rejects cross-owner commands and replay; stores only ciphertext, excludes public browser, supports revoke and expiry',async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create table public.workspaces(id uuid primary key);create table public.workspace_members(workspace_id uuid,user_id uuid,role text);grant usage on schema public to service_role,authenticated,anon;grant select on public.workspace_members to service_role;");
  await db.exec(await readFile('oracle-browser/queue-schema.sql','utf8'));
  const schema=await readFile('oracle-browser/facebook-setup-schema.sql','utf8');
  assert.equal(schema,await readFile('supabase/migrations/20261210181120_facebook_remote_setup.sql','utf8'));
  await db.exec(schema);
  await db.query('insert into workspaces values($1)',[workspace]);await db.query("insert into workspace_members values($1,$2,'owner'),($1,$3,'admin')",[workspace,owner,other]);
  await db.exec('set role authenticated');await assert.rejects(()=>db.query('select * from facebook_setup_sessions'),/permission denied/);await assert.rejects(()=>db.query('select claim_facebook_setup()'),/permission denied/);
  await db.exec('reset role;set role service_role');
  const rpc=async(name:string,args:unknown[]=[])=>{const r=await db.query<{v:any}>('select '+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as v',args);return r.rows[0].v;};
  await assert.rejects(()=>rpc('start_facebook_setup',[id,workspace,other,wrap]),/Owner required/);
  assert.equal(await rpc('start_facebook_setup',[id,workspace,owner,wrap]),id);
  const pub=await rpc('enqueue_oracle_browser_job',[workspace,owner,JSON.stringify({path:'/login',viewport:'desktop',scrollY:0})]);assert.equal(await rpc('claim_oracle_browser_job'),null);
  const start=(await rpc('claim_facebook_setup')).job;assert.equal(start.id,id);assert.equal(start.wrappedKey,wrap);
  assert.equal((await db.query<{wrapped_key:null}>('select wrapped_key from facebook_setup_sessions')).rows[0].wrapped_key,null);
  assert.equal(await rpc('finish_facebook_setup',[id,other,0,'ready',cipher]),false);
  assert.equal(await rpc('finish_facebook_setup',[id,start.lease,0,'saved',null]),false);
  assert.equal(await rpc('finish_facebook_setup',[id,start.lease,0,'ready',cipher]),true);
  assert.equal(await rpc('finish_facebook_setup',[id,start.lease,0,'ready',cipher]),false);
  assert.equal(await rpc('queue_facebook_setup_step',[id,workspace,other,1,'step',cipher]),false);
  assert.equal(await rpc('queue_facebook_setup_step',[id,workspace,owner,1,'step',cipher]),true);
  assert.equal(await rpc('queue_facebook_setup_step',[id,workspace,owner,1,'step',cipher]),false);
  const step=(await rpc('claim_facebook_setup')).job;assert.equal(step.command,cipher);
  assert.equal((await db.query<{command:null}>('select command from facebook_setup_sessions')).rows[0].command,null);
  assert.equal(await rpc('finish_facebook_setup',[id,step.lease,1,'ready',cipher]),true);
  assert.equal(await rpc('queue_facebook_setup_step',[id,workspace,owner,2,'save',cipher]),true);
  const save=(await rpc('claim_facebook_setup')).job;
  assert.equal(await rpc('finish_facebook_setup',[id,save.lease,2,'saved',null]),true);
  assert.deepEqual((await rpc('claim_facebook_setup')).retained,[id]);
  assert.equal((await rpc('claim_oracle_browser_job')).id,pub);
  assert.equal(await rpc('revoke_facebook_setup',[id,workspace,other]),false);
  assert.equal(await rpc('revoke_facebook_setup',[id,workspace,owner]),true);
  assert.deepEqual((await rpc('claim_facebook_setup')).retained,[]);
 }finally{await db.close();}
});
