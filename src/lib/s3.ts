import {
  S3Client,
  PutObjectCommand,
  DeleteObjectsCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "crypto";

const REGION = process.env.AWS_REGION ?? "us-west-2";
const BUCKET = process.env.AWS_S3_MEDIA_BUCKET ?? "notnew-media";
const CDN = process.env.CLOUDFRONT_DOMAIN ?? "";

export const s3 = new S3Client({ region: REGION });

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

/**
 * Returns a presigned PUT URL for a browser upload plus the public CloudFront
 * URL the object will be reachable at once uploaded.
 */
export const MAX_UPLOAD_BYTES = 10_000_000;

export async function createUploadUrl(contentType: string, size?: number): Promise<{
  uploadUrl: string;
  publicUrl: string;
  key: string;
}> {
  if (!ALLOWED.has(contentType)) {
    throw new Error("Unsupported image type.");
  }
  // With a size, the URL only accepts exactly that many bytes (the length is signed), so a
  // browser cannot be talked into uploading more than the cap.
  if (size !== undefined && (!Number.isInteger(size) || size <= 0 || size > MAX_UPLOAD_BYTES)) {
    throw new Error("That photo is too large (10 MB at most).");
  }
  const key = `finds/${randomUUID()}.${EXT[contentType]}`;

  const uploadUrl = await getSignedUrl(
    s3,
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      ContentType: contentType,
      ...(size !== undefined ? { ContentLength: size } : {}),
    }),
    { expiresIn: 120 },
  );

  const publicUrl = CDN
    ? `https://${CDN}/${key}`
    : `https://${BUCKET}.s3.${REGION}.amazonaws.com/${key}`;

  return { uploadUrl, publicUrl, key };
}

export function isAllowedImageUrl(url: string): boolean {
  if (CDN && url.startsWith(`https://${CDN}/finds/`)) return true;
  return url.startsWith(`https://${BUCKET}.s3.${REGION}.amazonaws.com/finds/`);
}

function isSafePublicHost(u: URL): boolean {
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  return !(
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
}

// Shops disagree: some drop the connection or answer 403 for the full "(KHTML, like Gecko)" string,
// others only accept it. Try the full one first, then the short one.
const BROWSER_UAS = [
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0 Safari/537.36",
];
const MIN_PHOTO_BYTES = 1024;

/** What the file's own first bytes say it is; CDNs often label real JPEGs "binary/octet-stream". */
export function sniffImage(b: Uint8Array): { type: string; ext: string } | null {
  const s = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8) return { type: "image/jpeg", ext: "jpg" };
  if (b[0] === 0x89 && s(1, 3) === "PNG") return { type: "image/png", ext: "png" };
  if (s(0, 3) === "GIF") return { type: "image/gif", ext: "gif" };
  if (s(0, 4) === "RIFF" && s(8, 4) === "WEBP") return { type: "image/webp", ext: "webp" };
  if (s(4, 4) === "ftyp" && /^avi[fs]/.test(s(8, 4))) return { type: "image/avif", ext: "avif" };
  return null;
}

export type CopyResult = { url: string; bytes: number } | { error: string };

/**
 * Download one external image and store it in our bucket so it survives after
 * the source listing dies. Says why when it can't (the reason is what tells a shop
 * block from a missing bucket permission).
 */
export async function copyExternalImage(rawUrl: string): Promise<CopyResult> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { error: "bad url" };
  }
  if (!isSafePublicHost(url)) return { error: "not a public host" };

  let bytes: Uint8Array | null = null;
  let error = "shop did not answer";
  for (const ua of BROWSER_UAS) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(15_000),
        headers: { "User-Agent": ua, Referer: `${url.origin}/`, Accept: "image/*,*/*;q=0.5" },
        redirect: "follow",
      });
      if (res.ok) {
        bytes = new Uint8Array(await res.arrayBuffer());
        break;
      }
      error = `shop answered ${res.status}`;
      if (res.status !== 403 && res.status !== 401) break; // gone or busy: another user agent won't help
    } catch (e) {
      error = (e as Error).name === "TimeoutError" ? "shop timed out" : "shop did not answer";
    }
  }
  if (!bytes) return { error };
  if (bytes.byteLength > 10_000_000) return { error: "over 10 MB" };
  const kind = sniffImage(bytes);
  if (!kind || bytes.byteLength < MIN_PHOTO_BYTES) return { error: "not a photo" };

  const key = `finds/${randomUUID()}.${kind.ext}`;
  try {
    await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: bytes, ContentType: kind.type }));
  } catch (e) {
    return { error: `upload failed: ${(e as Error).name}` };
  }
  return { url: CDN ? `https://${CDN}/${key}` : `https://${BUCKET}.s3.${REGION}.amazonaws.com/${key}`, bytes: bytes.byteLength };
}

/** As copyExternalImage, for callers that only want the URL; logs the reason on failure. */
export async function cacheExternalImage(rawUrl: string): Promise<string | null> {
  const r = await copyExternalImage(rawUrl);
  if ("error" in r) {
    console.warn(`photo copy failed (${r.error}): ${rawUrl}`);
    return null;
  }
  return r.url;
}

/**
 * Copy a find's photos, in order, until `max` are ours. `copied` goes in images[]; `left` (the
 * ones not copied) stays in sourceImages[] as the hotlinked fallback.
 */
export async function copyFindPhotos(urls: string[], max = 3): Promise<{ copied: string[]; left: string[] }> {
  const all = [...new Set(urls.filter(Boolean))];
  const copied: string[] = [];
  const left: string[] = [];
  for (const u of all) {
    if (copied.length >= max) {
      left.push(u);
      continue;
    }
    const hit = await cacheExternalImage(u);
    if (hit) copied.push(hit);
    else left.push(u);
  }
  return { copied, left };
}

/** Extract the S3 object key from one of our public image URLs. */
function keyFromUrl(url: string): string | null {
  if (!isAllowedImageUrl(url)) return null;
  const idx = url.indexOf("/finds/");
  return idx === -1 ? null : url.slice(idx + 1); // drop leading slash
}

/** Best-effort delete of uploaded images; never throws. */
export async function deleteImages(urls: string[]): Promise<void> {
  const keys = urls.map(keyFromUrl).filter((k): k is string => !!k);
  if (keys.length === 0) return;
  try {
    await s3.send(
      new DeleteObjectsCommand({
        Bucket: BUCKET,
        Delete: { Objects: keys.map((Key) => ({ Key })) },
      }),
    );
  } catch {
    // Orphaned objects are harmless; don't block the delete on cleanup.
  }
}
