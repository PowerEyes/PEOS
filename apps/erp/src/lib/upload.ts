import { supabaseBrowser } from "@/lib/supabase/client";
import { dbError } from "@poweros/business-rules";
import { shrink } from "@/lib/image";

export const MAX_PRODUCT_IMAGES = 10;

/**
 * The caller's organisation folder inside a storage bucket. Every image this
 * app uploads lives under `<org_id>/<uuid>.jpg` so RLS on the bucket can be
 * written as "your own folder, and only if you're an approved staff member".
 *
 * Throws rather than returning null: callers are upload paths, and silently
 * writing to a guessed folder would be worse than failing.
 */
export async function orgFolder(): Promise<string> {
  const sb = supabaseBrowser();
  const { data: { user }, error: authError } = await sb.auth.getUser();
  if (authError || !user) throw new Error("Not signed in — can't upload images.");

  const { data, error } = await sb
    .from("profiles")
    .select("org_id,is_approved,deactivated")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw new Error(dbError(error.message));
  if (!data?.org_id) throw new Error("No organisation on your profile — can't upload images.");
  if (!data.is_approved) throw new Error("Your staff account is pending approval — can't upload images.");
  if (data.deactivated) throw new Error("Your staff account is deactivated — can't upload images.");
  return data.org_id as string;
}

function uuid(): string {
  const c = globalThis.crypto as Crypto | undefined;
  return c?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function storageError(message: string | null | undefined): Error {
  const raw = message ?? "";
  if (/bucket.*(not found|does not exist)|storage.*not configured/i.test(raw)) {
    return new Error("Image storage is not configured yet. Ask your administrator to run the latest migration.");
  }
  if (/row-level security|permission denied|unauthorized|not authorized/i.test(raw)) {
    return new Error("You do not have permission to upload images. Check that your staff account is approved.");
  }
  if (/payload too large|file too large|exceeded.*(size|limit)/i.test(raw)) {
    return new Error("That image is too large for storage. Try a smaller file.");
  }
  return new Error(dbError(raw));
}

async function putImageAt(org: string, blob: Blob, bucket: string): Promise<string> {
  const path = `${org}/${uuid()}.jpg`;
  const { error } = await supabaseBrowser()
    .storage.from(bucket)
    .upload(path, blob, { contentType: "image/jpeg" });
  if (error) throw storageError(error.message);
  return path;
}

/**
 * Upload one already-encoded image. Kept for single-image fields (the crop
 * step passes a canvas blob); multi-image forms should use `uploadImages`.
 */
export async function putImage(blob: Blob, bucket = "site-images"): Promise<string> {
  if (!blob?.size) throw new Error("That image is empty. Try another file.");
  const org = await orgFolder();
  return putImageAt(org, blob, bucket);
}

type UploadOptions = {
  bucket?: string;
  /** Hard cap for the field, e.g. 10 product photos. */
  max?: number;
  /** How many images are already attached, so the picker never exceeds `max`. */
  current?: number;
  /** Longest-edge px passed to `shrink()`. */
  maxEdge?: number;
};

/**
 * Resize and upload a picker's files into `<org>/<uuid>.jpg`. Validation and
 * tenancy resolution happen once up front; a bad file fails with a message the
 * operator can act on instead of a raw storage error.
 */
export async function uploadImages(
  files: FileList | File[] | null | undefined,
  options: UploadOptions = {},
): Promise<string[]> {
  const { bucket = "product-images", max = MAX_PRODUCT_IMAGES, current = 0, maxEdge = 1400 } = options;
  const picked = Array.from(files ?? []);
  if (picked.length === 0) return [];

  const room = Math.max(0, max - current);
  if (room === 0) throw new Error(`You can add up to ${max} images. Remove one first.`);

  const org = await orgFolder();
  const added: string[] = [];
  for (const file of picked.slice(0, room)) {
    const blob = await shrink(file, maxEdge);
    added.push(await putImageAt(org, blob, bucket));
  }
  return added;
}

/** Delete only paths owned by the signed-in user's organisation. */
export async function removeImages(paths: string[], bucket = "product-images"): Promise<void> {
  const owned = paths.filter(Boolean);
  if (owned.length === 0) return;
  const org = await orgFolder();
  const scoped = owned.filter((p) => p.startsWith(`${org}/`));
  if (scoped.length === 0) return;
  const { error } = await supabaseBrowser().storage.from(bucket).remove(scoped);
  if (error) throw storageError(error.message);
}
