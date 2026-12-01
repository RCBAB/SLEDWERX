"use client";

import { Crop } from "lucide-react";
import { useState } from "react";

import { saveSledPhotoFraming } from "@/app/garage/actions";
import { Sheet } from "@/components/board/sheet";
import { Button } from "@/components/ui/button";
import type { PhotoFraming } from "@/lib/sleds/framing";

import { PhotoFramingEditor } from "./photo-framing-editor";
import { SledPhoto } from "./sled-photo";

/**
 * The snowmobile page's photo, with Adjust photo for owners and editors
 * (Migration 16). Saving updates the one framing every card uses.
 */
export function SledPhotoPanel({
  sledId,
  version,
  url,
  alt,
  framing,
  canEdit,
}: {
  sledId: string;
  version: number;
  url: string | null;
  alt: string;
  framing: PhotoFraming;
  canEdit: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  return (
    <div className="space-y-3">
      <SledPhoto url={url} alt={alt} framing={framing} className="aspect-[16/10] w-full rounded-2xl border border-white/10" />
      {url && canEdit ? (
        <Button
          type="button"
          variant="secondary"
          size="lg"
          onClick={() => {
            setSession((n) => n + 1);
            setOpen(true);
          }}
          aria-label={`Adjust photo of ${alt}`}
        >
          <Crop aria-hidden className="size-5" />
          Adjust photo
        </Button>
      ) : null}
      {url && canEdit ? (
        <Sheet open={open} onClose={() => setOpen(false)} title="Adjust photo" description={alt}>
          {open ? (
            <PhotoFramingEditor
              key={session}
              url={url}
              alt={alt}
              initial={framing}
              onCancel={() => setOpen(false)}
              onSave={async (next) => {
                const result = await saveSledPhotoFraming(sledId, version, next);
                if (!result.ok) return result.error ?? "Something went wrong. Please try again.";
                setOpen(false);
                return null;
              }}
            />
          ) : null}
        </Sheet>
      ) : null}
    </div>
  );
}
