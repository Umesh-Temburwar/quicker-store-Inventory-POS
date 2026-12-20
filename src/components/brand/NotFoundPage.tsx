import React from 'react';
import {
  NotFoundPage as BaseNotFoundPage,
  type NotFoundPageProps,
} from '@/components/ui/404-page-not-found';
import { useAuth } from '@/context/AuthContext';
import { getDefaultAllowedView, getEffectiveUserAccess } from '@/lib/permissions';

export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  fullScreen = true,
  homeHref,
  supportHref,
  onNavigateHome,
  onSupportClick,
  ...rest
}) => {
  const { user, role, workerProfile } = useAuth();
  const isLoggedIn = Boolean(user);
  const defaultAppView = isLoggedIn
    ? getDefaultAllowedView(getEffectiveUserAccess(role, workerProfile))
    : null;

  const resolvedHomeHref =
    homeHref || (defaultAppView ? `/#/${defaultAppView}` : '/');

  const resolvedSupportHref =
    supportHref || (isLoggedIn ? '/#/support' : '/#landing-support-section');

  const handleNavigateHome =
    onNavigateHome ||
    (() => {
      if (typeof window === 'undefined') return;
      if (isLoggedIn && defaultAppView) {
        window.history.pushState({ view: defaultAppView }, '', `/#/${defaultAppView}`);
      } else {
        window.history.pushState(null, '', resolvedHomeHref);
      }
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

  const handleSupport =
    onSupportClick ||
    (() => {
      if (typeof window === 'undefined') return;
      if (isLoggedIn) {
        window.history.pushState({ view: 'support' }, '', '/#/support');
      } else {
        window.history.pushState(null, '', '/#landing-support-section');
      }
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

  return (
    <BaseNotFoundPage
      fullScreen={fullScreen}
      homeHref={resolvedHomeHref}
      supportHref={resolvedSupportHref}
      onNavigateHome={handleNavigateHome}
      onSupportClick={handleSupport}
      {...rest}
    />
  );
};

export default NotFoundPage;
