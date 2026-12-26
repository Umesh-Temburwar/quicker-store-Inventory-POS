/**
 * Shared camera acquisition, primary rear lens selection, hardware autofocus,
 * tap-to-focus, and smart barcode zoom utilities.
 *
 * Play Store native barcode scanners look sharper than browser getUserMedia on
 * phones for three concrete reasons addressed here:
 *  1. Browser default `facingMode: 'environment'` often picks an ultra-wide
 *     or fixed-focus auxiliary sensor instead of the primary back AF lens.
 *  2. 720p binned streams often disable Camera2 continuous autofocus (CAF) on
 *     Android; requesting 1080p enables sharp bar edges and full CAF.
 *  3. Holding a packet 5cm from the lens violates the camera's minimum focus
 *     distance; applying 1.5x–2x zoom lets the user hold 15–20cm away cleanly.
 */

export interface ExtendedCameraCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
  focusMode?: string[];
  exposureMode?: string[];
  whiteBalanceMode?: string[];
  pointsOfInterest?: boolean;
  focusDistance?: { min: number; max: number; step?: number };
  zoom?: { min: number; max: number; step?: number };
}

export interface CameraZoomState {
  min: number;
  max: number;
  step: number;
  current: number;
}

export interface CameraFocusCapabilities {
  hasTorch: boolean;
  zoom: CameraZoomState | null;
  supportsContinuousFocus: boolean;
  supportsSingleShotFocus: boolean;
  activeDeviceId: string;
  activeLabel: string;
  rearCameras: Array<{ deviceId: string; label: string }>;
}

const FRONT_LENS_PATTERN = /\b(front|user|selfie|facetime)\b/i;
const AUXILIARY_BLURRY_LENS_PATTERN =
  /\b(ultra[\s-]?wide|0\.[456]x?|macro|depth|tof|bokeh|telephoto|tele)\b/i;
const PRIMARY_REAR_HINT_PATTERN = /\b(camera2?\s*0|main|primary|standard)\b/i;
const REAR_MARKER_PATTERN = /\b(back|rear|environment)\b/i;

/**
 * Scores a MediaDeviceInfo label for barcode scanning suitability in rear mode.
 * Higher score = more likely to be the primary autofocus rear lens.
 */
export function scoreRearCameraLabel(label: string): number {
  const clean = (label || '').trim().toLowerCase();
  if (!clean) return 0;
  if (FRONT_LENS_PATTERN.test(clean)) return -100;

  let score = 0;
  if (REAR_MARKER_PATTERN.test(clean)) score += 30;
  if (PRIMARY_REAR_HINT_PATTERN.test(clean)) score += 35;
  if (AUXILIARY_BLURRY_LENS_PATTERN.test(clean)) score -= 60;

  // Prefer camera index 0 over higher-numbered rear lenses (2, 3, 4 are usually auxiliary)
  if (/\bcamera2?\s*[2-9]\b/.test(clean)) score -= 20;

  return score;
}

/**
 * Returns rear video input devices sorted from best primary lens to auxiliary lenses.
 */
export function rankRearCameraDevices(devices: MediaDeviceInfo[]): MediaDeviceInfo[] {
  const videoInputs = devices.filter((d) => d.kind === 'videoinput' && Boolean(d.deviceId));
  return [...videoInputs]
    .filter((d) => !FRONT_LENS_PATTERN.test(d.label || ''))
    .sort((a, b) => scoreRearCameraLabel(b.label) - scoreRearCameraLabel(a.label));
}

export function clampZoomValue(
  requestedZoom: number,
  bounds: { min: number; max: number; step?: number }
): number {
  const min = Number.isFinite(bounds.min) ? bounds.min : 1;
  const max = Number.isFinite(bounds.max) ? Math.max(min, bounds.max) : min;
  const clamped = Math.max(min, Math.min(max, requestedZoom));
  return Number(clamped.toFixed(2));
}

function getTrackCapabilitiesSafe(track?: MediaStreamTrack | null): ExtendedCameraCapabilities {
  if (!track || typeof track.getCapabilities !== 'function') return {};
  try {
    return (track.getCapabilities() || {}) as ExtendedCameraCapabilities;
  } catch {
    return {};
  }
}

async function tryGetVideoStream(constraints: MediaTrackConstraints): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
  } catch {
    return null;
  }
}

/**
 * Acquires the sharpest available barcode camera stream, preferring Full HD (1920x1080)
 * and the primary rear autofocus sensor over ultra-wide/macro auxiliary lenses.
 */
