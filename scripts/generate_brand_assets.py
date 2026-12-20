"""
Quiker Brand Identity Vector & Raster Asset Generator
---------------------------------------------------
Generates pure, mathematically constructed flat-vector SVGs (zero font
dependencies, zero filters, zero raster) and crisp multi-resolution PNGs via
system Chrome headless rendering + Pillow verification.

Outputs mirrored to BOTH:
  - public/brand/
  - src/assets/brand/
And generates:
  - public/brand/preview.html (5 Concepts + Scoring + Final System Showcase)
  - public/quicker-store-icon.svg, public/favicon.svg
  - android/app/src/main/res/mipmap-*/ic_launcher*.png
"""

from __future__ import annotations

import json
import math
import os
import shutil
import tempfile
from pathlib import Path
from typing import Dict, List, Tuple

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PUBLIC_BRAND = ROOT / "public" / "brand"
SRC_BRAND = ROOT / "src" / "assets" / "brand"
ANDROID_RES = ROOT / "android" / "app" / "src" / "main" / "res"

CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
EDGE_PATH = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

# ---------------------------------------------------------------------------
# 1. MATHEMATICAL CONSTRUCTION HELPERS (CIRCLES, ARCS, 45° / 90° GEOMETRY)
# ---------------------------------------------------------------------------

def arc_annulus_path(
    cx: float,
    cy: float,
    r_out: float,
    r_in: float,
    start_deg: float,
    end_deg: float,
) -> str:
    """
    Creates a closed clockwise annular arc from start_deg to end_deg
    (screen coords: 0° = +X right, 90° = +Y down).
    """
    s = math.radians(start_deg)
    e = math.radians(end_deg)
    ox1, oy1 = cx + r_out * math.cos(s), cy + r_out * math.sin(s)
    ox2, oy2 = cx + r_out * math.cos(e), cy + r_out * math.sin(e)
    ix2, iy2 = cx + r_in * math.cos(e), cy + r_in * math.sin(e)
    ix1, iy1 = cx + r_in * math.cos(s), cy + r_in * math.sin(s)
    sweep_deg = (end_deg - start_deg) % 360.0
    large = 1 if sweep_deg > 180.0 else 0
    return (
        f"M {ox1:.3f} {oy1:.3f} "
        f"A {r_out:.3f} {r_out:.3f} 0 {large} 1 {ox2:.3f} {oy2:.3f} "
        f"L {ix2:.3f} {iy2:.3f} "
        f"A {r_in:.3f} {r_in:.3f} 0 {large} 0 {ix1:.3f} {iy1:.3f} Z"
    )


def diag_bar_45(
    cx: float,
    cy: float,
    d_start: float,
    reach: float,
    half_w: float,
) -> str:
    """
    Creates an exact 45°-oriented forward-speed bar starting at radial distance d_start
    along +45° from (cx, cy) and terminating sharply at (cx + reach, cy + reach)
    with crisp horizontal/vertical outer corner edges.
    """
    inv_rt2 = 1.0 / math.sqrt(2.0)
    ux, uy = inv_rt2, inv_rt2
    nx, ny = -inv_rt2, inv_rt2

    sx = cx + d_start * ux
    sy = cy + d_start * uy
    ax, ay = sx - half_w * nx, sy - half_w * ny
    bx, by = sx + half_w * nx, sy + half_w * ny

    ex = cx + reach
    ey = cy + reach
    delta = half_w * math.sqrt(2.0)

    return (
        f"M {ax:.3f} {ay:.3f} "
        f"L {ex:.3f} {ey - delta:.3f} "
        f"L {ex:.3f} {ey:.3f} "
        f"L {ex - delta:.3f} {ey:.3f} "
        f"L {bx:.3f} {by:.3f} Z"
    )


# ---------------------------------------------------------------------------
# 2. FIVE GENUINELY DIFFERENT Q CONCEPTS (64x64 GRID)
# ---------------------------------------------------------------------------

# WINNER — Concept 1 Refined: "Momentum Ring"
# Center (30, 30), R_out=22, R_in=13.4 (8.6px weight), symmetric 60° aperture (75° -> 15°)
# Forward 45° pulse tail: width 8.2px (half_w=4.1), starts at d=14.8, locks to (56, 56).
C1_RING = arc_annulus_path(30, 30, 22, 13.4, 75, 15)
C1_TAIL = diag_bar_45(30, 30, 14.8, 26.0, 4.1)

# Concept 2: "Aperture Dispatch" — Rounded geometric superellipse frame + 45° speed wedge
C2_FRAME = (
    "M 10 24 C 10 14 14 10 24 10 L 38 10 C 48 10 52 14 52 24 L 52 34 L 43 34 "
    "L 43 24 C 43 19.5 41.5 18 37 18 L 25 18 C 20.5 18 19 19.5 19 24 L 19 36 "
    "C 19 40.5 20.5 42 25 42 L 34 42 L 34 51 L 24 51 C 14 51 10 47 10 37 Z"
)
C2_TAIL = "M 36 36 L 45 36 L 56 47 L 56 56 L 47 56 L 36 45 Z"

