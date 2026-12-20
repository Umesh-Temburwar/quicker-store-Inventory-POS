# Quiker — Brand Guidelines & Multi-Theme Design System

> **Brand:** Quiker  
> **Ecosystem Applications:** Quiker Store • Quiker Customer • Quiker Rider • Quiker Control  
> **Design Architecture:** Pure Geometric Vector (`64×64` Construction Grid, Zero Font Dependencies)

---

## 1. Concept & Meaning

**Quiker** unites four operational quick-commerce products on a single shared cloud platform:
- **Quiker Store** — Store Partner Inventory, POS Billing & FEFO Batch Control
- **Quiker Customer** — Local Storefront & Instant Ordering
- **Quiker Rider** — Delivery Dispatch, Route Navigation & Verified Drop-off
- **Quiker Control** — Super Admin Multi-Store Operations & Governance

The primary symbol (**Momentum Ring**) merges two essential ideas into one unified geometric silhouette:
1. **A bold circular vessel (`Q`)** representing continuous retail commerce, inventory cycles, and operational reliability.
2. **An interrupted 60° gate with a clean 45° forward-motion speed spur**, turning the traditional `Q` tail into a directional forward cue that communicates speed without literal clichés (no carts, trucks, or lightning bolts).

### Concept Evaluation Matrix (Scored 1–10 per Criterion)

| Concept | Originality | Memorability | Scalability | 16px Readability | App Icon Fit | Ecosystem Fit | Total |
|---|---|---|---|---|---|---|---|
| **01 · Momentum Ring (Selected)** | **9** | **9** | **10** | **10** | **10** | **10** | **58 / 60** |
| 02 · Aperture Dispatch | 9 | 8 | 9 | 8 | 9 | 9 | 52 / 60 |
| 03 · Velocity Portal | 8 | 8 | 8 | 7 | 8 | 8 | 47 / 60 |
| 04 · Precision Wedge | 8 | 9 | 9 | 9 | 9 | 9 | 53 / 60 |
| 05 · Modular Octa-Q | 9 | 8 | 8 | 7 | 8 | 8 | 48 / 60 |

---

## 2. Mathematical Construction Grid

Every Quiker SVG symbol and wordmark glyph is hand-authored from pure geometric primitives (`M`, `L`, `A`, `C`, `Z`):

- **Primary Grid:** `64 × 64` units (`8px` major grid subdivisions).
- **Ring Geometry:**
  - Optical center shifted `-2px` up-left to `(30, 30)` to balance the lower-right `45°` spur.
  - Outer radius `R = 22`, Inner radius `r = 13` (uniform stroke thickness `9` units for legibility down to `16px`).
  - Symmetric `60°` gate carved centered along the `+45°` diagonal axis (`75°` clockwise to `15°`, `300°` continuous sweep).
- **Forward Spur (`45°` Tail):**
  - Stroke width `8.5` units (`half-width = 4.25`), preserving balanced internal air clearance inside the `60°` aperture.
  - Starts radially inside the gate at `d = 14.5` (`30 + 14.5 / √2`), terminating at an exact grid-snapped `(56, 56)` square-corner bevel.
- **Wordmark (`Quiker`):**
  - Geometric sans-serif proportions (`cap height = 39`, `x-height = 28`, baseline `y = 50`).
  - **All letterforms (`Q`, `u`, `i`, `k`, `e`, `r`) and app tags (`STORE`, `CUSTOMER`, `RIDER`, `CONTROL`) are exported as closed vector `<path>` contours** — zero `<text>` tags and zero external font dependencies.

---

## 3. Color Palette & Theme System

Quiker ships with four cohesive CSS-variable themes (`[data-theme="electric | growth | premium | mono"]`), each paired with `.dark` overrides:

| Theme ID | Name | Primary | Accent | Dark Surface | Light Ink / On-Primary | Default |
|---|---|---|---|---|---|---|
| `electric` | **A — Electric Commerce** | `#2563EB` | `#06B6D4` | `#0F172A` | `#FFFFFF` | — |
| `growth` | **B — Speed & Growth** | `#10B981` | `#34D399` | `#052E16` | `#FFFFFF` | **Recommended Default** |
| `premium` | **C — Premium Technology** | `#7C3AED` | `#A78BFA` | `#09090B` | `#FFFFFF` | — |
| `mono` | **D — Monochrome** | `#000000` | `#404040` | `#000000` | `#FFFFFF` | — |

### Why **Theme B (`growth` — Speed & Growth)** is the Default
1. Directly aligns with the existing Quick-Commerce & Store Partner interface (`#10B981` emerald accents and `#052E16` deep botanical dark surfaces).
2. High visibility for operational alerts, live status indicators, POS confirmations, and FEFO fresh-stock badges.
3. Seamless contrast pairing: light surfaces use `#047857` (`5.47:1` WCAG AA) for filled primary CTA buttons while dark panels use `#052E16 → #047857` with crisp `#FFFFFF` ink (`> 10:1` WCAG AAA).

---

## 4. Typography

