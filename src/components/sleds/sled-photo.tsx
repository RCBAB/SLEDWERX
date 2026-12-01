"use client";

import { Snowflake } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/components/ui/cn";
import { COVER_ZOOM, DEFAULT_FRAMING, framingStyle, type PhotoFraming } from "@/lib/sleds/framing";

/**
 * The framed photo inside a card: an absolutely positioned layer filling its
 * (relative, overflow-hidden) parent. Every place a snowmobile photo appears,
 * the Adjust photo frame included, draws it with this and the same
 * framingStyle(), so one saved framing looks the same everywhere. While zoomed
 * out the layer is a CSS size container (the photo is sized from the card),
 * and the photo's aspect ratio is read once it has loaded.
 */
export function FramedPhotoImage({
  url,
  alt,
  framing,
  onNaturalSize,
}: {
  url: string;
  alt: string;
  framing: PhotoFraming;
  onNaturalSize?: (size: { width: number; height: number }) => void;
}) {
  const [aspect, setAspect] = useState<number | undefined>(undefined);
  const own = useRef<HTMLImageElement | null>(null);
  const report = (img: HTMLImageElement) => {
    if (!img.naturalWidth || !img.naturalHeight) return;
    setAspect(img.naturalWidth / img.naturalHeight);
    onNaturalSize?.({ width: img.naturalWidth, height: img.naturalHeight });
  };
  // A photo already loaded before the page became interactive (no load event to come).
  useEffect(() => {
    if (own.current?.complete) report(own.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  const zoomedOut = framing.fit === "fill" && framing.zoom < COVER_ZOOM;

  return (
    // A size container only while zoomed out (its photo is sized from the card). At 1.0x and above the
    // photo is drawn exactly as before Migration 17, without one: in Chromium, changing a photo's
    // transform inside a size container could leave it undrawn.
    <div className="pointer-events-none absolute inset-0" style={zoomedOut ? { containerType: "size" } : undefined}>
      {/* Signed URLs from the private bucket change on every request and are not
          served through the Next.js image optimizer. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={own}
        src={url}
        alt={alt}
        className="absolute inset-0 size-full"
        style={framingStyle(framing, aspect)}
        loading="lazy"
        decoding="async"
        draggable={false}
        onLoad={(event) => report(event.currentTarget)}
      />
    </div>
  );
}

/**
 * A sled photo from a short-lived signed URL, or a placeholder. The card's
 * shape comes from className (its aspect ratio); the photo is framed inside
 * it (Migrations 16 and 17): Custom positions and zooms it (at 1.0x it covers
 * the card; below 1.0x this dark background shows around it), Fit shows the
 * whole photo on the same background. Without a saved framing it is centred
 * at 1.0x, as before.
 */
export function SledPhoto({
  url,
  alt,
  className,
  framing = DEFAULT_FRAMING,
}: {
  url: string | null;
  alt: string;
  className?: string;
  framing?: PhotoFraming;
}) {
  if (!url) {
    return (
      <div
        className={cn("grid place-items-center bg-gradient-to-br from-white/[0.06] to-white/[0.02] text-muted", className)}
        role="img"
        aria-label={`${alt} (no photo)`}
      >
        <Snowflake aria-hidden className="size-10 opacity-40" />
      </div>
    );
  }
  return (
    <div
      className={cn("relative overflow-hidden bg-gradient-to-br from-white/[0.06] to-white/[0.02]", className)}
      data-testid="sled-photo"
      data-fit={framing.fit}
    >
      <FramedPhotoImage url={url} alt={alt} framing={framing} />
    </div>
  );
}
