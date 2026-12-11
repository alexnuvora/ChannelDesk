import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('remote browser keeps the last frame mounted during commands and only enables current-frame controls',async()=>{
 const source=await readFile('src/app/(dashboard)/groups/facebook-setup.tsx','utf8');
 const step=source.slice(source.indexOf('async function step('),source.indexOf('async function revoke('));
 assert.ok(step.includes("state:'queued'"));
 assert.doesNotMatch(step,/clearFrame\(|setFrame\(null\)|revokeObjectURL/);
 assert.match(source,/displayedFrame\.current\?\.id===session\.id&&displayedFrame\.current\.seq===session\.seq/);
 assert.match(source,/\{frame&&<div[^>]*><button[^>]+disabled=\{!enabled\}[^>]+aria-busy=\{updating\}/);
 assert.match(source,/Updating remote browser/);
 assert.match(source,/displayedFrame\.current\?\.id!==id\|\|displayedFrame\.current\.seq!==s\.seq/);
 assert.match(source,/if\(!alive\|\|\(pending\.current&&s\.seq<pending\.current\.seq\)\)/);
 assert.match(source,/useEffect\(\(\)=>\(\)=>\{if\(frame\)URL\.revokeObjectURL\(frame\);\},\[frame\]\)/);
 assert.match(source,/else if\(!\['queued','running','ready'\]\.includes\(s\.state\)\)\{clearFrame\(\)/);
 const revoke=source.slice(source.indexOf('async function revoke('),source.indexOf('const active='));
 assert.match(revoke,/clearFrame\(\)/);
});

test('mobile navigation uses pointer coordinates from the image and labelled forward/back controls',async()=>{
 const source=await readFile('src/app/(dashboard)/groups/facebook-setup.tsx','utf8');
 assert.match(source,/imageRef\.current\.getBoundingClientRect\(\)/);
 assert.match(source,/onPointerDown=/);
 assert.match(source,/onPointerUp=/);
 assert.match(source,/onPointerCancel=/);
 assert.match(source,/Math\.hypot\(e\.clientX-p\.x,e\.clientY-p\.y\)>12/);
 assert.doesNotMatch(source,/e\.detail===0/);
 assert.match(source,/keyStep\('Shift\+Tab'\)/);
 assert.match(source,/Previous field/);
 assert.match(source,/keyStep\('Tab'\)/);
 assert.match(source,/Next field/);
});
test('setup limit and busy conditions are distinct without exposing other users',async()=>{
 const source=await readFile('src/app/api/facebook-setup/route.ts','utf8');
 assert.match(source,/error\.message==='Browser busy'/);
 assert.match(source,/error\.message==='Setup limit reached'/);
 assert.match(source,/\.eq\('user_id',user\.id\)/);
 assert.match(source,/retryAt,serverNow:new Date\(\).toISOString\(\)\},429/);
 const schema=await readFile('oracle-browser/facebook-setup-schema.sql','utf8');
 assert.match(schema,/created_at>now\(\)-interval '1 hour'\)>=4/);
});

test('startup distinguishes queued, launching and terminal failures, and never loses a recovered key',async()=>{
 const source=await readFile('src/app/(dashboard)/groups/facebook-setup.tsx','utf8');
 const start=source.slice(source.indexOf('async function start('),source.indexOf('async function step('));
 assert.ok(start.indexOf("await api({action:'start'")<start.indexOf("setSession({id,state:'queued'"));
 assert.ok(start.includes('current.session.id===id&&!!key.current'));
 assert.ok(start.includes('setOwnsKey(recovered)'));
 assert.ok(source.includes("s.state==='failed'"));
 assert.ok(source.includes("s.state==='expired'"));
 assert.ok(source.includes('worker reported a launch failure'));
 assert.ok(source.includes('Waiting for the browser worker'));
 assert.ok(source.includes('Opening Facebook securely'));
 assert.ok(source.includes('formatSetupCountdown(elapsed)'));
 assert.ok(source.includes('AbortSignal.timeout(15000)'));
 assert.ok(source.includes('elapsed>=75'));
 assert.ok(source.includes('Cancel setup'));
 const worker=await readFile('oracle-browser/facebook_setup_worker.py','utf8');
 assert.ok(worker.includes('IDLE_POLL_SECONDS=10'));
 assert.ok(worker.includes('ACTIVE_POLL_SECONDS=2'));
 assert.ok(worker.includes('if available<563200'));
 assert.ok(worker.includes('insufficient_memory'));
 assert.ok(worker.includes('browser_start_failed'));
});
