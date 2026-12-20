/**
 * Single Source of Truth for the Quiker Brand Symbol ("Q") & Lockup Geometry.
 * Used identically by `<Logo />`, `<QLoader />`, pre-React index splash, and asset generation
 * so animated loaders can never drift from the static brand mark.
 */

// Symbol-only (viewBox="0 0 64 64"):
// Center=(30, 30), outerR=22, innerR=13.4 (strokeWeight=8.6, midR=17.7), 60° gate (75° -> 15°)
export const Q_SYMBOL_VIEWBOX = '0 0 64 64';

export const Q_SYMBOL_CENTER = {
  cx: 30,
  cy: 30,
  outerR: 22,
  innerR: 13.4,
  midR: 17.7,
  strokeWidth: 8.6,
} as const;

export const Q_RING_PATH =
  'M 35.694 51.250 A 22.000 22.000 0 1 1 51.250 35.694 L 42.943 33.468 A 13.400 13.400 0 1 0 33.468 42.943 Z';

// Non-crossing 45° forward-motion speed tail (terminates at (56, 56))
export const Q_TAIL_PATH =
  'M 43.364 37.566 L 56.000 50.202 L 56.000 56.000 L 50.202 56.000 L 37.566 43.364 Z';

// Occlusion clip excluding the interior of the symbol ring (r=14.6 around (30,30))
// so the tail slides cleanly out from behind the ring gate during intro animation.
export const Q_SYMBOL_TAIL_REVEAL_CLIP =
  'M -16 -16 H 80 V 80 H -16 Z M 30 15.4 A 14.6 14.6 0 1 0 30 44.6 A 14.6 14.6 0 1 0 30 15.4 Z';

// Integrated "Quiker" Lockup (viewBox="0 0 198 64", baseline y=50, cap-top y=10)
export const Q_LOCKUP_VIEWBOX = '0 0 198 64';
export const Q_LOCKUP_WIDTH = 198;
export const Q_LOCKUP_HEIGHT = 64;

export const Q_LOCKUP_CENTER = {
  cx: 25,
  cy: 30,
  outerR: 20,
  innerR: 12.6,
  midR: 16.3,
  strokeWidth: 7.4,
} as const;

// Integrated Q ring (cx=25, cy=30, R=20, r=12.6, gap 72°->18°)
export const Q_LOCKUP_RING_PATH =
  'M 31.180 49.021 A 20.000 20.000 0 1 1 44.021 36.180 L 36.983 33.894 A 12.600 12.600 0 1 0 28.894 41.983 Z';

// Integrated Q 45° tail dipping cleanly to (49.5, 54.5)
export const Q_LOCKUP_TAIL_PATH =
  'M 37.374 32.142 L 49.500 49.267 L 49.500 54.500 L 44.267 54.500 L 32.142 37.374 Z';

// Occlusion clip excluding the interior of the lockup Q ring (r=13.4 around (25,30))
export const Q_LOCKUP_TAIL_REVEAL_CLIP =
  'M -16 -16 H 214 V 80 H -16 Z M 25 16.6 A 13.4 13.4 0 1 0 25 43.4 A 13.4 13.4 0 1 0 25 16.6 Z';

// Remaining outlined geometric sans letters: "u", "i" stem, "i" dot, "k", "e", "r"
export const Q_WORDMARK_REST_PATHS: readonly string[] = [
  // u (x=53.0..79.8, y=21.0..50.5)
  'M 53.0 21.0 L 59.8 21.0 L 59.8 38.2 A 6.6 6.6 0 0 0 73.0 38.2 L 73.0 21.0 L 79.8 21.0 L 79.8 50.0 L 73.2 50.0 L 73.2 46.2 C 71.1 49.0 68.4 50.5 64.9 50.5 C 57.6 50.5 53.0 45.7 53.0 38.6 Z',
  // i stem (x=87.6..94.4)
  'M 87.6 21.0 L 94.4 21.0 L 94.4 50.0 L 87.6 50.0 Z',
  // i circular dot (cx=91.0, cy=13.5, r=3.8)
  'M 91.0 9.7 A 3.8 3.8 0 1 0 91.0 17.3 A 3.8 3.8 0 1 0 91.0 9.7 Z',
  // k (x=102.6..130.6, cap-top y=10.0)
  'M 102.6 10.0 L 109.4 10.0 L 109.4 33.0 L 121.6 21.0 L 129.8 21.0 L 117.2 33.2 L 130.6 50.0 L 122.4 50.0 L 112.4 37.2 L 109.4 40.1 L 109.4 50.0 L 102.6 50.0 Z',
  // e (x=135.2..164.6)
  'M 150.2 20.4 C 158.9 20.4 164.6 26.6 164.6 35.6 L 164.6 37.7 L 142.0 37.7 C 142.6 42.4 146.0 45.2 150.8 45.2 C 154.5 45.2 157.2 43.8 158.9 41.6 L 163.8 44.8 C 161.0 48.7 156.4 50.6 150.6 50.6 C 141.0 50.6 135.2 44.4 135.2 35.5 C 135.2 26.6 141.1 20.4 150.2 20.4 Z M 158.0 33.0 C 157.4 28.4 154.4 25.8 150.2 25.8 C 145.8 25.8 142.7 28.5 142.1 33.0 Z',
  // r (x=171.8..191.0)
  'M 171.8 21.0 L 178.4 21.0 L 178.4 25.8 C 180.2 22.3 183.6 20.4 188.0 20.4 L 191.0 20.4 L 191.0 26.8 L 187.4 26.8 C 181.8 26.8 178.6 30.1 178.6 36.4 L 178.6 50.0 L 171.8 50.0 Z',
];