- **Primary UI Font Stack:** `'Inter', 'Plus Jakarta Sans', 'Noto Sans Devanagari', system-ui, sans-serif`
- **Monospace / Terminal IDs & Codes:** `ui-monospace, SFMono-Regular, monospace`
- **Logo Wordmark:** Pure closed-path vector geometry — never substitute system Arial, Roboto, or Inter text for the official `Quiker` wordmark lockup in brand assets.

---

## 5. Clear Space & Minimum Sizes

- **Clear Space (`X` Rule):** Maintain a minimum unobstructed padding of **`0.5 × H`** (where `H` is the height of the Q symbol) on all four sides of any standalone symbol or full lockup.
- **Minimum Dimensions:**
  - Standalone Symbol (`variant="symbol"`): **`16 × 16 px`** digital (`favicon.svg`, browser tabs).
  - Horizontal / Full Lockup (`variant="horizontal" | "full"`): **`110 px`** minimum width (`28 px` height).
  - Vertical Lockup (`variant="vertical"`): **`96 px`** minimum width.
  - App Icons (Android/PWA): **`192 × 192 px`** and **`512 × 512 px`** with `62%` inner safe-zone scale for maskable adaptive crops.

---

## 6. Light, Dark & Monochrome Background Rules

- **On Light Surfaces (`#FFFFFF`, `#F8FAFC`):** Use `quiker-logo-light.svg` (`#0F172A` ring + wordmark, theme accent tail) or `quiker-monochrome-black.svg` (`#000000`).
- **On Dark Surfaces (`#052E16`, `#0F172A`, `#09090B`, `#000000`):** Use `quiker-logo-dark.svg` (`#FFFFFF` ring + wordmark, bright accent tail) or `quiker-monochrome-white.svg` (`#FFFFFF`).
- **Inside App UI Components:** Use `<Logo />` which inherits `currentColor` and `var(--brand-accent)` automatically so light/dark and all 4 themes recolor live with zero raster swaps.

---

## 7. Incorrect Usage (Do Not Do)

1. **Do NOT** add drop shadows, outer glows, heavy 3D bevels, or fuzzy gradients to the `Q` symbol.
2. **Do NOT** stretch, skew, or rotate the `Q` symbol (`45°` spur alignment is intentional and fixed).
3. **Do NOT** replace the wordmark `Quiker` with plain HTML `<text>` inside exported SVG files.
4. **Do NOT** place the dark-ink logo (`#0F172A`) on dark backgrounds or white-ink logo on light surfaces (breaks WCAG AA contrast).
5. **Do NOT** add shopping carts, trucks, stars, or extra badges inside the `64×64` symbol perimeter.

---

## 8. Multi-App Ecosystem Identification

All four applications share the **exact same `Q` symbol and `Quiker` wordmark**, differentiated solely by a subtle accent color and outlined uppercase sub-tag separated by a vertical rule:

| App Prop | Asset File | Accent Hex | Role |
|---|---|---|---|
| `store` | `quiker-store.svg` | `#10B981` | Inventory, POS & Store Partner |
| `customer` | `quiker-customer.svg` | `#2563EB` | Consumer Quick-Commerce Shopping |
| `rider` | `quiker-rider.svg` | `#06B6D4` | Delivery Fleet & Rider Operations |
| `control` | `quiker-control.svg` | `#7C3AED` | Super Admin Business Control |

---

## 9. Website & Mobile Implementation

### React Component API (`src/components/brand/Logo.tsx`)
```tsx
<Logo
  variant="full"       // 'full' | 'symbol' | 'horizontal' | 'vertical'
  app="store"          // 'store' | 'customer' | 'rider' | 'control'
  size={32}            // height in px
  mono={false}         // pure single currentColor mode
/>
```

### Theme Switcher & Provider (`src/context/ThemeContext.tsx`, `src/components/brand/ThemeSwitcher.tsx`)
- Persists `quiker_brand_theme` (`electric | growth | premium | mono`) and `dairy_theme` (`light | dark | system`).
- Applies `data-theme="..."` and `.dark` to `<html>` cleanly before first paint in `index.html`.
- Tailwind tokens exposed under `bg-brand-primary`, `text-brand-accent`, `bg-brand-bg`, `text-brand-fg`, `border-brand-border`.

### PWA & Capacitor Android Assets
- Favicons & PWA: `/brand/favicon.svg`, `/brand/favicon-32x32.png`, `/brand/apple-touch-icon.png`, `/brand/icon-192x192.png`, `/brand/icon-512x512.png` declared in `index.html` and `public/manifest.webmanifest`.
- Android Capacitor Launcher Icons: Crisp foreground and rounded mipmaps generated in `android/app/src/main/res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher*.png`.

---

## 10. Legal & Trademark Notice

> **Important Pre-Launch Advisory:** The name **Quiker** (and **Quiker Store / Customer / Rider / Control**) has not been verified through official trademark registries or domain registrars as part of this engineering setup. Because existing brands such as *Quikr* operate in India, **conduct a formal trademark clearance search** (IP India / USPTO / relevant jurisdictions) and confirm domain/app-store name availability with intellectual property counsel before commercial launch or trademark filing.
