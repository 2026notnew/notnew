"use client";

import { useState } from "react";
import { requestUploadUrl } from "@/lib/actions";
import { MAX_LISTING_PHOTOS } from "@/lib/listing-form";

type Photo = { url: string; name: string };

const MAX_SIDE = 2048;

/**
 * Shrink a photo in the browser before it goes up: at most 2048 px on the long side, re-saved as
 * JPEG. Redrawing drops the EXIF block, including GPS (a phone photo can carry the street the
 * item sits on), and honors the camera's rotation. Falls back to the original if the browser can't read it.
 */
async function prepare(file: File): Promise<{ blob: Blob; type: string }> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (blob) return { blob, type: "image/jpeg" };
  } catch {
    // unreadable here; send as is
  }
  return { blob: file, type: file.type };
}

/** 1 to 10 photos for a member's own item. The first is the cover; drag, or use the arrows, to reorder. */
export function ListingPhotos({ initial = [] }: { initial?: string[] }) {
  const [photos, setPhotos] = useState<Photo[]>(() => initial.map((url) => ({ url, name: url })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(files).slice(0, MAX_LISTING_PHOTOS - photos.length)) {
        const { blob, type } = await prepare(file);
        const res = await requestUploadUrl(type, blob.size);
        if ("error" in res) {
          setError(res.error);
          continue;
        }
        const put = await fetch(res.uploadUrl, { method: "PUT", headers: { "Content-Type": type }, body: blob });
        if (!put.ok) {
          setError("A photo didn't upload. Try again.");
          continue;
        }
        setPhotos((prev) => [...prev, { url: res.publicUrl, name: file.name }].slice(0, MAX_LISTING_PHOTOS));
      }
    } finally {
      setBusy(false);
    }
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= photos.length || from === to) return;
    setPhotos((prev) => {
      const next = [...prev];
      next.splice(to, 0, next.splice(from, 1)[0]);
      return next;
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">
        Photos ({photos.length}/{MAX_LISTING_PHOTOS})
      </span>
      <p className="-mt-1 text-xs text-zinc-500">
        Add 1 to {MAX_LISTING_PHOTOS}. The first photo is the cover people see in lists; drag photos or use the arrows to reorder. We shrink
        them and remove location data before they go up.
      </p>

      {photos.map((p) => (
        <input key={p.url} type="hidden" name="images" value={p.url} />
      ))}

      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((p, i) => (
            <li
              key={p.url}
              draggable
              onDragStart={() => setDragging(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragging !== null) move(dragging, i);
                setDragging(null);
              }}
              className="relative aspect-square overflow-hidden rounded-md border border-zinc-200 dark:border-zinc-800"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
              {i === 0 && <span className="absolute left-1 top-1 rounded bg-black/70 px-1.5 text-xs text-white">Cover</span>}
              <button
                type="button"
                onClick={() => setPhotos((prev) => prev.filter((x) => x.url !== p.url))}
                aria-label={`Remove photo ${i + 1}`}
                className="absolute right-1 top-1 rounded bg-black/70 px-1.5 text-xs text-white"
              >
                ✕
              </button>
              <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/60 px-1 text-xs text-white">
                <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label="Move earlier" className="px-1 disabled:opacity-30">
                  ←
                </button>
                <button type="button" onClick={() => move(i, i + 1)} disabled={i === photos.length - 1} aria-label="Move later" className="px-1 disabled:opacity-30">
                  →
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {photos.length < MAX_LISTING_PHOTOS && (
        <label className="flex cursor-pointer items-center justify-center rounded-md border border-dashed border-zinc-300 px-4 py-6 text-sm text-zinc-500 hover:border-zinc-500 dark:border-zinc-700">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            multiple
            disabled={busy}
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = "";
            }}
            className="hidden"
          />
          {busy ? "Uploading…" : "Click to add photos"}
        </label>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
