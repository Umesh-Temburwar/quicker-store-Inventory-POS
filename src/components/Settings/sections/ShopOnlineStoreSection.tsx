import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  Upload,
  Store,
  Save,
  ShoppingBag,
  Clock,
} from 'lucide-react';
import {
  fetchOnlineStoreConfig,
  updateOnlineStoreDeliveryTime,
  updateOnlineStoreStatus,
} from '../../../services/onlineOrdersService';
import { useAuth } from '../../../context/AuthContext';
import { INDIAN_STATES } from '../../../config/businessCatalog';
import {
  useActiveStoreProfile,
  hasCustomStoreLogo,
  updateMyStoreBranding,
  uploadStoreLogoFile,
} from '../../../services/storeProfileService';
import { completeLegacyBusinessLocation } from '../../../services/workspaceService';
import { QuickerStoreLogo } from '../../Common/QuickerStoreLogo';
import { QLoader } from '../../brand/QLoader';
import { SettingSection, SettingRow, ToggleSwitch } from '../SettingsPrimitives';
import { SettingsScopeBadge } from '../components/SettingsScopeBadge';

export const ShopOnlineStoreSection: React.FC = () => {
  const activeStore = useActiveStoreProfile();
  const { role } = useAuth();

  // Online Store & Delivery ETA Setting
  const [onlineStoreOpen, setOnlineStoreOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ydo_online_store_open') !== 'false';
    } catch {
      return true;
    }
  });
  const [deliveryEtaSetting, setDeliveryEtaSetting] = useState<string>(() => {
    try {
      return localStorage.getItem('ydo_online_delivery_time') || '15-25 mins';
    } catch {
      return '15-25 mins';
    }
  });
  const [isUpdatingOnlineSetting, setIsUpdatingOnlineSetting] = useState<boolean>(false);
  const [onlineSettingFeedback, setOnlineSettingFeedback] = useState<string | null>(null);

  // Shop Profile & Bill Branding Editor State (Owner)
  const storeLogoInputRef = useRef<HTMLInputElement | null>(null);
  const [shopNameInput, setShopNameInput] = useState<string>(() => activeStore.name || '');
  const [shopLogoInput, setShopLogoInput] = useState<string>(() =>
    hasCustomStoreLogo(activeStore) ? activeStore.logo_url || '' : ''
  );
  const [shopTaglineInput, setShopTaglineInput] = useState<string>(() => activeStore.tagline || '');
  const [shopPhoneInput, setShopPhoneInput] = useState<string>(() => activeStore.phone || '');
  const [shopAddressInput, setShopAddressInput] = useState<string>(() => activeStore.address || '');
  const [shopCityInput, setShopCityInput] = useState<string>(() => activeStore.city || '');
  const [shopStateInput, setShopStateInput] = useState<string>(() => activeStore.state || '');
  const [shopPincodeInput, setShopPincodeInput] = useState<string>(() => activeStore.pincode || '');
  const [shopGstInput, setShopGstInput] = useState<string>(() => activeStore.gst_number || '');
  const [shopFssaiInput, setShopFssaiInput] = useState<string>(() => activeStore.fssai_number || '');
  const [shopUpiInput, setShopUpiInput] = useState<string>(() => activeStore.upi_id || '');
  const [shopFooterInput, setShopFooterInput] = useState<string>(() => activeStore.bill_footer_note || '');
  const [isUploadingShopLogo, setIsUploadingShopLogo] = useState<boolean>(false);
  const [isSavingShopBranding, setIsSavingShopBranding] = useState<boolean>(false);
  const [shopBrandingStatus, setShopBrandingStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setShopNameInput(activeStore.name || '');
    setShopLogoInput(hasCustomStoreLogo(activeStore) ? activeStore.logo_url || '' : '');
    setShopTaglineInput(activeStore.tagline || '');
    setShopPhoneInput(activeStore.phone || '');
    setShopAddressInput(activeStore.address || '');
    setShopCityInput(activeStore.city || '');
    setShopStateInput(activeStore.state || '');
    setShopPincodeInput(activeStore.pincode || '');
    setShopGstInput(activeStore.gst_number || '');
    setShopFssaiInput(activeStore.fssai_number || '');
    setShopUpiInput(activeStore.upi_id || '');
    setShopFooterInput(activeStore.bill_footer_note || '');
  }, [activeStore]);

  useEffect(() => {
    fetchOnlineStoreConfig().then((cfg) => {
      setOnlineStoreOpen(cfg.isOpen);
      setDeliveryEtaSetting(cfg.deliveryTime);
    }).catch(() => {});
  }, []);

  const handleShopLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIsUploadingShopLogo(true);
    setShopBrandingStatus(null);
    const res = await uploadStoreLogoFile(file, activeStore.id);
    setIsUploadingShopLogo(false);
    if (res.error || !res.publicUrl) {
      setShopBrandingStatus({
        type: 'error',
        message: res.error || 'Failed to upload shop logo.',
      });
      return;
    }
    setShopLogoInput(res.publicUrl);
    setShopBrandingStatus({
      type: 'success',
      message: 'Logo uploaded! Tap "Save Shop Profile" to apply on all bills.',
    });
  };

  const handleSaveShopBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (role !== 'Owner' || isSavingShopBranding) return;
    if (!activeStore.id) {
      setShopBrandingStatus({ type: 'error', message: 'No active business selected.' });
      return;
    }
    if (!shopStateInput.trim()) {
      setShopBrandingStatus({ type: 'error', message: 'Select your registered business state before saving.' });
      return;
    }
    setIsSavingShopBranding(true);
    setShopBrandingStatus(null);
    const res = await updateMyStoreBranding({
      name: shopNameInput,
      logo_url: shopLogoInput.trim() || '',
      tagline: shopTaglineInput,
      phone: shopPhoneInput,
      email: activeStore.email,
      address: shopAddressInput,
      city: shopCityInput,
      state: shopStateInput,
      pincode: shopPincodeInput,
      gst_number: activeStore.gst_number || '',
      fssai_number: shopFssaiInput,
      upi_id: shopUpiInput,
      bill_footer_note: shopFooterInput,
      invoice_prefix: activeStore.invoice_prefix || undefined,
    });
    if (res.error) {
      setIsSavingShopBranding(false);
      setShopBrandingStatus({ type: 'error', message: res.error });
      return;
    }
    const locationRes = await completeLegacyBusinessLocation({
      storeId: activeStore.id || '',
      stateName: shopStateInput,
      city: shopCityInput,
      pincode: shopPincodeInput,
      address: shopAddressInput,
    });
    if (!locationRes.success) {
      setIsSavingShopBranding(false);
      setShopBrandingStatus({
        type: 'error',
        message: `Shop profile saved, but location setup failed: ${locationRes.error || 'Please try again.'}`,
      });
      return;
    }
    setIsSavingShopBranding(false);
    setShopBrandingStatus({
      type: 'success',
      message: `Saved! Bills & receipts now show "${res.profile?.name}" and your shop logo.`,
    });
  };

  const handleToggleOnlineStore = async () => {
    setIsUpdatingOnlineSetting(true);
    const nextOpen = !onlineStoreOpen;
    setOnlineStoreOpen(nextOpen);
    try {
      await updateOnlineStoreStatus(nextOpen, deliveryEtaSetting);
      setOnlineSettingFeedback(`Online store is now ${nextOpen ? 'OPEN' : 'CLOSED'}`);
      setTimeout(() => setOnlineSettingFeedback(null), 3000);
    } catch (e) {
      console.warn('Failed to update online store status:', e);
    } finally {
      setIsUpdatingOnlineSetting(false);
    }
  };

  const handleUpdateDeliveryEta = async (newEta: string) => {
    setIsUpdatingOnlineSetting(true);
    setDeliveryEtaSetting(newEta);
    const ok = await updateOnlineStoreDeliveryTime(newEta);
    setIsUpdatingOnlineSetting(false);
    if (ok) {
      setOnlineSettingFeedback(`⚡ Delivery time set to "${newEta}". E-Commerce app updated live!`);
      setTimeout(() => setOnlineSettingFeedback(null), 3500);
    }
  };

  return (
    <SettingSection title="SHOP PROFILE, BRANDING & ONLINE STORE" anchorId="settings-shop-profile" indexLabel="Shop & Online Store">
      {!activeStore.state?.trim() && (
        <div role="status" className="mb-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          Complete your shop location to enable state-based barcode catalogue access.
        </div>
      )}
      <form
        onSubmit={(e) => void handleSaveShopBranding(e)}
        className="p-4 bg-white dark:bg-[#131F1B] space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-500 dark:text-[#8FA69C]">
            Shop branding, address, online store status &amp; delivery ETA
          </span>
          <SettingsScopeBadge scope="whole_store" />
        </div>
        <input
          ref={storeLogoInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(e) => void handleShopLogoUpload(e)}
          className="hidden"
        />

        {shopBrandingStatus && (
          <div
            className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 border ${
              shopBrandingStatus.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
            }`}
          >
            {shopBrandingStatus.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{shopBrandingStatus.message}</span>
          </div>
        )}

        {/* Shop Logo Picker */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 p-3 rounded-2xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200/80 dark:border-[#24352F]">
          <div className="w-16 h-16 rounded-2xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] flex items-center justify-center overflow-hidden shrink-0 p-1 shadow-2xs">
            {shopLogoInput ? (
              <img
                src={shopLogoInput}
                alt={shopNameInput || 'Shop Logo'}
                className="w-full h-full object-contain"
              />
            ) : (
              <QuickerStoreLogo size="md" showWordmark={false} />
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isUploadingShopLogo}
                onClick={() => storeLogoInputRef.current?.click()}
                className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs active:scale-95 transition cursor-pointer disabled:opacity-60"
              >
                {isUploadingShopLogo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>{shopLogoInput ? 'Change Shop Logo' : 'Upload Shop Logo'}</span>
              </button>

              {shopLogoInput && (
                <button
                  type="button"
                  onClick={() => setShopLogoInput('')}
                  className="h-9 px-3 rounded-xl bg-white dark:bg-[#131F1B] border border-slate-200 dark:border-[#24352F] text-slate-600 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-[#22352E] cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
            <input
              type="url"
              value={shopLogoInput}
              onChange={(e) => setShopLogoInput(e.target.value)}
              placeholder="Or paste custom shop logo URL (https://...)"
              className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#131F1B] text-slate-900 dark:text-[#E7F0EC] text-xs font-mono focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
            />
          </div>
        </div>

        {/* Shop Details Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
              Business / Shop Name (Shown on Bills, PDFs &amp; Receipts) *
            </label>
            <div className="relative">
              <Store className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                required
                minLength={2}
                value={shopNameInput}
                onChange={(e) => setShopNameInput(e.target.value)}
                placeholder="e.g. Shree Ganesh Dairy & Kirana"
                className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-sm font-semibold focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
              Bill Subtitle / Tagline
            </label>
            <input
              type="text"
              value={shopTaglineInput}
              onChange={(e) => setShopTaglineInput(e.target.value)}
              placeholder="e.g. Fresh Milk, Dairy, Groceries & Daily Essentials"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
              Shop Phone Number
            </label>
            <input
              type="tel"
              value={shopPhoneInput}
              onChange={(e) => setShopPhoneInput(e.target.value)}
              placeholder="e.g. +91 98XXXXXXXX"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
              Store UPI ID (for Bills &amp; QR)
            </label>
            <input
              type="text"
              value={shopUpiInput}
              onChange={(e) => setShopUpiInput(e.target.value)}
              placeholder="e.g. yourshop@ybl"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-mono focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
              Shop Address
            </label>
            <input
              type="text"
              value={shopAddressInput}
              onChange={(e) => setShopAddressInput(e.target.value)}
              placeholder="Street / Market / Landmark"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
              City
            </label>
            <input
              type="text"
              value={shopCityInput}
              onChange={(e) => setShopCityInput(e.target.value)}
              placeholder="City"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
              State / Union Territory
            </label>
            <select
              value={shopStateInput}
              onChange={(e) => setShopStateInput(e.target.value)}
              required
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
            >
              <option value="">Select state</option>
              {INDIAN_STATES.map((state) => (
                <option key={state} value={state}>{state}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
              PIN Code
            </label>
            <input
              type="text"
              value={shopPincodeInput}
              onChange={(e) => setShopPincodeInput(e.target.value)}
              placeholder="431517"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-mono focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
              GSTIN (Edited in Tax &amp; Invoice)
            </label>
            <button
              type="button"
              onClick={() => {
                try {
                  window.history.pushState(null, '', '#settings-tax-invoice');
                } catch {
                  // ignore
                }
                window.dispatchEvent(new HashChangeEvent('hashchange'));
              }}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-100/70 dark:bg-[#0B1210] text-slate-700 dark:text-slate-200 text-xs font-mono flex items-center justify-between hover:border-emerald-500 cursor-pointer"
            >
              <span className="truncate">{activeStore.gst_number || 'Not configured'}</span>
              <span className="font-sans font-bold text-[11px] text-emerald-700 dark:text-emerald-400 shrink-0 ml-2">
                Edit →
              </span>
            </button>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
              FSSAI / License No. (Optional)
            </label>
            <input
              type="text"
              value={shopFssaiInput}
              onChange={(e) => setShopFssaiInput(e.target.value)}
              placeholder="Optional license number"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-mono focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-[#8FA69C] mb-1">
              Bill Thank-You / Footer Note
            </label>
            <input
              type="text"
              value={shopFooterInput}
              onChange={(e) => setShopFooterInput(e.target.value)}
              placeholder="Thank you! Visit again"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-[#24352F] bg-slate-50/70 dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-slate-300 dark:focus:border-[#344A42]"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isSavingShopBranding}
          aria-busy={isSavingShopBranding}
          className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition cursor-pointer disabled:opacity-60"
        >
          {isSavingShopBranding ? (
            <QLoader variant="button" label="Saving Shop Branding" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          <span>{isSavingShopBranding ? 'Saving Shop Branding...' : 'Save Shop Profile & Bill Branding'}</span>
        </button>
      </form>

      {onlineSettingFeedback && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{onlineSettingFeedback}</span>
        </div>
      )}

      <SettingRow
        icon={<ShoppingBag className="w-5 h-5" />}
        tone={onlineStoreOpen ? 'emerald' : 'rose'}
        title="Online Customer Store"
        subtitle={
          onlineStoreOpen
            ? 'Store is OPEN • Customers can place orders online'
            : 'Store is CLOSED • Customer app shows "Shop is Closed"'
        }
        onClick={handleToggleOnlineStore}
        rightContent={
          <ToggleSwitch
            checked={onlineStoreOpen}
            onChange={handleToggleOnlineStore}
            ariaLabel="Toggle Online Store Open/Closed"
          />
        }
      />

      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-500" />
            <span className="text-xs font-bold text-slate-800 dark:text-[#E7F0EC]">
              E-Commerce Delivery Time Promise:
            </span>
          </div>
          <span className="text-xs font-extrabold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-0.5 rounded-full border border-amber-300 dark:border-amber-700">
            ⚡ {deliveryEtaSetting}
          </span>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-[#8FA69C]">
          This promise time will be displayed in real-time across the customer web app (Header, Banners & Cart):
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
          {[
            '10-15 mins',
            '15-25 mins',
            '20-30 mins',
            '30-45 mins',
            '45-60 mins',
          ].map((eta) => (
            <button
              key={eta}
              type="button"
              disabled={isUpdatingOnlineSetting}
              onClick={() => handleUpdateDeliveryEta(eta)}
              className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                deliveryEtaSetting === eta
                  ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs'
                  : 'bg-slate-50 dark:bg-[#1A2A25] border-slate-200 dark:border-[#2A3E37] text-slate-700 dark:text-slate-300 hover:border-slate-300'
              }`}
            >
              {eta}
            </button>
          ))}
        </div>
      </div>
    </SettingSection>
  );
};
