# PowerOS UI/UX audit & design system (v1)

## Audit findings (static code review — not rendered in a browser)
| Area | Finding | Action |
|---|---|---|
| Tokens | Palette duplicated per app; saas-website/platform used a different blue navy + yellow-orange gold; no orange accent | One preset: `packages/ui/tailwind-preset.cjs` used by all 4 apps. `gold`/`brand` = PowerOS orange (existing classes follow) |
| Shared components | `design-system.tsx` (Button, Card, PageHeader, StatusBadge, Notice, Field, Empty/Error/LoadingState) existed but was **not exported** | Exported from `@poweros/ui` |
| Forms | Per-page ad-hoc inputs | Added `Input`, `Select`, `Textarea` (40px height, invalid state, focus ring) |
| Dialogs | No shared confirm | Added `ConfirmDialog` |
| Loading | ERP: 1 loading.tsx / 120 pages; web 9/67 | ERP: loading.tsx for every top-level module; web +7 |
| Errors | ERP error.tsx was unstyled inline CSS | `RouteError` panel (digest ref, retry, dashboard link) |
| A11y | Inconsistent focus rings | Global orange `:focus-visible`; 16px inputs on mobile (no iOS zoom) |
| Dense tables | none | `.table-dense` utility |

## Tokens
Primary navy 900 `#0A2240` / 800 `#0E2B4A` / 700 `#123659`; accent orange 500 `#F26A21` (600 hover `#D9560F`); canvas `#F6F8FB`;
success `#059669`, warning `#D97706`, danger `#DC2626`, info `#2563EB`. Radius: inputs/buttons `xl`, cards `2xl`. Shadows `shadow-card`, `shadow-pop`. Input h-10, button sm/md/lg = 32/40/44px.

## Not done (needs browser review / larger effort)
Page-by-page migration of ~120 ERP screens onto the shared components, charts/timeline components, command-menu and context-menu rework, visual QA at mobile/tablet breakpoints, dark mode. White text on orange-500 is ~3.4:1 — fine for large/bold buttons; use `gold-600` for small text.
Business logic, auth, RLS and permissions were not touched.
