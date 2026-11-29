import type { Config } from "tailwindcss";
export default {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  presets: [require("../../packages/ui/tailwind-preset.cjs")],
  content: ["./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"],
  // Website Studio lets operators type gradient classes into website_content /
  // website_sections. Those strings never appear in source, so Tailwind would
  // purge them; keep the palette it offers available in the shipped CSS.
  safelist: [
    { pattern: /^(from|via|to)-(slate|navy|gold|blue|amber|emerald|violet|rose|teal|white|black|transparent)(-(50|100|200|300|400|500|600|700|800|900))?$/ },
  ],
  theme: { extend: {
    animation: { "fade-in": "fadeIn .4s ease-out", "slide-up": "slideUp .4s ease-out" },
    keyframes: { fadeIn: { "0%": { opacity: "0" }, "100%": { opacity: "1" } }, slideUp: { "0%": { opacity: "0", transform: "translateY(16px)" }, "100%": { opacity: "1", transform: "translateY(0)" } } }
  }},
  plugins: [],
} satisfies Config;
