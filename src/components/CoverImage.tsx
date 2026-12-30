"use client";

import { useEffect, useRef, useState } from "react";
import { PhotoPlaceholder } from "@/components/SafeImg";
import type { PlaceholderKind } from "@/lib/placeholder-kind";

/**
 * A cover photo that fills its box (object-cover) only when it can do so
 * without being enlarged. A smaller photo is shown at its own size, centred
 * on a mat with a thin frame, so nothing is ever stretched into pixelation.
 */
export function CoverImage({ src, alt, dim = false, kind }: { src: string; alt: string; dim?: boolean; kind?: PlaceholderKind }) {
  const ref = useRef<HTMLImageElement>(null);
  const [framed, setFramed] = useState(false);
  const [failed, setFailed] = useState(false);

  function check() {
    const img = ref.current;
    if (!img || !img.naturalWidth) return;
    const box = img.parentElement;
    if (!box) return;
    // object-cover scales by the larger ratio; above 1 means enlarging.
    setFramed(Math.max(box.clientWidth / img.naturalWidth, box.clientHeight / img.naturalHeight) > 1.02);
  }

  useEffect(() => {
    const img = ref.current;
    if (img?.complete) {
      if (img.naturalWidth === 0) setFailed(true);
      else check();
    }
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  if (failed) return <PhotoPlaceholder label={alt} kind={kind} />;

  return (
    // Sources vary widely; cached S3/CloudFront images render via next/image elsewhere.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={src}
      alt={alt}
      onLoad={check}
      onError={() => setFailed(true)}
      data-framed={framed || undefined}
      className={`h-full w-full transition duration-300 ${
        framed
          ? "object-scale-down p-3 drop-shadow-md"
          : "object-cover group-hover:scale-[1.02]"
      } ${dim ? "opacity-50 grayscale" : ""}`}
    />
  );
}