# Concept 3: "Velocity Portal" — Concentric O-ring + horizontal right-exit speed rail
C3_RING = (
    "M 30 9 A 21 21 0 1 0 30 51 A 21 21 0 1 0 30 9 Z "
    "M 30 18 A 12 12 0 1 1 30 42 A 12 12 0 1 1 30 18 Z"
)
C3_TAIL = "M 34 43 L 52 43 L 58 49 L 52 55 L 34 55 L 38 49 Z"

# Concept 4: "Precision Wedge" — Heavy monolith circle + carved pill inner aperture + wedge
C4_BODY = (
    "M 30 8 C 42.15 8 52 17.85 52 30 C 52 35.2 50.2 39.98 47.2 43.76 "
    "L 56 52.56 L 56 56 L 50 56 L 41.2 47.2 C 37.95 49 34.12 50 30 50 "
    "C 17.85 50 8 40.15 8 28 C 8 15.85 17.85 8 30 8 Z "
    "M 30 18 C 23.37 18 18 22.92 18 29 C 18 35.08 23.37 40 30 40 "
    "C 36.63 40 42 35.08 42 29 C 42 22.92 36.63 18 30 18 Z"
)
C4_ACCENT = "M 36 35 L 44 35 L 56 47 L 56 55 L 48 55 L 36 43 Z"

# Concept 5: "Modular Octa-Q" — 45° chamfered octagon ring + detached pulse lozenge
C5_OCTA = (
    "M 21 9 L 41 9 L 51 19 L 51 35 L 42 35 L 42 22 L 38 18 L 24 18 L 20 22 "
    "L 20 38 L 24 42 L 35 42 L 35 51 L 21 51 L 11 41 L 11 19 Z"
)
C5_LOZENGE = "M 37 42 L 42 37 L 56 51 L 51 56 Z"

CONCEPTS = [
    {
        "id": "concept-1",
        "name": "01 · Momentum Ring (Winner)",
        "tagline": "Interrupted 300° geometric ring with 60° gate & 45° forward speed spur",
        "paths": [(C1_RING, "primary"), (C1_TAIL, "accent")],
        "scores": {
            "originality": 9,
            "memorability": 9,
            "scalability": 10,
            "small_size": 10,
            "app_icon": 10,
            "ecosystem": 10,
        },
        "total": 58,
    },
    {
        "id": "concept-2",
        "name": "02 · Aperture Dispatch",
        "tagline": "Superellipse frame with recessed negative-space gate & chevron tail",
        "paths": [(C2_FRAME, "primary"), (C2_TAIL, "accent")],
        "scores": {
            "originality": 9,
            "memorability": 8,
            "scalability": 9,
            "small_size": 8,
            "app_icon": 9,
            "ecosystem": 9,
        },
        "total": 52,
    },
    {
        "id": "concept-3",
        "name": "03 · Velocity Portal",
        "tagline": "Circular core anchored by a horizontal forward-chevron speed rail",
        "paths": [(C3_RING, "primary"), (C3_TAIL, "accent")],
        "scores": {
            "originality": 8,
            "memorability": 8,
            "scalability": 8,
            "small_size": 7,
            "app_icon": 8,
            "ecosystem": 8,
        },
        "total": 47,
    },
    {
        "id": "concept-4",
        "name": "04 · Precision Wedge",
        "tagline": "Solid geometric bowl paired with nested 45° forward tail wedge",
        "paths": [(C4_BODY, "primary"), (C4_ACCENT, "accent")],
        "scores": {
            "originality": 8,
            "memorability": 9,
            "scalability": 9,
            "small_size": 9,
            "app_icon": 9,
            "ecosystem": 9,
        },
        "total": 53,
    },
    {
        "id": "concept-5",
        "name": "05 · Modular Octa-Q",
        "tagline": "45° beveled architectural octagon with detached forward pulse lozenge",
        "paths": [(C5_OCTA, "primary"), (C5_LOZENGE, "accent")],
        "scores": {
            "originality": 9,
            "memorability": 8,
            "scalability": 8,
            "small_size": 7,
            "app_icon": 8,
            "ecosystem": 8,
        },
        "total": 48,
    },
]

# ---------------------------------------------------------------------------
# 3. INTEGRATED "Quiker" LOCKUP PATHS (Q IS THE BRAND SYMBOL — NO DUPLICATE Q)
# ---------------------------------------------------------------------------
# viewBox="0 0 198 64" (baseline y=50, cap-top y=10, x-top y=21).
# First letter Q: center=(25, 30), R=20.0, r=12.6 (stroke=7.4px, gap 72°->18°).
# 45° tail: d_start=13.8, reach=24.5 -> (49.5, 54.5), width=7.4px.
LOCKUP_Q_RING = arc_annulus_path(25, 30, 20.0, 12.6, 72, 18)
LOCKUP_Q_TAIL = diag_bar_45(25, 30, 13.8, 24.5, 3.7)

