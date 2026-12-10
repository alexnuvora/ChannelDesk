import test from 'node:test';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
import {readFile} from 'node:fs/promises';
import {browserPanelHtml,browserPanelUri,browserPanelMime} from '../src/lib/browser-panel';

test('browser panel has a valid script, standard MCP UI resource and bounded public preview',()=>{
 assert.equal(browserPanelMime,'text/html;profile=mcp-app');
 assert.match(browserPanelUri,/^ui:\/\//);
 const script=browserPanelHtml.match(/<script>([\s\S]+)<\/script>/)?.[1];
 assert.ok(script);
 assert.doesNotThrow(()=>new Script(script));
 assert.match(script,/ui\/initialize/);
 assert.match(script,/refresh_browser_panel/);
 assert.match(script,/event\.source!==parent/);
 assert.match(script,/1200000/);
 assert.doesNotMatch(browserPanelHtml,/<input\b|<iframe\b/i);
 assert.doesNotMatch(script,/\.innerHTML\s*=/);
});
test('MCP panel never reads private session images or encrypted command material',async()=>{
 const source=await readFile('src/lib/browser-panel.ts','utf8');
 assert.match(source,/select\('state,expires_at,updated_at'\)/);
 assert.match(source,/\.eq\('workspace_id',workspaceId\)\.eq\('user_id',userId\)/);
 assert.match(source,/assertWorkspaceAccess\(userId,workspaceId\)/);
 assert.match(source,/getBrowserInspection\(userId,workspaceId,jobId\)/);
 assert.match(source,/automaticGroupPosting:false/);
 // The HTML client uses Map.delete() to clear pending requests; only the server implementation accesses the database.
 const boundary=source.indexOf('export const browserPanelHtml=');
 assert.ok(boundary>0,'Expected a separate browser HTML declaration');
 const serverSource=source.slice(0,boundary);
 assert.doesNotMatch(serverSource,/\.\s*(?:rpc|insert|upsert|update|delete)\s*\(/);
 assert.match(source.slice(boundary),/pending\.delete\(/);
 const registration=await readFile('src/lib/mcp-server.ts','utf8');
 assert.match(registration,/registerResource\('ChannelDesk Browser'/);
 assert.match(registration,/registerTool\('open_browser_panel'/);
 assert.match(registration,/registerTool\('refresh_browser_panel'/);
});