export async function acquireBarcodeCameraStream(
  facingMode: 'environment' | 'user',
  preferredDeviceId?: string | null
): Promise<MediaStream> {
  if (!navigator?.mediaDevices?.getUserMedia) {
    throw new Error('Camera API unavailable in this browser environment');
  }

  let stream: MediaStream | null = null;

  if (preferredDeviceId) {
    stream =
      (await tryGetVideoStream({
        deviceId: { exact: preferredDeviceId },
        width: { ideal: 1920, max: 1920 },
        height: { ideal: 1080, max: 1080 },
        frameRate: { ideal: 30 },
      })) ||
      (await tryGetVideoStream({
        deviceId: { exact: preferredDeviceId },
      }));
  }

  if (!stream) {
    const facingConstraint = facingMode === 'environment' ? { ideal: 'environment' } : 'user';
    stream =
      (await tryGetVideoStream({
        facingMode: facingConstraint,
        width: { ideal: 1920, max: 1920 },
        height: { ideal: 1080, max: 1080 },
        frameRate: { ideal: 30 },
      })) ||
      (await tryGetVideoStream({
        facingMode: facingConstraint,
        width: { ideal: 1280, max: 1920 },
        height: { ideal: 720, max: 1080 },
        frameRate: { ideal: 30 },
      })) ||
      (await tryGetVideoStream({ facingMode: facingConstraint }));
  }

  // Fallback to enumerating devices or basic { video: true }
  if (!stream) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const candidates =
        facingMode === 'environment'
          ? rankRearCameraDevices(devices)
          : devices.filter((d) => d.kind === 'videoinput');
      for (const dev of candidates) {
        if (!dev.deviceId) continue;
        stream = await tryGetVideoStream({ deviceId: { exact: dev.deviceId } });
        if (stream) break;
      }
    } catch {
      // ignore enumeration fallback errors
    }
  }

  if (!stream) {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }

  // On multi-camera Android phones in rear mode, swap away from fixed-focus/ultra-wide lenses
  if (facingMode === 'environment' && !preferredDeviceId && navigator.mediaDevices.enumerateDevices) {
    try {
      const currentTrack = stream.getVideoTracks()[0];
      const currentLabel = currentTrack?.label || '';
      const currentCaps = getTrackCapabilitiesSafe(currentTrack);
      const currentFocusModes = Array.isArray(currentCaps.focusMode) ? currentCaps.focusMode : [];
      const currentLacksContinuousAf =
        currentFocusModes.length > 0 && !currentFocusModes.includes('continuous');

      if (AUXILIARY_BLURRY_LENS_PATTERN.test(currentLabel) || currentLacksContinuousAf) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const rankedRear = rankRearCameraDevices(devices);
        const currentDeviceId = currentTrack?.getSettings?.().deviceId;
        const betterCandidate = rankedRear.find(
          (d) => d.deviceId && d.deviceId !== currentDeviceId && scoreRearCameraLabel(d.label) > 0
        );
        if (betterCandidate) {
          const betterStream =
            (await tryGetVideoStream({
              deviceId: { exact: betterCandidate.deviceId },
              width: { ideal: 1920, max: 1920 },
              height: { ideal: 1080, max: 1080 },
              frameRate: { ideal: 30 },
            })) || (await tryGetVideoStream({ deviceId: { exact: betterCandidate.deviceId } }));

          if (betterStream) {
            stream.getTracks().forEach((t) => t.stop());
            stream = betterStream;
          }
        }
      }
    } catch {
      // keep existing working stream cleanly
    }
  }

  return stream;
}

/**
 * Configures continuous autofocus, exposure, white balance, and optimal barcode zoom
 * on the active video track, returning normalized capabilities for UI controls.
 */