LOCKUP_U = (
    "M 53.0 21.0 L 59.8 21.0 L 59.8 38.2 "
    "A 6.6 6.6 0 0 0 73.0 38.2 "
    "L 73.0 21.0 L 79.8 21.0 L 79.8 50.0 L 73.2 50.0 L 73.2 46.2 "
    "C 71.1 49.0 68.4 50.5 64.9 50.5 "
    "C 57.6 50.5 53.0 45.7 53.0 38.6 Z"
)
LOCKUP_I_STEM = "M 87.6 21.0 L 94.4 21.0 L 94.4 50.0 L 87.6 50.0 Z"
LOCKUP_I_DOT = "M 91.0 9.7 A 3.8 3.8 0 1 0 91.0 17.3 A 3.8 3.8 0 1 0 91.0 9.7 Z"
LOCKUP_K = (
    "M 102.6 10.0 L 109.4 10.0 L 109.4 33.0 L 121.6 21.0 L 129.8 21.0 "
    "L 117.2 33.2 L 130.6 50.0 L 122.4 50.0 L 112.4 37.2 L 109.4 40.1 L 109.4 50.0 L 102.6 50.0 Z"
)
LOCKUP_E = (
    "M 150.2 20.4 C 158.9 20.4 164.6 26.6 164.6 35.6 L 164.6 37.7 L 142.0 37.7 "
    "C 142.6 42.4 146.0 45.2 150.8 45.2 C 154.5 45.2 157.2 43.8 158.9 41.6 L 163.8 44.8 "
    "C 161.0 48.7 156.4 50.6 150.6 50.6 C 141.0 50.6 135.2 44.4 135.2 35.5 "
    "C 135.2 26.6 141.1 20.4 150.2 20.4 Z "
    "M 158.0 33.0 C 157.4 28.4 154.4 25.8 150.2 25.8 C 145.8 25.8 142.7 28.5 142.1 33.0 Z"
)
LOCKUP_R = (
    "M 171.8 21.0 L 178.4 21.0 L 178.4 25.8 "
    "C 180.2 22.3 183.6 20.4 188.0 20.4 L 191.0 20.4 L 191.0 26.8 L 187.4 26.8 "
    "C 181.8 26.8 178.6 30.1 178.6 36.4 L 178.6 50.0 L 171.8 50.0 Z"
)

WORDMARK_PRIMARY_PATHS = [
    LOCKUP_Q_RING,
    LOCKUP_U,
    LOCKUP_I_STEM,
    LOCKUP_I_DOT,
    LOCKUP_K,
    LOCKUP_E,
    LOCKUP_R,
]
WORDMARK_ACCENT_PATHS = [LOCKUP_Q_TAIL]

# Simple geometric 5x7 matrix vector path builder for app tags (STORE / CUSTOMER / RIDER / CONTROL)
# Guarantees zero font dependency in every exported SVG!
MICRO_FONT: Dict[str, List[Tuple[int, int, int, int]]] = {
    "C": [(1, 0, 3, 1), (0, 1, 1, 5), (1, 6, 3, 1), (4, 1, 1, 1), (4, 5, 1, 1)],
    "E": [(0, 0, 5, 1), (0, 1, 1, 5), (1, 3, 3, 1), (0, 6, 5, 1)],
    "L": [(0, 0, 1, 6), (0, 6, 5, 1)],
    "M": [(0, 0, 1, 7), (4, 0, 1, 7), (1, 1, 1, 2), (3, 1, 1, 2), (2, 2, 1, 2)],
    "N": [(0, 0, 1, 7), (4, 0, 1, 7), (1, 1, 1, 2), (2, 2, 1, 2), (3, 3, 1, 2)],
    "O": [(1, 0, 3, 1), (0, 1, 1, 5), (4, 1, 1, 5), (1, 6, 3, 1)],
    "R": [(0, 0, 4, 1), (0, 1, 1, 6), (4, 1, 1, 2), (1, 3, 3, 1), (3, 4, 1, 1), (4, 5, 1, 2)],
    "S": [(1, 0, 4, 1), (0, 1, 1, 2), (1, 3, 3, 1), (4, 4, 1, 2), (0, 6, 4, 1)],
    "T": [(0, 0, 5, 1), (2, 1, 1, 6)],
    "U": [(0, 0, 1, 6), (4, 0, 1, 6), (1, 6, 3, 1)],
    "D": [(0, 0, 4, 1), (0, 1, 1, 5), (4, 1, 1, 5), (0, 6, 4, 1)],
    "I": [(1, 0, 3, 1), (2, 1, 1, 5), (1, 6, 3, 1)],
}


def build_micro_word_path(word: str, start_x: float, start_y: float, unit: float = 1.6) -> Tuple[str, float]:
    """Returns clean closed-rect SVG path string + total width for uppercase sub-app label."""
    parts: List[str] = []
    cx = start_x
    for idx, ch in enumerate(word.upper()):
        if idx > 0:
            cx += unit * 1.4
        rects = MICRO_FONT.get(ch, [])
        for rx, ry, rw, rh in rects:
            x = cx + rx * unit
            y = start_y + ry * unit
            w = rw * unit
            h = rh * unit
            parts.append(f"M {x:.2f} {y:.2f} h {w:.2f} v {h:.2f} h {-w:.2f} Z")
        cx += 5 * unit
    return " ".join(parts), (cx - start_x)


# ---------------------------------------------------------------------------
# 4. APP VARIANTS & THEME METADATA
# ---------------------------------------------------------------------------

