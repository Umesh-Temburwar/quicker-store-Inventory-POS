import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Barcode,
  Camera,
  CheckCircle2,
  Flashlight,
  Keyboard,
  Minus,
  Package,
  Plus,
  PlusCircle,
  RefreshCw,
  Search,
  ShoppingCart,
  SwitchCamera,
  Trash2,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { BrowserMultiFormatReader } from '@zxing/browser';
import {
  BarcodeConfirmationTracker,
  createBarcodeReader,
  decodeImageMultiAngle,
  decodeVideoSingleStep,
  detectWithNativeBarcodeDetector,
  isNativeBarcodeDetectorSupported,
} from '../../utils/barcodeScannerEngine';
import { performBarcodeOcrFallback } from '../../utils/barcodeOcrFallback';
import { validateBarcode } from '../../utils/barcodeChecksum';
import {
  getBarcodeCandidates,
  normalizeBarcodeInput,
  productBelongsToBarcode,
  searchProductByBarcodeOnline,
  type BarcodeSearchResult,
} from '../../lib/barcodeService';
import {
  BarcodeReArmTracker,
  computePosCartSummary,
  resolveProductPosStockAndPrice,
} from '../../utils/posScannerUtils';
import { playBeepSound, playWarningBeep, unlockAudioFeedback } from '../../utils/audioUtils';
import { triggerHaptic } from '../../services/hapticService';
import {
  isNativePlatform,
  requestNativeCameraPermission,
  scanBarcodeWithNativeMlkit,
} from '../../services/capacitorService';
import { useHardwareBarcodeScanner } from '../../hooks/useHardwareBarcodeScanner';
import type { Product, ProductBatch, SaleItem } from '../../types';
import type { BusinessSettingsData } from '../../types/workspace';
import { ProductImage } from '../Common/ProductImage';
import { SlideToBillingControl } from './SlideToBillingControl';
import { CameraFocusOverlayControls } from '../Scanner/CameraFocusOverlayControls';
import {
  acquireBarcodeCameraStream,
  optimizeTrackForBarcode,
  setTrackZoom,
  triggerTapToFocus,
  type CameraZoomState,
} from '../../utils/cameraFocusUtils';

export interface ScanFeedbackState {
  id: number;
  kind: 'success' | 'unknown' | 'out_of_stock' | 'catalogue_zero_stock' | 'error';
  barcode: string;
  productName?: string;
  quantity?: number;
  message: string;
}

interface ContinuousPosScannerModalProps {
  isOpen: boolean;
  storeId?: string | null;
  storeName: string;
  counterName: string;
  stateName?: string | null;
  businessSettings?: BusinessSettingsData | null;
  products: Product[];
  batches: ProductBatch[];
  cart: SaleItem[];
  billDiscount: number;
  canQuickRegisterProduct: boolean;
  onAddProductToCart: (
    product: Product,
    qtyToAdd?: number
  ) => { ok: boolean; newQty?: number; reason?: 'out_of_stock' | 'max_stock' | 'missing_price' };
  onUpdateCartQuantity: (productId: string, nextQty: number) => void;
  onRemoveFromCart: (productId: string) => void;
  onRequestQuickRegister: (barcode: string) => void;
  onRequestManualSearch: (query: string) => void;
  onSlideToBillingComplete: () => void;
  onClose: () => void;
}

type CameraStatus = 'starting' | 'scanning' | 'paused' | 'unavailable' | 'permission_denied';

const SOUND_ENABLED_KEY = 'yd_pos_scanner_sound_enabled';

const readSoundPreference = (): boolean => {
  if (typeof window === 'undefined') return true;
  const raw = localStorage.getItem(SOUND_ENABLED_KEY);
  return raw === null ? true : raw === 'true';
};

