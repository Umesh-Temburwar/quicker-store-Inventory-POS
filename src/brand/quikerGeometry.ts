/**
 * Quiker Hand-Crafted Brand Geometry (64-Unit Baseline Grid)
 * Pure mathematical circular arcs, 45° and 90° geometric cuts.
 * Single unified Q geometry shared by Symbol and Integrated Wordmark Lockup.
 * Zero external fonts, zero filters, zero gradients in symbol/wordmark paths.
 */

import {
  Q_RING_PATH,
  Q_TAIL_PATH,
  Q_LOCKUP_VIEWBOX,
  Q_LOCKUP_WIDTH,
  Q_LOCKUP_HEIGHT,
  Q_LOCKUP_RING_PATH,
  Q_LOCKUP_TAIL_PATH,
  Q_WORDMARK_REST_PATHS,
} from '../components/brand/qGeometry';

export type QuikerAppVariant = 'store' | 'customer' | 'rider' | 'control';

export const QUIKER_SYMBOL_RING = Q_RING_PATH;
export const QUIKER_SYMBOL_TAIL = Q_TAIL_PATH;
export const QUIKER_LOCKUP_VIEWBOX = Q_LOCKUP_VIEWBOX;
export const QUIKER_LOCKUP_WIDTH = Q_LOCKUP_WIDTH;
export const QUIKER_LOCKUP_HEIGHT = Q_LOCKUP_HEIGHT;

// Q ring + "uiker" geometric sans paths (filled with --logo-fg)
export const QUIKER_LOCKUP_FG_PATHS: readonly string[] = [
  Q_LOCKUP_RING_PATH,
  ...Q_WORDMARK_REST_PATHS,
];

// Single accent element: 45° forward-motion Q tail dipping cleanly to (49.5, 54.5)
export const QUIKER_LOCKUP_ACCENT_PATH = Q_LOCKUP_TAIL_PATH;

const MICRO_FONT: Record<string, Array<[number, number, number, number]>> = {
  C: [[1, 0, 3, 1], [0, 1, 1, 5], [1, 6, 3, 1], [4, 1, 1, 1], [4, 5, 1, 1]],
  E: [[0, 0, 5, 1], [0, 1, 1, 5], [1, 3, 3, 1], [0, 6, 5, 1]],
  L: [[0, 0, 1, 6], [0, 6, 5, 1]],
  M: [[0, 0, 1, 7], [4, 0, 1, 7], [1, 1, 1, 2], [3, 1, 1, 2], [2, 2, 1, 2]],
  N: [[0, 0, 1, 7], [4, 0, 1, 7], [1, 1, 1, 2], [2, 2, 1, 2], [3, 3, 1, 2]],
  O: [[1, 0, 3, 1], [0, 1, 1, 5], [4, 1, 1, 5], [1, 6, 3, 1]],
  R: [[0, 0, 4, 1], [0, 1, 1, 6], [4, 1, 1, 2], [1, 3, 3, 1], [3, 4, 1, 1], [4, 5, 1, 2]],
  S: [[1, 0, 4, 1], [0, 1, 1, 2], [1, 3, 3, 1], [4, 4, 1, 2], [0, 6, 4, 1]],
  T: [[0, 0, 5, 1], [2, 1, 1, 6]],
  U: [[0, 0, 1, 6], [4, 0, 1, 6], [1, 6, 3, 1]],
  D: [[0, 0, 4, 1], [0, 1, 1, 5], [4, 1, 1, 5], [0, 6, 4, 1]],
  I: [[1, 0, 3, 1], [2, 1, 1, 5], [1, 6, 3, 1]],
};

export function buildMicroLabelPath(word: string, startX = 255, startY = 29, unit = 2.1): { path: string; width: number } {
  const parts: string[] = [];
  let cx = startX;
  const upper = word.toUpperCase();
  for (let idx = 0; idx < upper.length; idx += 1) {
    if (idx > 0) cx += unit * 1.4;
    const rects = MICRO_FONT[upper[idx]] || [];
    for (const [rx, ry, rw, rh] of rects) {
      const x = cx + rx * unit;
      const y = startY + ry * unit;
      const w = rw * unit;
      const h = rh * unit;
      parts.push(`M ${x.toFixed(2)} ${y.toFixed(2)} h ${w.toFixed(2)} v ${h.toFixed(2)} h ${(-w).toFixed(2)} Z`);
    }
    cx += 5 * unit;
  }
  return { path: parts.join(' '), width: cx - startX };
}

export const QUIKER_APP_META: Record<
  QuikerAppVariant,
  { name: string; tag: string; accentColor: string; tagline: string }