APPS = {
    "base": {"label": "", "accent": "#10B981", "dark": "#052E16", "title": "Quiker"},
    "store": {"label": "STORE", "accent": "#10B981", "dark": "#052E16", "title": "Quiker Store"},
    "customer": {"label": "CUSTOMER", "accent": "#2563EB", "dark": "#0F172A", "title": "Quiker Customer"},
    "rider": {"label": "RIDER", "accent": "#06B6D4", "dark": "#0F172A", "title": "Quiker Rider"},
    "control": {"label": "CONTROL", "accent": "#7C3AED", "dark": "#09090B", "title": "Quiker Control"},
}

THEMES = {
    "emerald-dark": {
        "name": "A — Emerald Dark (Default)",
        "primary": "#10B981",
        "accent": "#34D399",
        "dark": "#0B1210",
    },
    "emerald-light": {
        "name": "B — Emerald Light",
        "primary": "#059669",
        "accent": "#10B981",
        "dark": "#F8FAFC",
    },
    "electric": {
        "name": "C — Electric Dark",
        "primary": "#3B82F6",
        "accent": "#06B6D4",
        "dark": "#090F1C",
    },
    "premium": {
        "name": "D — Royal Violet Dark",
        "primary": "#8B5CF6",
        "accent": "#A78BFA",
        "dark": "#09090B",
    },
    "sunset": {
        "name": "E — Sunset Amber Light",
        "primary": "#D97706",
        "accent": "#F59E0B",
        "dark": "#FFFDF9",
    },
    "mono": {
        "name": "F — Classic Mono Light",
        "primary": "#171717",
        "accent": "#404040",
        "dark": "#FFFFFF",
    },
}

# ---------------------------------------------------------------------------
# 5. SVG BUILDERS
# ---------------------------------------------------------------------------

def svg_symbol(
    primary: str = "var(--logo-fg, currentColor)",
    accent: str = "var(--logo-accent, #10B981)",
    title: str = "Quiker Symbol",
    bg_fill: str | None = None,
    bg_rx: int = 16,
    bg_grad: Tuple[str, str] | None = None,
    pad_scale: float = 1.0,
) -> str:
    defs = ""
    bg_el = ""
    if bg_grad:
        defs = (
            f'<defs><linearGradient id="qkAppGrad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">'
            f'<stop offset="0%" stop-color="{bg_grad[0]}"/>'
            f'<stop offset="100%" stop-color="{bg_grad[1]}"/>'
            f"</linearGradient></defs>"
        )
        bg_el = f'<rect x="0" y="0" width="64" height="64" rx="{bg_rx}" fill="url(#qkAppGrad)"/>'
    elif bg_fill:
        bg_el = f'<rect x="0" y="0" width="64" height="64" rx="{bg_rx}" fill="{bg_fill}"/>'

    inner = (
        f'<path fill="{primary}" d="{C1_RING}"/>'
        f'<path fill="{accent}" d="{C1_TAIL}"/>'
    )
    if abs(pad_scale - 1.0) > 1e-3:
        offset = (64.0 * (1.0 - pad_scale)) / 2.0
        inner = f'<g transform="translate({offset:.3f} {offset:.3f}) scale({pad_scale:.4f})">{inner}</g>'

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">'
        f"<title>{title}</title>{defs}{bg_el}{inner}</svg>\n"
    )


def svg_adaptive_favicon() -> str:
    """Symbol-only favicon supporting light & dark prefers-color-scheme automatically."""
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">'
        "<title>Quiker Favicon</title>"
        "<style>"
        ".qk-bg{fill:#052E16;}"
        ".qk-fg{fill:#FFFFFF;}"
        ".qk-ac{fill:#34D399;}"
        "@media (prefers-color-scheme: light){"
        ".qk-bg{fill:#ECFDF5;stroke:#A7F3D0;stroke-width:2;}"
        ".qk-fg{fill:#0F172A;}"
        ".qk-ac{fill:#047857;}"
        "}"
        "</style>"
        '<rect class="qk-bg" x="1" y="1" width="62" height="62" rx="15"/>'
        '<g transform="translate(7.680 7.680) scale(0.7600)">'
        f'<path class="qk-fg" d="{C1_RING}"/>'
        f'<path class="qk-ac" d="{C1_TAIL}"/>'
        "</g></svg>\n"
    )


def svg_horizontal_lockup(
    text_color: str = "var(--logo-fg, currentColor)",
    accent_color: str = "var(--logo-accent, #10B981)",
    symbol_color: str = "var(--logo-fg, currentColor)",
    title: str = "Quiker Logo",
    app_label: str = "",
) -> str:
    # Integrated lockup: Q IS the symbol; never render separate Q next to wordmark
    wm_primary = "".join(f'<path fill="{text_color}" d="{p}"/>' for p in WORDMARK_PRIMARY_PATHS)
    wm_accent = "".join(f'<path fill="{accent_color}" d="{p}"/>' for p in WORDMARK_ACCENT_PATHS)

    if app_label:
        label_path, label_w = build_micro_word_path(app_label, start_x=214.0, start_y=28.0, unit=2.1)
        divider_el = f'<rect x="203" y="18" width="2.2" height="28" rx="1.1" fill="{accent_color}" fill-opacity="0.55"/>'
        badge_el = f'{divider_el}<path fill="{accent_color}" d="{label_path}"/>'
        vb_w = int(math.ceil(214.0 + label_w + 8.0))
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {vb_w} 64" fill="none">'
            f"<title>{title}</title>{wm_primary}{wm_accent}{badge_el}</svg>\n"
        )

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 198 64" fill="none">'
        f"<title>{title}</title>{wm_primary}{wm_accent}</svg>\n"
    )


