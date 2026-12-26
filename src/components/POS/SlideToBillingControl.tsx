import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, ChevronRight } from 'lucide-react';
import { triggerHaptic } from '../../services/hapticService';

interface SlideToBillingControlProps {
  disabled: boolean;
  itemCount: number;
  netPayable: number;
  onComplete: () => void;
  label?: string;
  reviewButtonLabel?: string;
}

const COMPLETION_THRESHOLD = 0.86;
const THUMB_SIZE_PX = 48;
const TRACK_PADDING_PX = 4;

/**
 * Interactive Slide-to-Billing control with touch/mouse drag, progress fill,
 * snap-back on incomplete release, keyboard activation, and an accessible
 * fallback Review Bill button. Never finalizes sales or deducts inventory —
 * only finishes scanning and transitions cleanly to Bill Review.
 */
export const SlideToBillingControl: React.FC<SlideToBillingControlProps> = ({
  disabled,
  itemCount,
  netPayable,
  onComplete,
  label = 'Slide to Billing',
  reviewButtonLabel = 'Review Bill',
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const completedRef = useRef(false);
  const isDraggingRef = useRef(false);
  const startXRef = useRef(0);
  const maxTravelRef = useRef(1);
  const currentOffsetRef = useRef(0);

  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);

  // Reset completion lock if cart becomes empty or component re-enables
  useEffect(() => {
    if (disabled) {
      completedRef.current = false;
      isDraggingRef.current = false;
      currentOffsetRef.current = 0;
      setDragOffsetPx(0);
      setProgress(0);
      setIsDragging(false);
      setIsCompleted(false);
    }
  }, [disabled]);

  // Re-arm slider shortly after completion so staying mounted or returning with items still allows sliding again
  useEffect(() => {
    if (!isCompleted) return;
    const timer = window.setTimeout(() => {
      completedRef.current = false;
      isDraggingRef.current = false;
      currentOffsetRef.current = 0;
      setDragOffsetPx(0);
      setProgress(0);
      setIsDragging(false);
      setIsCompleted(false);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [isCompleted]);

  const computeMaxTravel = useCallback(() => {
    const track = trackRef.current;
    if (!track) return 200;
    return Math.max(40, track.clientWidth - THUMB_SIZE_PX - TRACK_PADDING_PX * 2);
  }, []);

  const finishGesture = useCallback(() => {
    if (disabled || completedRef.current) return;
    completedRef.current = true;
    isDraggingRef.current = false;
    const maxTravel = computeMaxTravel();
    currentOffsetRef.current = maxTravel;
    setDragOffsetPx(maxTravel);
    setProgress(1);
    setIsDragging(false);
    setIsCompleted(true);
    triggerHaptic('success');
    onComplete();
  }, [disabled, computeMaxTravel, onComplete]);

  const updateDragPosition = useCallback((clientX: number) => {
    if (!isDraggingRef.current || completedRef.current) return;
    const delta = clientX - startXRef.current;
    const maxTravel = maxTravelRef.current;
    const clamped = Math.max(0, Math.min(maxTravel, delta));
    const ratio = maxTravel > 0 ? clamped / maxTravel : 0;
    currentOffsetRef.current = clamped;
    setDragOffsetPx(clamped);
    setProgress(ratio);
  }, []);

  const endDrag = useCallback(() => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);
    const maxTravel = maxTravelRef.current;
    const ratio = maxTravel > 0 ? currentOffsetRef.current / maxTravel : 0;
    if (ratio >= COMPLETION_THRESHOLD && !disabled && !completedRef.current) {
      finishGesture();
    } else {
      currentOffsetRef.current = 0;
      setDragOffsetPx(0);
      setProgress(0);
    }
  }, [disabled, finishGesture]);

  useEffect(() => {
    if (!isDragging) return;
    const onPointerMove = (e: PointerEvent) => updateDragPosition(e.clientX);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) updateDragPosition(e.touches[0].clientX);
    };
    const onMouseMove = (e: MouseEvent) => updateDragPosition(e.clientX);
    const onUp = () => endDrag();

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onUp);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isDragging, updateDragPosition, endDrag]);

  const beginDrag = (clientX: number) => {
    if (disabled || completedRef.current) return;
    maxTravelRef.current = computeMaxTravel();
    startXRef.current = clientX - currentOffsetRef.current;
    isDraggingRef.current = true;
    setIsDragging(true);
    triggerHaptic('tap');
  };

  return (
    <div className="space-y-2 pb-[env(safe-area-inset-bottom,0px)]">
      <div className="flex items-center gap-2">
        {/* Interactive Slide Track */}
        <div
          ref={trackRef}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={`${label}. Slide to open bill review with ${itemCount} products totalling ₹${netPayable.toFixed(2)}. Press Enter or Space to review bill.`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          aria-disabled={disabled}
          onKeyDown={(e) => {
            if (disabled) return;
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
              e.preventDefault();
              finishGesture();
            }
          }}
          className={`relative flex-1 h-14 rounded-full p-1 select-none overflow-hidden border-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
            disabled
              ? 'bg-slate-200 dark:bg-[#192823] border-slate-300 dark:border-[#2B4039] cursor-not-allowed'
              : isCompleted
              ? 'bg-emerald-700 border-emerald-400 shadow-lg shadow-emerald-600/30'
              : 'bg-emerald-950 dark:bg-[#0A1713] border-emerald-500/70 shadow-lg shadow-emerald-950/30 cursor-grab active:cursor-grabbing'
          }`}
        >
          {/* Progress Fill */}
          <div
            aria-hidden="true"
            className={`absolute inset-y-0 left-0 rounded-full ${
              isDragging ? '' : 'transition-all duration-200 ease-out motion-reduce:transition-none'
            } ${
              disabled
                ? 'bg-slate-300/40 dark:bg-slate-700/30'
                : 'bg-gradient-to-r from-emerald-600 to-teal-500'
            }`}
            style={{
              width: disabled
                ? '0%'
                : isCompleted
                ? '100%'
                : `${Math.min(100, Math.max(0, Math.round(progress * 100)))}%`,
            }}
          />

          {/* Center Instruction Text */}
          <div
            aria-hidden="true"
            className="relative z-10 h-full flex items-center justify-center gap-1.5 pl-14 pr-4 pointer-events-none"
          >
            <span
              className={`text-xs sm:text-sm font-extrabold tracking-wide transition-opacity duration-150 truncate ${
                disabled
                  ? 'text-slate-600 dark:text-slate-300'
                  : 'text-white'
              }`}
              style={{ opacity: progress > 0.65 ? 0.35 : 1 }}
            >
              {disabled
                ? 'Add products to slide to billing'
                : isCompleted
                ? 'Opening Bill Review...'
                : label}
            </span>
            {!disabled && !isCompleted && (
              <span className="inline-flex items-center text-emerald-300 animate-pulse motion-reduce:animate-none shrink-0">
                <ChevronRight className="w-4 h-4 -mr-2" />
                <ChevronRight className="w-4 h-4" />
              </span>
            )}
          </div>

          {/* Draggable Circular Thumb */}
          <div
            onPointerDown={(e) => {
              if (disabled) return;
              e.preventDefault();
              beginDrag(e.clientX);
            }}
            onTouchStart={(e) => {
              if (disabled || !e.touches[0]) return;
              beginDrag(e.touches[0].clientX);
            }}
            onMouseDown={(e) => {
              if (disabled) return;
              beginDrag(e.clientX);
            }}
            className={`absolute top-1 left-1 z-20 w-12 h-12 rounded-full flex items-center justify-center shadow-lg touch-none ${
              isDragging ? 'scale-105' : 'transition-transform duration-200 ease-out motion-reduce:transition-none'
            } ${
              disabled
                ? 'bg-slate-400 dark:bg-slate-600 text-white'
                : isCompleted
                ? 'bg-white text-emerald-700 ring-2 ring-emerald-300'
                : 'bg-white text-emerald-700 ring-2 ring-emerald-400/70 hover:bg-emerald-50'
            }`}
            style={{
              transform: `translate3d(${dragOffsetPx}px, 0, 0)`,
            }}
          >
            {isCompleted ? (
              <CheckCircle2 className="w-6 h-6" />
            ) : (
              <ArrowRight className="w-5 h-5 stroke-[2.75]" />
            )}
          </div>
        </div>

        {/* Accessible Alternative Review Bill Button */}
        <button
          type="button"
          disabled={disabled}
          onClick={finishGesture}
          aria-label={`${reviewButtonLabel} (${itemCount} items)`}
          className="h-14 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 dark:disabled:bg-[#192823] disabled:text-slate-400 text-white font-extrabold text-xs shrink-0 inline-flex items-center gap-1.5 shadow-md active:scale-[0.97] transition cursor-pointer disabled:cursor-not-allowed"
        >
          <span className="hidden sm:inline">{reviewButtonLabel}</span>
          <span className="sm:hidden">Bill</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
