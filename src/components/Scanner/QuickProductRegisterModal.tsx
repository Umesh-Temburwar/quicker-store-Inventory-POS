import React, { useState, useEffect, useRef } from 'react';
import { useStore } from '../../context/StoreContext';
import { useLanguage } from '../../context/LanguageContext';
import { useUserCategories } from '../../utils/userCategories';
import { Product, ProductCategory, ProductUnit } from '../../types';
import { translateProductNameSync } from '../../lib/productTranslator';
import { validateBarcode } from '../../utils/barcodeChecksum';
import { playSuccessChime } from '../../utils/audioUtils';
import { supabase } from '../../lib/supabase';
import {
  startMobileVoiceRecognition,
  MobileVoiceController,
  VoiceLanguage
} from '../../lib/voiceProductRecognizer';
import { X, Barcode, Sparkles, Save, CheckCircle2, AlertCircle, ShoppingCart, Mic } from 'lucide-react';

interface QuickProductRegisterModalProps {
  isOpen: boolean;
  onClose: () => void;
  barcode: string;
  mode?: 'pos' | 'catalogue' | 'inventory';
  onProductCreated?: (product: Product) => void;
}

export const QuickProductRegisterModal: React.FC<QuickProductRegisterModalProps> = ({
  isOpen,
  onClose,
  barcode,
  mode = 'pos',
  onProductCreated
}) => {
  const { addProduct, publishProductToCatalogue } = useStore();
  const { language, tr } = useLanguage();
  const { categories: userCategories, defaultCategory, ensureCategoryIncluded } = useUserCategories();

  const [name, setName] = useState('');
  const [marathiName, setMarathiName] = useState('');
  const [category, setCategory] = useState<ProductCategory>(defaultCategory);
  const [unit, setUnit] = useState<ProductUnit>('Piece');
  const [sellingPrice, setSellingPrice] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [stockQuantity, setStockQuantity] = useState(mode === 'pos' ? '1' : '0');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  /** PHASE 110 — outcome of publishing this barcode to the shared STATE catalogue. */
  const [catalogueStatus, setCatalogueStatus] = useState<'idle' | 'published' | 'queued'>('idle');
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const voiceLang: VoiceLanguage = 'en-IN';
  const voiceControllerRef = useRef<MobileVoiceController | null>(null);

  const cleanBarcode = barcode.trim();
  const validation = validateBarcode(cleanBarcode);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setMarathiName('');
      setCategory(defaultCategory);
      setUnit('Piece');
      setSellingPrice('');
      setPurchasePrice('');
      setStockQuantity(mode === 'pos' ? '1' : '0');
      setErrorMsg(null);
      setCatalogueStatus('idle');
      setVoiceTranscript('');
      setVoiceError(null);
      setIsVoiceListening(false);
    } else if (voiceControllerRef.current) {
      voiceControllerRef.current.abort();
      voiceControllerRef.current = null;
      setIsVoiceListening(false);
    }
    return () => {
      if (voiceControllerRef.current) {
        voiceControllerRef.current.abort();
        voiceControllerRef.current = null;
      }
    };
  }, [isOpen, barcode, mode]);

  const handleVoiceToggle = () => {
    if (isVoiceListening) {
      voiceControllerRef.current?.stop();
      voiceControllerRef.current = null;
      setIsVoiceListening(false);
      return;
    }

    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    setVoiceError(null);
    setVoiceTranscript('');

    const controller = startMobileVoiceRecognition({
      lang: voiceLang,
      uiLang: 'en',
      onStart: () => setIsVoiceListening(true),
      onInterim: (raw, processed) => {
        setVoiceTranscript(raw);
        if (processed.englishName) {
          setName(processed.englishName);
          if (processed.marathiName) setMarathiName(processed.marathiName);
          if (processed.detectedCategory) { const matched = userCategories.find((c) => c.id.toLowerCase() === processed.detectedCategory.toLowerCase()); if (matched) setCategory(matched.id); }
          if (processed.detectedUnit) setUnit(processed.detectedUnit);
        }
      },
      onFinal: (raw, processed) => {
        setVoiceTranscript(raw);
        if (processed.englishName) {
          setName(processed.englishName);
          if (processed.marathiName) setMarathiName(processed.marathiName);
          if (processed.detectedCategory) { const matched = userCategories.find((c) => c.id.toLowerCase() === processed.detectedCategory.toLowerCase()); if (matched) setCategory(matched.id); }
          if (processed.detectedUnit) setUnit(processed.detectedUnit);
        }
        playSuccessChime();
      },
      onError: (_code, msg) => {
        setIsVoiceListening(false);
        setVoiceError(msg);
      },
      onEnd: () => {
        voiceControllerRef.current = null;
        setIsVoiceListening(false);
      }
    });

    if (controller) {
      voiceControllerRef.current = controller;
      setIsVoiceListening(true);
    }
  };

  if (!isOpen) return null;

  const handleNameChange = (val: string) => {
    setName(val);
    if (val.trim()) {
      const translated = translateProductNameSync(val);
      setMarathiName(translated.marathi);
    } else {
      setMarathiName('');
    }
  };

  const handleSellingPriceChange = (val: string) => {
    setSellingPrice(val);
    const sp = parseFloat(val);
    if (!isNaN(sp) && sp > 0 && !purchasePrice) {
      // Suggest realistic purchase price ~85% of selling price
      setPurchasePrice((sp * 0.85).toFixed(1));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('Please enter product name.');
      return;
    }

    const sPrice = parseFloat(sellingPrice);
    if (isNaN(sPrice) || sPrice <= 0) {
      setErrorMsg('Please enter a valid selling price.');
      return;
    }

    const pPrice = parseFloat(purchasePrice) || (sPrice * 0.85);
    const stockQty = parseFloat(stockQuantity) || (mode === 'pos' ? 1 : 0);

    setIsSubmitting(true);
    try {
      // 1. Add to StoreContext (local state + Supabase products table)
      const createdProd = await addProduct({
        name: trimmedName,
        marathi_name: marathiName.trim() || undefined,
        category,
        unit,
        purchase_price: pPrice,
        selling_price: sPrice,
        stock_quantity: stockQty,
        min_stock_alert: 5,
        barcode: cleanBarcode,
        is_active: true
      });

      // 2. Direct client-side upsert to public.product_barcodes (Dual Guarantee alongside DB trigger)
      if (supabase && cleanBarcode) {
        const bcType = cleanBarcode.length === 8 ? 'EAN-8' : cleanBarcode.length === 12 ? 'UPC-A' : cleanBarcode.length === 14 ? 'GTIN-14' : 'EAN-13';
        try {
          await supabase.from('product_barcodes').upsert([{
            product_id: createdProd.id,
            barcode: cleanBarcode,
            barcode_type: bcType,
            is_primary: true,
            source: 'QUICK_REGISTER_MODAL',
            is_active: true
          }], { onConflict: 'barcode' });
        } catch (bcErr) {
          console.warn('[QuickRegister] product_barcodes upsert:', bcErr);
        }
      }

      playSuccessChime();

      // 3. PHASE 107 / 110 — publish this unknown barcode to the SHARED STATE catalogue
      //    so authorized businesses in the SAME state can later scan/search it.
      //    `publishProductToCatalogue` retries automatically and queues failures
      //    for later retry (never blocks).
      try {
        const pubRes = await publishProductToCatalogue({
          barcode: cleanBarcode,
          productName: trimmedName,
          category
        });
        setCatalogueStatus(pubRes.published ? 'published' : 'queued');
      } catch (pubErr) {
        console.warn('[QuickRegister] publish to catalogue failed:', pubErr);
        setCatalogueStatus('queued');
      }

      if (onProductCreated) {
        onProductCreated(createdProd);
      }

      onClose();
    } catch (err: any) {
      console.error('Failed to quick register product:', err);
      setErrorMsg(err?.message || 'Registration failed. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-3 bg-black/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div 
        className="w-full max-w-lg bg-white dark:bg-[#131F1B] rounded-2xl border border-emerald-500/30 dark:border-emerald-500/40 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 bg-gradient-to-r from-emerald-600 via-emerald-700 to-teal-700 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shadow-xs">
              <Sparkles className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <h2 className="text-base font-extrabold tracking-tight">
                {'Quick Barcode Product Registration'}
              </h2>
              <p className="text-[11px] text-emerald-100 flex items-center gap-1.5 mt-0.5">
                <Barcode className="w-3.5 h-3.5" />
                <span className="font-mono font-bold tracking-wider">{cleanBarcode}</span>
                {validation.format && (
                  <span className="px-1.5 py-0.2 rounded bg-white/20 text-[10px] font-semibold">
                    {validation.format}
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 flex items-center gap-2 text-rose-700 dark:text-rose-300 text-xs font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Product Name (English) + Mobile Voice Input */}
          <div>
            <div className="flex items-center justify-between gap-1.5 mb-1">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Product Name <span className="text-rose-500">*</span>
              </label>
            </div>
            <div className="relative">
              <input
                type="text"
                required
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder={'e.g. Parle Monaco 50g / Britannia Good Day'}
                className="w-full h-10 pl-3 pr-24 rounded-xl border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={handleVoiceToggle}
                aria-label={isVoiceListening ? 'Stop voice input' : 'Start voice input'}
                className={`absolute right-1 top-1/2 -translate-y-1/2 h-8 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition active:scale-[0.97] cursor-pointer ${
                  isVoiceListening
                    ? 'bg-rose-600 text-white'
                    : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                }`}
              >
                <Mic className={`w-3.5 h-3.5 ${isVoiceListening ? 'animate-pulse' : ''}`} />
                <span>{isVoiceListening ? 'Stop' : 'Speak'}</span>
              </button>
            </div>
            {isVoiceListening && (
              <p className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 truncate">
                🎙️ {voiceTranscript || 'Listening... speak clearly'}
              </p>
            )}
            {voiceError && !isVoiceListening && (
              <p className="mt-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">{voiceError}</p>
            )}
          </div>

          {/* Category & Unit Grid */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {'Category'}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ProductCategory)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {ensureCategoryIncluded(category).map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {'Unit'}
              </label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as ProductUnit)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="Piece">{'Piece'}</option>
                <option value="Packet (500ml)">{'Packet (500ml)'}</option>
                <option value="Packet (1L)">{'Packet (1 Litre)'}</option>
                <option value="Litre">{'Litre'}</option>
                <option value="Kg">{'Kg'}</option>
                <option value="Gram">{'Gram'}</option>
              </select>
            </div>
          </div>

          {/* Pricing Grid */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {'Selling Price (₹)'} <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-xs text-slate-500">₹</span>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={sellingPrice}
                  onChange={(e) => handleSellingPriceChange(e.target.value)}
                  placeholder="20.00"
                  className="w-full h-10 pl-7 pr-3 rounded-xl border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {'Purchase Price (₹)'}
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-xs text-slate-500">₹</span>
                <input
                  type="number"
                  step="0.01"
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                  placeholder="17.00"
                  className="w-full h-10 pl-7 pr-3 rounded-xl border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>
          </div>

          {/* Stock Input */}
          <div className="p-3 bg-slate-50 dark:bg-[#1A2A25]/60 rounded-xl border border-slate-200 dark:border-[#24352F] flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                {mode === 'pos' 
                  ? 'Initial Stock to Add to Bill'
                  : 'Catalogue Stock'}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-[#8FA69C]">
                {mode === 'pos' 
                  ? '1 unit will be added to the bill immediately on save.'
                  : 'New catalogue item will be registered with 0 stock.'}
              </span>
            </div>

            <div className="w-24 shrink-0">
              <input
                type="number"
                min="0"
                step="1"
                value={stockQuantity}
                onChange={(e) => setStockQuantity(e.target.value)}
                className="w-full h-9 px-2 text-center rounded-lg border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#131F1B] text-slate-900 dark:text-white text-xs font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* PHASE 110 — State catalogue auto-publish + retry status */}
          <div className="flex items-start gap-2 p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-300 text-[11px] font-semibold">
            <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {'Available in your State Catalogue'}
              {catalogueStatus === 'queued'
                ? ' — publish is pending; it will retry automatically when you are online.'
                : ' — this product is shared with authorized businesses in your state so they can scan & search it (stock is not affected).'}
            </span>
          </div>

          {/* Footer Submit */}
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-[#24352F] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1A2A25] text-xs font-bold transition-colors"
            >
              {'Cancel'}
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-2 shadow-md shadow-emerald-600/30 active:scale-95 transition-all disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>{'Saving...'}</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>
                    {mode === 'pos' 
                      ? '⚡ Save & Add to Bill'
                      : '⚡ Quick Add to Catalogue'}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
