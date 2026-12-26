import { describe, it, expect } from 'vitest';
import {
  HardwareBarcodeBuffer,
  isDirectBarcodeEntry,
} from '../utils/hardwareBarcodeUtils';

describe('hardwareBarcodeUtils (USB & Bluetooth Scanner Support)', () => {
  it('captures rapid USB/Bluetooth HID barcode bursts terminated by Enter or Tab', () => {
    const buf = new HardwareBarcodeBuffer({ minLength: 4, maxInterKeyMs: 180 });
    const digits = '8901030865275';
    let t = 1000;
    for (const ch of digits) {
      expect(buf.handleKey(ch, {}, t).barcode).toBeNull();
      t += 20;
    }
    const enterRes = buf.handleKey('Enter', {}, t + 15);
    expect(enterRes.barcode).toBe('8901030865275');
    expect(enterRes.shouldPreventDefault).toBe(true);

    // Also supports Tab terminator (common default on Bluetooth handheld scanners)
    t = 5000;
    for (const ch of '049000042566') {
      buf.handleKey(ch, {}, t);
      t += 90; // slower Bluetooth latency
    }
    const tabRes = buf.handleKey('Tab', {}, t);
    expect(tabRes.barcode).toBe('049000042566');
    expect(tabRes.shouldPreventDefault).toBe(true);
  });

  it('preserves buffer across Shift modifier keys for alphanumeric SKU barcodes', () => {
    const buf = new HardwareBarcodeBuffer({ minLength: 4, maxInterKeyMs: 180 });
    const t = 2000;
    buf.handleKey('Shift', {}, t);
    buf.handleKey('A', {}, t + 10);
    buf.handleKey('B', {}, t + 25);
    buf.handleKey('-', {}, t + 40);
    buf.handleKey('1', {}, t + 55);
    buf.handleKey('2', {}, t + 70);
    buf.handleKey('3', {}, t + 85);

    const res = buf.handleKey('Enter', {}, t + 100);
    expect(res.barcode).toBe('AB123');
  });

  it('drops slow stray keystrokes after idle gap and ignores short Enter noise', () => {
    const buf = new HardwareBarcodeBuffer({ minLength: 4, maxInterKeyMs: 180 });
    buf.handleKey('1', {}, 1000);
    buf.handleKey('2', {}, 1500); // > 180ms resets buffer to '2'
    buf.handleKey('3', {}, 1520);
    const shortRes = buf.handleKey('Enter', {}, 1540);
    expect(shortRes.barcode).toBeNull();
    expect(shortRes.shouldPreventDefault).toBe(false);
  });

  it('identifies direct barcode entries vs normal product names', () => {
    expect(isDirectBarcodeEntry('8901030865275')).toBe(true);
    expect(isDirectBarcodeEntry('SKU-9021')).toBe(true);
    expect(isDirectBarcodeEntry('Amul Milk')).toBe(false);
    expect(isDirectBarcodeEntry('123')).toBe(false);
  });
});
