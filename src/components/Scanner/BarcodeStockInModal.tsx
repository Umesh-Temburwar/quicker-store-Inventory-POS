import React, { useState, useEffect, useRef } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import {
  createBarcodeReader,
  decodeVideoSingleStep,
  decodeImageMultiAngle,
  detectWithNativeBarcodeDetector,
  isNativeBarcodeDetectorSupported,
  BarcodeConfirmationTracker
} from '../../utils/barcodeScannerEngine';
import { performBarcodeOcrFallback } from '../../utils/barcodeOcrFallback';
import { validateBarcode, BarcodeValidationResult } from '../../utils/barcodeChecksum';
import { useStore } from '../../context/StoreContext';
import { useLanguage } from '../../context/LanguageContext';
import { useUserCategories } from '../../utils/userCategories';
import { Product, ProductCategory, ProductUnit } from '../../types';
import { playBeepSound, playSuccessChime, unlockAudioFeedback } from '../../utils/audioUtils';
import { supabase } from '../../lib/supabase';
import {
  formatBarcodeSourceLabel,
  getBarcodeCandidates,
  normalizeBarcodeInput,
  productBelongsToBarcode,
  searchProductByBarcodeOnline
} from '../../lib/barcodeService';
import {
  lookupAutomotivePart,
  type AutomotiveProductResponse,
} from '../../lib/automotiveService';
import {
  isNativePlatform,
  requestNativeCameraPermission,
  scanBarcodeWithNativeMlkit,
} from '../../services/capacitorService';
import { useHardwareBarcodeScanner } from '../../hooks/useHardwareBarcodeScanner';
import { CameraFocusOverlayControls } from './CameraFocusOverlayControls';
import {
  acquireBarcodeCameraStream,
  optimizeTrackForBarcode,
  setTrackZoom,
  triggerTapToFocus,
  type CameraZoomState,
} from '../../utils/cameraFocusUtils';
import {
  isSpeechRecognitionSupported,
  processVoiceTranscript,
  startMobileVoiceRecognition,
  MobileVoiceController,
  VoiceLanguage
} from '../../lib/voiceProductRecognizer';
import {
  Camera,
  X,
  Barcode,
  Search,
  CheckCircle2,
  AlertCircle,
  PackagePlus,
  PlusCircle,
  Layers,
  Calendar,
  DollarSign,
  Truck,
  RotateCcw,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  Tag,
  Video,
  SwitchCamera,
  Flashlight,
  RefreshCw,
  Mic
} from 'lucide-react';

interface BarcodeStockInModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (product: Product, batchNo: string, qtyAdded: number) => void;
  initialBarcode?: string;
  initialProduct?: Product | null;
  forceRegisterNew?: boolean;
}

