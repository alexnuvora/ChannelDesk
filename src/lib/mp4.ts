export const MAX_MP4_BYTES = 50 * 1024 * 1024;

// Walk ISO BMFF boxes within their parent. Skip media payloads without scanning
// or copying them. Only descend along the fixed moov/trak/mdia path.
export function validateMp4(bytes: Buffer, declared?: string, response?: string) {
  if (!bytes.length || bytes.length > MAX_MP4_BYTES) throw new Error('Choose an MP4 up to 50 MiB.');
  for (const raw of [declared, response]) {
    const type = raw?.split(';')[0].trim().toLowerCase();
    if (type && type !== 'video/mp4' && type !== 'application/octet-stream')
      throw new Error('Choose a video/mp4 attachment.');
  }
  function invalid(): never { throw new Error('Choose an intact MP4 file with a video track.'); }
  let count = 0;
  function* boxes(start: number, end: number) {
    while (start < end) {
      if (++count > 20000 || end - start < 8) invalid();
      const type = bytes.toString('latin1', start + 4, start + 8);
      let size = bytes.readUInt32BE(start);
      let header = 8;
      if (size === 1) {
        if (end - start < 16) invalid();
        header = 16;
        size = Number(bytes.readBigUInt64BE(start + 8));
      } else if (!size) size = end - start;
      if (size < header || size > end - start) invalid();
      yield {type, data: start + header, end: start + size};
      start += size;
    }
  }
  let brand = false, video = false, media = false;
  for (const box of boxes(0, bytes.length)) {
    if (!brand) {
      if (box.type !== 'ftyp' || box.end - box.data < 8 ||
          !/^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash|MSNV)$/.test(bytes.toString('latin1', box.data, box.data + 4))) invalid();
      brand = true;
    }
    if (box.type === 'mdat' && box.end > box.data) media = true;
    if (box.type !== 'moov') continue;
    for (const track of boxes(box.data, box.end)) {
      if (track.type !== 'trak') continue;
      for (const mdia of boxes(track.data, track.end)) {
        if (mdia.type !== 'mdia') continue;
        for (const child of boxes(mdia.data, mdia.end)) {
          if (child.type === 'hdlr' && child.end - child.data >= 24 &&
              bytes.toString('latin1', child.data + 8, child.data + 12) === 'vide') video = true;
        }
      }
    }
  }
  if (!brand || !video || !media) invalid();
  return {bytes, mimeType: 'video/mp4' as const};
}
