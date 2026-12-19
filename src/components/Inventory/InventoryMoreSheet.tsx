import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  LayoutGrid,
  List,
  Table2,
  Download,
  Printer,
  Eye,
  FileSpreadsheet,
  Image as ImageIcon,
  Calendar,
  Tag,
  Sparkles
} from 'lucide-react';
import { ExpiryStatus } from '../../types';
import { useLanguage } from '../../context/LanguageContext';

export type InventoryViewMode = 'cards' | 'list' | 'table';

interface CategoryOption {
  id: string;
  label: string;
}

interface ExpiryOption {
  id: ExpiryStatus | 'ALL';
  label: string;
  count?: number;
}

interface InventoryMoreSheetProps {
  isOpen: boolean;
  viewMode: InventoryViewMode;
  selectedCategory: string;
  selectedExpiryFilter: ExpiryStatus | 'ALL';
  categories: CategoryOption[];
  expiryOptions: ExpiryOption[];
  onClose: () => void;
  onChangeViewMode: (mode: InventoryViewMode) => void;
  onChangeCategory: (category: string) => void;
  onChangeExpiryFilter: (status: ExpiryStatus | 'ALL') => void;
  onDownloadPDF?: () => void;
  onViewPDF?: () => void;
  onPrintPDF?: () => void;
  onExportCSV?: () => void;
  onOpenPhotoDatabase?: () => void;
  onOpenBannersModal?: () => void;
  onOpenBrandLogosModal?: () => void;
}

export const InventoryMoreSheet: React.FC<InventoryMoreSheetProps> = ({
  isOpen,
  viewMode,
  selectedCategory,
  selectedExpiryFilter,
  categories,
  expiryOptions,
  onClose,
  onChangeViewMode,
  onChangeCategory,
  onChangeExpiryFilter,
  onDownloadPDF,
  onViewPDF,
  onPrintPDF,
  onExportCSV,
  onOpenPhotoDatabase,
  onOpenBannersModal,
  onOpenBrandLogosModal
}) => {
  const { tr } = useLanguage();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sheetContent = (
    <div
      className="fixed inset-0 z-[105] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150 motion-reduce:animate-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="More inventory options"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-[#131F1B] text-slate-900 dark:text-[#E7F0EC] border-t sm:border border-slate-200 dark:border-[#24352F] rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[88dvh] flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 duration-200 ease-out motion-reduce:animate-none pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] sm:pb-4"
      >
        {/* Drag Handle */}
        <div className="sm:hidden flex justify-center pt-2 pb-1 shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-[#2C4139]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-[#24352F] shrink-0">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            {'View, Filters & Exports'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={'Close options'}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1A2A25] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto overscroll-contain pb-28 sm:pb-4">
          {/* 1. Layout View Mode */}
          <div className="space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8FA69C]">
              {'Layout View'}
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'cards', label: 'Cards', icon: LayoutGrid },
                  { id: 'list', label: 'List', icon: List },
                  { id: 'table', label: 'Table', icon: Table2 }
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = viewMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onChangeViewMode(item.id);
                      onClose();
                    }}
                    className={`min-h-[44px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 dark:bg-[#1A2A25] text-slate-700 dark:text-[#E7F0EC] border-slate-200 dark:border-[#24352F]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Category Filter */}
          <div className="space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8FA69C] inline-flex items-center gap-1">
              <Tag className="w-3.5 h-3.5" />
              <span>{'Category'}</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => onChangeCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 dark:bg-[#1A2A25] text-slate-700 dark:text-[#8FA69C] border-slate-200 dark:border-[#24352F]'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Batch Expiry Filter */}
          <div className="space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8FA69C] inline-flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" />
              <span>{'Batch Expiry Filter'}</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {expiryOptions.map((opt) => {
                const active = selectedExpiryFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeExpiryFilter(opt.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                      active
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 dark:bg-[#1A2A25] text-slate-700 dark:text-[#8FA69C] border-slate-200 dark:border-[#24352F]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {opt.count !== undefined && (
                      <span className="text-[10px] font-mono opacity-80">{opt.count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Secondary Actions (PDF, Print, CSV, Photo Database) */}
          {(onDownloadPDF || onPrintPDF || onViewPDF || onExportCSV || onOpenPhotoDatabase || onOpenBannersModal || onOpenBrandLogosModal) && (
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-[#24352F]">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8FA69C]">
              {'Reports & Tools'}
            </span>
            <div className="grid grid-cols-2 gap-2">
              {onDownloadPDF && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onDownloadPDF();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#1A2A25] hover:bg-slate-100 dark:hover:bg-[#223630] border border-slate-200 dark:border-[#24352F] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{'Stock PDF'}</span>
                </button>
              )}

              {onPrintPDF && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onPrintPDF();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#1A2A25] hover:bg-slate-100 dark:hover:bg-[#223630] border border-slate-200 dark:border-[#24352F] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="w-4 h-4 text-slate-500 dark:text-[#8FA69C] shrink-0" />
                  <span>{'Print'}</span>
                </button>
              )}

              {onViewPDF && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewPDF();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#1A2A25] hover:bg-slate-100 dark:hover:bg-[#223630] border border-slate-200 dark:border-[#24352F] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Eye className="w-4 h-4 text-slate-500 dark:text-[#8FA69C] shrink-0" />
                  <span>{'View PDF'}</span>
                </button>
              )}

              {onExportCSV && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onExportCSV();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#1A2A25] hover:bg-slate-100 dark:hover:bg-[#223630] border border-slate-200 dark:border-[#24352F] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{'CSV / Excel'}</span>
                </button>
              )}

              {onOpenPhotoDatabase && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPhotoDatabase();
                  }}
                  className="col-span-2 min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#1A2A25] hover:bg-slate-100 dark:hover:bg-[#223630] border border-slate-200 dark:border-[#24352F] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{'Photo Database Manager'}</span>
                </button>
              )}

              {onOpenBannersModal && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBannersModal();
                  }}
                  className="col-span-2 min-h-[44px] px-3 rounded-xl bg-purple-50 dark:bg-purple-950/30 hover:bg-purple-100 dark:hover:bg-purple-900/30 border border-purple-200 dark:border-purple-800 text-purple-800 dark:text-purple-300 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                  <span>{'E-Commerce Top Posters & Banners'}</span>
                </button>
              )}

              {onOpenBrandLogosModal && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBrandLogosModal();
                  }}
                  className="col-span-2 min-h-[44px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/30 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Tag className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{'Brand Master & Logos Manager'}</span>
                </button>
              )}
            </div>
          </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(sheetContent, document.body) : sheetContent;
};
