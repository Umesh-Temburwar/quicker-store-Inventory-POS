import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { PLATFORM_BRANDING } from '../config/branding';
import { PRODUCT_IMAGES_BUCKET, validateImageFile } from '../lib/productImageService';

export interface ActiveStoreProfile {
  id?: string;
  code: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  gst_number?: string | null;
  fssai_number?: string | null;
  upi_id?: string | null;
  tagline?: string | null;
  bill_footer_note?: string | null;
  invoice_prefix?: string | null;
  logo_url?: string | null;
  delivery_eta: string;
  is_open: boolean;
}

export interface UpdateStoreBrandingInput {
  name: string;
  logo_url?: string | null;
  tagline?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  gst_number?: string | null;
  fssai_number?: string | null;
  upi_id?: string | null;
  bill_footer_note?: string | null;
  invoice_prefix?: string | null;
}

const ACTIVE_STORE_CACHE_KEY = 'quicker_active_store_profile_v2';
const LEGACY_STORE_CACHE_KEY = 'quicker_active_store_profile_v1';

export const DEFAULT_ACTIVE_STORE_PROFILE: ActiveStoreProfile = {
  code: PLATFORM_BRANDING.activeStore.id,
  name: PLATFORM_BRANDING.activeStore.name,
  phone: '',
  email: 'support@quickerstore.app',
  address: '',
  city: '',
  state: '',
  pincode: '',
  gst_number: null,
  fssai_number: null,
  upi_id: null,
  tagline: 'Inventory, POS & Retail Billing',
  bill_footer_note: 'Thank you! Visit again',
  invoice_prefix: null,
  logo_url: '/quicker-store-icon.svg',
  delivery_eta: '15-25 mins',
  is_open: true,
};

let cachedStoreProfile: ActiveStoreProfile | null = null;
const storeListeners = new Set<(profile: ActiveStoreProfile) => void>();

const notifyStoreListeners = (profile: ActiveStoreProfile) => {
  storeListeners.forEach((listener) => {
    try {
      listener(profile);
    } catch {
      // ignore subscriber errors
    }
  });
};

export const hasCustomStoreLogo = (profile?: ActiveStoreProfile | null): boolean => {
  const logo = (profile?.logo_url || '').trim();
  return Boolean(logo && logo !== '/quicker-store-icon.svg');
};

export const getCachedActiveStoreProfile = (): ActiveStoreProfile => {
  if (cachedStoreProfile) return cachedStoreProfile;
  try {
    const raw = localStorage.getItem(ACTIVE_STORE_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ActiveStoreProfile>;
      if (parsed && parsed.name && parsed.code) {
        cachedStoreProfile = {
          ...DEFAULT_ACTIVE_STORE_PROFILE,
          ...parsed,
        };
        return cachedStoreProfile;
      }
    }
  } catch {}
  return DEFAULT_ACTIVE_STORE_PROFILE;
};

export const clearCachedActiveStoreProfile = (): void => {
  cachedStoreProfile = null;
  try {
    localStorage.removeItem(ACTIVE_STORE_CACHE_KEY);
    localStorage.removeItem(LEGACY_STORE_CACHE_KEY);
  } catch {}
  notifyStoreListeners(DEFAULT_ACTIVE_STORE_PROFILE);
};

const normalizeStoreRow = (
  data: Record<string, any>,
  fallbackShopName?: string | null
): ActiveStoreProfile => {
  const resolvedName =
    (typeof data.name === 'string' && data.name.trim()) ||
    (fallbackShopName && fallbackShopName.trim()) ||
    DEFAULT_ACTIVE_STORE_PROFILE.name;

  const resolvedLogo =
    typeof data.logo_url === 'string' && data.logo_url.trim()
      ? data.logo_url.trim()
      : DEFAULT_ACTIVE_STORE_PROFILE.logo_url;

  return {
    ...DEFAULT_ACTIVE_STORE_PROFILE,
    id: data.id || undefined,
    code: data.code || DEFAULT_ACTIVE_STORE_PROFILE.code,
    name: resolvedName,
    phone: data.phone || '',
    email: data.email || DEFAULT_ACTIVE_STORE_PROFILE.email,
    address: data.address || '',
    city: data.city || '',
    state: data.state || '',
    pincode: data.pincode || '',
    gst_number: data.gst_number ?? null,
    fssai_number: data.fssai_number ?? null,
    upi_id: data.upi_id ?? null,
    tagline: data.tagline || DEFAULT_ACTIVE_STORE_PROFILE.tagline,
    bill_footer_note: data.bill_footer_note || DEFAULT_ACTIVE_STORE_PROFILE.bill_footer_note,
    invoice_prefix: data.invoice_prefix ?? null,
    logo_url: resolvedLogo,
    delivery_eta: data.delivery_eta || DEFAULT_ACTIVE_STORE_PROFILE.delivery_eta,
    is_open: typeof data.is_open === 'boolean' ? data.is_open : true,
  };
};

