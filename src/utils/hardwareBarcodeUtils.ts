import { normalizeBarcodeInput } from '../lib/barcodeService';

const MODIFIER_ONLY_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Fn',
]);

export interface HardwareBarcodeBufferOptions {
  /** Minimum characters required before Enter/Tab commits a scan (default: 4) */
  minLength?: number;
  /** Maximum ms allowed between consecutive scanner keystrokes (default: 180ms for BT/OTG compatibility) */
  maxInterKeyMs?: number;
  /** Whether to treat Tab as a barcode suffix terminator in addition to Enter (default: true) */
  acceptTabTerminator?: boolean;
}

export interface HardwareKeyResult {
  barcode: string | null;
  shouldPreventDefault: boolean;
}

/**
 * Pure keyboard-wedge state machine for USB and Bluetooth HID barcode scanners
 * across both Desktop browsers and Mobile OTG/Bluetooth devices.
 */
export class HardwareBarcodeBuffer {
  private buffer = '';
  private lastKeyAt = 0;
  private readonly minLength: number;
  private readonly maxInterKeyMs: number;
  private readonly acceptTabTerminator: boolean;

  constructor(options: HardwareBarcodeBufferOptions = {}) {
    this.minLength = options.minLength ?? 4;
    this.maxInterKeyMs = options.maxInterKeyMs ?? 200;
    this.acceptTabTerminator = options.acceptTabTerminator ?? true;
  }

  reset(): void {
    this.buffer = '';
    this.lastKeyAt = 0;
  }

  handleKey(
    key: string,
    modifiers: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {},
    nowMs: number = Date.now()
  ): HardwareKeyResult {
    if (modifiers.ctrlKey || modifiers.metaKey || modifiers.altKey) {
      return { barcode: null, shouldPreventDefault: false };
    }

    // Do not wipe buffer when Bluetooth/USB HID sends Shift before uppercase/symbol characters
    if (MODIFIER_ONLY_KEYS.has(key)) {
      return { barcode: null, shouldPreventDefault: false };
    }

    const isTerminator = key === 'Enter' || (this.acceptTabTerminator && key === 'Tab');
    if (isTerminator) {
      const raw = this.buffer.trim();
      const timedOut = this.lastKeyAt > 0 && nowMs - this.lastKeyAt > this.maxInterKeyMs;
      this.reset();
      if (timedOut || raw.length < this.minLength) {
        return { barcode: null, shouldPreventDefault: false };
      }
      const normalized = normalizeBarcodeInput(raw);
      if (normalized.length < this.minLength) {
        return { barcode: null, shouldPreventDefault: false };
      }
      return { barcode: normalized, shouldPreventDefault: true };
    }

    if (key.length === 1) {
      if (this.lastKeyAt > 0 && nowMs - this.lastKeyAt > this.maxInterKeyMs) {
        this.buffer = '';
      }
      this.buffer += key;
      this.lastKeyAt = nowMs;
    } else if (key === 'Backspace' && this.buffer.length > 0) {
      this.buffer = this.buffer.slice(0, -1);
      this.lastKeyAt = nowMs;
    }

    return { barcode: null, shouldPreventDefault: false };
  }
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as HTMLElement;
  const tag = el.tagName?.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  return Boolean(el.isContentEditable);
}

/**
 * Returns true for numeric GTIN/EAN/UPC strings (>= 5 digits) or alphanumeric SKU codes
 * with digits (>= 5 chars) when submitted directly via Enter in a Search bar.
 */
export function isDirectBarcodeEntry(rawInput: string): boolean {
  const clean = normalizeBarcodeInput(rawInput);
  if (/^\d{5,}$/.test(clean)) return true;
  // Also allow alphanumeric codes with >= 5 chars when containing at least 3 digits and no spaces
  return /^[A-Za-z0-9_-]{5,}$/.test(clean) && (clean.match(/\d/g)?.length ?? 0) >= 3;
}
