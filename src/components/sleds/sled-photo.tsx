import { Snowflake } from "lucide-react";

import { cn } from "@/components/ui/cn";
import { DEFAULT_FRAMING, framingStyle, type PhotoFraming } from "@/lib/sleds/framing";

/**
 * A sled photo from a short-lived signed URL, or a placeholder. The card's
 * shape comes from className (its aspect ratio); the photo is framed inside
 * it (Migration 16): Fill covers the card around the saved focal point and
 * zoom, Fit shows the whole photo on the card's background. Without a saved
 * framing it is centred, as before.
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
      {/* Signed URLs from the private bucket change on every request and are not
          served through the Next.js image optimizer. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={alt}
        className="absolute inset-0 size-full"
        style={framingStyle(framing)}
        loading="lazy"
        decoding="async"
        draggable={false}
      />
    </div>
  );
}
