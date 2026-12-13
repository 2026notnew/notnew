"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A cover photo that fills its box (object-cover) only when it can do so
 * without being enlarged. A smaller photo is shown at its own size, centred
 * on a mat with a thin frame, so nothing is ever stretched into pixelation.
 */
export function CoverImage({ src, alt, dim = false }: { src: string; alt: string; dim?: boolean }) {
  const ref = useRef<HTMLImageElement>(null);
  const [framed, setFramed] = useState(false);

  function check() {
    const img = ref.current;
    if (!img || !img.naturalWidth) return;
    const box = img.parentElement;
    if (!box) return;
    // object-cover scales by the larger ratio; above 1 means enlarging.
    setFramed(Math.max(box.clientWidth / img.naturalWidth, box.clientHeight / img.naturalHeight) > 1.02);
  }

  useEffect(() => {
    if (ref.current?.complete) check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  return (
    // Sources vary widely; cached S3/CloudFront images render via next/image elsewhere.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={src}
      alt={alt}
      onLoad={check}
      data-framed={framed || undefined}
      className={`h-full w-full transition duration-300 ${
        framed
          ? "object-scale-down p-3 drop-shadow-md"
          : "object-cover group-hover:scale-[1.02]"
      } ${dim ? "opacity-50 grayscale" : ""}`}
    />
  );
}
