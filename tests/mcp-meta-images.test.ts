import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeImageUpload,MAX_IMAGE_UPLOAD_BYTES} from '../src/lib/image-upload';

test('MCP image upload rejects malformed base64, MIME mismatch and oversized data',()=>{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jKYoAAAAASUVORK5CYII=','base64');
 assert.deepEqual(decodeImageUpload(png.toString('base64'),'image/png'),png);
 assert.throws(()=>decodeImageUpload(png.toString('base64'),'image/jpeg'),/signature/);
 assert.throws(()=>decodeImageUpload('invalid!?','image/png'),/base64/);
 assert.throws(()=>decodeImageUpload(Buffer.alloc(MAX_IMAGE_UPLOAD_BYTES+1).toString('base64'),'image/png'),/large|MiB/);
});
test('MCP exposes bounded upload and a claimed Facebook publication with image support',()=>{
 const server=readFileSync('src/lib/mcp-server.ts','utf8'),route=readFileSync('src/app/mcp/route.ts','utf8'),delivery=readFileSync('src/lib/social-image-publication.ts','utf8');
 assert.match(server,/registerTool\('upload_image'/);
 assert.match(server,/registerTool\('publish_facebook_post'/);
 assert.match(server,/await publishImageNow\(/);
 assert.match(server,/groupApiAvailable:false/);
 assert.match(route,/readBoundedBody\(request,limit\)/);
 assert.match(delivery,/facebookSchedulePayload.parse\(payload\).mediaUrl/);
});
