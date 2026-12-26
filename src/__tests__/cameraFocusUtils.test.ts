import { describe, it, expect, vi } from 'vitest';
import {
  clampZoomValue,
  optimizeTrackForBarcode,
  rankRearCameraDevices,
  scoreRearCameraLabel,
  setTrackZoom,
  triggerTapToFocus,
} from '../utils/cameraFocusUtils';

describe('cameraFocusUtils', () => {
  it('scores primary back camera higher than ultra-wide, macro, and front cameras', () => {
    const primary = scoreRearCameraLabel('camera2 0, facing back');
    const ultrawide = scoreRearCameraLabel('camera2 2, facing back ultra-wide 0.6x');
    const macro = scoreRearCameraLabel('Macro camera, facing back');
    const front = scoreRearCameraLabel('camera2 1, facing front');

    expect(primary).toBeGreaterThan(0);
    expect(primary).toBeGreaterThan(ultrawide);
    expect(primary).toBeGreaterThan(macro);
    expect(front).toBeLessThan(-50);
  });

  it('ranks rear cameras placing primary autofocus sensor first and filtering front cameras', () => {
    const devices = [
      { deviceId: 'front-1', kind: 'videoinput', label: 'camera2 1, facing front' },
      { deviceId: 'uw-2', kind: 'videoinput', label: 'camera2 2, facing back ultra-wide' },
      { deviceId: 'main-0', kind: 'videoinput', label: 'camera2 0, facing back' },
      { deviceId: 'mic-1', kind: 'audioinput', label: 'Built-in mic' },
    ] as unknown as MediaDeviceInfo[];

    const ranked = rankRearCameraDevices(devices);
    expect(ranked.map((d) => d.deviceId)).toEqual(['main-0', 'uw-2']);
  });

  it('clamps zoom values cleanly inside hardware bounds', () => {
    expect(clampZoomValue(1.5, { min: 1, max: 4 })).toBe(1.5);
    expect(clampZoomValue(1.5, { min: 1, max: 1.2 })).toBe(1.2);
    expect(clampZoomValue(0.5, { min: 1, max: 4 })).toBe(1);
  });

  it('optimizes active track with batched continuous focus/exposure and optional zoom', async () => {
    const appliedCalls: Array<Record<string, unknown>> = [];
    const mockTrack = {
      label: 'camera2 0, facing back',
      readyState: 'live',
      getCapabilities: () => ({
        torch: true,
        focusMode: ['continuous', 'single-shot'],
        exposureMode: ['continuous'],
        whiteBalanceMode: ['continuous'],
        zoom: { min: 1, max: 5, step: 0.1 },
      }),
      getSettings: () => ({ deviceId: 'main-0', zoom: 1.5 }),
      applyConstraints: vi.fn(async (c: { advanced?: Array<Record<string, unknown>> }) => {
        if (c.advanced?.[0]) appliedCalls.push(c.advanced[0]);
      }),
    } as unknown as MediaStreamTrack;

    const caps = await optimizeTrackForBarcode(mockTrack, 1.5);

    expect(caps.hasTorch).toBe(true);
    expect(caps.supportsContinuousFocus).toBe(true);
    expect(caps.supportsSingleShotFocus).toBe(true);
    expect(caps.zoom).toEqual({ min: 1, max: 5, step: 0.1, current: 1.5 });
    expect(appliedCalls).toEqual([
      {
        focusMode: 'continuous',
        exposureMode: 'continuous',
        whiteBalanceMode: 'continuous',
      },
      { zoom: 1.5 },
    ]);
  });

  it('triggers single-shot tap-to-focus with clamped pointsOfInterest and allows zoom updates', async () => {
    const applyConstraints = vi.fn(async () => {});
    const mockTrack = {
      readyState: 'live',
      getCapabilities: () => ({
        focusMode: ['continuous', 'single-shot'],
        zoom: { min: 1, max: 4, step: 0.1 },
      }),
      applyConstraints,
    } as unknown as MediaStreamTrack;

    const focused = await triggerTapToFocus(mockTrack, 0.25, 0.8);
    expect(focused).toBe(true);
    expect(applyConstraints).toHaveBeenCalledWith({
      advanced: [{ pointsOfInterest: [{ x: 0.25, y: 0.8 }], focusMode: 'single-shot' }],
    });

    const zoomSet = await setTrackZoom(mockTrack, 2.0);
    expect(zoomSet).toBe(2);
    expect(applyConstraints).toHaveBeenCalledWith({
      advanced: [{ zoom: 2 }],
    });
  });
});
