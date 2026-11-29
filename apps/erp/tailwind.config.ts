import type { Config } from "tailwindcss";
export default {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  presets: [require("../../packages/ui/tailwind-preset.cjs")],
  content: ["./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"],
  // Website Controller builds the product-toggle colour as `bg-${c}-500`.
  // Tailwind cannot see those runtime strings, so keep them in the CSS.
  safelist: ["bg-emerald-500", "bg-blue-500", "bg-violet-500", "bg-gold-500"],
  theme: { extend: {
    colors: {},
    fontFamily: { sans: ["var(--font-general-sans)", "system-ui", "sans-serif"], display: ["var(--font-general-sans)", "system-ui", "sans-serif"] } } },
  plugins: [],
} satisfies Config;
