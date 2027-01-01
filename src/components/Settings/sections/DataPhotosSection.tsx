import React, { useMemo } from 'react';
import { Image as ImageIcon, Layers, Tag, HeartPulse, Globe } from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { SettingSection, SettingRow } from '../SettingsPrimitives';
import { SettingsScopeBadge } from '../components/SettingsScopeBadge';
import { DataBackupRestore } from '../DataBackupRestore';

interface DataPhotosSectionProps {
  onOpenPhotoDatabase: () => void;
  onOpenCategoryPhotos?: () => void;
  onOpenBrandLogos?: () => void;
  onOpenImageHealth?: () => void;
  onOpenBarcodeIntegrations?: () => void;
}

export const DataPhotosSection: React.FC<DataPhotosSectionProps> = ({
  onOpenPhotoDatabase,
  onOpenCategoryPhotos,
  onOpenBrandLogos,
  onOpenImageHealth,
  onOpenBarcodeIntegrations,
}) => {
  const { products } = useStore();

  // Count products missing or with invalid image URLs from existing store state (zero extra queries)
  const imageIssueCount = useMemo(() => {
    return products.reduce((count, prod) => {
      const url = (prod.image_url || '').trim();
      const hasValidUrl = /^https?:\/\//i.test(url);
      return hasValidUrl ? count : count + 1;
    }, 0);
  }, [products]);

  return (
    <SettingSection title="DATA & PHOTOS" anchorId="settings-data" indexLabel="Data & Photos">
      <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-white dark:bg-[#131F1B]">
        <span className="text-xs font-medium text-slate-500 dark:text-[#8FA69C]">
          Cloud catalogue media assets for this store (Backup below is device-only)
        </span>
        <SettingsScopeBadge scope="whole_store" />
      </div>
      <SettingRow
        icon={<ImageIcon className="w-5 h-5" />}
        tone="emerald"
        title="Product Photo Database"
        subtitle="Audit & update packshots"
        onClick={onOpenPhotoDatabase}
        showChevron
      />

      {onOpenCategoryPhotos && (
        <SettingRow
          icon={<Layers className="w-5 h-5" />}
          tone="emerald"
          title="Category Photos & Custom URLs"
          subtitle="Update category images for E-Commerce & POS"
          onClick={onOpenCategoryPhotos}
          showChevron
        />
      )}

      {onOpenBrandLogos && (
        <SettingRow
          icon={<Tag className="w-5 h-5" />}
          tone="emerald"
          title="Brand Master & Logos"
          subtitle="Manage brand logos, priority order & E-Commerce visibility"
          onClick={onOpenBrandLogos}
          showChevron
        />
      )}

      {onOpenImageHealth && (
        <SettingRow
          icon={<HeartPulse className="w-5 h-5" />}
          tone={imageIssueCount > 0 ? 'amber' : 'emerald'}
          title="Product Image Health"
          subtitle="Fix missing, broken, or non-square product photos"
          onClick={onOpenImageHealth}
          badgeCount={imageIssueCount}
          showChevron
        />
      )}

      {onOpenBarcodeIntegrations && (
        <SettingRow
          icon={<Globe className="w-5 h-5" />}
          tone="emerald"
          title="Barcode Database & API Integrations"
          subtitle="Open Food/Beauty/Products, Pharma, Books, Quotas & Unknown Barcodes"
          onClick={onOpenBarcodeIntegrations}
          showChevron
        />
      )}

      {/* Backup & Restore (device-level JSON export / import) */}
      <DataBackupRestore />
    </SettingSection>
  );
};