> = {
  store: {
    name: 'Inventory ERP & POS Billing',
    tag: 'POS',
    accentColor: '#10B981',
    tagline: 'Inventory ERP, POS Billing & Quick-Commerce Operations',
  },
  customer: {
    name: 'Quiker Customer',
    tag: 'CUSTOMER',
    accentColor: '#2563EB',
    tagline: 'Instant Local Storefront & Express Ordering',
  },
  rider: {
    name: 'Quiker Rider',
    tag: 'RIDER',
    accentColor: '#06B6D4',
    tagline: 'Smart Dispatch, Route Navigation & Verified Delivery',
  },
  control: {
    name: 'Quiker Control',
    tag: 'CONTROL',
    accentColor: '#7C3AED',
    tagline: 'Multi-Store Super Admin Telemetry & Governance',
  },
};

export interface ConceptSpec {
  id: string;
  name: string;
  description: string;
  primaryPath: string;
  accentPath: string;
  scores: {
    originality: number;
    memorability: number;
    scalability: number;
    smallSize: number;
    appIcon: number;
    ecosystem: number;
  };
  total: number;
  isWinner?: boolean;
}

export const QUIKER_FIVE_CONCEPTS: readonly ConceptSpec[] = [
  {
    id: 'concept-1',
    name: '01 · Momentum Ring',
    description: 'Interrupted 300° circular stroke with crisp 60° gate & 45° forward speed spur.',
    primaryPath: QUIKER_SYMBOL_RING,
    accentPath: QUIKER_SYMBOL_TAIL,
    scores: { originality: 9, memorability: 9, scalability: 10, smallSize: 10, appIcon: 10, ecosystem: 10 },
    total: 58,
    isWinner: true,
  },
  {
    id: 'concept-2',
    name: '02 · Aperture Dispatch',
    description: 'Rounded superellipse frame with recessed negative-space gate & chevron tail.',
    primaryPath:
      'M 10 24 C 10 14 14 10 24 10 L 38 10 C 48 10 52 14 52 24 L 52 34 L 43 34 L 43 24 C 43 19.5 41.5 18 37 18 L 25 18 C 20.5 18 19 19.5 19 24 L 19 36 C 19 40.5 20.5 42 25 42 L 34 42 L 34 51 L 24 51 C 14 51 10 47 10 37 Z',
    accentPath: 'M 36 36 L 45 36 L 56 47 L 56 56 L 47 56 L 36 45 Z',
    scores: { originality: 9, memorability: 8, scalability: 9, smallSize: 8, appIcon: 9, ecosystem: 9 },
    total: 52,
  },
  {
    id: 'concept-3',
    name: '03 · Velocity Portal',
    description: 'Concentric O-ring anchored by a horizontal forward-chevron speed rail.',
    primaryPath:
      'M 30 9 A 21 21 0 1 0 30 51 A 21 21 0 1 0 30 9 Z M 30 18 A 12 12 0 1 1 30 42 A 12 12 0 1 1 30 18 Z',
    accentPath: 'M 34 43 L 52 43 L 58 49 L 52 55 L 34 55 L 38 49 Z',
    scores: { originality: 8, memorability: 8, scalability: 8, smallSize: 7, appIcon: 8, ecosystem: 8 },
    total: 47,
  },
  {
    id: 'concept-4',
    name: '04 · Precision Wedge',
    description: 'Solid geometric monolith circle with nested inner aperture & 45° tail wedge.',
    primaryPath:
      'M 30 8 C 42.15 8 52 17.85 52 30 C 52 35.2 50.2 39.98 47.2 43.76 L 56 52.56 L 56 56 L 50 56 L 41.2 47.2 C 37.95 49 34.12 50 30 50 C 17.85 50 8 40.15 8 28 C 8 15.85 17.85 8 30 8 Z M 30 18 C 23.37 18 18 22.92 18 29 C 18 35.08 23.37 40 30 40 C 36.63 40 42 35.08 42 29 C 42 22.92 36.63 18 30 18 Z',
    accentPath: 'M 36 35 L 44 35 L 56 47 L 56 55 L 48 55 L 36 43 Z',
    scores: { originality: 8, memorability: 9, scalability: 9, smallSize: 9, appIcon: 9, ecosystem: 9 },
    total: 53,
  },
  {
    id: 'concept-5',
    name: '05 · Modular Octa-Q',
    description: '45° beveled architectural octagon paired with detached pulse lozenge.',
    primaryPath:
      'M 21 9 L 41 9 L 51 19 L 51 35 L 42 35 L 42 22 L 38 18 L 24 18 L 20 22 L 20 38 L 24 42 L 35 42 L 35 51 L 21 51 L 11 41 L 11 19 Z',
    accentPath: 'M 37 42 L 42 37 L 56 51 L 51 56 Z',
    scores: { originality: 9, memorability: 8, scalability: 8, smallSize: 7, appIcon: 8, ecosystem: 8 },
    total: 48,
  },
];
