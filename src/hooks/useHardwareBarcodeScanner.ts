import { useEffect, useRef } from 'react';
import { HardwareBarcodeBuffer, isEditableElement } from '../utils/hardwareBarcodeUtils';

interface UseHardwareBarcodeScannerOptions {
  enabled: boolean;
  onScan: (barcode: string) => void;
  minLength?: number;
  maxInterKeyMs?: number;
  /** Ignore keystrokes when cursor is inside an input/textarea/select (default: true) */
  ignoreInputs?: boolean;
  /** Use capture phase so active modal listeners receive scans before background handlers */
  capture?: boolean;
}

/**
 * Attaches a unified USB / Bluetooth HID keyboard-wedge barcode listener
 * that safely ignores ordinary typing in form fields and invokes `onScan`
 * with normalized barcodes on Enter/Tab termination.
 */
export function useHardwareBarcodeScanner({
  enabled,
  onScan,
  minLength = 4,
  maxInterKeyMs = 180,
  ignoreInputs = true,
  capture = false,
}: UseHardwareBarcodeScannerOptions): void {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const wedge = new HardwareBarcodeBuffer({ minLength, maxInterKeyMs });

    const onKeyDown = (e: KeyboardEvent) => {
      if (ignoreInputs && isEditableElement(e.target)) {
        return;
      }
      const res = wedge.handleKey(e.key, {
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
      });
      if (res.shouldPreventDefault) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (res.barcode) {
        onScanRef.current(res.barcode);
      }
    };

    window.addEventListener('keydown', onKeyDown, { capture });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture });
      wedge.reset();
    };
  }, [enabled, minLength, maxInterKeyMs, ignoreInputs, capture]);
}
