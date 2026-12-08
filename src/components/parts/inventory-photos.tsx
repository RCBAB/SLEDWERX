"use client";

import { Camera, Trash2 } from "lucide-react";
import { useRef, useState } from "react";

import { addInventoryPhoto, removeInventoryPhoto } from "@/app/garage/parts/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PhotoError, uploadInventoryPhoto } from "@/lib/parts/photo-upload";
import { MAX_INVENTORY_PHOTOS, type InventoryPhoto } from "@/lib/parts/types";

/** Up to 6 photos of a part or storage location: view, add, remove. */
export function InventoryPhotos({
  target,
  photos,
  label,
}: {
  target: { partId: string } | { locationId: string };
  photos: InventoryPhoto[];
  label: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const room = MAX_INVENTORY_PHOTOS - photos.length;

  async function add(files: File[]) {
    setError(null);
    setBusy(true);
    try {
      for (const [n, file] of files.slice(0, room).entries()) {
        const path = await uploadInventoryPhoto(file);
        const result = await addInventoryPhoto(target, path, photos.length + n);
        if (result.error) throw new PhotoError(result.error);
      }
      if (files.length > room) setError(`Only ${MAX_INVENTORY_PHOTOS} photos can be kept; the rest weren't added.`);
    } catch (e) {
      setError(e instanceof PhotoError ? e.message : "A photo couldn't be added. Please try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove(photo: InventoryPhoto) {
    if (!window.confirm("Remove this photo? It can be restored from Recently Deleted for 30 days.")) return;
    const result = await removeInventoryPhoto(photo.id, photo.version);
    if (result.error) setError(result.error);
  }

  return (
    <div className="space-y-3">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {photos.length ? (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {photos.map((photo, index) => (
            <li key={photo.id} className="relative aspect-square overflow-hidden rounded-lg border border-white/10 bg-black/30">
              {photo.url ? (
                <a href={photo.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URLs */}
                  <img src={photo.url} alt={`${label} photo ${index + 1}`} className="size-full object-cover" />
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => remove(photo)}
                className="absolute right-1 top-1 rounded-md bg-black/70 p-1.5 text-white hover:text-accent-hot"
                aria-label={`Remove photo ${index + 1}`}
              >
                <Trash2 aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No photos yet.</p>
      )}
      {room > 0 ? (
        <>
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            aria-label={`Add photos of ${label}`}
            onChange={(e) => add(Array.from(e.target.files ?? []))}
          />
          <Button type="button" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
            <Camera aria-hidden className="size-4" />
            {busy ? "Adding…" : `Add photos (${room} left)`}
          </Button>
        </>
      ) : null}
    </div>
  );
}
