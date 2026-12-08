import { PhotoError, resizePhoto } from "@/lib/sleds/photo-upload";
import { createClient } from "@/lib/supabase/client";
import { randomUuid } from "@/lib/uuid";

import { PART_PHOTO_BUCKET } from "./types";

/**
 * Resizes (longest side 1600 px, JPEG, no GPS data) and uploads a part or
 * storage location photo into the signed-in user's own folder
 * (<user id>/<uuid>.jpg; storage policies allow nothing else). Returns the path.
 */
export async function uploadInventoryPhoto(file: File): Promise<string> {
  const supabase = createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new PhotoError("Sign in again to add photos.");
  const blob = await resizePhoto(file);
  const path = `${data.user.id}/${randomUuid()}.jpg`;
  const { error } = await supabase.storage
    .from(PART_PHOTO_BUCKET)
    .upload(path, blob, { contentType: "image/jpeg", upsert: false, cacheControl: "3600" });
  if (error) throw new PhotoError("A photo couldn't be uploaded. Please try again.");
  return path;
}

export { PhotoError };
