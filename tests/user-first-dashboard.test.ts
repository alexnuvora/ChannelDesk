import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=(path:string)=>readFile(path,'utf8');

test('dashboard navigation preserves every feature route and gives mobile users quick actions',async()=>{
 const source=await read('src/components/app-shell.tsx');
 for(const route of ['overview','planner','create','media','analytics','reports','inbox','groups','competitors','feeds','automations','smartlinks','connections','settings'])assert.ok(source.includes('"/'+route+'"'),route);
 assert.ok(source.includes('cd-user-mobile-nav'));
 assert.ok(source.includes('cd-nav-disclosure'));
 assert.ok(source.includes('aria-current'));
 assert.ok(source.includes('action={signOut}'));
 const css=await read('src/app/(dashboard)/dashboard-ui.css');
 assert.match(css,/@media\(max-width:760px\)/);
 assert.match(css,/safe-area-inset-bottom/);
});
test('advanced settings and connection diagnostics remain accessible without crowding main tasks',async()=>{
 const settings=await read('src/app/(dashboard)/settings/page.tsx');
 assert.ok(settings.includes('Advanced connection details'));
 assert.ok(settings.includes('action={revokeChatGPT}'));
 const accounts=await read('src/app/(dashboard)/connections/page.tsx');
 assert.ok(accounts.includes('connected.has(b)'));
 assert.ok(accounts.includes('cd-account-details'));
 assert.ok(accounts.includes('MetaConnectButton'));
 const groups=await read('src/app/(dashboard)/groups/page.tsx');
 assert.ok(groups.includes('Connect Facebook browser'));
 assert.ok(groups.includes("member.role==='owner'"));
 assert.ok(groups.includes('<FacebookSetup workspaceId={member.workspace_id}/>'));
 assert.ok(groups.includes('<GroupSharingClient'));
});
test('calendar and publishing retain the existing actions with mobile-friendly defaults',async()=>{
 const calendar=await read('src/app/(dashboard)/planner/planner-client.tsx');
 assert.ok(calendar.includes('window.matchMedia("(max-width: 760px)").matches'));
 assert.ok(calendar.includes('reschedulePlannerPublication'));
 assert.ok(calendar.includes('requestApproval'));
 assert.ok(calendar.includes('decideApproval'));
 const planner=await read('src/app/(dashboard)/planner/page.tsx');
 assert.ok(planner.includes('Import and export'));
 assert.ok(planner.includes('format=csv'));
 assert.ok(planner.includes('format=ics'));
 const wizard=await read('src/app/(dashboard)/create/create-wizard.tsx');
 assert.ok(wizard.includes('publishWizard'));
 assert.ok(wizard.includes('Confirm and publish'));
 assert.ok(wizard.includes('Confirm schedule'));
 assert.ok(wizard.includes('aria-current={i===step?'));
});
