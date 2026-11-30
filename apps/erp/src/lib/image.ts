const MAX_INPUT_BYTES = 25 * 1024 * 1024;

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  dispose?: () => void;
};

function decodeError(): Error {
  return new Error("That image could not be read. Try a JPG or PNG file.");
}

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        dispose: () => bitmap.close(),
      };
    } catch {
      // Older Safari and some phone camera formats fail here; fall back to <img>.
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    if (typeof img.decode === "function") {
      await img.decode();
    } else {
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(decodeError());
      });
    }
    if (!img.naturalWidth || !img.naturalHeight) throw decodeError();
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      dispose: () => URL.revokeObjectURL(url),
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e instanceof Error ? e : decodeError();
  }
}

/**
 * Client-side resize/encode before upload. Every image leaves the browser as a
 * JPEG at most `max` px on its longest edge, so a phone photo never lands in
 * storage at its original size.
 */
export async function shrink(file: File, max = 1600): Promise<Blob> {
  if (!file.type?.startsWith("image/")) {
    throw new Error("Choose an image file (JPG, PNG, WebP or similar).");
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error("That image is larger than 25 MB. Choose a smaller file.");
  }

  const decoded = await decodeImage(file);
  try {
    const scale = Math.min(1, max / Math.max(decoded.width, decoded.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(decoded.width * scale));
    canvas.height = Math.max(1, Math.round(decoded.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser could not process the image. Try another browser.");
    ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob || blob.size === 0) {
      throw new Error("That image could not be processed. Try a JPG or PNG file.");
    }
    return blob;
  } finally {
    decoded.dispose?.();
  }
}

/** Public URL for a stored image, or a passthrough for an external/data URL. */
export function imageUrl(path?: string | null, bucket = "product-images"): string | null {
  if (!path) return null;
  const value = path.trim();
  if (!value) return null;
  if (/^(https?:\/\/|data:image\/)/i.test(value)) return value;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  if (!base) return null;
  return `${base}/storage/v1/object/public/${bucket}/${value.replace(/^\/+/, "")}`;
}

export const imgUrl = (path: string) => imageUrl(path, "product-images") ?? "";

/** Public URL for a CMS image in the `site-images` bucket (0023). */
export const siteImgUrl = (path?: string | null) => imageUrl(path, "site-images");

/**
 * Tailwind aspect class → numeric width/height ratio, so the crop step can open
 * at exactly the shape the site will render. Understands the classes this code
 *base actually uses: `aspect-square`, `aspect-video`, `aspect-[4/3]`.
 */
export function parseAspect(cls: string): number {
  if (/\baspect-square\b/.test(cls)) return 1;
  if (/\baspect-video\b/.test(cls)) return 16 / 9;
  const frac = cls.match(/aspect-\[\s*([\d.]+)\s*\/\s*([\d.]+)\s*\]/);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  const bare = cls.match(/\baspect-([\d.]+)/); // e.g. aspect-21
  if (bare) return Number(bare[1]);
  return 4 / 3;
}
