import { supabaseFresh } from "./supabase/server";

export type StorefrontConfig = {
  deliveryFee: number;
  freeShippingThreshold: number;
  themeAccent: string;
  currency: string;
  referralPoints: number;
  referralDiscount: number;
  reviewMinLength: number;
  states: string[];
};

export const DEFAULT_STOREFRONT: StorefrontConfig = {
  deliveryFee: 99,
  freeShippingThreshold: 999,
  themeAccent: "#C48A3F",
  currency: "INR",
  referralPoints: 200,
  referralDiscount: 100,
  reviewMinLength: 10,
  states: [
    "Tamil Nadu",
    "Andhra Pradesh",
    "Karnataka",
    "Kerala",
    "Maharashtra",
    "Delhi",
    "Gujarat",
    "Rajasthan",
    "West Bengal",
    "Other",
  ],
};

function scalar(value: unknown): unknown {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return (value as Record<string, unknown>).value ?? (value as Record<string, unknown>).raw;
  }
  return value;
}

function num(value: unknown, fallback: number): number {
  const parsed = Number(scalar(value));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function str(value: unknown, fallback: string): string {
  const parsed = scalar(value);
  return typeof parsed === "string" && parsed.trim() ? parsed.trim() : fallback;
}

/** Parse rows from the tenant-scoped public_storefront_settings view. */
export function storefrontConfigFromRows(rows: ReadonlyArray<{ key: string; value: unknown }>): StorefrontConfig {
  const config: StorefrontConfig = { ...DEFAULT_STOREFRONT, states: [...DEFAULT_STOREFRONT.states] };
  for (const row of rows) {
    switch (row.key) {
      case "storefront.delivery_fee":
        config.deliveryFee = num(row.value, config.deliveryFee);
        break;
      case "storefront.free_shipping_threshold":
        config.freeShippingThreshold = num(row.value, config.freeShippingThreshold);
        break;
      case "storefront.theme_accent":
        config.themeAccent = str(row.value, config.themeAccent);
        break;
      case "storefront.currency":
        config.currency = str(row.value, config.currency).toUpperCase().slice(0, 3);
        break;
      case "storefront.referral_points":
        config.referralPoints = num(row.value, config.referralPoints);
        break;
      case "storefront.referral_discount":
        config.referralDiscount = num(row.value, config.referralDiscount);
        break;
      case "storefront.review_min_length":
        config.reviewMinLength = Math.max(1, num(row.value, config.reviewMinLength));
        break;
      case "storefront.states": {
        const value = scalar(row.value);
        if (Array.isArray(value)) {
          const states = value.map((v) => String(v).trim()).filter(Boolean);
          if (states.length) config.states = states;
        }
        break;
      }
      default:
        break;
    }
  }
  return config;
}

/**
 * Live, request-scoped storefront config. The view is already scoped by
 * request_org(); `supabaseFresh()` avoids Next's Data Cache so ERP edits show up
 * after revalidation without a server restart.
 */
export async function getStorefrontConfig(): Promise<StorefrontConfig> {
  try {
    const { data, error } = await supabaseFresh()
      .from("public_storefront_settings")
      .select("key, value")
      .like("key", "storefront.%");
    if (error) return { ...DEFAULT_STOREFRONT, states: [...DEFAULT_STOREFRONT.states] };
    return storefrontConfigFromRows((data ?? []) as { key: string; value: unknown }[]);
  } catch {
    return { ...DEFAULT_STOREFRONT, states: [...DEFAULT_STOREFRONT.states] };
  }
}
