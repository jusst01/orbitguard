# OrbitGuard Design System (`DESIGN.md`)

## Surface Mode & Visual World
- **Mode:** Operate (high-clarity DeFi risk & options workbench for daylight/studio reading).
- **World:** Maritime & Aerospace Flight-Telemetry Instrument Sheet — luminous porcelain-alabaster ground paired with a committed deep maritime cobalt command header rail, strict semantic status ramps separated by ≥45° OKLCH hue, and a signature calibrated `0–200 bps` cross-feed deviation gauge.
- **Category Defaults Refused:** Near-black neon-glow crypto dashboards, generic 3-column icon-card grids, gradient display text, eyebrows/kickers above headings, decorative glassmorphism, and one-sided colored card accent bars.

## Color System (Two-Tier OKLCH, 100% sRGB In-Gamut)
All components reference semantic tokens (`--color-*`) mapped to constant-hue OKLCH primitives in `web/src/app/globals.css`.

| Semantic Role | Token | Value | Purpose |
|---|---|---|---|
| Page background | `--color-bg-page` | `oklch(0.985 0.004 250)` | Primary canvas |
| Card surface | `--color-bg-surface` | `oklch(1 0 0)` | Elevated operational surfaces |
| Sunken well | `--color-bg-sunken` | `oklch(0.962 0.006 250)` | Nested metrics, feed readouts, tab tracks |
| Command rail | `--color-bg-rail` | `oklch(0.21 0.048 252)` | Sticky deep maritime cobalt header |
| Primary ink | `--color-text-primary` | `oklch(0.175 0.02 250)` | Headings, values, primary labels |
| Secondary ink | `--color-text-secondary` | `oklch(0.405 0.018 250)` | Descriptions, table cells |
| Muted metadata | `--color-text-muted` | `oklch(0.495 0.016 250)` | Timestamps, units, calibration ticks |
| Accent solid | `--color-accent-solid` | `oklch(0.46 0.132 252)` | Single primary action per view |
| Success / Armed / YES | `--color-success-solid` | `oklch(0.45 0.105 156)` | Healthy quorum & YES outcomes |
| Warning / Locked | `--color-warning-solid` | `oklch(0.52 0.14 64)` | Locked phase & active lab overrides |
| Danger / Tripped / NO | `--color-danger-solid` | `oklch(0.475 0.182 25)` | Circuit breaker tripped & NO outcomes |

Verified via `web/scripts/check-contrast.mjs` across **both Light Mode and Dark Mode (`html.dark`)** — all 46 tokens 100% sRGB in-gamut, all 42/42 foreground/background pairs ≥ 4.5:1 WCAG 2.1 AA, zero FOUC via pre-hydration `<head>` theme script persisted in `localStorage`.

## Typography
- **Display / Headings:** `Bricolage Grotesque` (500, 600, 700), tight negative tracking (`-0.015em` to `-0.02em`), `text-wrap: balance`.
- **Body / UI:** `Onest` (400, 500, 600), unitless line-height `1.5`, `text-wrap: pretty`, inputs `16px` on mobile (`text-base sm:text-sm`).
- **Telemetry / Data / Addresses:** `JetBrains Mono` (400, 500, 600) strictly for numeric prices, bps spreads, ledger IDs, contract addresses, and TX hashes, paired with `font-variant-numeric: tabular-nums`.

## Motion & Interaction Grammar
- Custom easing tokens: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`, `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`.
- Tactile press feedback (`scale(0.97)` over `160ms var(--ease-out)`) on all interactive controls; never `transition: all`.
- Synchronized `clip-path: inset(...)` reveal (`240ms var(--ease-in-out)`) for top workspace tabs and YES/NO side selector.
- Origin-aware wallet popover (`scale(0.95) -> 1`), centered modal (`scale(0.96) -> 1`, `overscroll-behavior: contain`), Sonner-style `@starting-style` toast stack (`400ms ease`).
- Full `@media (prefers-reduced-motion: reduce)` and `@media (hover: hover) and (pointer: fine)` compliance.
