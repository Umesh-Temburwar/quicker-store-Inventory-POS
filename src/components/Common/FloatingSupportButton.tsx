import React, { useEffect, useState } from 'react';
import { Headset } from 'lucide-react';
import { SupportModal } from './SupportSection';

interface FloatingSupportButtonProps {
  /** Place above mobile bottom nav bar inside the authenticated app */
  insideApp?: boolean;
  /** Hide floating button when mobile drawer menu is open */
  hidden?: boolean;
  defaultName?: string;
  defaultStoreName?: string;
  defaultEmail?: string;
}

export const FloatingSupportButton: React.FC<FloatingSupportButtonProps> = ({
  insideApp = false,
  hidden = false,
  defaultName,
  defaultStoreName,
  defaultEmail,
}) => {
  const [isSupportOpen, setIsSupportOpen] = useState(false);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  // Hide floating support FAB while soft keyboard is open on mobile devices
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const onResize = () => {
      const keyboardVisible = window.innerHeight - vv.height > 150;
      setIsKeyboardOpen(keyboardVisible);
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);

  const isSuppressed = hidden || isKeyboardOpen;

  return (
    <>
      {!isSuppressed && (
        <div
          className={`fixed right-4 sm:right-6 z-30 pointer-events-auto ${
            insideApp
              ? 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-6'
              : 'bottom-[calc(1rem+env(safe-area-inset-bottom))]'
          }`}
        >
          <div className="relative group">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full bg-primary animate-support-halo"
            />
            <button
              type="button"
              onClick={() => setIsSupportOpen(true)}
              aria-label="Open Support"
              title="Need help? Contact Support"
              className="relative w-12 h-12 rounded-full bg-primary text-primary-foreground border border-white/25 shadow-lg hover:shadow-xl flex items-center justify-center transition-shadow cursor-pointer animate-support-bob focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Headset className="w-6 h-6 shrink-0" aria-hidden="true" />
            </button>

            <span
              role="tooltip"
              className="pointer-events-none hidden sm:inline-flex items-center px-2.5 py-1 rounded-lg bg-[var(--surface-1)] text-[var(--fg)] border border-[var(--border)] shadow-md text-xs font-semibold whitespace-nowrap absolute right-full mr-2.5 top-1/2 -translate-y-1/2 opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150"
            >
              Support
            </span>
          </div>
        </div>
      )}

      <SupportModal
        isOpen={isSupportOpen}
        onClose={() => setIsSupportOpen(false)}
        defaultName={defaultName}
        defaultStoreName={defaultStoreName}
        defaultEmail={defaultEmail}
      />
    </>
  );
};