export const BarcodeStockInModal: React.FC<BarcodeStockInModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialBarcode,
  initialProduct,
  forceRegisterNew = false,
}) => {
  const { products, addProduct, addBatch, adoptCatalogueProduct, publishProductToCatalogue } = useStore();
  const { language, tr, getProductDisplayName } = useLanguage();
  const { categories: userCategories, defaultCategory } = useUserCategories();

  // Step 1: Scan | Step 2: Register New (if not found) | Step 3: Enter Stock Details | Step 4: Confirm Summary | Step 5: Success
  const [step, setStep] = useState<'scan' | 'register' | 'details' | 'confirm' | 'success'>('scan');

  // Scanner state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const codeReaderRef = useRef<BrowserMultiFormatReader | null>(null);
  const scannerControlsRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraSessionRef = useRef(0);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [isScanningCamera, setIsScanningCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [selectedRearDeviceId, setSelectedRearDeviceId] = useState<string | null>(null);
  const [rearCameras, setRearCameras] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [cameraZoom, setCameraZoom] = useState<CameraZoomState | null>(null);
  const [tapFocusPoint, setTapFocusPoint] = useState<{ xPct: number; yPct: number; key: number } | null>(null);
  const tapFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hasTorch, setHasTorch] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [diagnosticsLogs, setDiagnosticsLogs] = useState<string[]>([]);
  const [isOcrRunning, setIsOcrRunning] = useState(false);
  const [showOcrButton, setShowOcrButton] = useState(true);
  const [scanTarget, setScanTarget] = useState<'barcode' | 'numbers'>('barcode');
  const [validationResult, setValidationResult] = useState<BarcodeValidationResult | null>(null);
  const [matchedSource, setMatchedSource] = useState<'product_barcodes' | 'products' | 'rpc' | 'local' | 'catalogue' | null>(null);
  const [automotiveMatch, setAutomotiveMatch] = useState<AutomotiveProductResponse | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);

  // Debounced auto-search when user types complete GTIN-8/12/13/14 digits (prevents cutting off EAN-13 at digit 12)
  useEffect(() => {
    if (!isOpen || step !== 'scan') return;
    const clean = normalizeBarcodeInput(barcodeInput);
    if (!/^\d+$/.test(clean) || ![8, 12, 13, 14].includes(clean.length)) return;
    const timer = setTimeout(() => {
      playBeepSound();
      void lookupBarcode(clean);
    }, 450);
    return () => clearTimeout(timer);
  }, [barcodeInput, step, isOpen]);

  // Matched / Selected Product
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  // New Product Registration Form (Catalogue only, stock = 0)
  const [newProdName, setNewProdName] = useState('');
  const [newProdBrand, setNewProdBrand] = useState('Quiker ERP');
  const [newProdCategory, setNewProdCategory] = useState<ProductCategory>(defaultCategory);
  const [newProdUnit, setNewProdUnit] = useState<ProductUnit>('Piece');
  const [newProdPackSize, setNewProdPackSize] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);
  /** PHASE 110 — outcome of publishing this barcode to the shared STATE catalogue. */
  const [cataloguePublishStatus, setCataloguePublishStatus] = useState<'idle' | 'published' | 'queued'>('idle');

  const handleNewProdNameChange = (val: string) => {
    setNewProdName(val);
  };

  // English-only Voice-to-Text Recognition for Barcode Product Registration
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [voiceLiveTranscript, setVoiceLiveTranscript] = useState('');
  const [voiceErrorMsg, setVoiceErrorMsg] = useState<string | null>(null);
  const voiceLang: VoiceLanguage = 'en-IN';
  const voiceControllerRef = useRef<MobileVoiceController | null>(null);
  const voiceSessionSeqRef = useRef<number>(0);

  // Stop voice recognition cleanly when modal closes or step changes
  useEffect(() => {
    if (!isOpen || step !== 'register') {
      if (voiceControllerRef.current) {
        voiceControllerRef.current.abort();
        voiceControllerRef.current = null;
      }
      setIsVoiceListening(false);
      setVoiceLiveTranscript('');
      setVoiceErrorMsg(null);
    }
    return () => {
      if (voiceControllerRef.current) {
        voiceControllerRef.current.abort();
        voiceControllerRef.current = null;
      }
    };
  }, [isOpen, step]);

  const handleBarcodeVoiceClick = () => {
    if (isVoiceListening) {
      if (voiceControllerRef.current) {
        voiceControllerRef.current.stop();
        voiceControllerRef.current = null;
      }
      setIsVoiceListening(false);
      return;
    }

    // Release active input focus on mobile so soft keyboard doesn't fight OS voice capture
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    // Ensure camera stream is fully stopped so mobile audio/media resources are completely free
    stopCamera();

    setVoiceErrorMsg(null);
    setVoiceLiveTranscript('');
    const seqId = ++voiceSessionSeqRef.current;

    const controller = startMobileVoiceRecognition({
      lang: voiceLang,
      uiLang: language === 'mr' ? 'mr' : language === 'hi' ? 'hi' : 'en',
      onStart: () => {
        setIsVoiceListening(true);
      },
      onInterim: (raw, processed) => {
        if (voiceSessionSeqRef.current !== seqId) return;
        setVoiceLiveTranscript(raw);
        if (processed.englishName) {
          setNewProdName(processed.englishName);
          if (processed.detectedBrand) setNewProdBrand(processed.detectedBrand);
          if (processed.detectedCategory) {
            const matched = userCategories.find(
              (c) => c.id.toLowerCase() === processed.detectedCategory!.toLowerCase()
            );
            if (matched) setNewProdCategory(matched.id);
          }
          if (processed.detectedUnit) setNewProdUnit(processed.detectedUnit);
          if (processed.packSize) setNewProdPackSize(processed.packSize);
        }
      },
      onFinal: async (raw, processed) => {
        if (voiceSessionSeqRef.current !== seqId) return;
        setVoiceLiveTranscript(raw);
        if (processed.englishName) {
          setNewProdName(processed.englishName);
          if (processed.detectedBrand) setNewProdBrand(processed.detectedBrand);
          if (processed.detectedCategory) {
            const matched = userCategories.find(
              (c) => c.id.toLowerCase() === processed.detectedCategory!.toLowerCase()
            );
            if (matched) setNewProdCategory(matched.id);
          }
          if (processed.detectedUnit) setNewProdUnit(processed.detectedUnit);
          if (processed.packSize) setNewProdPackSize(processed.packSize);
        }
        playSuccessChime();
        try {
          const enriched = await processVoiceTranscript(raw, voiceLang);
          if (voiceSessionSeqRef.current === seqId && enriched.englishName) {
            setNewProdName(enriched.englishName);
          }
        } catch {
          // Synchronous result already applied
        }
      },
      onError: (_code, message) => {
        if (voiceSessionSeqRef.current !== seqId) return;
        setIsVoiceListening(false);
        setVoiceErrorMsg(message);
      },
      onEnd: () => {
        if (voiceSessionSeqRef.current !== seqId) return;
        voiceControllerRef.current = null;
        setIsVoiceListening(false);
      }
    });

    if (controller) {
      voiceControllerRef.current = controller;
      setIsVoiceListening(true);
    }
  };

  // Stock Inward Form
  const [quantity, setQuantity] = useState<number | ''>('');
  const [purchasePrice, setPurchasePrice] = useState<number | ''>('');
  const [sellingPrice, setSellingPrice] = useState<number | ''>('');
  const [batchNo, setBatchNo] = useState('');
  const [mfgDate, setMfgDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [expiryDate, setExpiryDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().split('T')[0];
  });
  const [supplierName, setSupplierName] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Success summary info
  const [lastStockInResult, setLastStockInResult] = useState<{
    productName: string;
    barcode: string;
    batchNo: string;
    qtyAdded: number;
    newTotalStock: number;
  } | null>(null);

  // Auto-generate unique batch number
  const generateBatchNumber = () => {
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `LOT-${today}-${rand}`;
  };

  // Reset modal state
  const resetAll = () => {
    setStep('scan');
    setBarcodeInput('');
    setSelectedProduct(null);
    setNewProdName('');
    setNewProdBrand('Quiker ERP');
    setNewProdCategory(defaultCategory);
    setQuantity('');
    setPurchasePrice('');
    setSellingPrice('');
    setBatchNo(generateBatchNumber());
    setSupplierName('');
    setNotes('');
    setErrorMessage(null);
    setCameraError(null);
    setIsSubmitting(false);
    setIsRegistering(false);
    setIsLookingUp(false);
    setMatchedSource(null);
    setValidationResult(null);
    setCataloguePublishStatus('idle');
  };

  const stopCamera = () => {
    cameraSessionRef.current += 1;
    try {
      if (scannerControlsRef.current) {
        scannerControlsRef.current.stop();
        scannerControlsRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    } catch (e) {
      console.warn('stopCamera error:', e);
    }
    setIsStartingCamera(false);
    setIsScanningCamera(false);
    setTorchEnabled(false);
  };

  const startCamera = async () => {
    unlockAudioFeedback();
    stopCamera();
    const sessionId = ++cameraSessionRef.current;
    setIsStartingCamera(true);
    setIsScanningCamera(false);
    setCameraError(null);

    // Wait briefly for DOM to attach video ref if needed
    let videoElement = videoRef.current;
    let attempts = 0;
    while (!videoElement && attempts < 15) {
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      if (sessionId !== cameraSessionRef.current) return;
      videoElement = videoRef.current;
      attempts++;
    }

    if (!videoElement) {
      if (sessionId !== cameraSessionRef.current) return;
      setCameraError('Could not initialize camera preview. Please tap "Try Again" or use the Photo button below.');
      setIsStartingCamera(false);
      setIsScanningCamera(false);
      return;
    }

    const diag: string[] = [];
    const logD = (msg: string) => {
      diag.push(msg);
    };

    try {
      // Check for WebRTC Secure Context (Mobile Chrome blocks getUserMedia on plain HTTP over LAN IP)
      const isSecure = typeof window !== 'undefined'
        ? (window.isSecureContext ?? (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'))
        : true;

      logD(`Origin: ${typeof window !== 'undefined' ? window.location.origin : ''} (${isSecure ? 'Secure Context' : 'Insecure Context'})`);
      logD(`MediaDevices API: ${Boolean(navigator?.mediaDevices)}, getUserMedia: ${Boolean(navigator?.mediaDevices?.getUserMedia)}`);

      if (!isSecure && (!navigator?.mediaDevices || !navigator?.mediaDevices?.getUserMedia)) {
        logD('Insecure context without getUserMedia. Falling back to native camera.');
        setDiagnosticsLogs([...diag]);
        setCameraError('Live camera requires HTTPS on mobile browsers. Use the Photo button below to scan with your phone camera.');
        setIsStartingCamera(false);
        setIsScanningCamera(false);
        return;
      }

      // Ensure native camera permissions upfront on Android / iOS
      await requestNativeCameraPermission();

      if (!navigator?.mediaDevices?.getUserMedia) {
        throw new Error('Camera API is not supported in this browser environment');
      }

      const stream = await acquireBarcodeCameraStream(
        facingMode,
        facingMode === 'environment' ? selectedRearDeviceId : null
      );

      // Guard against modal closing or camera switching while getUserMedia was pending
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
      await videoElement.play().catch(e => console.warn('Video play warning:', e));

      // Wait briefly for video dimensions so canvas can capture valid frames
      if (videoElement.videoWidth === 0) {
        await new Promise<void>(resolve => {
          const onLoaded = () => {
            videoElement.removeEventListener('loadedmetadata', onLoaded);
            resolve();
          };
          videoElement.addEventListener('loadedmetadata', onLoaded);
          setTimeout(resolve, 600);
        });
      }

      const track = stream.getVideoTracks()[0];
      const focusCaps = await optimizeTrackForBarcode(track, 1.0);
      if (sessionId !== cameraSessionRef.current) return;
      setHasTorch(focusCaps.hasTorch);
      setCameraZoom(focusCaps.zoom);
      setRearCameras(focusCaps.rearCameras);

      // 2. Smooth Non-Blocking Time-Sliced Scanner Loop (Zero Main-Thread Hang)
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
      const tracker = new BarcodeConfirmationTracker();

      const ocrTimer = setTimeout(() => {
        if (isLoopRunning) {
          setShowOcrButton(true);
        }
      }, 1500);

      const stopLoop = () => {
        isLoopRunning = false;
        clearTimeout(ocrTimer);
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
        if (!isLoopRunning) return;
        if (!videoElement || videoElement.readyState < 2 || videoElement.videoWidth === 0) {
          scheduleNextTick(120);
          return;
        }

        try {
          tickCounter++;

          // 1. Hardware-Accelerated Native BarcodeDetector (async on GPU/NPU, < 15ms)
          if (hasNativeDetector) {
            const nativeCode = await detectWithNativeBarcodeDetector(videoElement);
            if (nativeCode && isLoopRunning) {
              const confirmed = tracker.evaluateCandidate(nativeCode);
              if (confirmed && isLoopRunning) {
                stopLoop();
                handleBarcodeDetected(confirmed.text);
                return;
              }
            }
          }

          // 2. Time-Sliced Single-Pass ZXing Fallback (runs every 2nd tick alongside native detector)
          const shouldRunZxing = !hasNativeDetector || tickCounter % 2 === 0;
          if (shouldRunZxing && scanCtx && isLoopRunning) {
            const rawText = decodeVideoSingleStep(
              videoElement,
              codeReader,
              scanCanvas,
              scanCtx,
              zxingPassIndex++
            );
            if (rawText && isLoopRunning) {
              const confirmed = tracker.evaluateCandidate(rawText);
              if (confirmed && isLoopRunning) {
                stopLoop();
                handleBarcodeDetected(confirmed.text);
                return;
              }
            }
          }
        } catch {
          // ignore transient frame capture glitches
        }

        scheduleNextTick(hasNativeDetector ? 35 : 50);
      };

      if (sessionId !== cameraSessionRef.current) {
        stopLoop();
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      scannerControlsRef.current = {
        stop: stopLoop
      };

      setIsScanningCamera(true);
      setIsStartingCamera(false);
      setCameraError(null);

      scheduleNextTick(80);
    } catch (err: unknown) {
      if (sessionId !== cameraSessionRef.current) return;
      const errObj = err instanceof Error ? err : { name: 'Error', message: String(err) };
      console.error('Camera access error:', err);
      logD(`Camera Error: [${errObj.name || 'Error'}] ${errObj.message || ''}`);
      setDiagnosticsLogs([...diag]);
      const isPermissionDenied = errObj.name === 'NotAllowedError' || errObj.message?.includes('Permission');
      setCameraError(
        isPermissionDenied
          ? 'Camera permission denied. Please allow camera access in your browser settings and tap Try Again.'
          : `Could not start camera (${errObj.name || 'Error'}). Tap Try Again or use the Photo button below.`
      );
      setIsStartingCamera(false);
      setIsScanningCamera(false);
    }
  };

  const toggleTorch = async () => {
    try {
      const next = !torchEnabled;
      if (scannerControlsRef.current?.switchTorch) {
        await scannerControlsRef.current.switchTorch(next);
        setTorchEnabled(next);
      } else if (streamRef.current) {
        const track = streamRef.current.getVideoTracks()[0];
        await track.applyConstraints({
          advanced: [{ torch: next } as any]
        });
        setTorchEnabled(next);
      }
    } catch (e) {
      console.warn('Torch toggle error:', e);
    }
  };

  const toggleFacingMode = () => {
    setSelectedRearDeviceId(null);
    setFacingMode(prev => (prev === 'environment' ? 'user' : 'environment'));
  };

  const showFocusPulseAt = (xPct: number, yPct: number) => {
    if (tapFocusTimerRef.current) clearTimeout(tapFocusTimerRef.current);
    setTapFocusPoint({ xPct, yPct, key: Date.now() });
    tapFocusTimerRef.current = setTimeout(() => setTapFocusPoint(null), 850);
  };

  const handleCameraTapFocus = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isScanningCamera) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xRatio = (e.clientX - rect.left) / rect.width;
    const yRatio = (e.clientY - rect.top) / rect.height;
    showFocusPulseAt(xRatio * 100, yRatio * 100);
    const track = streamRef.current?.getVideoTracks()?.[0];
    void triggerTapToFocus(track, xRatio, yRatio);
  };

  const handleManualRefocus = () => {
    if (!isScanningCamera) return;
    showFocusPulseAt(50, 50);
    const track = streamRef.current?.getVideoTracks()?.[0];
    void triggerTapToFocus(track, 0.5, 0.5);
  };

  const handleSelectZoom = async (nextZoom: number) => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    const applied = await setTrackZoom(track, nextZoom);
    if (applied !== null) {
      setCameraZoom((prev) => (prev ? { ...prev, current: applied } : prev));
    }
  };

  const handleCycleRearLens = () => {
    if (rearCameras.length <= 1) return;
    const currentId =
      selectedRearDeviceId || streamRef.current?.getVideoTracks()?.[0]?.getSettings?.().deviceId;
    const idx = rearCameras.findIndex((c) => c.deviceId === currentId);
    const nextCam = rearCameras[(idx + 1) % rearCameras.length];
    if (nextCam) setSelectedRearDeviceId(nextCam.deviceId);
  };

  const handleNativeMlkitScan = async () => {
    if (!isNativePlatform()) return;
    unlockAudioFeedback();
    stopCamera();
    const res = await scanBarcodeWithNativeMlkit();
    if (res.ok && res.barcode) {
      handleBarcodeDetected(res.barcode);
      return;
    }
    if (res.error && !res.cancelled) {
      setErrorMessage(res.error);
    }
    if (isOpen && step === 'scan') {
      void startCamera();
    }
  };

  // AI OCR Fallback for damaged or scratched barcode labels
  const handleTriggerOcr = async () => {
    unlockAudioFeedback();
    if (!videoRef.current || isOcrRunning) return;
    setIsOcrRunning(true);
    try {
      const mode = scanTarget === 'numbers' ? 'strip' : 'full';
      const ocrRes = await performBarcodeOcrFallback(videoRef.current, mode);
      if (ocrRes.found && ocrRes.barcode) {
        if (scannerControlsRef.current) {
          scannerControlsRef.current.stop();
        }
        handleBarcodeDetected(ocrRes.barcode);
      } else {
        alert(
          tr(
            'Could not read digits. Please type the barcode number below.',
            'संख्या पहचानी नहीं जा सकी। कृपया नीचे बारकोड नंबर टाइप करें।',
            'संख्या वाचता आली नाही. कृपया खाली बारकोड नंबर टाईप करा.'
          )
        );
      }
    } catch (err) {
      console.warn('OCR error:', err);
    } finally {
      setIsOcrRunning(false);
    }
  };

  useEffect(() => {
    const shouldSkipCamera = Boolean(initialProduct || (initialBarcode && initialBarcode.trim()));
    if (isOpen && step === 'scan' && !shouldSkipCamera) {
      setShowOcrButton(true);
      setCameraError(null);
      void startCamera();
    } else {
      stopCamera();
    }
    return () => {
      if (tapFocusTimerRef.current) clearTimeout(tapFocusTimerRef.current);
      stopCamera();
    };
  }, [isOpen, step, facingMode, selectedRearDeviceId, initialProduct, initialBarcode, forceRegisterNew]);

  useHardwareBarcodeScanner({
    enabled: isOpen && step === 'scan' && !isLookingUp,
    capture: true,
    onScan: (code) => {
      unlockAudioFeedback();
      handleBarcodeDetected(code);
    },
  });

  const handleBarcodeDetected = (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    playBeepSound();
    setBarcodeInput(clean);

    const val = validateBarcode(clean);
    setValidationResult(val);

    lookupBarcode(clean);
  };

  // Lookup barcode in shop inventory & state shared catalogue database
  const lookupBarcode = async (code: string) => {
    setErrorMessage(null);
    const clean = normalizeBarcodeInput(code);
    if (!clean) return;

    // 1. Check local StoreContext first with full GTIN-8/12/13/14 normalization
    const candidates = getBarcodeCandidates(clean);
    const localMatch = products.find(
      (p) => productBelongsToBarcode(p.barcode, candidates) || p.id === clean
    );

    if (localMatch) {
      setMatchedSource('local');
      setAutomotiveMatch(null);
      void lookupAutomotivePart({ barcode: clean })
        .then((autoRes) => {
          if (autoRes.found && autoRes.product) {
            setAutomotiveMatch(autoRes.product);
          }
        })
        .catch(() => {});
      proceedWithProduct(localMatch);
      return;
    }

    // 2. Query online database (product_barcodes, products, fn_lookup_global_product, catalogue, external universal engine)
    setIsLookingUp(true);
    setAutomotiveMatch(null);
    let extractedGs1: { batchNo?: string; expiryDate?: string; mfgDate?: string; gtin?: string } | null = null;
    try {
      const result = await searchProductByBarcodeOnline(clean);
      if (result.gs1Data) {
        extractedGs1 = result.gs1Data;
        if (result.barcode) setBarcodeInput(result.barcode);
      }
      if (result.found && result.product) {
        setMatchedSource(result.source);
        void lookupAutomotivePart({ barcode: clean })
          .then((autoRes) => {
            if (autoRes.found && autoRes.product) {
              setAutomotiveMatch(autoRes.product);
            }
          })
          .catch(() => {});
        proceedWithProduct(result.product, extractedGs1);
        return;
      }

      // 3. Fallback: check specialized Automotive Spare Parts Barcode Engine (OEM / MPN / fitment)
      const autoRes = await lookupAutomotivePart({ barcode: clean }).catch(() => null);
      if (autoRes?.found && autoRes.product) {
        setAutomotiveMatch(autoRes.product);
        setMatchedSource('catalogue');
        proceedWithProduct(
          {
            id: `auto-${Date.now()}`,
            name: autoRes.product.product_name,
            brand: autoRes.product.brand || autoRes.product.manufacturer || '',
            category: autoRes.product.category || defaultCategory,
            unit: 'Piece',
            purchase_price: 0,
            selling_price: 0,
            stock_quantity: 0,
            min_stock_threshold: 2,
            barcode: autoRes.product.barcode || clean,
            image_url: autoRes.product.image_url || undefined,
            source: autoRes.product.source,
            image_attribution: autoRes.product.source_license,
            is_active: true,
            created_at: new Date().toISOString(),
          },
          extractedGs1
        );
        return;
      }
    } catch (e) {
      console.warn('Online barcode lookup failed:', e);
    } finally {
      setIsLookingUp(false);
    }

    setMatchedSource(null);
    // Not found -> Step 2: Register product
    stopCamera();
    if (extractedGs1?.batchNo) setBatchNo(extractedGs1.batchNo);
    if (extractedGs1?.expiryDate) setExpiryDate(extractedGs1.expiryDate);
    if (extractedGs1?.mfgDate) setMfgDate(extractedGs1.mfgDate);
    setStep('register');
    setNewProdName('');
  };

  const proceedWithProduct = (
    product: Product,
    gs1Meta?: { batchNo?: string; expiryDate?: string; mfgDate?: string } | null
  ) => {
    stopCamera();
    setSelectedProduct(product);
    setPurchasePrice(product.purchase_price > 0 ? product.purchase_price : '');
    setSellingPrice(product.selling_price > 0 ? product.selling_price : '');
    setQuantity((prev) => (prev === '' || Number(prev) <= 0 ? 10 : prev));
    setBatchNo(gs1Meta?.batchNo || generateBatchNumber());
    if (gs1Meta?.expiryDate) setExpiryDate(gs1Meta.expiryDate);
    if (gs1Meta?.mfgDate) setMfgDate(gs1Meta.mfgDate);
    setStep('details');
  };

  // Auto-fill from props if initial product or initial barcode was provided
  useEffect(() => {
    if (isOpen) {
      if (initialProduct) {
        proceedWithProduct(initialProduct);
      } else if (initialBarcode && initialBarcode.trim()) {
        const clean = initialBarcode.trim();
        setBarcodeInput(clean);
        setValidationResult(validateBarcode(clean));
        if (forceRegisterNew) {
          // Redirected directly from top search scanner for an unknown barcode -> open New Product Name entry step immediately
          stopCamera();
          setMatchedSource(null);
          setSelectedProduct(null);
          setErrorMessage(null);
          setNewProdName('');
          setBatchNo(generateBatchNumber());
          setStep('register');
        } else {
          lookupBarcode(clean);
        }
      } else {
        resetAll();
      }
    } else {
      stopCamera();
    }
  }, [isOpen, initialProduct, initialBarcode, forceRegisterNew]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    unlockAudioFeedback();
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      img.src = objectUrl;

      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });

      // Try Multi-Angle ZXing Image Decoder (0°, 180°, 90°, 270°)
      const reader = createBarcodeReader();
      const detected = await decodeImageMultiAngle(img, reader);
      if (detected) {
        handleBarcodeDetected(detected);
      } else {
        alert(
          tr(
            'No barcode found in photo. Please take a closer, clearer photo.',
            'फोटो में बारकोड नहीं मिला। कृपया स्पष्ट फोटो लें।',
            'फोटोमध्ये बारकोड सापडला नाही. कृपया जवळून स्पष्ट फोटो काढा.'
          )
        );
      }
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      alert(
        tr(
          'Could not read barcode from photo. Please type the barcode number manually.',
          'फोटो में बारकोड नहीं पढ़ा जा सका। कृपया बारकोड संख्या टाइप करें।',
          'फोटोमध्ये बारकोड वाचता आला नाही. कृपया बारकोड नंबर हाताने टाका.'
        )
      );
    }
  };

  // Quick preset for expiry date
  const setExpiryDaysFromToday = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    setExpiryDate(d.toISOString().split('T')[0]);
  };

  // Handle registering a new product to catalogue & instant database save
  const handleRegisterProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newProdName.trim();
    if (!cleanName) {
      setErrorMessage(tr('Product name is required', 'उत्पाद का नाम आवश्यक है', 'उत्पादनाचे नाव आवश्यक आहे'));
      return;
    }

    setIsRegistering(true);
    setErrorMessage(null);

    const sPrice = typeof sellingPrice === 'number' ? sellingPrice : 0;
    const pPrice = typeof purchasePrice === 'number' ? purchasePrice : (sPrice > 0 ? sPrice * 0.85 : 0);
    const qtyToAdd = typeof quantity === 'number' ? quantity : 0;
    const cleanBc = barcodeInput.trim();

    try {
      // 1. Add product to StoreContext & Supabase products table (English only)
      const createdProd = await addProduct({
        name: cleanName,
        category: newProdCategory || 'Bakery & Extras',
        unit: newProdUnit || 'Piece',
        brand: newProdBrand.trim() || undefined,
        purchase_price: pPrice,
        selling_price: sPrice,
        stock_quantity: qtyToAdd,
        min_stock_alert: 5,
        barcode: cleanBc,
        is_active: true
      });

      // 2. Direct client guarantee for public.product_barcodes
      if (supabase && cleanBc) {
        const bcType = cleanBc.length === 8 ? 'EAN-8' : cleanBc.length === 12 ? 'UPC-A' : cleanBc.length === 14 ? 'GTIN-14' : 'EAN-13';
        try {
          await supabase.from('product_barcodes').upsert([{
            product_id: createdProd.id,
            barcode: cleanBc,
            barcode_type: bcType,
            is_primary: true,
            source: 'STOCK_IN_QUICK_SAVE',
            is_active: true
          }], { onConflict: 'barcode' });
        } catch (bcErr) {
          console.warn('[BarcodeStockIn] product_barcodes upsert:', bcErr);
        }
      }

      // 2.5 PHASE 107 / 110 — publish this unknown barcode to the SHARED STATE catalogue
      //     so authorized businesses in the SAME state can later scan/search it.
      //     `publishProductToCatalogue` retries automatically and queues failures
      //     for later retry (never blocks).
      try {
        const pubRes = await publishProductToCatalogue({
          barcode: cleanBc,
          productName: cleanName,
          brand: newProdBrand.trim() || undefined,
          category: newProdCategory || undefined
        });
        setCataloguePublishStatus(pubRes.published ? 'published' : 'queued');
      } catch (pubErr) {
        console.warn('[BarcodeStockIn] publish to catalogue failed:', pubErr);
        setCataloguePublishStatus('queued');
      }

      // 3. If quantity > 0, create batch
      const finalBatch = generateBatchNumber();
      if (qtyToAdd > 0) {
        try {
          await addBatch({
            product_id: createdProd.id,
            product_name: createdProd.name,
            batch_no: finalBatch,
            mfg_date: new Date().toISOString().split('T')[0],
            expiry_date: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
            qty_received: qtyToAdd,
            qty_remaining: qtyToAdd,
            purchase_price: pPrice,
            selling_price: sPrice,
            notes: 'Registered via Barcode Stock-In'
          }, createdProd);
        } catch (batchErr) {
          console.warn('Batch creation error:', batchErr);
        }
      }

      setLastStockInResult({
        productName: createdProd.name,
        barcode: cleanBc,
        batchNo: finalBatch,
        qtyAdded: qtyToAdd,
        newTotalStock: qtyToAdd
      });

      playSuccessChime();
      if (onSuccess) {
        onSuccess(createdProd, finalBatch, qtyToAdd);
      }

      // Direct to Success screen!
      setStep('success');
    } catch (err: any) {
      console.error('Register product error:', err);
      setErrorMessage(err?.message || tr('Error registering product.', 'उत्पाद पंजीकरण में त्रुटि हुई।', 'उत्पादन नोंदणी करताना त्रुटी आली.'));
    } finally {
      setIsRegistering(false);
    }
  };

  // Step 3 to Step 4: Validate stock inward details
  const handleProceedToConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quantity || Number(quantity) <= 0) {
      setErrorMessage(tr('Please enter a valid quantity (> 0)', 'कृपया वैध मात्रा दर्ज करें (> 0)', 'कृपया वैध नग संख्या टाका (> 0)'));
      return;
    }
    if (!expiryDate) {
      setErrorMessage(tr('Please select an expiry date', 'कृपया समाप्ति तिथि चुनें', 'कृपया एक्सपायरी तारीख निवडा'));
      return;
    }
    setErrorMessage(null);
    setStep('confirm');
  };

  // Step 4: Execute Atomic Stock-In
  const handleConfirmStockIn = async () => {
    if (!selectedProduct || !quantity || Number(quantity) <= 0) return;
    setIsSubmitting(true);
    setErrorMessage(null);

    const qtyToAdd = Number(quantity);
    const pCost = typeof purchasePrice === 'number' ? purchasePrice : (selectedProduct.purchase_price || 0);
    const pPrice = typeof sellingPrice === 'number' ? sellingPrice : (selectedProduct.selling_price || 0);
    const finalBatch = batchNo.trim() || generateBatchNumber();
    const cleanBc = normalizeBarcodeInput(barcodeInput || selectedProduct.barcode || '');

    try {
      // 1. If product came from the shared state catalogue (or isn't yet in this shop),
      //    adopt it into public.products FIRST so addBatch gets a real tenant product_id!
      let targetProduct = selectedProduct;
      const isAlreadyInShop = products.some((p) => p.id === selectedProduct.id);
      if (matchedSource === 'catalogue' || !isAlreadyInShop) {
        const adopted = await adoptCatalogueProduct({
          catalogueProductId: matchedSource === 'catalogue' ? selectedProduct.id : undefined,
          barcode: cleanBc || undefined,
          product: { ...selectedProduct, purchase_price: pCost, selling_price: pPrice },
          purchasePrice: pCost,
          sellingPrice: pPrice,
          unit: selectedProduct.unit
        });
        if (!adopted) {
          throw new Error('Could not add this product to your shop before stocking in. Please try again.');
        }
        targetProduct = adopted;
      }

      // 2. Sync frontend StoreContext & Supabase batch + stock_quantity atomically
      await addBatch({
        product_id: targetProduct.id,
        product_name: targetProduct.name,
        batch_no: finalBatch,
        mfg_date: mfgDate,
        expiry_date: expiryDate,
        qty_received: qtyToAdd,
        qty_remaining: qtyToAdd,
        purchase_price: pCost,
        selling_price: pPrice,
        supplier_name: supplierName.trim() || undefined,
        notes: notes.trim() || 'Stock added via Barcode Stock-In'
      }, targetProduct);

      const newTotalStock = Number(targetProduct.stock_quantity || 0) + qtyToAdd;

      setLastStockInResult({
        productName: targetProduct.name,
        barcode: cleanBc || targetProduct.barcode || 'N/A',
        batchNo: finalBatch,
        qtyAdded: qtyToAdd,
        newTotalStock
      });

      playBeepSound();
      if (onSuccess) {
        onSuccess(targetProduct, finalBatch, qtyToAdd);
      }
      setStep('success');
    } catch (err: any) {
      console.error('Stock inward error:', err);
      setErrorMessage(err?.message || tr('Error saving stock. Please try again.', 'स्टॉक सहेजने में त्रुटि हुई। कृपया पुनः प्रयास करें।', 'साठा जमा करताना त्रुटी आली. कृपया पुन्हा प्रयत्न करा.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs animate-fadeIn">
      <div
        className={`relative w-full ${
          step === 'scan' ? 'max-w-lg' : 'max-w-xl'
        } max-h-[92vh] flex flex-col bg-white dark:bg-[#131F1B] rounded-2xl shadow-2xl border border-slate-200 dark:border-[#24352F] overflow-hidden`}
      >
        {/* Top Header — Matches Live Barcode Camera Scanner */}
        <div className="shrink-0 p-4 border-b border-slate-100 dark:border-[#24352F] flex items-center justify-between gap-2 bg-slate-50/50 dark:bg-[#1A2A25]/50">
          <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 min-w-0">
            <Barcode className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-extrabold text-base text-slate-900 dark:text-white leading-tight truncate">
                {tr('Barcode Stock-In', 'बारकोड द्वारा स्टॉक आवक', 'बारकोड द्वारे साठा आवक')}
              </h2>
              {step !== 'scan' && (
                <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] truncate mt-0.5">
                  {step === 'register' && tr('Step 2: Register new product (Catalogue)', 'चरण 2: नया उत्पाद पंजीकरण (कैटलॉग)', 'पायरी २: नवीन उत्पादन नोंदणी (कॅटलॉग)')}
                  {step === 'details' && tr('Step 3: Stock, batch & price details', 'चरण 3: स्टॉक, बैच एवं मूल्य विवरण', 'पायरी ३: साठा, बॅच व किमतीची नोंद')}
                  {step === 'confirm' && tr('Step 4: Confirm stock inward', 'चरण 4: स्टॉक आवक पुष्टि', 'पायरी ४: साठा आवक खात्री करा')}
                  {step === 'success' && tr('Stock saved successfully!', 'स्टॉक सफलतापूर्वक दर्ज!', 'साठा यशस्वीरीत्या जमा झाला!')}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200 dark:hover:bg-[#1A2A25] transition shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Error Alert Box */}
        {errorMessage && (
          <div className="shrink-0 mx-4 mt-3 p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 rounded-xl flex items-center gap-2 text-xs font-semibold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* STEP 1: FULL-BLEED CAMERA SCANNER LAYOUT (IDENTICAL TO BARCODE SCANNER MODAL) */}
        {step === 'scan' ? (
          <>
            {/* Video Viewfinder & Overlay */}
            <div
              onClick={handleCameraTapFocus}
              className="relative bg-slate-950 flex-1 min-h-[280px] max-h-[360px] flex items-center justify-center overflow-hidden cursor-crosshair"
            >
              <video
                ref={videoRef}
                className="w-full h-full object-cover"
                autoPlay
                playsInline
                muted
              />

              {/* OCR Processing Overlay */}
              {isOcrRunning && (
                <div className="absolute inset-0 bg-slate-950/85 z-30 flex flex-col items-center justify-center text-white space-y-2.5 animate-fadeIn">
                  <RefreshCw className="w-7 h-7 text-amber-400 animate-spin" />
                  <p className="text-xs font-bold text-amber-200">
                    {tr(
                      'Reading barcode digits via AI OCR...',
                      'AI OCR द्वारा बारकोड संख्या पढ़ी जा रही है...',
                      'AI OCR द्वारे बारकोड नंबर वाचत आहे...'
                    )}
                  </p>
                </div>
              )}

              {/* Active Scanning Box: Clean Minimalist Frame with 60fps GPU-Composited Laser */}
              {isScanningCamera && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="w-64 h-36 border border-emerald-400/70 rounded-2xl relative shadow-[0_0_0_100vmax_rgba(0,0,0,0.48)] overflow-hidden">
                    {/* Crisp Corner Brackets */}
                    <span className="absolute top-0 left-0 w-5 h-5 border-t-[3px] border-l-[3px] border-emerald-400 rounded-tl-xl" />
                    <span className="absolute top-0 right-0 w-5 h-5 border-t-[3px] border-r-[3px] border-emerald-400 rounded-tr-xl" />
                    <span className="absolute bottom-0 left-0 w-5 h-5 border-b-[3px] border-l-[3px] border-emerald-400 rounded-bl-xl" />
                    <span className="absolute bottom-0 right-0 w-5 h-5 border-b-[3px] border-r-[3px] border-emerald-400 rounded-br-xl" />

                    {/* 60fps GPU-Composited Laser Beam */}
                    <div className="absolute inset-0 animate-scanner-sweep pointer-events-none">
                      <div className="w-full h-0.5 bg-gradient-to-r from-transparent via-emerald-300 to-transparent shadow-[0_0_12px_#10b981,0_0_24px_#34d399]" />
                      <div className="mx-3 h-5 bg-gradient-to-b from-emerald-400/25 to-transparent" />
                    </div>

                    <div className="absolute top-2 left-0 right-0 text-center text-[10px] font-bold text-white tracking-wider uppercase bg-emerald-900/85 rounded-md py-0.5 px-2.5 max-w-fit mx-auto shadow-sm">
                      {tr('Hold 15cm away • Tap screen to focus', '15cm दूर रखें • फोकस के लिए टैप करें', '15cm दूर धरा • फोकससाठी टॅप करा')}
                    </div>
                  </div>
                </div>
              )}

              <CameraFocusOverlayControls
                isActive={isScanningCamera}
                focusPoint={tapFocusPoint}
                zoom={cameraZoom}
                rearCameraCount={facingMode === 'environment' ? rearCameras.length : 0}
                onRefocus={handleManualRefocus}
                onSelectZoom={(z) => void handleSelectZoom(z)}
                onCycleRearLens={handleCycleRearLens}
                onNativeMlkitScan={isNativePlatform() ? () => void handleNativeMlkitScan() : undefined}
              />

              {/* Floating Viewfinder Controls: Torch & Camera Switch Only */}
              <div className="absolute top-3 right-3 flex items-center gap-2 z-20" onClick={(e) => e.stopPropagation()}>
                {hasTorch && isScanningCamera && (
                  <button
                    type="button"
                    onClick={toggleTorch}
                    className={`p-2 rounded-xl backdrop-blur-md border text-xs font-bold transition flex items-center gap-1 shadow-lg ${torchEnabled
                      ? 'bg-amber-400 text-slate-900 border-amber-300'
                      : 'bg-black/60 text-white border-white/20 hover:bg-black/80'
                      }`}
                    title={tr('Flashlight / Torch', 'टॉर्च / फ्लैशलाइट', 'टॉर्च / फ्लॅशलाइट')}
                  >
                    <Flashlight className="w-4 h-4" />
                  </button>
                )}

                {isScanningCamera && (
                  <button
                    type="button"
                    onClick={toggleFacingMode}
                    className="p-2 rounded-xl bg-black/60 hover:bg-black/80 text-white backdrop-blur-md border border-white/20 text-xs font-bold transition flex items-center gap-1 shadow-lg"
                    title={
                      facingMode === 'environment'
                        ? tr('Switch to Front Camera', 'फ्रंट कैमरा पर स्विच करें', 'समोरचा कॅमेरा (Front)')
                        : tr('Switch to Back Camera', 'बैक कैमरा पर स्विच करें', 'मागील कॅमेरा (Back)')
                    }
                  >
                    <SwitchCamera className="w-4 h-4" />
                    <span className="text-[10px] hidden sm:inline">
                      {facingMode === 'environment' ? tr('Back', 'बैक', 'मागील') : tr('Front', 'फ्रंट', 'समोरचा')}
                    </span>
                  </button>
                )}
              </div>

              {/* Clean Camera Starting Spinner — never flashes idle/error popup on open */}
              {!isScanningCamera && (isStartingCamera || !cameraError) && (
                <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center text-white space-y-3 z-10">
                  <RefreshCw className="w-7 h-7 text-emerald-400 animate-spin" />
                  <p className="text-xs font-bold text-slate-200">
                    Starting camera...
                  </p>
                </div>
              )}

              {/* Camera Error Fallback — shown ONLY when an actual camera error occurs */}
              {!isScanningCamera && !isStartingCamera && Boolean(cameraError) && (
                <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center p-6 text-center space-y-3 z-10 animate-fadeIn">
                  <div className="w-12 h-12 rounded-2xl bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-400">
                    <AlertCircle className="w-6 h-6" />
                  </div>
                  <p className="text-xs text-slate-200 max-w-xs leading-relaxed">
                    {cameraError}
                  </p>
                  <div className="flex items-center justify-center gap-2.5 pt-1 w-full max-w-xs">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md flex items-center justify-center gap-1.5 active:scale-95 transition cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Use Photo</span>
                    </button>
                    <button
                      type="button"
                      onClick={startCamera}
                      className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs border border-slate-700 shadow-md flex items-center justify-center gap-1.5 active:scale-95 transition cursor-pointer"
                    >
                      <Video className="w-4 h-4 text-emerald-400" />
                      <span>Try Again</span>
                    </button>
                  </div>

                  {diagnosticsLogs.length > 0 && (
                    <div className="w-full max-w-sm pt-1">
                      <button
                        type="button"
                        onClick={() => setShowDiagnostics(!showDiagnostics)}
                        className="text-[10px] text-slate-400 hover:text-slate-200 underline cursor-pointer"
                      >
                        {showDiagnostics ? 'Hide technical details' : 'Technical Details'}
                      </button>
                      {showDiagnostics && (
                        <div className="w-full mt-1 p-2 bg-black/80 border border-slate-800 rounded-lg text-[9px] text-left font-mono text-emerald-400 max-h-24 overflow-y-auto whitespace-pre-wrap select-all">
                          {diagnosticsLogs.join('\n')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Compact Manual Barcode Input Bar — Matches BarcodeScannerModal */}
            <div className="p-3.5 bg-slate-50 dark:bg-[#1A2A25] border-t border-slate-200/80 dark:border-[#24352F]">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  unlockAudioFeedback();
                  if (barcodeInput.trim()) {
                    playBeepSound();
                    lookupBarcode(barcodeInput);
                  }
                }}
                className="flex gap-2"
              >
                <input
                  id="barcode-stock-in-input"
                  name="barcode_stock_in_input"
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="Or type barcode number..."
                  className="flex-1 min-w-0 px-3 py-2 bg-white dark:bg-[#131F1B] border border-slate-300 dark:border-[#24352F] rounded-xl text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <label
                  title="Take photo with mobile camera to scan"
                  className="px-3 py-2 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition active:scale-95 shadow-xs cursor-pointer shrink-0"
                >
                  <Camera className="w-4 h-4" />
                  <span>Photo</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={handleImageUpload}
                  />
                </label>
                <button
                  type="submit"
                  disabled={!barcodeInput.trim() || isLookingUp}
                  aria-label="Search barcode"
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition active:scale-95 shrink-0 cursor-pointer"
                >
                  {isLookingUp ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  <span className="hidden sm:inline">{isLookingUp ? 'Searching...' : 'Search'}</span>
                </button>
              </form>
            </div>
          </>
        ) : (
        /* Modal Body for Steps 2-5 */
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">

          {/* STEP 2: REGISTER NEW PRODUCT IN CATALOGUE (MINIMAL 1-STEP: NAME + BARCODE ONLY) */}
          {step === 'register' && (
            <form onSubmit={handleRegisterProduct} className="space-y-4">
              <div className="p-3.5 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/20 border border-amber-200 dark:border-amber-800/50 rounded-2xl flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-extrabold text-amber-900 dark:text-amber-200">
                      {tr(
                        'New Barcode - Enter Product Name Only',
                        'नया बारकोड - केवल उत्पाद का नाम दर्ज करें',
                        'नवीन बारकोड - फक्त उत्पादनाचे नाव नोंदवा'
                      )}
                    </h4>
                    <p className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400 mt-0.5">
                      {barcodeInput}
                    </p>
                  </div>
                </div>
              </div>

              {/* Product Name Input - The ONLY Required Field */}
              <div className="space-y-3">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Product Name *
                    </label>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      value={newProdName}
                      onChange={(e) => handleNewProdNameChange(e.target.value)}
                      placeholder={tr(
                        'e.g. Parle Monaco 50g / Britannia Toast',
                        'उदा. Parle Monaco 50g / Britannia Toast',
                        'उदा. Parle Monaco 50g / Britannia Toast'
                      )}
                      className="w-full pr-28 px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handleBarcodeVoiceClick}
                      aria-label={isVoiceListening ? 'Stop voice input' : 'Start voice input'}
                      className={`absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition active:scale-[0.97] cursor-pointer ${
                        isVoiceListening
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                      }`}
                      title={tr('Speak to fill product name (Voice Input)', 'बोलकर नाम भरें (वॉइस इनपुट)', 'बोलून नाव भरा (Voice Input)')}
                    >
                      <Mic className={`w-3.5 h-3.5 ${isVoiceListening ? 'animate-pulse' : ''}`} />
                      <span>
                        {isVoiceListening
                          ? tr('Stop', 'रोकें', 'थांबवा')
                          : tr('Speak', 'बोलें', 'बोला')}
                      </span>
                    </button>
                  </div>

                  {/* Live Mobile Voice Listening Feedback */}
                  {isVoiceListening && (
                    <div className="mt-1.5 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex items-center justify-between gap-2 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping shrink-0" />
                        <span className="truncate">
                          {voiceLiveTranscript
                            ? `${tr('Heard', 'सुना गया', 'ऐकले')}: "${voiceLiveTranscript}"`
                            : tr(
                                'Listening... speak product name clearly',
                                'सुन रहा है... उत्पाद का नाम स्पष्ट बोलें',
                                'ऐकत आहे... उत्पादनाचे नाव स्पष्ट बोला'
                              )}
                        </span>
                      </span>
                    </div>
                  )}

                  {/* Actionable Voice Error Feedback (Permission / No Speech / HTTP) */}
                  {voiceErrorMsg && !isVoiceListening && (
                    <div className="mt-1.5 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-start gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{voiceErrorMsg}</span>
                    </div>
                  )}

                  {!isSpeechRecognitionSupported() && !voiceErrorMsg && (
                    <p className="mt-1 text-[10px] text-slate-500 dark:text-[#8FA69C]">
                      Tip: You can also tap the mic on your mobile keyboard.
                    </p>
                  )}
                </div>
              </div>

              {/* Action Buttons: Instant 1-Click Save */}
              <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setStep('scan');
                    startCamera();
                  }}
                  className="px-4 py-2.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-xs font-bold"
                >
                  {tr('Back', 'वापस', 'मागे जा')}
                </button>
                <button
                  type="submit"
                  disabled={isRegistering}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center gap-2 shadow-lg shadow-emerald-600/30 active:scale-95 transition disabled:opacity-50"
                >
                  {isRegistering ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>{tr('Saving to database...', 'डेटाबेस में सहेज रहे हैं...', 'डेटाबेसमध्ये सेव्ह करत आहे...')}</span>
                    </>
                  ) : (
                    <>
                      <PlusCircle className="w-4 h-4" />
                      <span>{tr('⚡ Save Directly to Database', '⚡ सीधे डेटाबेस में सहेजें', '⚡ थेट डेटाबेसमध्ये सेव्ह करा')}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* STEP 3: PRODUCT FOUND (SHOP OR SHARED CATALOGUE) -> FULL STOCK-IN FORM */}
          {step === 'details' && selectedProduct && (
            <form onSubmit={handleProceedToConfirm} className="space-y-4">
              <div
                className={`p-3.5 rounded-2xl border-2 flex items-start gap-3 ${
                  matchedSource === 'catalogue'
                    ? 'bg-sky-50 dark:bg-sky-950/35 border-sky-300 dark:border-sky-800'
                    : selectedProduct.stock_quantity <= 0
                    ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400/50'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] flex items-center justify-center shrink-0">
                  <PackagePlus className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-white/80 dark:bg-[#131F1B]/80 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#24352F]">
                    {matchedSource === 'catalogue'
                      ? `${
                          selectedProduct.id?.startsWith('ext-') || selectedProduct.source
                            ? formatBarcodeSourceLabel(
                                selectedProduct.source,
                                selectedProduct.id?.startsWith('ext-') ? 'external_api' : 'global_catalog'
                              )
                            : 'Shared Catalogue'
                        } — Not in Shop Yet`
                      : selectedProduct.stock_quantity <= 0
                      ? 'Out of Stock — Ready to Stock In'
                      : 'In Shop — Add More Stock'}
                  </span>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white mt-1 truncate">
                    {getProductDisplayName(selectedProduct)}
                  </h3>
                  <p className="font-mono text-[11px] text-slate-600 dark:text-[#8FA69C] mt-0.5">
                    Barcode: <strong>{selectedProduct.barcode || barcodeInput}</strong> | Current Stock:{' '}
                    <strong>{selectedProduct.stock_quantity || 0} {selectedProduct.unit}</strong>
                  </p>
                  {automotiveMatch && (
                    <div className="mt-1.5 pt-1.5 border-t border-slate-200/70 dark:border-[#24352F] text-[11px] text-slate-700 dark:text-[#C5D5CD] space-y-0.5">
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                        {automotiveMatch.manufacturer && (
                          <span>Mfr: <strong>{automotiveMatch.manufacturer}</strong></span>
                        )}
                        {automotiveMatch.oem_number && (
                          <span className="font-mono">OEM: <strong>{automotiveMatch.oem_number}</strong></span>
                        )}
                        {automotiveMatch.part_number && (
                          <span className="font-mono">MPN: <strong>{automotiveMatch.part_number}</strong></span>
                        )}
                      </div>
                      {automotiveMatch.compatible_vehicles.length > 0 && (
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-300 font-semibold">
                          Fits:{' '}
                          {automotiveMatch.compatible_vehicles
                            .slice(0, 3)
                            .map((v) => `${v.make} ${v.model}`)
                            .join(', ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Quantity + Quick Presets */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                  Quantity to Add ({selectedProduct.unit}) *
                </label>
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="Enter quantity"
                  className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border-2 border-emerald-500 rounded-xl text-base font-black text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {[5, 10, 20, 50, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setQuantity(preset)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#1A2A25] hover:bg-emerald-100 dark:hover:bg-emerald-950/60 border border-slate-200 dark:border-[#24352F] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      +{preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Purchase & Selling Prices */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 mb-1">
                    <DollarSign className="w-3.5 h-3.5 text-slate-400" />
                    <span>Purchase Cost (₹)</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={purchasePrice}
                    onChange={(e) => setPurchasePrice(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="0.00"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 mb-1">
                    <Tag className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Selling Rate (₹)</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="0.00"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {/* Batch & Dates */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 mb-1">
                    <Layers className="w-3.5 h-3.5 text-slate-400" />
                    <span>Batch No</span>
                  </label>
                  <input
                    type="text"
                    value={batchNo}
                    onChange={(e) => setBatchNo(e.target.value)}
                    placeholder="Auto batch"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 mb-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    <span>Mfg Date</span>
                  </label>
                  <input
                    type="date"
                    value={mfgDate}
                    onChange={(e) => setMfgDate(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 mb-1">
                    <Calendar className="w-3.5 h-3.5 text-rose-400" />
                    <span>Expiry Date *</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[3, 7, 30, 90, 180].map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setExpiryDaysFromToday(days)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#1A2A25] hover:bg-emerald-50 dark:hover:bg-emerald-950/50 border border-slate-200 dark:border-[#24352F] text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    +{days}d exp
                  </button>
                ))}
              </div>

              {/* Optional Supplier & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 mb-1">
                    <Truck className="w-3.5 h-3.5 text-slate-400" />
                    <span>Supplier (Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="Supplier name"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-1 block">
                    Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Lot notes"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-[#24352F]">
                <button
                  type="button"
                  onClick={resetAll}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Scan Next</span>
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-2 shadow-md shadow-emerald-600/30 active:scale-[0.97] transition cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>Review &amp; Stock In</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}

          {/* STEP 4: CONFIRM STOCK IN SUMMARY */}
          {step === 'confirm' && selectedProduct && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 space-y-2 text-xs">
                <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-extrabold text-sm">
                  <ShieldCheck className="w-5 h-5" />
                  <span>Confirm Stock In</span>
                </div>
                <div className="grid grid-cols-2 gap-y-1.5 pt-1 text-slate-700 dark:text-slate-200">
                  <span className="text-slate-500 dark:text-[#8FA69C]">Product:</span>
                  <strong className="truncate">{getProductDisplayName(selectedProduct)}</strong>
                  <span className="text-slate-500 dark:text-[#8FA69C]">Source:</span>
                  <strong>{matchedSource === 'catalogue' ? 'Shared Catalogue (will be added to shop)' : 'Shop Inventory'}</strong>
                  <span className="text-slate-500 dark:text-[#8FA69C]">Adding Qty:</span>
                  <strong className="text-emerald-700 dark:text-emerald-400">+{quantity} {selectedProduct.unit}</strong>
                  <span className="text-slate-500 dark:text-[#8FA69C]">New Total Stock:</span>
                  <strong>{Number(selectedProduct.stock_quantity || 0) + Number(quantity || 0)} {selectedProduct.unit}</strong>
                  <span className="text-slate-500 dark:text-[#8FA69C]">Purchase / Selling:</span>
                  <strong>₹{purchasePrice || 0} / ₹{sellingPrice || 0}</strong>
                  <span className="text-slate-500 dark:text-[#8FA69C]">Batch / Expiry:</span>
                  <strong className="font-mono">{batchNo || 'Auto'} • {expiryDate}</strong>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-[#24352F]">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setStep('details')}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleConfirmStockIn}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-2 shadow-md shadow-emerald-600/30 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>{isSubmitting ? 'Saving Stock...' : 'Confirm & Add Stock'}</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 5: SUCCESS CONFIRMATION */}
          {step === 'success' && lastStockInResult && (
            <div className="text-center py-6 space-y-4">
              <div className="w-16 h-16 bg-emerald-100 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center mx-auto shadow-inner">
                <CheckCircle2 className="w-10 h-10 animate-bounce" />
              </div>

              <div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white">
                  {tr(
                    'Product & barcode saved successfully!',
                    'उत्पाद और बारकोड सफलतापूर्वक दर्ज हुआ!',
                    'उत्पादन आणि बारकोड यशस्वीरीत्या सेव्ह झाले!'
                  )}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {tr(
                    'New record has been saved to the database.',
                    'डेटाबेस में नई प्रविष्टि पूरी हो गई है।',
                    'डेटाबेसमध्ये नवीन नोंद पूर्ण झाली आहे.'
                  )}
                </p>
              </div>

              <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl inline-block text-left text-xs space-y-1 font-mono">
                <div>{tr('Product:', 'उत्पाद:', 'उत्पादन:')} <strong className="text-slate-900 dark:text-white text-sm">{lastStockInResult.productName}</strong></div>
                <div>{tr('Barcode:', 'बारकोड:', 'बारकोड:')} <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{lastStockInResult.barcode}</strong></div>
                {lastStockInResult.qtyAdded > 0 && (
                  <>
                    <div>Added: <strong className="text-emerald-600 dark:text-emerald-400">+{lastStockInResult.qtyAdded}</strong></div>
                    <div>New Total Stock: <strong className="text-slate-900 dark:text-white">{lastStockInResult.newTotalStock}</strong></div>
                  </>
                )}
              </div>

              {/* PHASE 107 / 110 — state catalogue publish status */}
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold ${
                  cataloguePublishStatus === 'queued'
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                    : 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-300'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {cataloguePublishStatus === 'queued'
                    ? tr(
                        'Available in your State Catalogue (publish will retry automatically)',
                        'आपके राज्य कैटलॉग में उपलब्ध (प्रकाशन स्वतः पुनः प्रयास करेगा)',
                        'तुमच्या राज्य कॅटलॉगमध्ये उपलब्ध (प्रकाशन स्वयंचलितपणे पुन्हा प्रयत्न करेल)'
                      )
                    : tr(
                        'Available in your State Catalogue',
                        'आपके राज्य कैटलॉग में उपलब्ध',
                        'तुमच्या राज्य कॅटलॉगमध्ये उपलब्ध'
                      )}
                </span>
              </div>

              <div className="flex justify-center gap-3 pt-3">
                <button
                  type="button"
                  onClick={resetAll}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold flex items-center gap-2 shadow-md"
                >
                  <RotateCcw className="w-4 h-4" />
                  {tr('Scan Next Product', 'अगला उत्पाद स्कैन करें', 'पुढील उत्पादन स्कॅन करा')}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-sm font-medium hover:bg-slate-300"
                >
                  {tr('Close', 'बंद करें', 'बंद करा')}
                </button>
              </div>
            </div>
          )}
        </div>
        )}
      </div>
    </div>
  );
};
