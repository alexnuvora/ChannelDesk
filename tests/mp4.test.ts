import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MAX_MP4_BYTES, validateMp4} from '../src/lib/mp4';

function box(type: string, payload: Buffer) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(payload.length + 8);
  head.write(type, 4);
  return Buffer.concat([head, payload]);
}
const brand = box('ftyp', Buffer.from('isom0000'));
const track = (type: string) => box('moov', box('trak', box('mdia',
  box('hdlr', Buffer.concat([Buffer.alloc(8), Buffer.from(type), Buffer.alloc(12)])))));
const media = box('mdat', Buffer.from([1,2,3]));
const mp4 = Buffer.concat([brand, track('vide'), media]);

test('accepts MP4 video with an opaque attachment response or trailing metadata', () => {
  assert.equal(validateMp4(mp4, 'video/mp4', 'application/octet-stream').bytes, mp4);
  assert.equal(validateMp4(Buffer.concat([brand, media, track('vide')])).mimeType, 'video/mp4');
});
test('rejects mismatched MIME, fake, truncated, audio-only and oversized files', () => {
  assert.throws(() => validateMp4(mp4, 'image/png'));
  assert.throws(() => validateMp4(mp4, undefined, 'text/html'));
  for (const bad of [Buffer.from('not a video'), mp4.subarray(0,-1), brand,
    Buffer.concat([brand,media,track('soun')]), Buffer.concat([brand, track('vide')]),
    Buffer.concat([brand,box('free',track('vide')),media]), Buffer.alloc(MAX_MP4_BYTES+1)]) {
    assert.throws(() => validateMp4(bad));
  }
});
test('video attachment is a scoped file tool and a valid Facebook media selection', () => {
  const route = readFileSync('src/app/mcp/route.ts','utf8');
  const server = readFileSync('src/lib/mcp-server.ts','utf8');
  assert.match(route,/WRITE_TOOLS=.*'upload_video_file'/);
  const tool = server.split("registerTool('upload_video_file'")[1].split('server.registerTool')[0];
  assert.match(tool,/openai\/fileParams/);
  assert.match(tool,/await guard\(workspaceId, true\)[\s\S]*await uploadVideoFile/);
  assert.match(server.split("registerTool('publish_facebook_post'")[1].split('server.registerTool')[0],/video\/mp4/);
});

test('clients with cached attachment tools still use the MP4 validator', () => {
  const source = readFileSync('src/lib/mcp-server.ts','utf8');
  const alias = source.split("registerTool('upload_image_file'")[1].split('server.registerTool')[0];
  assert.match(alias,/isVideo \? uploadVideoFile : uploadImageFile/);
  assert.match(alias,/video\/mp4/);
});
