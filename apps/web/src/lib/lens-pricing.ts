/** Shared storefront lens pricing helpers.
 *
 * The ERP `place_sale` function prices a lens line as
 * `lens_packages.base_price + sum(selected lens_options.price)`. The
 * configurator and `/api/checkout` must make the same calculation so the
 * amount shown to the customer is the amount quoted. These helpers also pick
 * the package/index that belongs to the chosen usage, so a paid index upgrade
 * is not silently added to a package that already includes an index.
 */

const amount = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** The cheapest index option wins: packages carry their own index in
 *  `base_price`, so starting with a priced "upgrade" double-counts it. */
export function defaultIndexOption(pkg: any, options: any[]): any | null {
  const candidates = options.filter((o) => o?.grp === "index");
  if (!candidates.length) return null;
  return [...candidates].sort((a, b) => amount(a.price) - amount(b.price))[0] ?? null;
}

export type LensQuote = {
  base: number;
  index: number;
  addons: number;
  total: number;
};

/** Price a lens selection exactly as `place_sale` does. */
export function lensQuote(pkg: any, indexOption: any | null, addonOptions: any[]): LensQuote {
  const base = amount(pkg?.base_price);
  const index = amount(indexOption?.price);
  const addons = addonOptions.reduce((sum, o) => sum + amount(o?.price), 0);
  return { base, index, addons, total: base + index + addons };
}

export function defaultPackageForDesign(packages: any[], design: string | null | undefined): any | null {
  if (design) {
    const match = packages.find((p) => p?.design === design);
    if (match) return match;
  }
  return packages[0] ?? null;
}
