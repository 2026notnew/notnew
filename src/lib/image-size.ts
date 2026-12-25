/**
 * Image pixel size from the first bytes of the file (PNG, GIF, JPEG, WebP,
 * AVIF/HEIF), so the importer can turn away photos too small for the hero
 * without downloading them in full.
 */

export type ImageSize = { width: number; height: number; type: string };
export type Canvas = { minWidth: number; minHeight: number };

const be16 = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const be32 = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const le16 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const le24 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

/** null when the bytes so far don't say (unknown format, or need more bytes). */
export function imageSize(b: Uint8Array): ImageSize | null {
  if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && ascii(b, 12, 4) === "IHDR")
    return { width: be32(b, 16), height: be32(b, 20), type: "png" };
  if (b.length >= 10 && ascii(b, 0, 4) === "GIF8") return { width: le16(b, 6), height: le16(b, 8), type: "gif" };
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) return jpeg(b);
  if (b.length >= 16 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return webp(b);
  if (b.length >= 12 && ascii(b, 4, 4) === "ftyp") return isobmff(b);
  return null;
}

function jpeg(b: Uint8Array): ImageSize | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    // Start-of-frame markers carry the size; C4 (DHT), C8 and CC (DAC) don't.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { height: be16(b, i + 5), width: be16(b, i + 7), type: "jpeg" };
    i += 2 + be16(b, i + 2);
  }
  return null;
}

function webp(b: Uint8Array): ImageSize | null {
  const chunk = ascii(b, 12, 4);
  if (chunk === "VP8 " && b.length >= 30) return { width: le16(b, 26) & 0x3fff, height: le16(b, 28) & 0x3fff, type: "webp" };
  if (chunk === "VP8L" && b.length >= 25) {
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, type: "webp" };
  }
  if (chunk === "VP8X" && b.length >= 30) return { width: le24(b, 24) + 1, height: le24(b, 27) + 1, type: "webp" };
  return null;
}

/** AVIF/HEIF: the largest 'ispe' (image spatial extent) box is the primary image. */
function isobmff(b: Uint8Array): ImageSize | null {
  let best: ImageSize | null = null;
  for (let i = 4; i + 16 <= b.length; i++) {
    if (b[i] === 0x69 && ascii(b, i, 4) === "ispe") {
      const width = be32(b, i + 8), height = be32(b, i + 12);
      if (width && height && (!best || width * height > best.width * best.height)) best = { width, height, type: "avif" };
    }
  }
  return best;
}

/** Does an image fill the canvas (object-cover) without being stretched? */
export function fillsCanvas(s: { width: number; height: number }, c: Canvas): boolean {
  return s.width >= c.minWidth && s.height >= c.minHeight;
}

/**
 * Reads only as many bytes as it takes (asks for a byte range; stops the
 * download once the size is known, or after maxBytes). null if unknowable.
 */
export async function probeImageSize(
  url: string,
  opts: { userAgent: string; maxBytes?: number; timeoutMs?: number },
): Promise<ImageSize | null> {
  const maxBytes = opts.maxBytes ?? 262144;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 15000);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": opts.userAgent, Range: `bytes=0-${maxBytes - 1}`, Accept: "image/avif,image/webp,image/*;q=0.8" },
      signal: ctrl.signal,
      redirect: "follow",
    });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    let buf = new Uint8Array(0);
    while (buf.length < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const next = new Uint8Array(buf.length + value.length);
      next.set(buf);
      next.set(value, buf.length);
      buf = next;
      const size = imageSize(buf);
      if (size) {
        await reader.cancel().catch(() => {});
        return size;
      }
    }
    await reader.cancel().catch(() => {});
    return imageSize(buf);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * probeImageSize, asked a second time after a short pause when the first
 * answer is null. A burst of requests to one shop's image server often gets a
 * few refused or dropped; the same photo reads fine a moment later, so only a
 * photo that fails twice is flagged "didn't load".
 */
export async function probeImageSizeTwice(
  url: string,
  opts: { userAgent: string; maxBytes?: number; timeoutMs?: number; pauseMs?: number },
  probe: typeof probeImageSize = probeImageSize,
): Promise<ImageSize | null> {
  const first = await probe(url, opts);
  if (first) return first;
  await new Promise((r) => setTimeout(r, opts.pauseMs ?? 2000));
  return probe(url, opts);
}
