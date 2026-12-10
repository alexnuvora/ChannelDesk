import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {detectImageMime,validateAttachmentImage,fetchImageAttachment,MAX_ATTACHMENT_IMAGE_BYTES} from '../src/lib/image-attachment';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jKYoAAAAASUVORK5CYII=','base64');
test('native attachment validation accepts image bytes with optional MIME metadata',()=>{
 assert.equal(detectImageMime(png),'image/png');
 assert.equal(validateAttachmentImage(png,undefined,'application/octet-stream').mimeType,'image/png');
 assert.equal(validateAttachmentImage(png,'image/png','image/png').bytes,png);
 assert.throws(()=>validateAttachmentImage(png,'image/jpeg'),/signature/);
 assert.throws(()=>validateAttachmentImage(png,undefined,'text/html'),/signature/);
 assert.throws(()=>validateAttachmentImage(Buffer.from('<html>')),/signature/);
 assert.throws(()=>validateAttachmentImage(Buffer.alloc(MAX_ATTACHMENT_IMAGE_BYTES+1)),/10 MiB/);
});
test('attachment downloader rejects non-HTTPS and private IP URLs before connecting',async()=>{
 for(const url of ['http://example.com/a.png','https://127.0.0.1/a.png','https://169.254.169.254/a.png','https://localhost/a.png','https://user:pass@example.com/a.png','https://example.com:8443/a.png','file:///etc/passwd']){
  await assert.rejects(fetchImageAttachment(url),/public HTTPS/);
 }
});
test('MCP advertises native file input and requires publishing scope',()=>{
 const server=readFileSync('src/lib/mcp-server.ts','utf8'),route=readFileSync('src/app/mcp/route.ts','utf8'),storage=readFileSync('src/lib/image-upload.ts','utf8');
 assert.match(server,/registerTool\('upload_image_file'/);
 assert.match(server, /'openai\/fileParams'\s*:\s*\['file'\]/);
 for(const property of ['download_url','file_id','mime_type','file_name'])assert.match(server, new RegExp(property + ':\\s*z\\.string\\(\\)'));
 assert.ok(route.includes("'upload_image_file'"));
 assert.match(storage,/await assertWorkspaceAccess\(actorId,workspaceId,true\);\s*const \{bytes,mimeType\}=await fetchImageAttachment/);
});
