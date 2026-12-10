import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('remote browser keeps the last frame mounted during commands and only enables current-frame controls',async()=>{
 const source=await readFile('src/app/(dashboard)/groups/facebook-setup.tsx','utf8');
 const step=source.slice(source.indexOf('async function step('),source.indexOf('async function revoke('));
 assert.ok(step.includes("state:'queued'"));
 assert.doesNotMatch(step,/clearFrame\(|setFrame\(null\)|revokeObjectURL/);
 assert.match(source,/displayedFrame\.current\?\.id===session\.id&&displayedFrame\.current\.seq===session\.seq/);
 assert.match(source,/\{frame&&<button[^>]+disabled=\{!enabled\}[^>]+aria-busy=\{updating\}/);
 assert.match(source,/Updating remote browser/);
 assert.match(source,/displayedFrame\.current\?\.id!==id\|\|displayedFrame\.current\.seq!==s\.seq/);
 assert.match(source,/if\(!alive\|\|\(pending\.current&&s\.seq<pending\.current\.seq\)\)/);
 assert.match(source,/useEffect\(\(\)=>\(\)=>\{if\(frame\)URL\.revokeObjectURL\(frame\);\},\[frame\]\)/);
 assert.match(source,/else if\(!\['queued','running','ready'\]\.includes\(s\.state\)\)\{clearFrame\(\)/);
 const revoke=source.slice(source.indexOf('async function revoke('),source.indexOf('const active='));
 assert.match(revoke,/clearFrame\(\)/);
});