const persistActiveStoreProfile = (profile: ActiveStoreProfile): ActiveStoreProfile => {
  cachedStoreProfile = profile;
  try {
    localStorage.setItem(ACTIVE_STORE_CACHE_KEY, JSON.stringify(profile));
  } catch {}
  notifyStoreListeners(profile);
  return profile;
};

export const fetchActiveStoreProfile = async (
  explicitStoreId?: string | null
): Promise<ActiveStoreProfile> => {
  if (!supabase) return getCachedActiveStoreProfile();

  try {
    const { data: authData } = await supabase.auth.getUser();
    const authUser = authData?.user;
    if (!authUser && !explicitStoreId) {
      return DEFAULT_ACTIVE_STORE_PROFILE;
    }

    const meta = (authUser?.user_metadata || {}) as Record<string, unknown>;
    const metaShopName =
      (typeof meta.shop_name === 'string' && meta.shop_name.trim()) ||
      (typeof meta.business_name === 'string' && meta.business_name.trim()) ||
      null;

    // 1. Prefer Phase 88 SECURITY DEFINER RPC (works identically for Owner and Workers)
    if (!explicitStoreId && authUser) {
      try {
        const { data: rpcRow, error: rpcErr } = await supabase.rpc('fn_get_my_store_branding');
        if (!rpcErr && rpcRow && typeof rpcRow === 'object') {
          return persistActiveStoreProfile(
            normalizeStoreRow(rpcRow as Record<string, any>, metaShopName)
          );
        }
      } catch {
        // Fallback smoothly on pre-Phase 88 DBs
      }
    }

    // 2. Fallback direct query via profile store_id -> stores
    let targetStoreId = explicitStoreId || null;
    if (!targetStoreId && authUser) {
      const { data: prof } = await supabase
        .from('profiles')
        .select('store_id')
        .or(`id.eq.${authUser.id},auth_user_id.eq.${authUser.id}`)
        .limit(1)
        .maybeSingle();

      if (prof?.store_id) {
        targetStoreId = prof.store_id;
      }
    }

    // Try with Phase 88 columns first; fall back to Phase 87 column list if not migrated yet
    const selectFull =
      'id, code, name, phone, email, address, city, state, pincode, gst_number, fssai_number, upi_id, tagline, bill_footer_note, invoice_prefix, logo_url, delivery_eta, is_open';
    const selectBase =
      'id, code, name, phone, email, address, city, state, pincode, gst_number, logo_url, delivery_eta, is_open';

    const runStoreQuery = async (cols: string) => {
      let query = supabase!.from('stores').select(cols).eq('is_active', true);
      if (targetStoreId) {
        query = query.eq('id', targetStoreId);
      } else {
        query = query.limit(1);
      }
      return query.maybeSingle();
    };

    let { data, error } = await runStoreQuery(selectFull);
    if (error && /column|does not exist|schema cache/i.test(error.message || '')) {
      const retry = await runStoreQuery(selectBase);
      data = retry.data;
      error = retry.error;
    }

    if (!error && data) {
      return persistActiveStoreProfile(
        normalizeStoreRow(data as Record<string, any>, metaShopName)
      );
    }

    if (metaShopName) {
      return persistActiveStoreProfile({
        ...DEFAULT_ACTIVE_STORE_PROFILE,
        name: metaShopName,
        email: authUser?.email || DEFAULT_ACTIVE_STORE_PROFILE.email,
      });
    }
  } catch {
    // Graceful pre-migration / offline fallback
  }

  return getCachedActiveStoreProfile();
};

export const uploadStoreLogoFile = async (
  file: File,
  storeId?: string
): Promise<{ publicUrl?: string; error?: string }> => {
  if (!supabase) return { error: 'Cloud storage is not configured.' };
  const validation = validateImageFile(file);
  if (!validation.valid) {
    return { error: validation.error || 'Unsupported image file.' };
  }

  try {
    // Draw onto square high-res canvas (max 512px) and export crisp PNG with transparency
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Invalid image format'));
      image.src = dataUrl;
    });

    const targetSize = 512;
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { error: 'Unable to process image in browser.' };

    ctx.clearRect(0, 0, targetSize, targetSize);
    const scale = Math.min(targetSize / img.width, targetSize / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    const dx = (targetSize - drawW) / 2;
    const dy = (targetSize - drawH) / 2;
    ctx.drawImage(img, dx, dy, drawW, drawH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode shop logo'))),
        'image/png',
        0.92
      );
    });

    const safeScope = (storeId || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
    const storagePath = `store-logos/${safeScope}_${Date.now()}.png`;
    const { error: uploadError } = await supabase.storage
      .from(PRODUCT_IMAGES_BUCKET)
      .upload(storagePath, blob, {
        contentType: 'image/png',
        upsert: true,
      });

    if (uploadError) {
      return { error: uploadError.message };
    }

    const { data: urlData } = supabase.storage
      .from(PRODUCT_IMAGES_BUCKET)
      .getPublicUrl(storagePath);

    return { publicUrl: urlData.publicUrl };
  } catch (err: any) {
    return { error: err?.message || 'Failed to upload shop logo.' };
  }
};

