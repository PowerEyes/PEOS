"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Heart } from "lucide-react";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { ProductGrid } from "@/components/ProductGrid";
import { ProductGridSkeleton } from "@/components/Skeletons";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useWishlist } from "@/lib/wishlist";
import type { Product } from "@/lib/types";

/**
 * Shared wishlist page. Guests read their localStorage hearts; signed-in
 * customers get the same UI backed by the synchronised customer_wishlist rows.
 */
export default function WishlistPage() {
  const { ids, ready } = useWishlist();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!ready) return;
    let live = true;
    if (!ids.length) {
      setProducts([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    supabaseBrowser()
      .from("public_catalog")
      .select("*")
      .in("id", ids)
      .then(({ data }) => {
        if (!live) return;
        setProducts((data ?? []) as Product[]);
        setLoading(false);
      });
    return () => { live = false; };
  }, [ready, ids]);

  return (
    <>
      <Header />
      <main className="mx-auto min-h-[60vh] max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="mb-6 flex items-center gap-2">
          <Heart size={22} className="fill-rose-500 text-rose-500" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold text-navy-900">My Wishlist</h1>
        </div>
        {!ready || loading ? (
          <ProductGridSkeleton count={4} />
        ) : products.length ? (
          <ProductGrid products={products} />
        ) : (
          <div className="card p-12 text-center">
            <Heart size={40} className="mx-auto mb-3 text-slate-300" aria-hidden="true" />
            <p className="font-semibold text-slate-600">Your wishlist is empty</p>
            <p className="mt-1 text-sm text-slate-500">Tap the heart on any product to save it here.</p>
            <Link href="/eyeglasses" className="btn-gold mt-5 inline-flex">Explore eyeglasses</Link>
          </div>
        )}
      </main>
      <Footer />
    </>
  );
}
