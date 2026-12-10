import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('migration release only applies after successful main push CI and verified merged PR',async()=>{
 const workflow=await readFile('.github/workflows/supabase-migrations.yml','utf8');
 for(const guard of ["github.repository == 'alexnuvora/ChannelDesk'","github.event.workflow_run.conclusion == 'success'","github.event.workflow_run.event == 'push'","github.event.workflow_run.head_branch == 'main'","github.event.workflow_run.head_repository.full_name == github.repository","p.merged_at&&p.merge_commit_sha===sha","main.commit?.sha!==sha","github.event_name == 'workflow_run'","if: env.APPLY_MIGRATIONS == 'true'"])assert.ok(workflow.includes(guard),guard);
 assert.match(workflow,/SUPABASE_PROJECT_ID: zmwfyrqbgtvtuajbjnzm/);
 assert.match(workflow,/project_id = "zmwfyrqbgtvtuajbjnzm"/);
 assert.match(workflow,/supabase db push --dry-run/);
 assert.match(workflow,/- name: Apply pending reviewed migrations\s+if: env.APPLY_MIGRATIONS == 'true'\s+env:[\s\S]*?run: npx --no-install supabase db push --yes/);
 assert.ok(workflow.indexOf('supabase db push --dry-run')<workflow.indexOf('supabase db push --yes'));
 assert.ok(!workflow.includes('functions deploy'));
 assert.ok(!workflow.includes('CHANNELDESK_RELEASE_APPROVAL_ENABLED'));
 assert.ok(!workflow.includes('environment: channeldesk-production'));
});

test('manual migration dry run cannot trigger an extra scheduler invocation or Vercel deployment',async()=>{
 const scheduler=await readFile('.github/workflows/scheduler.yml','utf8');
 const config=JSON.parse(await readFile('vercel.json','utf8'));
 assert.ok(!scheduler.includes('workflow_run'));
 assert.ok(scheduler.includes("'3-58/5 * * * *'"));
 assert.ok(scheduler.includes("default: true"));
 assert.equal(config.git.deploymentEnabled,false);
});