export const ContinuousPosScannerModal: React.FC<ContinuousPosScannerModalProps> = ({
  isOpen,
  storeId,
  storeName,
  counterName,
  stateName,
  businessSettings,
  products,
  batches,
  cart,
  billDiscount,
  canQuickRegisterProduct,
  onAddProductToCart,
  onUpdateCartQuantity,
  onRemoveFromCart,
  onRequestQuickRegister,
  onRequestManualSearch,
  onSlideToBillingComplete,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopStopRef = useRef<(() => void) | null>(null);
  const codeReaderRef = useRef<BrowserMultiFormatReader | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const cameraSessionRef = useRef(0);
  const scanSessionActiveRef = useRef(false);
  const isTransitioningRef = useRef(false);

  const reArmTrackerRef = useRef(
    new BarcodeReArmTracker({
      reArmAbsenceMs: 900,
      reArmMissedFrames: 4,
      minSameBarcodeCooldownMs: 1200,
    })
  );

  // Per-store barcode lookup cache + in-flight request deduplication
  const lookupCacheRef = useRef<Map<string, BarcodeSearchResult>>(new Map());
  const inFlightLookupRef = useRef<Map<string, Promise<BarcodeSearchResult>>>(new Map());

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [needsHttpsUpgrade, setNeedsHttpsUpgrade] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [selectedRearDeviceId, setSelectedRearDeviceId] = useState<string | null>(null);
  const [rearCameras, setRearCameras] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [cameraZoom, setCameraZoom] = useState<CameraZoomState | null>(null);
  const [tapFocusPoint, setTapFocusPoint] = useState<{ xPct: number; yPct: number; key: number } | null>(null);
  const tapFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hasTorch, setHasTorch] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(readSoundPreference);
  const [manualBarcode, setManualBarcode] = useState('');
  const [isLookingUpOnline, setIsLookingUpOnline] = useState(false);

  const [frameMood, setFrameMood] = useState<'idle' | 'success' | 'warning' | 'error'>('idle');
  const frameMoodTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [feedback, setFeedback] = useState<ScanFeedbackState | null>(null);
  const [lastScannedProductId, setLastScannedProductId] = useState<string | null>(null);
  const [lastScannedAt, setLastScannedAt] = useState<number>(0);

  // Refs kept fresh so the camera RAF loop never uses stale closures or restarts on cart edits
  const productsRef = useRef(products);
  productsRef.current = products;
  const batchesRef = useRef(batches);
  batchesRef.current = batches;
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const storeIdRef = useRef(storeId);
  storeIdRef.current = storeId;

  // Clear lookup cache whenever active store changes (prevents cross-tenant leak)
  useEffect(() => {
    lookupCacheRef.current.clear();
    inFlightLookupRef.current.clear();
    reArmTrackerRef.current.reset();
  }, [storeId]);

  // Product lookup metadata map (brand, barcode, stock, image, category)
  const productMetaById = useMemo(() => {
    const map = new Map<
      string,
      {
        product: Product;
        availableStock: number;
      }
    >();
    for (const p of products) {
      const { availableStock } = resolveProductPosStockAndPrice(p, batches);
      map.set(p.id, { product: p, availableStock });
    }
    return map;
  }, [products, batches]);

  const summary = useMemo(
    () =>
      computePosCartSummary({
        cart,
        billDiscount,
        businessSettings,
        businessStateName: stateName,
      }),
    [cart, billDiscount, businessSettings, stateName]
  );

  const setMoodPulse = useCallback((mood: 'success' | 'warning' | 'error') => {
    if (frameMoodTimerRef.current) clearTimeout(frameMoodTimerRef.current);
    setFrameMood(mood);
    frameMoodTimerRef.current = setTimeout(() => {
      setFrameMood('idle');
    }, 850);
  }, []);

  const emitScanFeedback = useCallback(
    (next: Omit<ScanFeedbackState, 'id'>) => {
      setFeedback({ ...next, id: Date.now() });
      if (next.kind === 'success') {
        setMoodPulse('success');
        if (soundEnabledRef.current) playBeepSound();
        triggerHaptic('scan');
      } else if (next.kind === 'unknown' || next.kind === 'catalogue_zero_stock') {
        setMoodPulse('warning');
        if (soundEnabledRef.current) playWarningBeep();
        triggerHaptic('warning');
      } else {
        setMoodPulse('error');
        if (soundEnabledRef.current) playWarningBeep();
        triggerHaptic('error');
      }
    },
    [setMoodPulse]
  );

  const toggleSound = () => {
    unlockAudioFeedback();
    const next = !soundEnabled;
    setSoundEnabled(next);
    try {
      localStorage.setItem(SOUND_ENABLED_KEY, String(next));
    } catch {
      // ignore storage errors
    }
  };

  const stopCamera = useCallback((nextStatus: CameraStatus = 'paused') => {
    cameraSessionRef.current += 1;
    try {
      if (loopStopRef.current) {
        loopStopRef.current();
        loopStopRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    } catch (err) {
      console.warn('[ContinuousPosScanner] stopCamera warning:', err);
    }
    setTorchEnabled(false);
    setHasTorch(false);
    setCameraZoom(null);
    setTapFocusPoint(null);
    setCameraStatus(nextStatus);
  }, []);

  // Deduplicated + store-scoped barcode lookup (active shop first -> authorized state catalogue)
  const lookupProductCached = useCallback(async (cleanBarcode: string): Promise<BarcodeSearchResult> => {
    const scopePrefix = storeIdRef.current || 'global';
    const cacheKey = `${scopePrefix}:${cleanBarcode}`;
    const cached = lookupCacheRef.current.get(cacheKey);
    if (cached) return cached;

    const existingPromise = inFlightLookupRef.current.get(cacheKey);
    if (existingPromise) return existingPromise;

    const req = searchProductByBarcodeOnline(cleanBarcode, {
      storeId: storeIdRef.current || undefined,
    })
      .then((res) => {
        if (storeIdRef.current === (scopePrefix === 'global' ? storeIdRef.current : scopePrefix)) {
          lookupCacheRef.current.set(cacheKey, res);
        }
        return res;
      })
      .finally(() => {
        inFlightLookupRef.current.delete(cacheKey);
      });

    inFlightLookupRef.current.set(cacheKey, req);
    return req;
  }, []);

  /**
   * Core Continuous Scan Handler — used by Camera loop, Manual Entry, Photo Upload, and USB/BT Wedge.
   * NEVER closes the scanner and NEVER restarts the camera after scanning a product!
   */
  const processScannedBarcode = useCallback(
    async (rawCode: string, options?: { bypassReArm?: boolean }) => {
      if (!scanSessionActiveRef.current || isTransitioningRef.current) return;

      const normalized = normalizeBarcodeInput(rawCode);
      if (!normalized) return;

      if (!options?.bypassReArm) {
        const evalRes = reArmTrackerRef.current.evaluateDetection(normalized);
        if (!evalRes.accepted) {
          // Stationary barcode inside frame -> silently suppress (no qty increase, no beep)
          return;
        }
      }

      const activeStoreAtStart = storeIdRef.current;
      const candidates = getBarcodeCandidates(normalized);

      // 1. Priority #1: Local Active Store Inventory (0ms lookup)
      const localMatch = productsRef.current.find(
        (p) => p.is_active && productBelongsToBarcode(p.barcode, candidates)
      );

      if (localMatch) {
        const { availableStock, unitPrice, hasExpiredOnly } = resolveProductPosStockAndPrice(
          localMatch,
          batchesRef.current
        );
        const currentQty = cartRef.current.find((c) => c.product_id === localMatch.id)?.quantity || 0;

        if (hasExpiredOnly || availableStock <= 0) {
          emitScanFeedback({
            kind: 'out_of_stock',
            barcode: normalized,
            productName: localMatch.name,
            message: hasExpiredOnly
              ? `"${localMatch.name}" has only expired batches and cannot be billed.`
              : `"${localMatch.name}" has 0 stock in your shop.`,
          });
          return;
        }

        if (currentQty + 1 > availableStock) {
          emitScanFeedback({
            kind: 'out_of_stock',
            barcode: normalized,
            productName: localMatch.name,
            message: `Max available stock reached for "${localMatch.name}" (${availableStock} ${localMatch.unit}).`,
          });
          return;
        }

        if (unitPrice <= 0) {
          emitScanFeedback({
            kind: 'error',
            barcode: normalized,
            productName: localMatch.name,
            message: `"${localMatch.name}" has ₹0 selling price. Set selling price in Inventory first.`,
          });
          return;
        }

        const addRes = onAddProductToCart(localMatch, 1);
        if (addRes.ok) {
          setLastScannedProductId(localMatch.id);
          setLastScannedAt(Date.now());
          const updatedQty = addRes.newQty ?? Number((currentQty + 1).toFixed(2));
          emitScanFeedback({
            kind: 'success',
            barcode: normalized,
            productName: localMatch.name,
            quantity: updatedQty,
            message: `Added ${localMatch.name} (Qty: ${updatedQty})`,
          });
        }
        return;
      }

      // 2. Priority #2: Indexed Online Store Lookup -> State Shared Catalogue
      setIsLookingUpOnline(true);
      try {
        const onlineRes = await lookupProductCached(normalized);
        if (
          !scanSessionActiveRef.current ||
          isTransitioningRef.current ||
          storeIdRef.current !== activeStoreAtStart
        ) {
          return;
        }

        if (!onlineRes.found || !onlineRes.product) {
          emitScanFeedback({
            kind: 'unknown',
            barcode: normalized,
            message: `Barcode ${normalized} not found in shop or shared catalogue.`,
          });
          return;
        }

        const foundProd = onlineRes.product;

        // Shared catalogue or external database items have 0 shop stock & NULL private prices — do NOT fake stock or auto-bill!
        if (onlineRes.source === 'catalogue' || foundProd.stock_quantity <= 0 || foundProd.selling_price <= 0) {
          const isFromExternalOrShared = onlineRes.source === 'catalogue' || Boolean(onlineRes.externalSource);
          emitScanFeedback({
            kind: isFromExternalOrShared ? 'catalogue_zero_stock' : 'out_of_stock',
            barcode: normalized,
            productName: foundProd.name,
            message: onlineRes.externalSource
              ? `"${foundProd.name}" found via ${onlineRes.externalSource} (0 stock in your shop). Receive stock in Inventory before billing.`
              : onlineRes.source === 'catalogue'
              ? `"${foundProd.name}" is in State Catalogue (0 local stock in your shop). Receive stock in Inventory before billing.`
              : foundProd.stock_quantity <= 0
              ? `"${foundProd.name}" is out of stock (0 available).`
              : `"${foundProd.name}" has no selling price configured.`,
          });
          return;
        }

        const currentQty = cartRef.current.find((c) => c.product_id === foundProd.id)?.quantity || 0;
        if (currentQty + 1 > foundProd.stock_quantity) {
          emitScanFeedback({
            kind: 'out_of_stock',
            barcode: normalized,
            productName: foundProd.name,
            message: `Only ${foundProd.stock_quantity} ${foundProd.unit} left for "${foundProd.name}".`,
          });
          return;
        }

        const addRes = onAddProductToCart(foundProd, 1);
        if (addRes.ok) {
          setLastScannedProductId(foundProd.id);
          setLastScannedAt(Date.now());
          const updatedQty = addRes.newQty ?? Number((currentQty + 1).toFixed(2));
          emitScanFeedback({
            kind: 'success',
            barcode: normalized,
            productName: foundProd.name,
            quantity: updatedQty,
            message: `Added ${foundProd.name} (Qty: ${updatedQty})`,
          });
        }
      } catch {
        emitScanFeedback({
          kind: 'error',
          barcode: normalized,
          message: 'Network error while looking up barcode. Check connection or retry.',
        });
      } finally {
        setIsLookingUpOnline(false);
      }
    },
    [emitScanFeedback, lookupProductCached, onAddProductToCart]
  );

  const processScannedBarcodeRef = useRef(processScannedBarcode);
  processScannedBarcodeRef.current = processScannedBarcode;

  const startCamera = useCallback(async () => {
    unlockAudioFeedback();
    stopCamera('starting');
    const sessionId = ++cameraSessionRef.current;
    setCameraStatus('starting');
    setCameraError(null);
    setNeedsHttpsUpgrade(false);

    let videoElement = videoRef.current;
    let attempts = 0;
    while (!videoElement && attempts < 15) {
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      if (sessionId !== cameraSessionRef.current) return;
      videoElement = videoRef.current;
      attempts += 1;
    }

    if (!videoElement) {
      if (sessionId !== cameraSessionRef.current) return;
      setCameraStatus('unavailable');
      setCameraError('Camera preview could not initialize. Use Photo scan, Manual entry, or USB scanner.');
      return;
    }

    try {
      const isSecure =
        typeof window !== 'undefined'
          ? window.isSecureContext ??
            (window.location.protocol === 'https:' ||
              window.location.hostname === 'localhost' ||
              window.location.hostname === '127.0.0.1')
          : true;

      if (!isSecure && (!navigator?.mediaDevices || !navigator?.mediaDevices?.getUserMedia)) {
        setNeedsHttpsUpgrade(true);
        setCameraStatus('unavailable');
        setCameraError('Live camera requires HTTPS on Wi-Fi links. Tap Open HTTPS below, or use Photo scan / USB scanner.');
        return;
      }

      await requestNativeCameraPermission();

      if (!navigator?.mediaDevices?.getUserMedia) {
        setCameraStatus('unavailable');
        setCameraError('Camera API unavailable in this browser. Type barcode below or use a USB/Bluetooth scanner.');
        return;
      }

      const stream = await acquireBarcodeCameraStream(
        facingMode,
        facingMode === 'environment' ? selectedRearDeviceId : null
      );

      if (sessionId !== cameraSessionRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      videoElement.srcObject = stream;
      videoElement.setAttribute('playsinline', 'true');
      videoElement.setAttribute('webkit-playsinline', 'true');
      videoElement.setAttribute('autoplay', 'true');
      videoElement.muted = true;
      await videoElement.play().catch(() => {});

      if (videoElement.videoWidth === 0) {
        await new Promise<void>((resolve) => {
          const onLoaded = () => {
            videoElement?.removeEventListener('loadedmetadata', onLoaded);
            resolve();
          };
          videoElement?.addEventListener('loadedmetadata', onLoaded);
          setTimeout(resolve, 600);
        });
      }

      if (sessionId !== cameraSessionRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const track = stream.getVideoTracks()[0];
      const focusCaps = await optimizeTrackForBarcode(track, 1.0);
      if (sessionId !== cameraSessionRef.current) return;
      setHasTorch(focusCaps.hasTorch);
      setCameraZoom(focusCaps.zoom);
      setRearCameras(focusCaps.rearCameras);

      const hasNativeDetector = await isNativeBarcodeDetectorSupported();
      const codeReader = createBarcodeReader();
      codeReaderRef.current = codeReader;

      const scanCanvas = document.createElement('canvas');
      const scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });

      let isLoopRunning = true;
      let nextTickTimer: ReturnType<typeof setTimeout> | null = null;
      let nextRafId: number | null = null;
      let tickCounter = 0;
      let zxingPassIndex = 0;
      const confirmationTracker = new BarcodeConfirmationTracker();

      const stopLoop = () => {
        isLoopRunning = false;
        if (nextTickTimer !== null) {
          clearTimeout(nextTickTimer);
          nextTickTimer = null;
        }
        if (nextRafId !== null) {
          cancelAnimationFrame(nextRafId);
          nextRafId = null;
        }
      };

      const scheduleNextTick = (delayMs: number) => {
        if (!isLoopRunning) return;
        nextTickTimer = setTimeout(() => {
          if (!isLoopRunning) return;
          nextRafId = requestAnimationFrame(() => {
            void runScanStep();
          });
        }, delayMs);
      };

      const runScanStep = async () => {
        if (!isLoopRunning || !scanSessionActiveRef.current || isTransitioningRef.current) return;
        if (!videoElement || videoElement.readyState < 2 || videoElement.videoWidth === 0) {
          scheduleNextTick(120);
          return;
        }

        let rawDetectedInFrame: string | null = null;
        try {
          tickCounter += 1;
          if (hasNativeDetector) {
            rawDetectedInFrame = await detectWithNativeBarcodeDetector(videoElement);
          }
          const shouldRunZxing = !rawDetectedInFrame && (!hasNativeDetector || tickCounter % 2 === 0);
          if (shouldRunZxing && scanCtx && isLoopRunning) {
            rawDetectedInFrame = decodeVideoSingleStep(
              videoElement,
              codeReader,
              scanCanvas,
              scanCtx,
              zxingPassIndex++
            );
          }

          if (rawDetectedInFrame && isLoopRunning) {
            const confirmed = confirmationTracker.evaluateCandidate(rawDetectedInFrame);
            if (confirmed && isLoopRunning) {
              // Continuous Scan: process and KEEP RUNNING without stopping camera!
              void processScannedBarcodeRef.current(confirmed.text);
            }
          } else {
            reArmTrackerRef.current.markFrameWithoutBarcode();
          }
        } catch {
          // ignore transient frame read errors
        }

        scheduleNextTick(hasNativeDetector ? 35 : 50);
      };

      loopStopRef.current = stopLoop;
      setCameraStatus('scanning');
      setCameraError(null);
      scheduleNextTick(80);
    } catch (err: unknown) {
      if (sessionId !== cameraSessionRef.current) return;
      const eObj = err instanceof Error ? err : { name: 'Error', message: String(err) };
      const denied = eObj.name === 'NotAllowedError' || /permission/i.test(eObj.message || '');
      setCameraStatus(denied ? 'permission_denied' : 'unavailable');
      setCameraError(
        denied
          ? 'Camera permission denied. Allow camera access and tap Retry, or use a USB scanner / manual entry.'
          : `Camera unavailable (${eObj.name || 'Device error'}). Use Photo scan, Manual entry, or USB scanner.`
      );
    }
  }, [facingMode, selectedRearDeviceId, stopCamera]);

  // Modal lifecycle: start camera ONCE on open; clean up completely on close or unmount
  useEffect(() => {
    if (!isOpen) {
      scanSessionActiveRef.current = false;
      isTransitioningRef.current = false;
      stopCamera('paused');
      return;
    }

    scanSessionActiveRef.current = true;
    isTransitioningRef.current = false;
    reArmTrackerRef.current.reset();
    setFeedback(null);
    void startCamera();

    return () => {
      scanSessionActiveRef.current = false;
      stopCamera('paused');
    };
  }, [isOpen, facingMode, startCamera, stopCamera]);

  // Cleanly suspend camera if app/tab goes to background and resume when visible again
  useEffect(() => {
    if (!isOpen) return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stopCamera('paused');
      } else if (scanSessionActiveRef.current && !isTransitioningRef.current) {
        void startCamera();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [isOpen, startCamera, stopCamera]);

  // Clear frame mood and tap-to-focus pulse timers on unmount
  useEffect(() => {
    return () => {
      if (frameMoodTimerRef.current) clearTimeout(frameMoodTimerRef.current);
      if (tapFocusTimerRef.current) clearTimeout(tapFocusTimerRef.current);
    };
  }, []);

  const showFocusPulseAt = useCallback((xPct: number, yPct: number) => {
    if (tapFocusTimerRef.current) clearTimeout(tapFocusTimerRef.current);
    setTapFocusPoint({ xPct, yPct, key: Date.now() });
    tapFocusTimerRef.current = setTimeout(() => {
      setTapFocusPoint(null);
    }, 850);
  }, []);

  const handleCameraTapFocus = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (cameraStatus !== 'scanning') return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const xRatio = (e.clientX - rect.left) / rect.width;
      const yRatio = (e.clientY - rect.top) / rect.height;
      showFocusPulseAt(xRatio * 100, yRatio * 100);
      const track = streamRef.current?.getVideoTracks()?.[0];
      void triggerTapToFocus(track, xRatio, yRatio);
    },
    [cameraStatus, showFocusPulseAt]
  );

  const handleManualRefocus = useCallback(() => {
    if (cameraStatus !== 'scanning') return;
    showFocusPulseAt(50, 50);
    const track = streamRef.current?.getVideoTracks()?.[0];
    void triggerTapToFocus(track, 0.5, 0.5);
  }, [cameraStatus, showFocusPulseAt]);

  const handleSelectZoom = useCallback(async (nextZoom: number) => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    const applied = await setTrackZoom(track, nextZoom);
    if (applied !== null) {
      setCameraZoom((prev) => (prev ? { ...prev, current: applied } : prev));
    }
  }, []);

  const handleCycleRearLens = useCallback(() => {
    if (rearCameras.length <= 1) return;
    const currentId =
      selectedRearDeviceId || streamRef.current?.getVideoTracks()?.[0]?.getSettings?.().deviceId;
    const idx = rearCameras.findIndex((c) => c.deviceId === currentId);
    const nextCamera = rearCameras[(idx + 1) % rearCameras.length];
    if (nextCamera) {
      setSelectedRearDeviceId(nextCamera.deviceId);
    }
  }, [rearCameras, selectedRearDeviceId]);

  const handleNativeMlkitScan = useCallback(async () => {
    if (!isNativePlatform() || isTransitioningRef.current) return;
    unlockAudioFeedback();
    stopCamera('paused');
    const result = await scanBarcodeWithNativeMlkit();
    if (result.ok && result.barcode) {
      await processScannedBarcode(result.barcode, { bypassReArm: true });
    } else if (result.error && !result.cancelled) {
      emitScanFeedback({
        kind: 'error',
        barcode: '',
        message: result.error,
      });
    }
    if (scanSessionActiveRef.current && !isTransitioningRef.current) {
      void startCamera();
    }
  }, [emitScanFeedback, processScannedBarcode, startCamera, stopCamera]);

  // Scroll most recently scanned item into view cleanly
  useEffect(() => {
    if (!lastScannedProductId) return;
    const el = lastRowRefs.current.get(lastScannedProductId);
    if (el && typeof el.scrollIntoView === 'function') {
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch {
        // ignore unsupported smooth scroll
      }
    }
  }, [lastScannedProductId, lastScannedAt]);

  // Hardware USB / Bluetooth keyboard-wedge scanner listener (works with or without camera)
  useHardwareBarcodeScanner({
    enabled: isOpen,
    capture: true,
    onScan: (code) => {
      if (!scanSessionActiveRef.current || isTransitioningRef.current) return;
      unlockAudioFeedback();
      void processScannedBarcodeRef.current(code, { bypassReArm: true });
    },
  });

  const toggleTorch = async () => {
    try {
      const next = !torchEnabled;
      const track = streamRef.current?.getVideoTracks()?.[0];
      if (track?.applyConstraints) {
        await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
        setTorchEnabled(next);
      }
    } catch {
      // torch unsupported
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudioFeedback();
    const clean = normalizeBarcodeInput(manualBarcode);
    if (!clean) return;
    setManualBarcode('');
    void processScannedBarcode(clean, { bypassReArm: true });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    unlockAudioFeedback();
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      img.src = objectUrl;
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });
      const reader = createBarcodeReader();
      let detected = await decodeImageMultiAngle(img, reader);
      if (!detected) {
        const ocrRes = await performBarcodeOcrFallback(img as unknown as HTMLVideoElement, 'full');
        if (ocrRes.found && ocrRes.barcode) detected = ocrRes.barcode;
      }
      URL.revokeObjectURL(objectUrl);

      if (detected) {
        await processScannedBarcode(detected, { bypassReArm: true });
      } else {
        emitScanFeedback({
          kind: 'unknown',
          barcode: '',
          message: 'No barcode detected in photo. Try a closer, clearer shot or type it below.',
        });
      }
    } catch {
      emitScanFeedback({
        kind: 'error',
        barcode: '',
        message: 'Could not read barcode from photo.',
      });
    }
  };

  const handleSlideToBillingFinish = useCallback(() => {
    if (cartRef.current.length === 0 || isTransitioningRef.current) return;
    isTransitioningRef.current = true;
    scanSessionActiveRef.current = false;
    stopCamera('paused');
    onSlideToBillingComplete();
  }, [stopCamera, onSlideToBillingComplete]);

  const handleExitScanner = useCallback(() => {
    isTransitioningRef.current = true;
    scanSessionActiveRef.current = false;
    stopCamera('paused');
    onClose();
  }, [stopCamera, onClose]);

  if (!isOpen) return null;

  const statusPill =
    cameraStatus === 'scanning'
      ? { label: 'Live', cls: 'bg-emerald-500/20 text-emerald-400 border-emerald-400/50' }
      : cameraStatus === 'starting'
      ? { label: 'Starting...', cls: 'bg-amber-500/20 text-amber-200 border-amber-400/40' }
      : cameraStatus === 'permission_denied'
      ? { label: 'Denied', cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40' }
      : cameraStatus === 'unavailable'
      ? { label: 'Manual', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40' }
      : { label: 'Paused', cls: 'bg-slate-500/20 text-slate-200 border-slate-400/40' };

  const reticleBorderClass =
    frameMood === 'success'
      ? 'border-emerald-400 shadow-[0_0_24px_rgba(16,185,129,0.75)]'
      : frameMood === 'warning'
      ? 'border-amber-400 shadow-[0_0_24px_rgba(251,191,36,0.75)]'
      : frameMood === 'error'
      ? 'border-rose-500 shadow-[0_0_24px_rgba(244,63,94,0.75)]'
      : 'border-emerald-400/75';

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quiker Continuous POS Scanner"
      className="fixed inset-0 h-[100dvh] max-h-[100dvh] z-[200] bg-slate-50 dark:bg-[#0B1210] text-slate-900 dark:text-[#E7F0EC] flex flex-col overflow-hidden"
    >
      {/* 1. SCANNER HEADER */}
      <header className="shrink-0 px-3 sm:px-5 py-2 bg-white dark:bg-[#131F1B] border-b border-slate-200 dark:border-[#24352F] flex items-center justify-between gap-2 shadow-2xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleExitScanner}
            aria-label="Back to POS"
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-100 dark:bg-[#1A2A25] hover:bg-slate-200 dark:hover:bg-[#233630] flex items-center justify-center text-slate-700 dark:text-[#E7F0EC] cursor-pointer active:scale-95 transition shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="font-black text-sm sm:text-base text-slate-900 dark:text-white truncate">
                Quiker POS Scanner
              </h2>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border bg-slate-900 dark:bg-[#0D1A16] ${statusPill.cls}`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse motion-reduce:animate-none" />
                {statusPill.label}
              </span>
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-300/70 dark:border-emerald-700/60">
                Continuous scanning
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] truncate">
              {storeName} &bull; {counterName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleSound}
            aria-label={soundEnabled ? 'Mute scanner beep' : 'Enable scanner beep'}
            title={soundEnabled ? 'Scanner Beep: ON' : 'Scanner Beep: OFF'}
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50 dark:bg-[#1A2A25] flex items-center justify-center text-slate-700 dark:text-[#E7F0EC] cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-600" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>
        </div>
      </header>

      {/* 2. RESPONSIVE BODY (Mobile: vertical stacked; Desktop: 2-column POS console locked to viewport height) */}
      <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)] lg:gap-4 lg:p-4 overflow-hidden max-w-7xl w-full mx-auto">
        {/* LEFT SIDE: LIVE CAMERA PREVIEW + MANUAL ENTRY + HARDWARE WEDGE STATUS */}
        <section
          aria-label="Camera and Barcode Input"
          className="shrink-0 lg:col-span-5 lg:h-full lg:min-h-0 flex flex-col bg-white dark:bg-[#131F1B] lg:rounded-2xl border-b lg:border border-slate-200 dark:border-[#24352F] overflow-hidden shadow-2xs"
        >
          {/* Compact on mobile (h-40 sm:h-48) so barcodes never get clipped while Scanned Products + Slide to Billing stay visible! */}
          <div
            onClick={handleCameraTapFocus}
            className="relative bg-slate-950 h-40 sm:h-48 lg:flex-1 lg:min-h-[220px] flex items-center justify-center overflow-hidden cursor-crosshair"
          >
            <video
              ref={videoRef}
              className="w-full h-full object-cover"
              autoPlay
              playsInline
              muted
            />

            {/* Active Detection Reticle */}
            {cameraStatus === 'scanning' && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div
                  className={`w-60 sm:w-64 h-24 sm:h-32 border-2 rounded-2xl relative shadow-[0_0_0_100vmax_rgba(0,0,0,0.45)] overflow-hidden transition-all duration-150 ${reticleBorderClass}`}
                >
                  <div className="absolute inset-0 animate-scanner-sweep motion-reduce:animate-none pointer-events-none">
                    <div className="w-full h-0.5 bg-gradient-to-r from-transparent via-emerald-300 to-transparent shadow-[0_0_12px_#10b981]" />
                  </div>
                  <div className="absolute top-1 inset-x-0 text-center px-1">
                    <span className="px-2 py-0.5 rounded-full bg-black/75 text-[10px] font-bold text-white tracking-wide inline-block">
                      Hold 15cm away &bull; Tap screen to focus
                    </span>
                  </div>
                </div>
              </div>
            )}

            <CameraFocusOverlayControls
              isActive={cameraStatus === 'scanning'}
              focusPoint={tapFocusPoint}
              zoom={cameraZoom}
              rearCameraCount={facingMode === 'environment' ? rearCameras.length : 0}
              onRefocus={handleManualRefocus}
              onSelectZoom={(z) => void handleSelectZoom(z)}
              onCycleRearLens={handleCycleRearLens}
              onNativeMlkitScan={isNativePlatform() ? () => void handleNativeMlkitScan() : undefined}
            />

            {/* Top Floating Viewfinder Controls */}
            <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-20" onClick={(e) => e.stopPropagation()}>
              {hasTorch && cameraStatus === 'scanning' && (
                <button
                  type="button"
                  onClick={() => void toggleTorch()}
                  aria-label="Toggle flashlight"
                  className={`p-2 rounded-xl border text-xs font-bold shadow-md cursor-pointer ${
                    torchEnabled
                      ? 'bg-amber-400 text-slate-900 border-amber-300'
                      : 'bg-black/65 text-white border-white/20 hover:bg-black/80'
                  }`}
                >
                  <Flashlight className="w-4 h-4" />
                </button>
              )}
              {cameraStatus === 'scanning' && (
                <button
                  type="button"
                  onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                  aria-label="Switch camera"
                  className="p-2 rounded-xl bg-black/65 hover:bg-black/80 text-white border border-white/20 shadow-md cursor-pointer"
                >
                  <SwitchCamera className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Starting State */}
            {cameraStatus === 'starting' && (
              <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center text-white gap-2 z-10">
                <RefreshCw className="w-6 h-6 text-emerald-400 animate-spin" />
                <p className="text-xs font-bold">Starting continuous POS camera...</p>
              </div>
            )}

            {/* Camera Error / Permission Denied / Unavailable Fallback */}
            {(cameraStatus === 'unavailable' || cameraStatus === 'permission_denied') && (
              <div className="absolute inset-0 bg-slate-950/92 p-4 flex flex-col items-center justify-center text-center text-white gap-2.5 z-10">
                <Camera className="w-7 h-7 text-amber-400" />
                <p className="text-xs text-slate-200 max-w-xs leading-snug">{cameraError}</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {needsHttpsUpgrade && typeof window !== 'undefined' ? (
                    <a
                      href={window.location.href.replace(/^http:/i, 'https:')}
                      className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>Open HTTPS</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>Retry Camera</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Photo</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Manual Barcode Entry & Hardware Scanner Bar */}
          <div className="p-2.5 sm:p-3 bg-slate-50 dark:bg-[#16231E] border-t border-slate-200 dark:border-[#24352F] space-y-2">
            <form onSubmit={handleManualSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                inputMode="text"
                value={manualBarcode}
                onChange={(e) => setManualBarcode(e.target.value)}
                placeholder="Type / scan barcode & press Enter..."
                aria-label="Enter barcode manually"
                className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white dark:bg-[#131F1B] border border-slate-300 dark:border-[#24352F] text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <label
                title="Scan barcode from photo"
                className="h-10 px-3 rounded-xl bg-slate-200 dark:bg-[#1E2E28] hover:bg-slate-300 dark:hover:bg-[#273B34] text-slate-800 dark:text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Camera className="w-4 h-4" />
                <span className="hidden sm:inline">Photo</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={handlePhotoUpload}
                />
              </label>
              <button
                type="submit"
                disabled={!manualBarcode.trim() || isLookingUpOnline}
                className="h-10 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                {isLookingUpOnline ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span>Add</span>
              </button>
            </form>

            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#8FA69C]">
              <span className="inline-flex items-center gap-1">
                <Keyboard className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>USB / Bluetooth barcode gun supported</span>
              </span>
              {feedback?.barcode && validateBarcode(feedback.barcode).isValid && (
                <span className="font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                  GS1 Valid
                </span>
              )}
            </div>
          </div>
        </section>

        {/* RIGHT SIDE: SCAN FEEDBACK + LIVE SCANNED LIST + STICKY SUMMARY + SLIDE TO BILLING */}
        <section
          aria-label="Scanned Products and Slide to Billing"
          className="flex-1 min-h-0 lg:h-full lg:col-span-7 flex flex-col bg-white dark:bg-[#131F1B] lg:rounded-2xl lg:border border-slate-200 dark:border-[#24352F] overflow-hidden shadow-2xs"
        >
          {/* Single Non-Spamming Live Feedback Banner */}
          {feedback && (
            <div
              role="status"
              aria-live="polite"
              className={`shrink-0 mx-3 mt-2.5 px-3 py-2 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                feedback.kind === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/45 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                  : feedback.kind === 'unknown' || feedback.kind === 'catalogue_zero_stock'
                  ? 'bg-amber-50 dark:bg-amber-950/45 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                  : 'bg-rose-50 dark:bg-rose-950/45 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {feedback.kind === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span className="font-bold truncate">{feedback.message}</span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {feedback.kind === 'unknown' && feedback.barcode && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        reArmTrackerRef.current.reArmNow();
                        void processScannedBarcode(feedback.barcode, { bypassReArm: true });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#131F1B] border border-amber-300 dark:border-amber-700 text-[11px] font-bold cursor-pointer"
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleExitScanner();
                        onRequestManualSearch(feedback.barcode);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#131F1B] border border-slate-300 dark:border-[#24352F] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Search className="w-3 h-3" />
                      <span>Search</span>
                    </button>
                    {canQuickRegisterProduct && (
                      <button
                        type="button"
                        onClick={() => {
                          handleExitScanner();
                          onRequestQuickRegister(feedback.barcode);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <PlusCircle className="w-3 h-3" />
                        <span>Add Product</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* List Header */}
          <div className="shrink-0 px-3.5 py-2 border-b border-slate-100 dark:border-[#24352F] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShoppingCart className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                Scanned Products
              </h3>
            </div>
            <span className="text-[11px] font-bold text-slate-500 dark:text-[#8FA69C] tabular-nums">
              {summary.uniqueProducts} unique &middot; {summary.totalUnits} {summary.totalUnits === 1 ? 'unit' : 'units'}
            </span>
          </div>

          {/* Scrollable List of ALL Scanned Products */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 sm:p-3 space-y-2">
            {cart.length === 0 ? (
              <div className="h-full min-h-[88px] flex flex-col items-center justify-center text-center p-4 text-slate-400 dark:text-[#8FA69C]">
                <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-[#1A2A25] flex items-center justify-center mb-1.5">
                  <Barcode className="w-5 h-5 text-emerald-600/70" />
                </div>
                <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300">
                  Ready to scan customer products
                </p>
                <p className="text-[11px] mt-0.5 max-w-xs">
                  Scanner stays active after every scan until you Slide to Billing.
                </p>
              </div>
            ) : (
              cart.map((item) => {
                const meta = productMetaById.get(item.product_id);
                const prod = meta?.product;
                const availableStock = meta?.availableStock;
                const isRecent =
                  lastScannedProductId === item.product_id && Date.now() - lastScannedAt < 2500;
                const atStockMax =
                  typeof availableStock === 'number' && item.quantity >= availableStock;

                return (
                  <div
                    key={item.product_id}
                    ref={(el) => {
                      if (el) lastRowRefs.current.set(item.product_id, el);
                      else lastRowRefs.current.delete(item.product_id);
                    }}
                    className={`p-2.5 rounded-2xl border transition-all flex items-center gap-2.5 ${
                      isRecent
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-500 ring-2 ring-emerald-500/30 shadow-sm'
                        : 'bg-slate-50/90 dark:bg-[#1A2A25] border-slate-200/80 dark:border-[#24352F]'
                    }`}
                  >
                    {/* Product Photograph (Lazy Loaded + Clean Fallback) */}
                    <div className="w-12 h-12 rounded-xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] overflow-hidden shrink-0">
                      <ProductImage
                        src={prod?.image_url}
                        alt={item.product_name}
                        category={prod?.category}
                        fill
                      />
                    </div>

                    {/* Product Details */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                          {item.product_name}
                        </h4>
                        {prod?.brand && (
                          <span className="px-1.5 py-0.2 rounded bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] text-[10px] font-semibold text-slate-600 dark:text-[#8FA69C]">
                            {prod.brand}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500 dark:text-[#8FA69C] mt-0.5">
                        {prod?.barcode && <span className="font-mono">{prod.barcode}</span>}
                        <span>
                          ₹{item.unit_price} / {item.unit}
                        </span>
                        {typeof availableStock === 'number' && (
                          <span
                            className={`font-semibold ${
                              availableStock <= (prod?.min_stock_alert ?? 5)
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {availableStock} in stock
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Quantity Stepper + Editable Qty + Line Total + Remove */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="flex items-center bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] rounded-xl p-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateCartQuantity(item.product_id, Number((item.quantity - 1).toFixed(2)))
                          }
                          aria-label={`Decrease quantity for ${item.product_name}`}
                          className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-[#1A2A25] text-slate-700 dark:text-[#E7F0EC] cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          max={availableStock}
                          value={item.quantity}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (Number.isNaN(val)) return;
                            const capped =
                              typeof availableStock === 'number' ? Math.min(availableStock, val) : val;
                            onUpdateCartQuantity(item.product_id, capped);
                          }}
                          aria-label={`Quantity for ${item.product_name}`}
                          className="w-10 text-center text-xs font-black text-slate-900 dark:text-white bg-transparent focus:outline-none tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={atStockMax}
                          onClick={() =>
                            onUpdateCartQuantity(item.product_id, Number((item.quantity + 1).toFixed(2)))
                          }
                          aria-label={`Increase quantity for ${item.product_name}`}
                          className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-[#1A2A25] text-slate-700 dark:text-[#E7F0EC] disabled:opacity-35 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="w-16 text-right font-black text-xs sm:text-sm text-slate-900 dark:text-white tabular-nums">
                        ₹{item.total_price.toLocaleString('en-IN')}
                      </div>

                      <button
                        type="button"
                        onClick={() => onRemoveFromCart(item.product_id)}
                        aria-label={`Remove ${item.product_name}`}
                        title="Remove product"
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* STICKY LIVE CART SUMMARY + SLIDE TO BILLING (Appears as soon as a product is scanned for billing) */}
          {cart.length > 0 && (
            <div className="shrink-0 p-2.5 sm:p-3.5 bg-slate-50/95 dark:bg-[#16231E] border-t border-slate-200 dark:border-[#24352F] space-y-2.5 animate-fadeIn">
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F]">
                  <span className="text-[10px] text-slate-500 dark:text-[#8FA69C] block leading-tight">Products</span>
                  <strong className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                    {summary.uniqueProducts}
                  </strong>
                </div>
                <div className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F]">
                  <span className="text-[10px] text-slate-500 dark:text-[#8FA69C] block leading-tight">Total units</span>
                  <strong className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                    {summary.totalUnits}
                  </strong>
                </div>
                <div className="px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700/60">
                  <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 block leading-tight">
                    Cart total
                  </span>
                  <strong className="text-sm font-black text-emerald-800 dark:text-emerald-300 tabular-nums">
                    ₹{summary.netPayable.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                  </strong>
                </div>
              </div>

              <SlideToBillingControl
                disabled={false}
                itemCount={cart.length}
                netPayable={summary.netPayable}
                onComplete={handleSlideToBillingFinish}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
