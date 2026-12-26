import React from 'react';
import { Crosshair, RefreshCw, Sparkles } from 'lucide-react';
import type { CameraZoomState } from '../../utils/cameraFocusUtils';

interface TapFocusPoint {
  xPct: number;
  yPct: number;
  key: number;
}

interface CameraFocusOverlayControlsProps {
  isActive: boolean;
  focusPoint: TapFocusPoint | null;
  zoom: CameraZoomState | null;
  rearCameraCount: number;
  onRefocus: () => void;
  onSelectZoom: (nextZoom: number) => void;
  onCycleRearLens?: () => void;
  onNativeMlkitScan?: () => void;
}

/**
 * Shared floating focus/zoom/lens controls and tap-to-focus pulse indicator
 * for Quiker ERP barcode camera modals.
 */
export const CameraFocusOverlayControls: React.FC<CameraFocusOverlayControlsProps> = ({
  isActive,
  focusPoint,
  zoom,
  rearCameraCount,
  onRefocus,
  onSelectZoom,
  onCycleRearLens,
  onNativeMlkitScan,
}) => {
  if (!isActive) return null;

  const presets = zoom
    ? ([1, 1.5, 2, 2.5].filter((v) => v >= zoom.min - 0.05 && v <= zoom.max + 0.05))
    : [];

  return (
    <>
      {/* Animated Tap-to-Focus Reticle */}
      {focusPoint && (
        <div
          key={focusPoint.key}
          aria-hidden="true"
          style={{ left: `${focusPoint.xPct}%`, top: `${focusPoint.yPct}%` }}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-20"
        >
          <div className="w-14 h-14 rounded-2xl border-2 border-emerald-400 shadow-[0_0_16px_rgba(16,185,129,0.75)] animate-ping" />
        </div>
      )}

      {/* Bottom-Left Compact Focus / Zoom / Lens Pill Bar */}
      <div
        className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-1.5 z-20 pointer-events-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-1 pointer-events-auto">
          <button
            type="button"
            onClick={onRefocus}
            aria-label="Tap to refocus camera"
            title="Refocus camera"
            className="h-7 px-2 rounded-lg bg-black/70 hover:bg-black/85 text-white border border-white/20 text-[10px] font-bold inline-flex items-center gap-1 shadow-md cursor-pointer active:scale-95 transition"
          >
            <Crosshair className="w-3.5 h-3.5 text-emerald-400" />
            <span>Focus</span>
          </button>

          {rearCameraCount > 1 && onCycleRearLens && (
            <button
              type="button"
              onClick={onCycleRearLens}
              aria-label="Switch rear camera lens"
              title="Switch rear camera lens (e.g. Main vs Wide)"
              className="h-7 px-2 rounded-lg bg-black/70 hover:bg-black/85 text-white border border-white/20 text-[10px] font-bold inline-flex items-center gap-1 shadow-md cursor-pointer active:scale-95 transition"
            >
              <RefreshCw className="w-3 h-3 text-sky-400" />
              <span>Lens</span>
            </button>
          )}

          {onNativeMlkitScan && (
            <button
              type="button"
              onClick={onNativeMlkitScan}
              aria-label="Launch native Google HD auto-zoom scanner"
              title="Native Google Auto-Zoom Scanner (Best for tiny/blurry barcodes)"
              className="h-7 px-2 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white border border-emerald-300/40 text-[10px] font-extrabold inline-flex items-center gap-1 shadow-md cursor-pointer active:scale-95 transition"
            >
              <Sparkles className="w-3 h-3 text-amber-200" />
              <span>HD Scan</span>
            </button>
          )}
        </div>

        {zoom && presets.length > 1 && (
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-black/70 border border-white/20 shadow-md pointer-events-auto">
            {presets.map((preset) => {
              const isSelected = Math.abs(zoom.current - preset) < 0.2;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onSelectZoom(preset)}
                  aria-label={`Set camera zoom to ${preset}x`}
                  className={`h-6 px-1.5 rounded-md text-[10px] font-extrabold transition cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-500 text-white shadow-xs'
                      : 'text-slate-200 hover:bg-white/15'
                  }`}
                >
                  {preset}x
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
};
