import React, { useEffect, useId, useState } from 'react';
import { ArrowLeft, Home } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Q_RING_PATH,
  Q_SYMBOL_CENTER,
  Q_SYMBOL_TAIL_REVEAL_CLIP,
  Q_TAIL_PATH,
} from '@/components/brand/qGeometry';
import { useTheme } from '@/context/ThemeContext';
import { useLanguage } from '@/context/LanguageContext';
import { LOGIN_TRANSLATIONS, type LoginLanguage } from '@/components/Auth/loginTranslations';

export interface NotFoundPageProps {
  fullScreen?: boolean;
  homeHref?: string;
  homeLabel?: string;
  supportHref?: string;
  onNavigateHome?: () => void;
  onSupportClick?: () => void;
  className?: string;
}

const getStoredLang = (): LoginLanguage => {
  try {
    const saved = localStorage.getItem('quicker_login_lang');
    if (saved === 'en' || saved === 'mr' || saved === 'hi') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'en';
};

export function NotFoundPage({
  fullScreen = true,
  homeHref = '/',
  homeLabel,
  supportHref = '/#landing-support-section',
  onNavigateHome,
  onSupportClick,
  className,
}: NotFoundPageProps): React.JSX.Element {
  const uid = useId().replace(/:/g, '');
  const ringClipId = `q404-ring-clip-${uid}`;
  const tailClipId = `q404-tail-clip-${uid}`;

  const { brandTheme } = useTheme();
  const { language, t } = useLanguage();
  const isMonoTheme = brandTheme === 'mono';

  const activeLang: LoginLanguage =
    language === 'mr' || language === 'hi' ? language : getStoredLang();
  const localizedCopy = LOGIN_TRANSLATIONS[activeLang]?.notFound;

  const titleText =
    localizedCopy?.title || t('notFound.title') || "Looks like you're lost";
  const descriptionText =
    localizedCopy?.description ||
    t('notFound.description') ||
    "The page you're looking for doesn't exist or has been moved.";
  const resolvedHomeLabel =
    homeLabel || localizedCopy?.home || t('notFound.home') || 'Go to Home';
  const backLabel = localizedCopy?.back || t('notFound.back') || 'Go back';
  const supportLabel =
    localizedCopy?.support || t('notFound.support') || 'Need help? Contact Support';

  const [hasHistory] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.history.length > 1 : false
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevTitle = document.title;
    document.title = 'Page not found | Quiker';

    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    let createdRobotsMeta = false;
    const prevRobotsContent = robotsMeta?.getAttribute('content') ?? null;

    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
      createdRobotsMeta = true;
    }
    robotsMeta.setAttribute('content', 'noindex');

    return () => {
      document.title = prevTitle;
      if (createdRobotsMeta && robotsMeta?.parentNode) {
        robotsMeta.parentNode.removeChild(robotsMeta);
      } else if (robotsMeta) {
        if (prevRobotsContent !== null) {
          robotsMeta.setAttribute('content', prevRobotsContent);
        } else {
          robotsMeta.removeAttribute('content');
        }
      }
    };
  }, []);

  const fgColor = 'var(--logo-fg, currentColor)';
  const accentColor = isMonoTheme
    ? 'var(--logo-fg, currentColor)'
    : 'var(--logo-accent, var(--primary, currentColor))';

  const handleHomeClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onNavigateHome) {
      e.preventDefault();
      onNavigateHome();
      return;
    }
    if (typeof window !== 'undefined') {
      e.preventDefault();
      window.history.pushState(null, '', homeHref);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const handleBackClick = () => {
    if (typeof window !== 'undefined') {
      window.history.back();
    }
  };

  const handleSupportClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onSupportClick) {
      e.preventDefault();
      onSupportClick();
      return;
    }
    if (typeof window !== 'undefined') {
      e.preventDefault();
      window.history.pushState(null, '', supportHref);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <main
      className={cn(
        'relative w-full flex flex-col items-center justify-center px-4 py-12 bg-background text-foreground overflow-hidden',
        fullScreen ? 'min-h-[100dvh]' : 'min-h-[calc(100vh-8rem)] py-16',
        className
      )}
    >
      {/* Subtle 6-8% primary radial tint behind the 404 illustration (CSS-only) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(circle 340px at 50% 38%, rgb(var(--primary-rgb) / 0.075), transparent 72%)',
        }}
      />

      <section className="relative z-10 w-full max-w-md mx-auto flex flex-col items-center text-center gap-6">
        {/* 4 - Q - 4 inline SVG illustration (middle 0 is exact shared Q symbol geometry) */}
        <div role="img" aria-label="404" className="flex items-center justify-center">
          <svg
            viewBox="0 0 212 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            focusable="false"
            className="h-28 sm:h-36 md:h-44 w-auto max-w-full overflow-visible"
          >
            {/* Left geometric "4" (outer height y=8..52, strokeWidth=8.6 matching Q ring) */}
            <g
              stroke={fgColor}
              strokeWidth={Q_SYMBOL_CENTER.strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path
                d="M 41.7 12.3 L 12.3 37.5 L 51.7 37.5"
                pathLength={100}
                className="q404-four-stroke"
              />
              <path
                d="M 41.7 12.3 L 41.7 47.7"
                pathLength={100}
                className="q404-four-stroke"
              />
            </g>

            {/* Center Quiker "Q" from shared qGeometry.ts (x=76..140, center=(106,30)) */}
            <svg
              x="76"
              y="0"
              width="64"
              height="64"
              viewBox="0 0 64 64"
              overflow="visible"
            >
              <defs>
                <clipPath id={ringClipId}>
                  <path d={Q_RING_PATH} />
                </clipPath>
                <clipPath id={tailClipId}>
                  <path d={Q_SYMBOL_TAIL_REVEAL_CLIP} clipRule="evenodd" />
                </clipPath>
              </defs>

              {/* Q Ring draws clockwise from 12 o'clock */}
              <g clipPath={`url(#${ringClipId})`}>
                <circle
                  cx={Q_SYMBOL_CENTER.cx}
                  cy={Q_SYMBOL_CENTER.cy}
                  r={Q_SYMBOL_CENTER.midR}
                  fill="none"
                  stroke={fgColor}
                  strokeWidth={Q_SYMBOL_CENTER.strokeWidth + 1.2}
                  strokeLinecap="round"
                  pathLength={100}
                  transform={`rotate(-90 ${Q_SYMBOL_CENTER.cx} ${Q_SYMBOL_CENTER.cy})`}
                  className="q404-ring-draw"
                />
              </g>

              {/* Q Tail slides in behind ring gate, then gently searches (-8deg to +8deg, 4s) */}
              <g clipPath={`url(#${tailClipId})`}>
                <g className="q404-tail-swing">
                  <path
                    d={Q_TAIL_PATH}
                    fill={accentColor}
                    className="q404-tail-intro"
                  />
                </g>
              </g>
            </svg>

            {/* Right geometric "4" (symmetric x=156..204, baseline y=8..52, strokeWidth=8.6) */}
            <g
              transform="translate(148, 0)"
              stroke={fgColor}
              strokeWidth={Q_SYMBOL_CENTER.strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            >
              <path
                d="M 41.7 12.3 L 12.3 37.5 L 51.7 37.5"
                pathLength={100}
                className="q404-four-stroke"
              />
              <path
                d="M 41.7 12.3 L 41.7 47.7"
                pathLength={100}
                className="q404-four-stroke"
              />
            </g>
          </svg>
        </div>

        {/* Heading & Subtext */}
        <div className="space-y-2.5">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
            {titleText}
          </h1>
          <p className="text-base leading-relaxed text-muted-foreground">
            {descriptionText}
          </p>
        </div>

        {/* Primary & Secondary Actions */}
        <div className="flex flex-col sm:flex-row gap-3 justify-center w-full sm:w-auto">
          <Button asChild size="default" className="min-h-[44px] px-6">
            <a href={homeHref} onClick={handleHomeClick}>
              <Home className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{resolvedHomeLabel}</span>
            </a>
          </Button>

          {hasHistory && (
            <Button
              type="button"
              variant="outline"
              size="default"
              onClick={handleBackClick}
              className="min-h-[44px] px-5"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{backLabel}</span>
            </Button>
          )}
        </div>

        {/* Muted Help & Support link */}
        <p className="text-sm text-muted-foreground">
          <a
            href={supportHref}
            onClick={handleSupportClick}
            className="inline-flex items-center min-h-[36px] px-2 rounded-lg font-medium hover:text-foreground underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {supportLabel}
          </a>
        </p>
      </section>
    </main>
  );
}
