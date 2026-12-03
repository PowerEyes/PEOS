import type { Metadata } from "next";

/** Shared metadata for public, indexable pages. */
export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description?: string;
  path: string;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: description ? { title, description, url: path } : { title, url: path },
    twitter: description
      ? { card: "summary_large_image", title, description }
      : { card: "summary_large_image", title },
  };
}
