import Image from "next/image";

const SUPABASE_IMAGE = /^https:\/\/[a-z0-9-]+\.supabase\.co\//i;

type Props = {
  src: string;
  alt: string;
  className?: string;
  /** Intrinsic size used to build the responsive srcset; CSS controls layout. */
  width?: number;
  height?: number;
  sizes?: string;
  priority?: boolean;
  loading?: "lazy" | "eager";
};

/**
 * `next/image` for Supabase Storage images (the only remote host allowed in
 * next.config.mjs). Data/blob previews, signed third-party URLs and CMS images
 * hosted elsewhere fall back to a plain <img> so they never throw at runtime.
 */
export function StoreImage({
  src,
  alt,
  className,
  width = 800,
  height = 800,
  sizes = "(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw",
  priority = false,
  loading,
}: Props) {
  if (SUPABASE_IMAGE.test(src)) {
    return (
      <Image
        src={src}
        alt={alt}
        width={width}
        height={height}
        sizes={sizes}
        priority={priority}
        className={className}
      />
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className={className}
      loading={loading ?? (priority ? "eager" : "lazy")}
      decoding="async"
    />
  );
}
