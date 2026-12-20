import React from 'react';
import { Logo } from '../brand/Logo';

interface QuickerStoreLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  showSubtitle?: boolean;
  inverted?: boolean;
  className?: string;
}

export const QuickerStoreLogo: React.FC<QuickerStoreLogoProps> = ({
  size = 'md',
  showWordmark = true,
  inverted = false,
  className = '',
}) => {
  const px = size === 'lg' ? 48 : size === 'sm' ? 28 : 36;
  return (
    <Logo
      variant={showWordmark ? 'full' : 'symbol'}
      app="store"
      size={px}
      onBrandPanel={inverted}
      className={className}
    />
  );
};
