/** Browser-side prescription hard-copy handling.
 *
 * Customers may shoot a photo on any phone or pick up a file in whatever format
 * their camera writes (JPEG, PNG, WebP, HEIC, AVIF, …). Storage only keeps one
 * compressed JPEG per order so the private bucket stays small and every viewer
 * (ERP, print, customer portal) can open it without a plugin.
 */

export type RxPhotoMeta = {
  /** Format detected from the file signature, not just the browser MIME hint. */
  format: string;
  bytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  compressedAt: string;
};

const MAX_INPUT_BYTES = 8_000_000;
const MAX_EDGE = 1800;
const TARGET_BYTES = 1_200_000;

/** Read the magic bytes so an empty/renamed MIME type cannot fool us. */
export async function detectImageFormat(file: File): Promise<string> {
  const b = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...Array.from(b.slice(from, to)));

  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "JPEG";
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "PNG";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "WebP";
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "GIF";
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (brand.startsWith("heic") || brand.startsWith("heix") || brand.startsWith("hevc") || brand.startsWith("hevx")) return "HEIC";
    if (brand === "avif" || brand === "avis") return "AVIF";
  }
  return (file.type.split("/")[1] || "image").toUpperCase();
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

type Drawable = { image: CanvasImageSource; width: number; height: number; cleanup: () => void };

async function loadDrawable(file: File): Promise<Drawable> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return { image: bitmap, width: bitmap.width, height: bitmap.height, cleanup: () => bitmap.close() };
    } catch {
      // Safari/older engines may not decode every camera format here.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("This image format cannot be opened on this device."));
      img.src = url;
    });
    return {
      image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality));
}

/**
 * Decode whatever the customer picked, scale it down and re-encode as JPEG.
 * A couple of quality passes keep scans under ~1.2 MB without making the
 * prescription numbers unreadable.
 */
export async function compressRxPhoto(file: File): Promise<{ blob: Blob; meta: RxPhotoMeta }> {
  if (!file) throw new Error("Choose a prescription photo first.");
  if (file.size > MAX_INPUT_BYTES) throw new Error("That photo is over 8 MB. Take a smaller picture and try again.");

  const format = await detectImageFormat(file);
  const known = ["JPEG", "PNG", "WebP", "GIF", "HEIC", "AVIF"];
  if (!file.type.startsWith("image/") && !known.includes(format)) {
    throw new Error("Upload a photo of the prescription, not a document or PDF.");
  }

  const drawable = await loadDrawable(file);
  try {
    const longest = Math.max(drawable.width, drawable.height);
    if (!longest) throw new Error("That photo appears to be empty. Try again.");
    const baseScale = Math.min(1, MAX_EDGE / longest);

    let last: { blob: Blob; width: number; height: number } | null = null;
    for (const [scaleFactor, quality] of [[1, 0.82], [1, 0.66], [0.75, 0.62]] as const) {
      const scale = Math.min(baseScale, baseScale * scaleFactor);
      const width = Math.max(1, Math.round(drawable.width * scale));
      const height = Math.max(1, Math.round(drawable.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("This browser cannot compress images. Try another browser.");
      // PNG screenshots often carry transparency; flatten onto white so the
      // JPEG never renders a black backdrop behind the prescription text.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(drawable.image, 0, 0, width, height);
      const blob = await encode(canvas, quality);
      if (!blob) continue;
      last = { blob, width, height };
      if (blob.size <= TARGET_BYTES) break;
    }
    if (!last) throw new Error("Could not compress that photo. Try a different image.");

    return {
      blob: last.blob,
      meta: {
        format,
        bytes: file.size,
        compressedBytes: last.blob.size,
        width: last.width,
        height: last.height,
        compressedAt: new Date().toISOString(),
      },
    };
  } finally {
    drawable.cleanup();
  }
}