def svg_vertical_lockup(
    text_color: str = "#0F172A",
    accent_color: str = "#10B981",
    symbol_color: str = "#0F172A",
    title: str = "Quiker Symbol",
) -> str:
    # Kept as integrated lockup (never separate symbol + wordmark)
    return svg_horizontal_lockup(text_color, accent_color, symbol_color, title)


def svg_wordmark_only(
    text_color: str = "#0F172A",
    accent_color: str = "#10B981",
    title: str = "Quiker Wordmark",
) -> str:
    wm_primary = "".join(f'<path fill="{text_color}" d="{p}"/>' for p in WORDMARK_PRIMARY_PATHS)
    wm_accent = "".join(f'<path fill="{accent_color}" d="{p}"/>' for p in WORDMARK_ACCENT_PATHS)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 198 64" fill="none">'
        f"<title>{title}</title>{wm_primary}{wm_accent}</svg>\n"
    )


def svg_google_g() -> str:
    return svg_symbol(
        "#FFFFFF",
        "#34D399",
        "Quiker OAuth Logo",
        bg_fill="#052E16",
        bg_rx=18,
        pad_scale=0.72,
    )


# ---------------------------------------------------------------------------
# 6. PREVIEW HTML GENERATOR (/brand/preview.html)
# ---------------------------------------------------------------------------