export const updateMyStoreBranding = async (
  input: UpdateStoreBrandingInput
): Promise<{ profile?: ActiveStoreProfile; error?: string }> => {
  if (!supabase) return { error: 'Cloud database is not connected.' };
  const cleanName = (input.name || '').trim();
  if (cleanName.length < 2) {
    return { error: 'Shop name must be at least 2 characters.' };
  }

  try {
    // 1. Prefer Phase 88 RPC
    const { data: rpcRow, error: rpcErr } = await supabase.rpc('fn_update_my_store_branding', {
      p_name: cleanName,
      p_logo_url: input.logo_url === undefined ? null : input.logo_url || '',
      p_tagline: input.tagline ?? null,
      p_phone: input.phone ?? null,
      p_email: input.email ?? null,
      p_address: input.address ?? null,
      p_city: input.city ?? null,
      p_state: input.state ?? null,
      p_pincode: input.pincode ?? null,
      p_gst_number: input.gst_number ?? null,
      p_fssai_number: input.fssai_number ?? null,
      p_upi_id: input.upi_id ?? null,
      p_bill_footer_note: input.bill_footer_note ?? null,
      p_invoice_prefix: input.invoice_prefix ?? null,
    });

    if (!rpcErr && rpcRow && typeof rpcRow === 'object') {
      const updated = persistActiveStoreProfile(normalizeStoreRow(rpcRow as Record<string, any>));
      return { profile: updated };
    }

    // 2. Fallback direct update on public.stores (if Phase 88 RPC is not yet executed)
    if (
      rpcErr &&
      !/could not find the function|does not exist|schema cache/i.test(rpcErr.message || '')
    ) {
      return { error: rpcErr.message };
    }

    const current = await fetchActiveStoreProfile();
    if (!current.id) {
      return { error: 'No active store record found. Please run Phase 87/88 SQL first.' };
    }

    const baseUpdate: Record<string, any> = {
      name: cleanName,
      logo_url: input.logo_url === undefined ? current.logo_url : input.logo_url || null,
      phone: input.phone?.trim() || null,
      email: input.email?.trim() || null,
      address: input.address?.trim() || null,
      city: input.city?.trim() || null,
      state: input.state?.trim() || null,
      pincode: input.pincode?.trim() || null,
      gst_number: input.gst_number?.trim().toUpperCase() || null,
      updated_at: new Date().toISOString(),
    };

    const extendedUpdate = {
      ...baseUpdate,
      tagline: input.tagline?.trim() || null,
      fssai_number: input.fssai_number?.trim() || null,
      upi_id: input.upi_id?.trim() || null,
      bill_footer_note: input.bill_footer_note?.trim() || null,
      invoice_prefix: input.invoice_prefix?.trim().toUpperCase() || null,
    };

    let { data: updatedRow, error: updErr } = await supabase
      .from('stores')
      .update(extendedUpdate)
      .eq('id', current.id)
      .select('*')
      .single();

    if (updErr && /column|does not exist|schema cache/i.test(updErr.message || '')) {
      const retry = await supabase
        .from('stores')
        .update(baseUpdate)
        .eq('id', current.id)
        .select('*')
        .single();
      updatedRow = retry.data;
      updErr = retry.error;
    }

    if (updErr || !updatedRow) {
      return { error: updErr?.message || 'Failed to update shop branding.' };
    }

    const merged = persistActiveStoreProfile(normalizeStoreRow(updatedRow as Record<string, any>));
    return { profile: merged };
  } catch (err: any) {
    return { error: err?.message || 'Failed to save shop branding.' };
  }
};

export const useActiveStoreProfile = (): ActiveStoreProfile => {
  const [storeProfile, setStoreProfile] = useState<ActiveStoreProfile>(() =>
    getCachedActiveStoreProfile()
  );

  useEffect(() => {
    let active = true;
    const listener = (next: ActiveStoreProfile) => {
      if (active) setStoreProfile(next);
    };
    storeListeners.add(listener);

    fetchActiveStoreProfile().then((next) => {
      if (active) setStoreProfile(next);
    });

    const client = supabase;
    let channel: ReturnType<NonNullable<typeof client>['channel']> | null = null;
    if (client) {
      try {
        channel = client
          .channel('active-store-branding-live')
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'stores' },
            (payload) => {
              const updatedId = (payload.new as Record<string, any>)?.id;
              const currentId = getCachedActiveStoreProfile().id;
              if (!currentId || !updatedId || updatedId === currentId) {
                void fetchActiveStoreProfile(updatedId || currentId);
              }
            }
          )
          .subscribe();
      } catch {}
    }

    return () => {
      active = false;
      storeListeners.delete(listener);
      if (channel && client) {
        client.removeChannel(channel);
      }
    };
  }, []);

  return storeProfile;
};
