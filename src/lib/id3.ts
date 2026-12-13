export interface ExtractedCover {
  mimeType: string;
  data: Uint8Array;
}

function readSynchsafeInt(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] & 0x7f) << 21) |
    ((buf[offset + 1] & 0x7f) << 14) |
    ((buf[offset + 2] & 0x7f) << 7) |
    (buf[offset + 3] & 0x7f)
  );
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) >>> 0) +
    (buf[offset + 1] << 16) +
    (buf[offset + 2] << 8) +
    buf[offset + 3]
  );
}

function findNullByte(buf: Uint8Array, start: number, end: number): number {
  for (let i = start; i < end; i++) {
    if (buf[i] === 0) return i;
  }
  return -1;
}

function findDoubleNull(buf: Uint8Array, start: number, end: number): number {
  for (let i = start; i + 1 < end; i += 2) {
    if (buf[i] === 0 && buf[i + 1] === 0) return i;
  }
  return -1;
}

export function extractId3Cover(buf: Uint8Array): ExtractedCover | null {
  if (buf.length < 10) return null;
  // Check "ID3" header
  if (buf[0] !== 0x49 || buf[1] !== 0x44 || buf[2] !== 0x33) return null;

  const version = buf[3]; // 3 = ID3v2.3, 4 = ID3v2.4
  if (version !== 3 && version !== 4) return null;

  const flags = buf[5];
  const tagSize = readSynchsafeInt(buf, 6);
  const tagEnd = Math.min(buf.length, 10 + tagSize);

  let offset = 10;
  // Skip extended header if present (bit 6)
  if (flags & 0x40) {
    if (offset + 4 > tagEnd) return null;
    const extSize =
      version === 4
        ? readSynchsafeInt(buf, offset)
        : readUint32BE(buf, offset) + 4;
    offset += extSize;
  }

  while (offset + 10 <= tagEnd) {
    // Padding reached
    if (buf[offset] === 0) break;

    const frameId = String.fromCharCode(
      buf[offset],
      buf[offset + 1],
      buf[offset + 2],
      buf[offset + 3]
    );
    const frameSize =
      version === 4
        ? readSynchsafeInt(buf, offset + 4)
        : readUint32BE(buf, offset + 4);

    if (frameSize <= 0 || offset + 10 + frameSize > buf.length) {
      // Frame exceeds downloaded slice
      break;
    }

    const frameStart = offset + 10;
    const frameEnd = frameStart + frameSize;

    if (frameId === "APIC") {
      const encoding = buf[frameStart];
      const mimeEnd = findNullByte(buf, frameStart + 1, frameEnd);
      if (mimeEnd === -1) return null;

      let mimeType = new TextDecoder("latin1")
        .decode(buf.subarray(frameStart + 1, mimeEnd))
        .trim()
        .toLowerCase();
      if (!mimeType || mimeType === "image/jpg") mimeType = "image/jpeg";
      if (!mimeType.startsWith("image/")) mimeType = "image/jpeg";

      // 1 byte picture type after MIME null terminator
      const descStart = mimeEnd + 2;
      if (descStart >= frameEnd) return null;

      let imgStart = -1;
      if (encoding === 1 || encoding === 2) {
        const descEnd = findDoubleNull(buf, descStart, frameEnd);
        if (descEnd !== -1) imgStart = descEnd + 2;
      } else {
        const descEnd = findNullByte(buf, descStart, frameEnd);
        if (descEnd !== -1) imgStart = descEnd + 1;
      }

      if (imgStart === -1 || imgStart >= frameEnd) return null;

      const data = buf.slice(imgStart, frameEnd);
      if (data.length > 64) {
        return { mimeType, data };
      }
    }

    offset = frameEnd;
  }

  return null;
}