export async function optimizeTrackForBarcode(
  track: MediaStreamTrack | null | undefined,
  preferredZoom: number = 1.5
): Promise<CameraFocusCapabilities> {
  const emptyResult: CameraFocusCapabilities = {
    hasTorch: false,
    zoom: null,
    supportsContinuousFocus: false,
    supportsSingleShotFocus: false,
    activeDeviceId: '',
    activeLabel: '',
    rearCameras: [],
  };
  if (!track) return emptyResult;

  const caps = getTrackCapabilitiesSafe(track);
  const focusModes = Array.isArray(caps.focusMode) ? caps.focusMode : [];
  const exposureModes = Array.isArray(caps.exposureMode) ? caps.exposureMode : [];
  const wbModes = Array.isArray(caps.whiteBalanceMode) ? caps.whiteBalanceMode : [];

  const supportsContinuousFocus = focusModes.includes('continuous');
  const supportsSingleShotFocus = focusModes.includes('single-shot');

  if (typeof track.applyConstraints === 'function') {
    const applySafe = async (constraint: MediaTrackConstraintSet) => {
      try {
        await track.applyConstraints({ advanced: [constraint] });
      } catch {
        // unsupported constraint on this hardware/browser
      }
    };

    if (supportsContinuousFocus) {
      await applySafe({ focusMode: 'continuous' } as MediaTrackConstraintSet);
    } else if (supportsSingleShotFocus) {
      await applySafe({ focusMode: 'single-shot' } as MediaTrackConstraintSet);
    }

    if (exposureModes.includes('continuous')) {
      await applySafe({ exposureMode: 'continuous' } as MediaTrackConstraintSet);
    }

    if (wbModes.includes('continuous')) {
      await applySafe({ whiteBalanceMode: 'continuous' } as MediaTrackConstraintSet);
    }
  }

  let zoomState: CameraZoomState | null = null;
  if (caps.zoom && Number.isFinite(caps.zoom.max) && caps.zoom.max > caps.zoom.min) {
    const initialZoom = clampZoomValue(
      caps.zoom.max >= 1.5 ? preferredZoom : 1,
      caps.zoom
    );
    if (typeof track.applyConstraints === 'function' && initialZoom > 1) {
      try {
        await track.applyConstraints({
          advanced: [{ zoom: initialZoom } as MediaTrackConstraintSet],
        });
      } catch {
        // zoom apply optional
      }
    }
    const appliedZoom =
      (track.getSettings?.() as MediaTrackSettings & { zoom?: number })?.zoom ?? initialZoom;
    zoomState = {
      min: caps.zoom.min ?? 1,
      max: caps.zoom.max,
      step: caps.zoom.step ?? 0.1,
      current: Number((appliedZoom || 1).toFixed(2)),
    };
  }

  let rearCameras: Array<{ deviceId: string; label: string }> = [];
  try {
    if (navigator?.mediaDevices?.enumerateDevices) {
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      rearCameras = rankRearCameraDevices(allDevices).map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Back Camera ${idx + 1}`,
      }));
    }
  } catch {
    rearCameras = [];
  }

  const activeDeviceId = track.getSettings?.().deviceId || '';

  return {
    hasTorch: Boolean(caps.torch),
    zoom: zoomState,
    supportsContinuousFocus,
    supportsSingleShotFocus,
    activeDeviceId,
    activeLabel: track.label || '',
    rearCameras,
  };
}

/**
 * Triggers a hardware refocus at normalized viewport coordinates (0..1, 0..1),
 * then returns cleanly to continuous autofocus.
 */
export async function triggerTapToFocus(
  track: MediaStreamTrack | null | undefined,
  normalizedX: number = 0.5,
  normalizedY: number = 0.5
): Promise<boolean> {
  if (!track || track.readyState !== 'live' || typeof track.applyConstraints !== 'function') {
    return false;
  }

  const x = Math.max(0.05, Math.min(0.95, Number.isFinite(normalizedX) ? normalizedX : 0.5));
  const y = Math.max(0.05, Math.min(0.95, Number.isFinite(normalizedY) ? normalizedY : 0.5));
  const caps = getTrackCapabilitiesSafe(track);
  const focusModes = Array.isArray(caps.focusMode) ? caps.focusMode : [];

  let triggered = false;

  // Attempt single-shot + pointsOfInterest first to force Camera2 focus actuation
  const attempts: MediaTrackConstraintSet[] = [];
  if (focusModes.includes('single-shot')) {
    attempts.push({ pointsOfInterest: [{ x, y }], focusMode: 'single-shot' } as MediaTrackConstraintSet);
    attempts.push({ focusMode: 'single-shot' } as MediaTrackConstraintSet);
  }
  attempts.push({ pointsOfInterest: [{ x, y }], focusMode: 'continuous' } as MediaTrackConstraintSet);
  if (focusModes.includes('continuous')) {
    attempts.push({ focusMode: 'continuous' } as MediaTrackConstraintSet);
  }

  for (const constraint of attempts) {
    try {
      await track.applyConstraints({ advanced: [constraint] });
      triggered = true;
      break;
    } catch {
      // try next supported constraint combination
    }
  }

  if (focusModes.includes('continuous')) {
    globalThis.setTimeout(() => {
      if (track.readyState === 'live') {
        void track
          .applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] })
          .catch(() => {});
      }
    }, 700);
  }

  return triggered;
}

/**
 * Sets camera optical/digital zoom safely within device hardware bounds.
 */
export async function setTrackZoom(
  track: MediaStreamTrack | null | undefined,
  requestedZoom: number
): Promise<number | null> {
  if (!track || track.readyState !== 'live' || typeof track.applyConstraints !== 'function') {
    return null;
  }
  const caps = getTrackCapabilitiesSafe(track);
  if (!caps.zoom) return null;

  const clamped = clampZoomValue(requestedZoom, caps.zoom);
  try {
    await track.applyConstraints({
      advanced: [{ zoom: clamped } as MediaTrackConstraintSet],
    });
    return clamped;
  } catch {
    return null;
  }
}
