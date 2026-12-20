import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { QuickerStoreLogo } from './QuickerStoreLogo';
import { useLanguage } from '../../context/LanguageContext';
import { isNativePlatform } from '../../services/capacitorService';
import { 
  Download, 
  Smartphone, 
  Zap, 
  WifiOff, 
  ShieldCheck, 
  Bell, 
  X, 
  CheckCircle2,
  ExternalLink
} from 'lucide-react';

interface AppDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const GOOGLE_PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.yogeshwari.dairyinventory';
const DIRECT_ANDROID_APK_URL =
  'https://quicker-store.vercel.app/downloads/quicker-store.apk';

export const AppDownloadModal: React.FC<AppDownloadModalProps> = ({ isOpen, onClose }) => {
  useLanguage();
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isNativePlatform());
  const [showManualGuide, setShowManualGuide] = useState(false);

  // Detect platform
  const isIOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    // Detect if already installed
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstalled(true);
          setTimeout(() => onClose(), 1600);
        }
      } catch (err) {
        console.warn('Install prompt error:', err);
        setShowManualGuide(true);
      }
    } else {
      // If browser doesn't support automatic prompt, show step-by-step 1-tap guide
      setShowManualGuide(true);
    }
  };

  if (!isOpen) return null;

  const modalContent = (
    <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-4">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-black/70 backdrop-blur-sm transition-opacity" 
        onClick={onClose} 
      />

      {/* Modal / Bottom Sheet Card */}
      <div className="relative z-10 w-full max-w-lg bg-white dark:bg-[#121F1B] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#24352F] shadow-2xl overflow-hidden transition-all max-h-[90vh] flex flex-col">
        
        {/* Top Decorative Header Accent */}
        <div className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-teal-400 to-amber-400 shrink-0" />

        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3.5 top-3.5 p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-[#1A2A25] dark:hover:bg-[#253932] transition z-20"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Modal Scrollable Body */}
        <div className="p-5 sm:p-7 overflow-y-auto space-y-4">
          
          {/* Brand Header */}
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 p-1 border border-emerald-500/30 shadow-md shrink-0 overflow-hidden flex items-center justify-center">
              <QuickerStoreLogo size="lg" showWordmark={false} />
            </div>
            <div className="min-w-0 flex-1">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-[10px] font-extrabold text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800/40 mb-1">
                <Smartphone className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span>{'Official Mobile App'}</span>
              </span>
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight leading-tight">
                {'Inventory & POS Billing App'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8FA69C] mt-0.5 font-medium line-clamp-1">
                {'Instant billing, offline cash sync & full screen mode'}
              </p>
            </div>
          </div>

          {/* Success banner if installed */}
          {isInstalled && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800/60 flex items-center gap-2.5 text-xs font-bold text-emerald-800 dark:text-emerald-300 animate-fadeIn">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>
                {isNativePlatform()
                  ? 'Running official Quicker Store Android APK with native camera and offline storage.'
                  : 'App successfully installed! You can now launch it directly from your home screen.'}
              </span>
            </div>
          )}

          {/* App Key Benefits Grid (4 points) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            
            {/* 1. Fast POS */}
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1A2A25]/60 border border-slate-200/80 dark:border-[#24352F] flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs font-black text-slate-900 dark:text-white leading-tight">
                  {'1-Second Billing'}
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] mt-0.5 leading-snug">
                  {'Launch counter billing in 1 tap from home screen'}
                </p>
              </div>
            </div>

            {/* 2. Offline Mode */}
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1A2A25]/60 border border-slate-200/80 dark:border-[#24352F] flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-teal-500/15 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                <WifiOff className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs font-black text-slate-900 dark:text-white leading-tight">
                  {'Offline Ready'}
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] mt-0.5 leading-snug">
                  {'Keep selling smoothly even without internet connection'}
                </p>
              </div>
            </div>

            {/* 3. Alerts */}
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1A2A25]/60 border border-slate-200/80 dark:border-[#24352F] flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs font-black text-slate-900 dark:text-white leading-tight">
                  {'Smart Alerts'}
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] mt-0.5 leading-snug">
                  {'Real-time low stock & FEFO expiry notifications'}
                </p>
              </div>
            </div>

            {/* 4. Full screen & Security */}
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#1A2A25]/60 border border-slate-200/80 dark:border-[#24352F] flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs font-black text-slate-900 dark:text-white leading-tight">
                  {'Full Screen & Secure'}
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-[#8FA69C] mt-0.5 leading-snug">
                  {'Native app experience without browser address bar'}
                </p>
              </div>
            </div>

          </div>

          {/* Manual Install Instruction Box (If browser prompt is not native) */}
          {showManualGuide && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/60 text-xs text-amber-950 dark:text-amber-200 space-y-2 animate-fadeIn">
              <div className="font-extrabold flex items-center gap-1.5 text-amber-800 dark:text-amber-400">
                <Smartphone className="w-4 h-4" />
                <span>{'How to add to Home Screen?'}</span>
              </div>
              {isIOS ? (
                <ol className="list-decimal pl-4 space-y-1 font-medium text-[11px]">
                  <li>{'Tap the Share button (⎋) at the bottom of Safari.'}</li>
                  <li>{'Select "Add to Home Screen" (⊞).'}</li>
                  <li>{'Tap "Add" at top right to install!'}</li>
                </ol>
              ) : (
                <ol className="list-decimal pl-4 space-y-1 font-medium text-[11px]">
                  <li>{'Tap the three dots menu (⋮) in your Chrome browser.'}</li>
                  <li>{'Tap "Install App" or "Add to Home screen".'}</li>
                  <li>{'Confirm "Install" to complete installation!'}</li>
                </ol>
              )}
            </div>
          )}

        </div>

        {/* Action Buttons Footer: Play Store + Direct APK + Web PWA Install */}
        <div className="p-4 sm:p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] sm:pb-5 bg-slate-50 dark:bg-[#15231F] border-t border-slate-200 dark:border-[#24352F] space-y-2.5 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Google Play Store Button */}
            <a
              href={GOOGLE_PLAY_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-2xl bg-slate-950 hover:bg-slate-900 dark:bg-black dark:hover:bg-neutral-900 text-white border border-slate-700/70 shadow-sm active:scale-[0.98] transition-all"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
                <path fill="#00E676" d="M3.6 2.3L14.2 12 3.6 21.7c-.4-.3-.6-.8-.6-1.4V3.7c0-.6.2-1.1.6-1.4z" />
                <path fill="#00B0FF" d="M14.2 12l3.4-3.2L5.3 2c-.6-.3-1.2-.3-1.7.3L14.2 12z" />
                <path fill="#FF3D00" d="M17.6 15.2L14.2 12 3.6 21.7c.5.6 1.1.6 1.7.3l12.3-6.8z" />
                <path fill="#FFC400" d="M21 12c0 .6-.3 1.1-.9 1.4l-2.5 1.8L14.2 12l3.4-3.2 2.5 1.8c.6.3.9.8.9 1.4z" />
              </svg>
              <div className="text-left leading-tight">
                <div className="text-[9px] uppercase tracking-wider text-slate-300 font-semibold">
                  Get it on
                </div>
                <div className="text-xs font-extrabold text-white">
                  Google Play
                </div>
              </div>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" />
            </a>

            {/* Primary Web / Home Screen App Install Button */}
            <button
              type="button"
              onClick={handleInstallClick}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs sm:text-sm shadow-lg shadow-emerald-950/20 active:scale-[0.98] transition-all cursor-pointer"
            >
              <Download className="w-4 h-4 stroke-[2.5] shrink-0" />
              <span>Install Web App</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <a
              href={DIRECT_ANDROID_APK_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:underline"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Download Direct Android APK</span>
            </a>

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 dark:text-[#8FA69C] hover:bg-slate-200/70 dark:hover:bg-[#1A2A25] transition cursor-pointer"
            >
              Continue on Web
            </button>
          </div>
        </div>

      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
