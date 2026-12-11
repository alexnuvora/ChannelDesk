import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {remainingSetupSeconds,formatSetupCountdown} from '../src/lib/facebook-setup-countdown';

test('countdown rounds up, handles clock skew and stops at zero',()=>{
 const now=Date.parse('2026-12-10T21:00:00Z');
 const retry='2026-12-10T21:12:30Z';
 assert.equal(remainingSetupSeconds(retry,0,now),750);
 assert.equal(remainingSetupSeconds(retry,1000,now),749);
 assert.equal(remainingSetupSeconds(retry,0,now+749500),1);
 assert.equal(remainingSetupSeconds(retry,0,now+751000),0);
 assert.equal(remainingSetupSeconds(null,0,now),0);
 assert.equal(remainingSetupSeconds('invalid',0,now),0);
 assert.equal(formatSetupCountdown(750),'12:30');
 assert.equal(formatSetupCountdown(1),'00:01');
 assert.equal(formatSetupCountdown(0),'00:00');
});
test('countdown survives reload, uses authenticated own quota and does not auto start',async()=>{
 const api=await readFile('src/app/api/facebook-setup/route.ts','utf8');
 assert.ok(api.includes(".eq('user_id',user.id)"));
 assert.ok(api.includes('recent?.length===4'));
 assert.ok(api.includes('serverNow:new Date().toISOString()'));
 const ui=await readFile('src/app/(dashboard)/groups/facebook-setup.tsx','utf8');
 assert.ok(ui.includes('setRetryAt(s.retryAt||null)'));
 assert.ok(ui.includes('setInterval(tick,1000)'));
 assert.ok(ui.includes('disabled={working||remaining>0}'));
 assert.ok(ui.includes('remainingSetupSeconds(retryAt,serverOffset,Date.now())>0'));
});