def build_preview_html() -> str:
    concept_cards = []
    for c in CONCEPTS:
        svg_inner = "".join(
            f'<path fill="{"#0F172A" if role == "primary" else "#10B981"}" d="{path}"/>'
            for path, role in c["paths"]
        )
        grid_lines = "".join(
            f'<line x1="{k*8}" y1="0" x2="{k*8}" y2="64" stroke="#94A3B8" stroke-opacity="0.22" stroke-width="0.35"/>'
            f'<line x1="0" y1="{k*8}" x2="64" y2="{k*8}" stroke="#94A3B8" stroke-opacity="0.22" stroke-width="0.35"/>'
            for k in range(1, 8)
        )
        s = c["scores"]
        concept_cards.append(
            f"""
            <article class="card {'winner' if c['id']=='concept-1' else ''}">
              <div class="card-head">
                <h3>{c['name']}</h3>
                <span class="score-pill">{c['total']}/60</span>
              </div>
              <p class="muted">{c['tagline']}</p>
              <div class="preview-pair">
                <div class="swatch light-box">
                  <svg viewBox="0 0 64 64" width="92" height="92">{grid_lines}{svg_inner}</svg>
                  <span>64px Grid</span>
                </div>
                <div class="swatch dark-box">
                  <svg viewBox="0 0 64 64" width="64" height="64">{"".join(f'<path fill="{"#FFFFFF" if role=="primary" else "#34D399"}" d="{p}"/>' for p, role in c["paths"])}</svg>
                  <span>Dark App Tile</span>
                </div>
                <div class="swatch tiny-box">
                  <svg viewBox="0 0 64 64" width="16" height="16">{svg_inner}</svg>
                  <span>16px</span>
                </div>
              </div>
              <div class="mini-scores">
                Org {s['originality']} · Mem {s['memorability']} · Scale {s['scalability']} · 16px {s['small_size']} · Icon {s['app_icon']} · Eco {s['ecosystem']}
              </div>
            </article>
            """
        )

    score_rows = "".join(
        f"""
        <tr class="{'row-win' if c['id']=='concept-1' else ''}">
          <td><strong>{c['name']}</strong></td>
          <td>{c['scores']['originality']}</td>
          <td>{c['scores']['memorability']}</td>
          <td>{c['scores']['scalability']}</td>
          <td>{c['scores']['small_size']}</td>
          <td>{c['scores']['app_icon']}</td>
          <td>{c['scores']['ecosystem']}</td>
          <td><strong>{c['total']} / 60</strong></td>
        </tr>
        """
        for c in CONCEPTS
    )

    theme_cards = "".join(
        f"""
        <div class="theme-card">
          <div class="theme-swatches">
            <span style="background:{t['primary']}" title="Primary {t['primary']}"></span>
            <span style="background:{t['accent']}" title="Accent {t['accent']}"></span>
            <span style="background:{t['dark']}" title="Dark {t['dark']}"></span>
          </div>
          <h4>{t['name']}</h4>
          <p class="mono">{t['primary']} · {t['accent']} · {t['dark']}</p>
        </div>
        """
        for t in THEMES.values()
    )

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Quiker — Hand-Crafted Brand Concepts & Identity System</title>
  <link rel="icon" type="image/svg+xml" href="./favicon.svg" />
  <style>
    :root {{ font-family: Inter, system-ui, sans-serif; color: #0F172A; background: #F8FAFC; }}
    body {{ margin: 0; padding: 32px 20px 64px; max-width: 1180px; margin-inline: auto; }}
    h1 {{ margin: 0 0 8px; font-size: 28px; letter-spacing: -0.03em; }}
    h2 {{ margin: 36px 0 14px; font-size: 19px; letter-spacing: -0.02em; }}
    .muted {{ color: #475569; font-size: 13px; margin: 0 0 14px; line-height: 1.5; }}
    .mono {{ font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; color: #475569; }}
    .grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }}
    .card {{ background: #fff; border: 1px solid #E2E8F0; border-radius: 14px; padding: 18px; }}
    .card.winner {{ border-color: #10B981; box-shadow: 0 0 0 2px rgba(16,185,129,0.16); }}
    .card-head {{ display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }}
    .card-head h3 {{ margin: 0; font-size: 15px; }}
    .score-pill {{ background: #ECFDF5; color: #065F46; border: 1px solid #A7F3D0; border-radius: 999px; font-size: 12px; font-weight: 700; padding: 2px 9px; }}
    .preview-pair {{ display: flex; gap: 10px; align-items: stretch; margin-bottom: 12px; }}
    .swatch {{ border-radius: 10px; padding: 10px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; font-size: 11px; font-weight: 600; }}
    .light-box {{ flex: 1; background: #F8FAFC; border: 1px solid #E2E8F0; color: #334155; }}
    .dark-box {{ flex: 1; background: #052E16; color: #E2E8F0; }}
    .tiny-box {{ width: 58px; background: #FFFFFF; border: 1px solid #E2E8F0; color: #64748B; }}
    .mini-scores {{ font-size: 11px; color: #64748B; border-top: 1px solid #F1F5F9; padding-top: 8px; }}
    table {{ width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; font-size: 13px; }}
    th, td {{ padding: 10px 12px; text-align: left; border-bottom: 1px solid #F1F5F9; }}
    th {{ background: #F8FAFC; font-size: 12px; text-transform: uppercase; color: #475569; }}
    .row-win {{ background: #ECFDF5; }}
    .themes-grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }}
    .theme-card {{ background: #fff; border: 1px solid #E2E8F0; border-radius: 12px; padding: 14px; }}
    .theme-card h4 {{ margin: 10px 0 4px; font-size: 14px; }}
    .theme-swatches {{ display: flex; gap: 6px; }}
    .theme-swatches span {{ width: 28px; height: 28px; border-radius: 8px; border: 1px solid rgba(15,23,42,0.12); }}
    .lockup-grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 14px; }}
    .lockup-box {{ border-radius: 12px; padding: 18px; border: 1px solid #E2E8F0; display: flex; flex-direction: column; gap: 10px; }}
    .lockup-box.dark {{ background: #0B1210; border-color: #1F352D; color: #fff; }}
    .lockup-box.light {{ background: #fff; color: #0F172A; }}
    .fav-strip {{ display: flex; align-items: center; gap: 18px; background: #fff; border: 1px solid #E2E8F0; border-radius: 12px; padding: 16px; }}
  </style>
</head>
<body>
  <h1>Quiker — Geometric Brand Identity Concepts &amp; Vector System</h1>
  <p class="muted">Hand-authored vector geometry constructed on a 64&times;64 unit grid using pure circles, arcs, 45&deg; &amp; 90&deg; cuts. Outlined paths only — zero external fonts.</p>

  <h2>Step A &mdash; 5 Mathematical Q Concepts</h2>
  <div class="grid">{''.join(concept_cards)}</div>

  <h2>Step B &mdash; Objective Concept Scoring Matrix (Scale 1&ndash;10)</h2>
  <table>
    <thead>
      <tr>
        <th>Concept</th><th>Originality</th><th>Memorability</th><th>Scalability</th><th>16px Readability</th><th>App Icon</th><th>Ecosystem Fit</th><th>Total</th>
      </tr>
    </thead>
    <tbody>{score_rows}</tbody>
  </table>

  <h2>Step C &mdash; Final System Lockups &amp; Multi-App Ecosystem</h2>
  <div class="lockup-grid">
    <div class="lockup-box light"><span class="mono">quiker-logo-light.svg</span><img src="./quiker-logo-light.svg" height="44" alt="Quiker Light" /></div>
    <div class="lockup-box dark"><span class="mono" style="color:#94A3B8">quiker-logo-dark.svg</span><img src="./quiker-logo-dark.svg" height="44" alt="Quiker Dark" /></div>
    <div class="lockup-box light"><span class="mono">quiker-store.svg</span><img src="./quiker-store.svg" height="44" alt="Quiker Store" /></div>
    <div class="lockup-box light"><span class="mono">quiker-customer.svg</span><img src="./quiker-customer.svg" height="44" alt="Quiker Customer" /></div>
    <div class="lockup-box light"><span class="mono">quiker-rider.svg</span><img src="./quiker-rider.svg" height="44" alt="Quiker Rider" /></div>
    <div class="lockup-box light"><span class="mono">quiker-control.svg</span><img src="./quiker-control.svg" height="44" alt="Quiker Control" /></div>
    <div class="lockup-box light"><span class="mono">quiker-monochrome-black.svg</span><img src="./quiker-monochrome-black.svg" height="44" alt="Quiker Monochrome Black" /></div>
    <div class="lockup-box dark"><span class="mono" style="color:#94A3B8">quiker-monochrome-white.svg</span><img src="./quiker-monochrome-white.svg" height="44" alt="Quiker Monochrome White" /></div>
  </div>

  <h2>Favicon &amp; App Icon Scale Verification (16px / 24px / 32px / 48px / 192px)</h2>
  <div class="fav-strip">
    <div><img src="./favicon.svg" width="16" height="16" alt="16px" /><div class="mono">16px</div></div>
    <div><img src="./favicon.svg" width="24" height="24" alt="24px" /><div class="mono">24px</div></div>
    <div><img src="./favicon-32x32.png" width="32" height="32" alt="32px" /><div class="mono">32px PNG</div></div>
    <div><img src="./favicon.svg" width="48" height="48" alt="48px" /><div class="mono">48px</div></div>
    <div><img src="./icon-192x192.png" width="72" height="72" style="border-radius:16px" alt="192px" /><div class="mono">192px Maskable</div></div>
    <div><img src="./google-oauth-logo.png" width="40" height="40" alt="Google OAuth" /><div class="mono">Google OAuth</div></div>
  </div>

  <h2>Theme System Palettes</h2>
  <div class="themes-grid">{theme_cards}</div>
</body>
</html>
"""


# ---------------------------------------------------------------------------
# 7. MAIN GENERATOR & PLAYWRIGHT RASTERIZER
# ---------------------------------------------------------------------------

def write_mirrored(rel_name: str, content: str) -> None:
    for base in (PUBLIC_BRAND, SRC_BRAND):
        target = base / rel_name
        target.write_text(content, encoding="utf-8")


def render_svg_to_png(page, svg_text: str, size: int, out_paths: List[Path], bg: str = "transparent") -> None:
    html = f"""<!doctype html>
    <html>
    <body style="margin:0;padding:0;width:{size}px;height:{size}px;overflow:hidden;background:{bg};display:flex;align-items:center;justify-content:center;">
      <div style="width:{size}px;height:{size}px;">{svg_text.replace('<svg ', f'<svg width="{size}" height="{size}" ')}</div>
    </body>
    </html>"""
    page.set_viewport_size({"width": size, "height": size})
    page.set_content(html, wait_until="load")
    png_bytes = page.screenshot(omit_background=(bg == "transparent"))
    for p in out_paths:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(png_bytes)


def main() -> None:
    PUBLIC_BRAND.mkdir(parents=True, exist_ok=True)
    SRC_BRAND.mkdir(parents=True, exist_ok=True)

    # 1. Core SVG Files
    svgs: Dict[str, str] = {
        "quiker-symbol.svg": svg_symbol("var(--logo-fg, currentColor)", "var(--logo-accent, #10B981)", "Quiker Symbol"),
        "quiker-logo.svg": svg_horizontal_lockup("var(--logo-fg, currentColor)", "var(--logo-accent, #10B981)", "var(--logo-fg, currentColor)", "Quiker Logo"),
        "quiker-logo-light.svg": svg_horizontal_lockup("#0F172A", "#047857", "#0F172A", "Quiker Logo Light"),
        "quiker-logo-dark.svg": svg_horizontal_lockup("#F1F5F9", "#34D399", "#F1F5F9", "Quiker Logo Dark"),
        "quiker-monochrome-black.svg": svg_horizontal_lockup("#000000", "#404040", "#000000", "Quiker Monochrome Black"),
        "quiker-monochrome-white.svg": svg_horizontal_lockup("#FFFFFF", "#FFFFFF", "#FFFFFF", "Quiker Monochrome White"),
        "quiker-horizontal.svg": svg_horizontal_lockup("#0F172A", "#047857", "#0F172A", "Quiker Integrated Lockup"),
        "quiker-vertical.svg": svg_symbol("#0F172A", "#047857", "Quiker Symbol"),
        "quiker-wordmark.svg": svg_horizontal_lockup("#0F172A", "#047857", "#0F172A", "Quiker Wordmark"),
        "quiker-splash-logo.svg": svg_symbol("#FFFFFF", "#34D399", "Quiker Splash Symbol"),
        "quiker-social-1024.svg": svg_symbol("#FFFFFF", "#34D399", "Quiker Social Avatar", bg_fill="#052E16", bg_rx=0, pad_scale=0.68),
        "favicon.svg": svg_adaptive_favicon(),
        # 4 Ecosystem App Lockups (identical integrated Q + Quiker wordmark)
        "quiker-store.svg": svg_horizontal_lockup("#0F172A", "#047857", "#0F172A", "Quiker Store", app_label="STORE"),
        "quiker-customer.svg": svg_horizontal_lockup("#0F172A", "#2563EB", "#0F172A", "Quiker Customer", app_label="CUSTOMER"),
        "quiker-rider.svg": svg_horizontal_lockup("#0F172A", "#06B6D4", "#0F172A", "Quiker Rider", app_label="RIDER"),
        "quiker-control.svg": svg_horizontal_lockup("#0F172A", "#7C3AED", "#0F172A", "Quiker Control", app_label="CONTROL"),
    }

    for fname, content in svgs.items():
        write_mirrored(fname, content)

    # Also update top-level public favicon & icon aliases cleanly
    (ROOT / "public" / "favicon.svg").write_text(svgs["favicon.svg"], encoding="utf-8")
    (ROOT / "public" / "quicker-store-icon.svg").write_text(svgs["favicon.svg"], encoding="utf-8")

    # Save canonical icon SVGs used for PNG rasterization
    app_icon_svg = svg_symbol(
        "#FFFFFF",
        "#34D399",
        "Quiker App Icon",
        bg_grad=("#052E16", "#047857"),
        bg_rx=14,
        pad_scale=0.76,
    )
    app_icon_maskable_svg = svg_symbol(
        "#FFFFFF",
        "#34D399",
        "Quiker Maskable App Icon",
        bg_grad=("#052E16", "#047857"),
        bg_rx=0,
        pad_scale=0.62,
    )
    favicon_32_svg = svg_symbol(
        "#FFFFFF",
        "#34D399",
        "Quiker Favicon 32",
        bg_grad=("#052E16", "#10B981"),
        bg_rx=14,
        pad_scale=0.78,
    )
    splash_png_svg = svg_symbol(
        "#FFFFFF",
        "#34D399",
        "Quiker Splash Mark",
        bg_grad=("#052E16", "#047857"),
        bg_rx=18,
        pad_scale=0.74,
    )

    exe_path = CHROME_PATH if os.path.exists(CHROME_PATH) else EDGE_PATH
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=exe_path, headless=True)
        page = browser.new_page(device_scale_factor=1)

        render_svg_to_png(page, favicon_32_svg, 32, [PUBLIC_BRAND / "favicon-32x32.png", SRC_BRAND / "favicon-32x32.png"])
        render_svg_to_png(page, app_icon_maskable_svg, 180, [PUBLIC_BRAND / "apple-touch-icon.png", SRC_BRAND / "apple-touch-icon.png"])
        render_svg_to_png(page, app_icon_maskable_svg, 192, [PUBLIC_BRAND / "icon-192x192.png", SRC_BRAND / "icon-192x192.png"])
        render_svg_to_png(page, app_icon_maskable_svg, 512, [PUBLIC_BRAND / "icon-512x512.png", SRC_BRAND / "icon-512x512.png"])
        render_svg_to_png(page, splash_png_svg, 512, [PUBLIC_BRAND / "splash-logo.png", SRC_BRAND / "splash-logo.png"])
        render_svg_to_png(page, app_icon_maskable_svg, 1024, [PUBLIC_BRAND / "social-profile-logo.png", SRC_BRAND / "social-profile-logo.png"])
        render_svg_to_png(page, svg_google_g(), 120, [PUBLIC_BRAND / "google-oauth-logo.png", SRC_BRAND / "google-oauth-logo.png"])

        # Android Capacitor mipmap launcher PNGs (foreground & launcher)
        android_sizes = {
            "mipmap-mdpi": 48,
            "mipmap-hdpi": 72,
            "mipmap-xhdpi": 96,
            "mipmap-xxhdpi": 144,
            "mipmap-xxxhdpi": 192,
        }
        fg_sizes = {
            "mipmap-mdpi": 108,
            "mipmap-hdpi": 162,
            "mipmap-xhdpi": 216,
            "mipmap-xxhdpi": 324,
            "mipmap-xxxhdpi": 432,
        }
        fg_svg = svg_symbol("#FFFFFF", "#34D399", "Quiker Android Foreground", pad_scale=0.56)

        if ANDROID_RES.exists():
            for folder, px in android_sizes.items():
                render_svg_to_png(
                    page,
                    app_icon_svg,
                    px,
                    [ANDROID_RES / folder / "ic_launcher.png", ANDROID_RES / folder / "ic_launcher_round.png"],
                )
            for folder, px in fg_sizes.items():
                render_svg_to_png(page, fg_svg, px, [ANDROID_RES / folder / "ic_launcher_foreground.png"])

        browser.close()

    # Write static HTML preview page
    (PUBLIC_BRAND / "preview.html").write_text(build_preview_html(), encoding="utf-8")

    # Verify every PNG exists and is non-empty with exact expected dimensions
    expected_pngs = {
        "favicon-32x32.png": (32, 32),
        "apple-touch-icon.png": (180, 180),
        "icon-192x192.png": (192, 192),
        "icon-512x512.png": (512, 512),
        "splash-logo.png": (512, 512),
        "social-profile-logo.png": (1024, 1024),
        "google-oauth-logo.png": (120, 120),
    }
    report = {}
    for fname, dims in expected_pngs.items():
        with Image.open(PUBLIC_BRAND / fname) as im:
            assert im.size == dims, f"{fname} size mismatch: {im.size} != {dims}"
            report[fname] = {"size": im.size, "bytes": (PUBLIC_BRAND / fname).stat().st_size}

    print("Generated SVGs:", len(svgs))
    print("Verified PNGs:", json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
