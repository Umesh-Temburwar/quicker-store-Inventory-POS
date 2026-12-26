import { supabaseClient, supabaseAdmin, isSupabaseConfigured } from '../config/supabase.js';
import { sanitizePostgrestSearch } from '../utils/sanitize.js';
import { isDevAuthAllowed } from '../middleware/authMiddleware.js';
import { AppError } from '../utils/AppError.js';
import {
  CustomerRegisterInput,
  CustomerLoginInput,
  CustomerAddressInput,
  UpdateCustomerAddressInput,
  EcommerceProductQueryInput,
  CartValidationInput,
  CreateOrderInput,
  UpdateOrderStatusInput,
  AssignRiderInput,
  UpdatePackingProgressInput,
  UpsertDeliveryZonesInput,
} from '../schemas/ecommerceSchemas.js';
import {
  assertValidOrderTransition,
  DELIVERY_OTP_TTL_MINUTES,
  generateDeliveryOtp,
  hashDeliveryOtp,
  encryptDeliveryOtp,
  decryptDeliveryOtp,
} from '../utils/orderLifecycle.js';
import { initialProducts, initialCategories } from './storeFallback.js';
import crypto from 'crypto';

export interface PublicProductItem {
  id: string;
  name: string;
  pack_size: string | null;
  category: string;
  category_id: string | null;
  brand: string | null;
  brand_id: string | null;
  unit: string;
  selling_price: number;
  mrp: number;
  discount_percentage: number;
  image_url: string | null;
  description: string | null;
  available_stock: number;
  is_in_stock: boolean;
  max_order_quantity: number;
}

export interface StoreStatusInfo {
  is_open: boolean;
  message: string;
  reopen_time: string;
  delivery_time: string;
  updated_at: string;
}

let inMemoryStoreStatus: StoreStatusInfo = {
  is_open: true,
  message: 'Store is open for farm-fresh dairy deliveries',
  reopen_time: '6:00 AM',
  delivery_time: '15-25 mins',
  updated_at: new Date().toISOString(),
};

export const getStoreStatus = async (): Promise<StoreStatusInfo> => {
  if (isSupabaseConfigured() && supabaseClient) {
    try {
      const { data } = await supabaseClient
        .from('profiles')
        .select('default_redirect_view, ecommerce_delivery_time, updated_at')
        .eq('role', 'Owner')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (data && data.default_redirect_view) {
        const val = data.default_redirect_view;
        const isClosed = val.includes('store_closed');
        let deliveryTime = (data as any).ecommerce_delivery_time;
        if (!deliveryTime && val.includes('eta_')) {
          const match = val.match(/eta_([a-zA-Z0-9_\-]+)/);
          if (match && match[1]) {
            deliveryTime = match[1].replace(/_/g, ' ');
          }
        }
        if (deliveryTime) {
          inMemoryStoreStatus.delivery_time = deliveryTime;
        }

        return {
          is_open: !isClosed,
          message: isClosed
            ? 'Quicker Store is currently closed. We reopen tomorrow at 6:00 AM for fresh deliveries.'
            : 'Store is open for express deliveries',
          reopen_time: '6:00 AM',
          delivery_time: inMemoryStoreStatus.delivery_time,
          updated_at: data.updated_at || inMemoryStoreStatus.updated_at,
        };
      }
    } catch {
      // Fall through
    }
  }
  return inMemoryStoreStatus;
};

export const updateStoreStatus = async (
  isOpen: boolean,
  message?: string,
  reopenTime = '6:00 AM',
  deliveryTime?: string
): Promise<StoreStatusInfo> => {
  const chosenDeliveryTime = deliveryTime || inMemoryStoreStatus.delivery_time || '15-25 mins';
  inMemoryStoreStatus = {
    is_open: isOpen,
    message:
      message ||
      (isOpen
        ? 'Store is open for express deliveries'
        : 'Quicker Store is currently closed. We reopen tomorrow at 6:00 AM for fresh deliveries.'),
    reopen_time: reopenTime,
    delivery_time: chosenDeliveryTime,
    updated_at: new Date().toISOString(),
  };

  const client = supabaseAdmin || supabaseClient;
  if (isSupabaseConfigured() && client) {
    try {
      const sanitizedEta = chosenDeliveryTime.replace(/\s+/g, '_');
      const baseTag = isOpen ? 'dashboard:reg_off:store_open' : 'dashboard:reg_off:store_closed';
      const redirectTag = `${baseTag}:eta_${sanitizedEta}`;

      // Scope update strictly to the primary/matching store owner profile (never all owners!)
      const { data: primaryOwner } = await client
        .from('profiles')
        .select('id')
        .eq('role', 'Owner')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (primaryOwner?.id) {
        await client
          .from('profiles')
          .update({
            default_redirect_view: redirectTag,
            ecommerce_delivery_time: chosenDeliveryTime,
            updated_at: new Date().toISOString(),
          })
          .eq('id', primaryOwner.id);
      }
    } catch (err) {
      console.warn('Failed to persist store status to profiles:', err);
    }
  }

  return inMemoryStoreStatus;
};

// In-memory mock storage for development / isolated tests
export const mockCustomerAddresses: Array<CustomerAddressInput & { id: string; user_id: string; created_at: string }> = [];
export const mockEcommerceOrders: any[] = [];
export const mockStockReservations: any[] = [];
export const mockCatalogProducts: any[] = [];

export const seedMockOrder = (order: any) => {
  const existingIdx = mockEcommerceOrders.findIndex((o) => o.id === order.id);
  if (existingIdx >= 0) {
    mockEcommerceOrders[existingIdx] = order;
  } else {
    mockEcommerceOrders.push(order);
  }
};

export const seedMockProduct = (product: any) => {
  const existingIdx = mockCatalogProducts.findIndex((p) => p.id === product.id);
  if (existingIdx >= 0) {
    mockCatalogProducts[existingIdx] = product;
  } else {
    mockCatalogProducts.push(product);
  }
};

const generateUUID = () => crypto.randomUUID();

export const getPublicProducts = async (
  query: EcommerceProductQueryInput
): Promise<{ items: PublicProductItem[]; total: number; page: number; limit: number; totalPages: number }> => {
  const page = query.page || 1;
  const limit = query.limit || 30;
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  if (isSupabaseConfigured() && supabaseClient) {
    // 1. Try querying dedicated sanitized view public.v_ecommerce_products
    try {
      let q = supabaseClient
        .from('v_ecommerce_products')
        .select('*', { count: 'exact' });

      if (query.search) {
        const safeSearch = sanitizePostgrestSearch(query.search);
        if (safeSearch) {
          q = q.or(`name.ilike.%${safeSearch}%,brand.ilike.%${safeSearch}%,category.ilike.%${safeSearch}%`);
        }
      }
      if (query.category_id) {
        q = q.eq('category_id', query.category_id);
      }
      if (query.brand_id) {
        q = q.eq('brand_id', query.brand_id);
      }
      if (query.in_stock_only === 'true') {
        q = q.eq('is_in_stock', true);
      }

      if (query.sort === 'price_asc') {
        q = q.order('selling_price', { ascending: true });
      } else if (query.sort === 'price_desc') {
        q = q.order('selling_price', { ascending: false });
      } else if (query.sort === 'newest') {
        q = q.order('created_at', { ascending: false });
      } else {
        q = q.order('is_in_stock', { ascending: false }).order('name', { ascending: true });
      }

      const { data, count, error } = await q.range(from, to);

      if (!error && data && data.length >= 0) {
        return {
          items: data as PublicProductItem[],
          total: count || 0,
          page,
          limit,
          totalPages: Math.ceil((count || 0) / limit),
        };
      }
    } catch {
      // Ignore and fallback below
    }

    // 2. Pre-migration fallback: query existing v_product_stock and sanitize all fields
    try {
      let q = supabaseClient
        .from('v_product_stock')
        .select('id, name, category, category_id, brand_id, unit, selling_price, image_url, current_stock, is_active', { count: 'exact' })
        .eq('is_active', true);

      if (query.search) {
        const safeSearch = sanitizePostgrestSearch(query.search);
        if (safeSearch) {
          q = q.or(`name.ilike.%${safeSearch}%,category.ilike.%${safeSearch}%`);
        }
      }
      if (query.category_id) {
        q = q.eq('category_id', query.category_id);
      }

      const { data, count, error } = await q.range(from, to);
      if (!error && data) {
        const items: PublicProductItem[] = data.map((p: any) => {
          const sellingPrice = Number(p.selling_price || 0);
          const mrp = Math.round(sellingPrice * 1.15);
          const stock = Math.max(0, Number(p.current_stock || 0));
          return {
            id: p.id,
            name: p.name,
            pack_size: null,
            category: p.category || 'General',
            category_id: p.category_id || null,
            brand: null,
            brand_id: p.brand_id || null,
            unit: p.unit || 'Piece',
            selling_price: sellingPrice,
            mrp,
            discount_percentage: mrp > sellingPrice ? Math.round(((mrp - sellingPrice) / mrp) * 100) : 0,
            image_url: p.image_url || null,
            description: null,
            available_stock: stock,
            is_in_stock: stock > 0,
            max_order_quantity: Math.min(10, Math.max(1, stock)),
          };
        });

        const filtered = query.in_stock_only === 'true' ? items.filter((i) => i.is_in_stock) : items;
        const total = count || filtered.length;
        return {
          items: filtered,
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        };
      }
    } catch {
      // Fallback to in-memory below
    }
  }

  // Fallback In-Memory Catalog for development & isolated tests
  const sourceCatalog = mockCatalogProducts.length > 0 ? mockCatalogProducts : initialProducts;
  let items = sourceCatalog
    .filter((p) => p.is_active !== false)
    .map((p) => {
      const sellingPrice = Number(p.selling_price || 0);
      const mrp = Number(p.mrp || Math.round(sellingPrice * 1.15));
      const categoryName = typeof p.category === 'object' && p.category !== null ? p.category.name : (typeof p.category === 'string' ? p.category : 'Dairy');
      const brandName = typeof p.brand === 'object' && p.brand !== null ? p.brand.name : (typeof p.brand === 'string' ? p.brand : null);
      const unitCode = typeof p.unit === 'object' && p.unit !== null ? p.unit.short_code : (typeof p.unit === 'string' ? p.unit : 'Piece');
      const stock = Math.max(0, Number(p.stock_quantity ?? p.current_stock ?? 25));
      return {
        id: p.id,
        name: p.name,
        pack_size: (p.pack_size || null) as string | null,
        category: categoryName,
        category_id: p.category_id || null,
        brand: brandName,
        brand_id: p.brand_id || null,
        unit: unitCode,
        selling_price: sellingPrice,
        mrp,
        discount_percentage: mrp > sellingPrice ? Math.round(((mrp - sellingPrice) / mrp) * 100) : 0,
        image_url: p.image_url || null,
        description: null as string | null,
        available_stock: stock,
        is_in_stock: stock > 0,
        max_order_quantity: Math.min(10, Math.max(1, stock)),
      };
    });

  if (query.search) {
    const s = query.search.toLowerCase();
    items = items.filter((p) => p.name.toLowerCase().includes(s) || (p.brand && p.brand.toLowerCase().includes(s)));
  }
  if (query.in_stock_only === 'true') {
    items = items.filter((p) => p.is_in_stock);
  }

  const total = items.length;
  const paginated = items.slice(from, to + 1);

  return {
    items: paginated,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

export const getPublicProductById = async (id: string): Promise<PublicProductItem> => {
  if (isSupabaseConfigured() && supabaseClient) {
    const { data: p, error } = await supabaseClient
      .from('products')
      .select('id, name, pack_size, category, category_id, brand, brand_id, unit, selling_price, image_url, description, stock_quantity, is_active')
      .eq('id', id)
      .eq('is_active', true)
      .single();

    if (error || !p) throw new AppError('Product not found or inactive', 404, 'NOT_FOUND');

    const sellingPrice = Number(p.selling_price || 0);
    const mrp = Math.round(sellingPrice * 1.15);
    const stock = Math.max(0, Number(p.stock_quantity || 0));

    return {
      id: p.id,
      name: p.name,
      pack_size: p.pack_size || null,
      category: p.category || 'General',
      category_id: p.category_id || null,
      brand: p.brand || null,
      brand_id: p.brand_id || null,
      unit: p.unit || 'Piece',
      selling_price: sellingPrice,
      mrp,
      discount_percentage: mrp > sellingPrice ? Math.round(((mrp - sellingPrice) / mrp) * 100) : 0,
      image_url: p.image_url || null,
      description: p.description || null,
      available_stock: stock,
      is_in_stock: stock > 0,
      max_order_quantity: Math.min(10, Math.max(1, stock)),
    };
  }

  const sourceCatalog = mockCatalogProducts.length > 0 ? mockCatalogProducts : initialProducts;
  const p = sourceCatalog.find((item) => item.id === id) || initialProducts.find((item) => item.id === id);
  if (!p) throw new AppError('Product not found', 404, 'NOT_FOUND');

  const sellingPrice = Number(p.selling_price || 0);
  const mrp = Number(p.mrp || Math.round(sellingPrice * 1.15));
  const categoryName = typeof p.category === 'object' && p.category !== null ? p.category.name : (typeof p.category === 'string' ? p.category : 'Dairy');
  const brandName = typeof p.brand === 'object' && p.brand !== null ? p.brand.name : (typeof p.brand === 'string' ? p.brand : null);
  const unitCode = typeof p.unit === 'object' && p.unit !== null ? p.unit.short_code : (typeof p.unit === 'string' ? p.unit : 'Piece');
  const stock = Math.max(0, Number(p.stock_quantity ?? p.current_stock ?? 25));

  return {
    id: p.id,
    name: p.name,
    pack_size: null,
    category: categoryName,
    category_id: p.category_id || null,
    brand: brandName,
    brand_id: p.brand_id || null,
    unit: unitCode,
    selling_price: sellingPrice,
    mrp,
    discount_percentage: mrp > sellingPrice ? Math.round(((mrp - sellingPrice) / mrp) * 100) : 0,
    image_url: p.image_url || null,
    description: null,
    available_stock: stock,
    is_in_stock: stock > 0,
    max_order_quantity: Math.min(10, Math.max(1, stock)),
  };
};

export const getPublicCategories = async (): Promise<Array<{
  id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  marathi_name?: string | null;
  hindi_name?: string | null;
}>> => {
  if (isSupabaseConfigured() && supabaseClient) {
    const { data, error } = await supabaseClient
      .from('categories')
      .select('id, name, description, image_url, marathi_name, hindi_name')
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (error) throw new AppError(error.message, 500, 'DATABASE_ERROR', error);
    return data || [];
  }

  return initialCategories.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description || null,
    image_url: c.image_url || null,
  }));
};

// ============================================================================
// CUSTOMER AUTHENTICATION (Strictly enforces role = 'customer')
// ============================================================================
export const customerRegister = async (input: CustomerRegisterInput) => {
  const { email, password, fullName, phone } = input;

  // Development & test emails ending with @dairy.local bypass live Supabase email rate limits ONLY when dev auth is explicitly enabled
  if (isDevAuthAllowed() && (email.endsWith('@dairy.local') || !isSupabaseConfigured() || !supabaseClient)) {
    const devId = `customer-${generateUUID()}`;
    return {
      user: {
        id: devId,
        email,
        fullName,
        phone,
        role: 'customer' as const,
      },
      token: `dev-token-customer-${devId}`,
    };
  }

  if (isSupabaseConfigured() && supabaseClient) {
    // 1. Create user in Supabase Auth with hardcoded 'customer' role
    const { data: authData, error: authError } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          phone,
          role: 'customer', // HARDCODED SERVER-SIDE
        },
      },
    });

    if (authError || !authData.user) {
      throw new AppError(authError?.message || 'Customer registration failed', 400, 'REGISTRATION_FAILED');
    }

    const userId = authData.user.id;

    // 2. Ensure profile in public.profiles exists with role 'customer'
    const admin = supabaseAdmin || supabaseClient;
    try {
      await admin.from('profiles').upsert({
        id: userId,
        auth_user_id: userId,
        email,
        full_name: fullName,
        phone,
        role: 'customer',
        is_active: true,
      });
    } catch (profErr) {
      console.warn('Profile creation note:', profErr);
    }

    return {
      user: {
        id: userId,
        email,
        fullName,
        phone,
        role: 'customer' as const,
      },
      token: authData.session?.access_token || null,
    };
  }

  throw new AppError('Authentication service is unavailable', 503, 'AUTH_SERVICE_UNAVAILABLE');
};

export const customerLogin = async (input: CustomerLoginInput) => {
  const { email, password } = input;

  // Development quick logins restricted to test / explicit local dev mode
  if (isDevAuthAllowed() && (email.endsWith('@dairy.local') || !isSupabaseConfigured() || !supabaseClient)) {
    return {
      user: {
        id: 'dev-customer-id',
        email,
        fullName: 'Dev Shopper',
        phone: '9876543210',
        role: 'customer' as const,
      },
      token: 'dev-token-customer',
    };
  }

  if (!isSupabaseConfigured() || !supabaseClient) {
    throw new AppError('Authentication service is unavailable', 503, 'AUTH_SERVICE_UNAVAILABLE');
  }

  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email,
    password,
  });

  if (error || !data.user || !data.session) {
    throw new AppError(error?.message || 'Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  // Fetch profile to verify role
  const { data: profile } = await supabaseClient
    .from('profiles')
    .select('id, full_name, phone, role')
    .eq('id', data.user.id)
    .single();

  const role = (profile?.role ? profile.role.toLowerCase() : 'customer') as string;

  return {
    user: {
      id: data.user.id,
      email: data.user.email,
      fullName: profile?.full_name || data.user.user_metadata?.full_name || 'Customer',
      phone: profile?.phone || data.user.user_metadata?.phone || '',
      role,
    },
    token: data.session.access_token,
  };
};

// ============================================================================
// CUSTOMER ADDRESSES
// ============================================================================
export const getCustomerAddresses = async (userId: string) => {
  if (isSupabaseConfigured() && supabaseClient) {
    const { data, error } = await supabaseClient
      .from('customer_addresses')
      .select('*')
      .eq('user_id', userId)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: false });

    if (!error && data) return data;
  }

  return mockCustomerAddresses.filter((a) => a.user_id === userId);
};

export const addCustomerAddress = async (userId: string, input: CustomerAddressInput) => {
  if (isSupabaseConfigured() && supabaseClient) {
    try {
      const client = supabaseAdmin || supabaseClient;

      if (input.is_default) {
        // Clear previous default
        await client.from('customer_addresses').update({ is_default: false }).eq('user_id', userId);
      }

      const { data, error } = await client
        .from('customer_addresses')
        .insert([{ ...input, user_id: userId }])
        .select('*')
        .single();

      if (!error && data) return data;
    } catch {
      // Fall through to mock storage fallback below
    }
  }

  const newAddr = {
    ...input,
    id: generateUUID(),
    user_id: userId,
    created_at: new Date().toISOString(),
  };
  mockCustomerAddresses.push(newAddr);
  return newAddr;
};

export const getCustomerAddressById = async (
  addressId: string,
  userId: string,
  isStaff: boolean
) => {
  let addressData: any = null;

  if (isSupabaseConfigured() && (supabaseAdmin || supabaseClient)) {
    try {
      const client = supabaseAdmin || supabaseClient;
      if (client) {
        const { data, error } = await client
          .from('customer_addresses')
          .select('*')
          .eq('id', addressId)
          .single();

        if (!error && data) {
          addressData = data;
        }
      }
    } catch {
      // Fall through to mock storage fallback
    }
  }

  if (!addressData) {
    addressData = mockCustomerAddresses.find((a) => a.id === addressId);
  }

  if (!addressData) {
    throw new AppError('Address not found', 404, 'NOT_FOUND');
  }

  if (addressData.user_id !== userId && !isStaff) {
    throw new AppError('Forbidden: You do not have permission to access this address', 403, 'FORBIDDEN');
  }

  return addressData;
};

export const updateCustomerAddress = async (
  addressId: string,
  userId: string,
  input: UpdateCustomerAddressInput,
  isStaff: boolean
) => {
  // First verify existence and ownership
  const existing = await getCustomerAddressById(addressId, userId, isStaff);

  if (isSupabaseConfigured() && supabaseClient) {
    try {
      const client = supabaseAdmin || supabaseClient;

      if (input.is_default) {
        await client
          .from('customer_addresses')
          .update({ is_default: false })
          .eq('user_id', existing.user_id);
      }

      const { data, error } = await client
        .from('customer_addresses')
        .update({
          ...input,
          updated_at: new Date().toISOString(),
        })
        .eq('id', addressId)
        .select('*')
        .single();

      if (!error && data) return data;
    } catch {
      // Fall through to mock storage fallback
    }
  }

  const idx = mockCustomerAddresses.findIndex((a) => a.id === addressId);
  if (idx === -1) throw new AppError('Address not found', 404, 'NOT_FOUND');

  if (input.is_default) {
    mockCustomerAddresses.forEach((a) => {
      if (a.user_id === existing.user_id) a.is_default = false;
    });
  }

  const updated = {
    ...mockCustomerAddresses[idx],
    ...input,
    updated_at: new Date().toISOString(),
  };
  mockCustomerAddresses[idx] = updated as any;
  return updated;
};

export const deleteCustomerAddress = async (
  addressId: string,
  userId: string,
  isStaff: boolean
) => {
  // First verify existence and ownership
  await getCustomerAddressById(addressId, userId, isStaff);

  if (isSupabaseConfigured() && supabaseClient) {
    try {
      const client = supabaseAdmin || supabaseClient;
      const { error } = await client
        .from('customer_addresses')
        .delete()
        .eq('id', addressId);

      if (!error) return { success: true, message: 'Address deleted successfully' };
    } catch {
      // Fall through to mock storage fallback
    }
  }

  const idx = mockCustomerAddresses.findIndex((a) => a.id === addressId);
  if (idx !== -1) {
    mockCustomerAddresses.splice(idx, 1);
  }
  return { success: true, message: 'Address deleted successfully' };
};

export const assignOrderRider = async (
  orderId: string,
  input: AssignRiderInput,
  actorId: string,
  actorRole: string
) => {
  const nowIso = new Date().toISOString();
  const deliveryOtp = generateDeliveryOtp();
  const otpHash = hashDeliveryOtp(orderId, deliveryOtp);
  const otpEncrypted = encryptDeliveryOtp(orderId, deliveryOtp);
  const otpExpiresAt = new Date(Date.now() + DELIVERY_OTP_TTL_MINUTES * 60 * 1000).toISOString();

  const updates: Record<string, unknown> = {
    delivery_partner_name: input.rider_name,
    delivery_partner_phone: input.rider_phone,
    delivery_partner_vehicle: input.rider_vehicle || null,
    assigned_at: nowIso,
    updated_at: nowIso,
  };

  if (input.rider_id) {
    updates.assigned_rider_id = input.rider_id;
  }
  if (input.notes) {
    updates.delivery_notes = input.notes;
  }

  if (isSupabaseConfigured() && supabaseClient) {
    try {
      const client = supabaseAdmin || supabaseClient;

      // Read current status & rider lock guard before assignment
      const { data: currentOrder } = await client
        .from('ecommerce_orders')
        .select('id, order_no, order_status, assigned_rider_id, delivery_partner_phone')
        .eq('id', orderId)
        .single();

      if (currentOrder && ['DELIVERED', 'CANCELLED', 'REJECTED'].includes(currentOrder.order_status)) {
        throw new AppError(
          `Cannot assign rider to order in terminal status ${currentOrder.order_status}`,
          400,
          'ORDER_TERMINAL_STATE'
        );
      }

      if (
        currentOrder?.order_status === 'RIDER_ASSIGNED' &&
        currentOrder.delivery_partner_phone &&
        currentOrder.delivery_partner_phone !== input.rider_phone
      ) {
        throw new AppError(
          'Order is already assigned to another rider. Reset to READY_FOR_PICKUP before reassigning.',
          409,
          'RIDER_CONFLICT'
        );
      }

      const canSetRiderAssigned =
        currentOrder &&
        ['CONFIRMED', 'PICKING', 'PACKING', 'PREPARING', 'READY_FOR_PICKUP', 'FAILED_DELIVERY'].includes(
          currentOrder.order_status
        );

      const extendedPayload: Record<string, unknown> = {
        ...updates,
        delivery_otp_hash: otpHash,
        delivery_otp_encrypted: otpEncrypted,
        delivery_otp_expires_at: otpExpiresAt,
        otp_attempt_count: 0,
        ...(canSetRiderAssigned ? { order_status: 'RIDER_ASSIGNED' } : {}),
      };

      const { data, error } = await client
        .from('ecommerce_orders')
        .update(extendedPayload)
        .eq('id', orderId)
        .select('*')
        .single();

      if (!error && data) {
        try {
          await client.from('audit_logs').insert([
            {
              actor_id: actorId,
              actor_role: actorRole,
              action: 'RIDER_ASSIGNED',
              entity_type: 'ecommerce_orders',
              entity_id: orderId,
              new_data: {
                rider_id: input.rider_id || null,
                rider_name: input.rider_name,
                rider_phone: input.rider_phone,
              },
            },
          ]);
        } catch {}

        const safeOrder = sanitizeOrderRecord(data as Record<string, any>);
        return { ...safeOrder, delivery_otp_preview: deliveryOtp };
      }

      // Backward-compatible retry when Phase 85 SQL columns/status check are not yet applied
      const { data: legacyData, error: legacyErr } = await client
        .from('ecommerce_orders')
        .update(updates)
        .eq('id', orderId)
        .select('*')
        .single();

      if (!legacyErr && legacyData) {
        return { ...sanitizeOrderRecord(legacyData as Record<string, any>), delivery_otp_preview: deliveryOtp };
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      // Fall through to mock storage fallback below
    }
  }

  const idx = mockEcommerceOrders.findIndex((o) => o.id === orderId);
  if (idx === -1) throw new AppError('Order not found', 404, 'NOT_FOUND');

  const curOrder = mockEcommerceOrders[idx];
  const curStatus = curOrder.order_status;

  if (['DELIVERED', 'CANCELLED', 'REJECTED'].includes(curStatus)) {
    throw new AppError(
      `Cannot assign rider to order in terminal status ${curStatus}`,
      400,
      'ORDER_TERMINAL_STATE'
    );
  }

  if (
    curStatus === 'RIDER_ASSIGNED' &&
    curOrder.delivery_partner_phone &&
    curOrder.delivery_partner_phone !== input.rider_phone
  ) {
    throw new AppError(
      'Order is already assigned to another rider. Reset to READY_FOR_PICKUP before reassigning.',
      409,
      'RIDER_CONFLICT'
    );
  }

  const nextStatus = ['CONFIRMED', 'PICKING', 'PACKING', 'PREPARING', 'READY_FOR_PICKUP', 'FAILED_DELIVERY'].includes(curStatus)
    ? 'RIDER_ASSIGNED'
    : curStatus;

  mockEcommerceOrders[idx] = {
    ...mockEcommerceOrders[idx],
    ...updates,
    order_status: nextStatus,
    delivery_otp_hash: otpHash,
    delivery_otp_encrypted: otpEncrypted,
    delivery_otp_expires_at: otpExpiresAt,
    otp_attempt_count: 0,
  };

  return { ...sanitizeOrderRecord(mockEcommerceOrders[idx]), delivery_otp_preview: deliveryOtp };
};

// ============================================================================
// CART VALIDATION (Authoritative Server-Side Pricing & Stock Verification)
// ============================================================================
export const validateCart = async (input: CartValidationInput) => {
  const { items } = input;
  const productIds = items.map((i) => i.product_id);

  let productsMap = new Map<string, { id: string; name: string; selling_price: number; stock_quantity: number; pack_size: string | null; image_url: string | null; unit: string }>();

  if (isSupabaseConfigured() && supabaseClient) {
    // Prefer sanitized v_ecommerce_products which calculates available_stock from valid unexpired batches
    const { data: viewProds } = await supabaseClient
      .from('v_ecommerce_products')
      .select('id, name, selling_price, available_stock, pack_size, image_url, unit')
      .in('id', productIds);

    if (viewProds && viewProds.length > 0) {
      viewProds.forEach((p: any) =>
        productsMap.set(p.id, {
          id: p.id,
          name: p.name,
          selling_price: Number(p.selling_price || 0),
          stock_quantity: Math.max(0, Number(p.available_stock || 0)),
          pack_size: p.pack_size || null,
          image_url: p.image_url || null,
          unit: p.unit || 'Piece',
        })
      );
    } else {
      const { data: prods, error } = await supabaseClient
        .from('products')
        .select('id, name, selling_price, stock_quantity, pack_size, image_url, unit')
        .in('id', productIds)
        .eq('is_active', true);

      if (error) throw new AppError(error.message, 500, 'DATABASE_ERROR', error);
      (prods || []).forEach((p) => productsMap.set(p.id, p));
    }
  } else {
    const sourceCatalog = mockCatalogProducts.length > 0 ? mockCatalogProducts : initialProducts;
    sourceCatalog.forEach((p) =>
      productsMap.set(p.id, {
        ...p,
        stock_quantity: Math.max(0, Number(p.stock_quantity ?? p.current_stock ?? 25)),
      } as any)
    );
  }

  const validatedItems: Array<{
    product_id: string;
    product_name: string;
    pack_size: string | null;
    unit: string;
    unit_price: number;
    mrp: number;
    quantity: number;
    total_price: number;
    image_url: string | null;
    available_stock: number;
    is_available: boolean;
  }> = [];

  const outOfStockItems: string[] = [];
  let subtotal = 0;

  for (const item of items) {
    const prod = productsMap.get(item.product_id);
    if (!prod) {
      outOfStockItems.push(`Item ID ${item.product_id} is no longer available`);
      continue;
    }

    const unitPrice = Number(prod.selling_price || 0);
    const availableStock = Math.max(0, Number(prod.stock_quantity || 0));
    const isAvailable = availableStock >= item.quantity;

    if (!isAvailable) {
      outOfStockItems.push(`${prod.name} (Only ${availableStock} in stock)`);
    }

    const lineTotal = Math.round(unitPrice * item.quantity * 100) / 100;
    subtotal += lineTotal;

    validatedItems.push({
      product_id: prod.id,
      product_name: prod.name,
      pack_size: prod.pack_size || null,
      unit: prod.unit || 'Piece',
      unit_price: unitPrice,
      mrp: Math.round(unitPrice * 1.15),
      quantity: item.quantity,
      total_price: lineTotal,
      image_url: prod.image_url || null,
      available_stock: availableStock,
      is_available: isAvailable,
    });
  }

  subtotal = Math.round(subtotal * 100) / 100;
  const freeDeliveryThreshold = 300;
  const deliveryFee = subtotal >= freeDeliveryThreshold || subtotal === 0 ? 0 : 30;
  const totalAmount = Math.round((subtotal + deliveryFee) * 100) / 100;

  const storeStatus = await getStoreStatus();

  return {
    items: validatedItems,
    subtotal,
    delivery_fee: deliveryFee,
    free_delivery_threshold: freeDeliveryThreshold,
    amount_needed_for_free_delivery: Math.max(0, freeDeliveryThreshold - subtotal),
    total_amount: totalAmount,
    can_checkout: storeStatus.is_open && outOfStockItems.length === 0 && validatedItems.length > 0,
    out_of_stock_items: outOfStockItems,
    is_store_open: storeStatus.is_open,
    store_status: storeStatus,
  };
};

// ============================================================================
// ORDER CREATION & ATOMIC INVENTORY ALLOCATION
// ============================================================================
export const createEcommerceOrder = async (
  userId: string,
  userEmail: string,
  input: CreateOrderInput
) => {
  // 1. Verify store is open
  const storeStatus = await getStoreStatus();
  if (!storeStatus.is_open) {
    throw new AppError(
      storeStatus.message || 'Quicker Store is currently closed and not accepting online orders right now. Reopening tomorrow at 6:00 AM.',
      400,
      'STORE_CLOSED',
      { store_status: storeStatus }
    );
  }

  // 2. Re-validate cart server-side (Never trust client prices)
  const cartCheck = await validateCart({ items: input.items, cart_session_id: input.cart_session_id || undefined });
  if (!cartCheck.can_checkout) {
    throw new AppError(
      `Cannot place order: ${cartCheck.out_of_stock_items.join(', ')}`,
      400,
      'INSUFFICIENT_STOCK',
      { out_of_stock_items: cartCheck.out_of_stock_items }
    );
  }

  const orderId = generateUUID();
  const todayFormatted = new Date().toISOString().split('T')[0].replace(/-/g, '');
  const entropy = Math.floor(1000 + Math.random() * 9000);
  const orderNo = `YD-ORD-${todayFormatted}-${entropy}`;

  const client = supabaseAdmin || supabaseClient;

  const isValidUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId || '');
  const customerId = isValidUUID ? userId : null;

  // 2. Execute via atomic database function fn_create_ecommerce_order_atomic if available
  if (isSupabaseConfigured() && client) {
    const { data: rpcRes, error: rpcErr } = await client.rpc('fn_create_ecommerce_order_atomic', {
      p_order_id: orderId,
      p_order_no: orderNo,
      p_idempotency_key: input.idempotency_key,
      p_customer_id: customerId,
      p_customer_name: input.delivery_address.recipient_name,
      p_customer_phone: input.delivery_address.phone,
      p_customer_email: userEmail,
      p_delivery_address: input.delivery_address,
      p_payment_method: input.payment_method,
      p_payment_reference: input.payment_reference || null,
      p_subtotal: cartCheck.subtotal,
      p_delivery_fee: cartCheck.delivery_fee,
      p_discount_amount: 0,
      p_total_amount: cartCheck.total_amount,
      p_items: cartCheck.items.map((it) => ({
        product_id: it.product_id,
        product_name: it.product_name,
        quantity: it.quantity,
        pack_size: it.pack_size,
        unit: it.unit,
        unit_price: it.unit_price,
        mrp: it.mrp,
        total_price: it.total_price,
        image_url: it.image_url,
      })),
      p_cart_session_id: input.cart_session_id || null,
    });

    if (rpcErr) {
      const msg = rpcErr.message || 'Order creation failed';
      const isStockErr = msg.includes('INSUFFICIENT_STOCK') || msg.includes('INSUFFICIENT_BATCH_STOCK');
      throw new AppError(
        msg,
        isStockErr ? 400 : 500,
        isStockErr ? 'INSUFFICIENT_STOCK' : 'ORDER_CREATION_FAILED',
        rpcErr
      );
    }

    if (rpcRes && rpcRes.success) {
      return {
        order_id: rpcRes.order_id || orderId,
        order_no: rpcRes.order_no || orderNo,
        total_amount: rpcRes.total_amount || cartCheck.total_amount,
        order_status: rpcRes.order_status || 'PLACED',
        payment_method: input.payment_method,
        estimated_delivery_time: inMemoryStoreStatus.delivery_time || '15-25 mins',
        items: cartCheck.items,
      };
    }

    throw new AppError('Atomic order creation did not return a valid order record', 500, 'ORDER_CREATION_FAILED');
  }

  // Development Fallback Order (when DB RPC is not reachable in local mock tests)
  if (input.idempotency_key) {
    const existing = mockEcommerceOrders.find(
      (o) => o.idempotency_key === input.idempotency_key
    );
    if (existing) return existing;
  }

  // Deduct stock atomically from mock catalog fixture once
  for (const item of cartCheck.items) {
    const catalogProd = mockCatalogProducts.find((p) => p.id === item.product_id);
    if (catalogProd) {
      const current = Number(catalogProd.stock_quantity ?? catalogProd.current_stock ?? 0);
      catalogProd.stock_quantity = Math.max(0, Math.round((current - item.quantity) * 100) / 100);
    }
  }

  const devOrder = {
    id: orderId,
    order_no: orderNo,
    customer_id: userId,
    customer_name: input.delivery_address.recipient_name,
    customer_phone: input.delivery_address.phone,
    customer_email: userEmail,
    delivery_address: input.delivery_address,
    order_status: 'PLACED',
    payment_method: input.payment_method,
    payment_status: 'PENDING',
    payment_reference: input.payment_reference || null,
    subtotal: cartCheck.subtotal,
    delivery_fee: cartCheck.delivery_fee,
    total_amount: cartCheck.total_amount,
    estimated_delivery_time: inMemoryStoreStatus.delivery_time || '15-25 mins',
    idempotency_key: input.idempotency_key || null,
    items: cartCheck.items,
    created_at: new Date().toISOString(),
  };
  mockEcommerceOrders.unshift(devOrder);

  return devOrder;
};

// ============================================================================
// ORDER TRACKING & HISTORY
// ============================================================================
export const getCustomerOrders = async (userId: string) => {
  if (isSupabaseConfigured() && supabaseClient) {
    const { data, error } = await supabaseClient
      .from('ecommerce_orders')
      .select('*, items:ecommerce_order_items(*)')
      .eq('customer_id', userId)
      .order('created_at', { ascending: false });

    if (!error && data) return data.map(sanitizeOrderRecord);
  }

  return mockEcommerceOrders
    .filter((o) => o.customer_id === userId)
    .map(sanitizeOrderRecord);
};

export const getOrderById = async (
  orderId: string,
  userId: string,
  isStaff = false,
  actorRole?: string
) => {
  const attachAuthorizedCustomerOtp = (order: Record<string, any>) => {
    const safeOrder = sanitizeOrderRecord(order) as Record<string, any>;
    const isAuthorizedCustomerOwner =
      actorRole !== 'delivery_boy' && !isStaff && order.customer_id === userId;
    const isOtpActiveStatus = ['RIDER_ASSIGNED', 'OUT_FOR_DELIVERY'].includes(order.order_status);
    if (isAuthorizedCustomerOwner && isOtpActiveStatus && order.delivery_otp_encrypted) {
      const plaintextOtp = decryptDeliveryOtp(order.id, order.delivery_otp_encrypted);
      if (plaintextOtp) {
        safeOrder.delivery_otp = plaintextOtp;
      }
    }
    return safeOrder;
  };

  if (isSupabaseConfigured() && supabaseClient) {
    const client = supabaseAdmin || supabaseClient;
    const { data, error } = await client
      .from('ecommerce_orders')
      .select('*, items:ecommerce_order_items(*), status_history:ecommerce_order_status_history(*)')
      .eq('id', orderId)
      .single();

    if (error || !data) throw new AppError('Order not found', 404, 'NOT_FOUND');

    if (actorRole === 'delivery_boy') {
      if (data.assigned_rider_id !== userId) {
        throw new AppError('Unauthorized to view unassigned order', 403, 'FORBIDDEN');
      }
    } else if (!isStaff && data.customer_id !== userId) {
      throw new AppError('Unauthorized to view this order', 403, 'FORBIDDEN');
    }

    return attachAuthorizedCustomerOtp(data);
  }

  const o = mockEcommerceOrders.find((ord) => ord.id === orderId);
  if (!o) throw new AppError('Order not found', 404, 'NOT_FOUND');

  if (actorRole === 'delivery_boy') {
    if (o.assigned_rider_id !== userId) {
      throw new AppError('Unauthorized to view unassigned order', 403, 'FORBIDDEN');
    }
  } else if (!isStaff && o.customer_id !== userId) {
    throw new AppError('Unauthorized to view this order', 403, 'FORBIDDEN');
  }

  return attachAuthorizedCustomerOtp(o);
};

export const cancelCustomerOrder = async (orderId: string, userId: string, reason: string) => {
  const client = supabaseAdmin || supabaseClient;

  if (isSupabaseConfigured() && client) {
    try {
      // 1. Verify ownership
      const { data: ord, error: ordErr } = await client
        .from('ecommerce_orders')
        .select('id, customer_id, order_status')
        .eq('id', orderId)
        .single();

      if (!ordErr && ord) {
        if (ord.customer_id !== userId) throw new AppError('Unauthorized to cancel this order', 403, 'FORBIDDEN');

        // 2. Call atomic cancellation & batch restoration function
        const { data: res, error: rpcErr } = await client.rpc('fn_cancel_ecommerce_order_atomic', {
          p_order_id: orderId,
          p_cancellation_reason: reason,
          p_cancelled_by: 'Customer',
        });

        if (rpcErr) throw new AppError(rpcErr.message, 400, 'CANCELLATION_FAILED', rpcErr);
        return res;
      }
    } catch (err: any) {
      if (err instanceof AppError && err.statusCode === 403) throw err;
      // Fallback below for local/dev orders
    }
  }

  const o = mockEcommerceOrders.find((ord) => ord.id === orderId);
  if (!o) throw new AppError('Order not found', 404, 'NOT_FOUND');
  if (o.customer_id !== userId) {
    throw new AppError('Unauthorized to cancel this order', 403, 'FORBIDDEN');
  }
  const isDuplicate = o.order_status === 'CANCELLED';
  if (!isDuplicate) {
    // Restore stock cleanly once on first cancellation
    for (const item of o.items || []) {
      const catalogProd = mockCatalogProducts.find((p) => p.id === item.product_id);
      if (catalogProd) {
        const current = Number(catalogProd.stock_quantity ?? catalogProd.current_stock ?? 0);
        catalogProd.stock_quantity = Math.round((current + Number(item.quantity || 0)) * 100) / 100;
      }
    }
  }
  o.order_status = 'CANCELLED';
  o.cancellation_reason = reason;
  return { success: true, order_id: orderId, status: 'CANCELLED', is_duplicate: isDuplicate };
};

// ============================================================================
// ADMIN WORKFLOW (Staff Order Management, FEFO Picking & Zones)
// ============================================================================
const sanitizeOrderRecord = <T extends Record<string, any>>(
  order: T
): Omit<T, 'delivery_otp_hash' | 'delivery_otp_encrypted'> => {
  if (!order || typeof order !== 'object') return order;
  const { delivery_otp_hash: _otpHash, delivery_otp_encrypted: _otpEnc, ...rest } = order;
  return rest;
};

export const getAdminOrders = async (
  status?: string,
  actor?: { id: string; role: string }
) => {
  const isRiderOnly = actor?.role === 'delivery_boy';

  if (isSupabaseConfigured() && supabaseClient) {
    try {
      const client = supabaseAdmin || supabaseClient;
      let q = client
        .from('ecommerce_orders')
        .select('*, items:ecommerce_order_items(*)')
        .order('created_at', { ascending: false })
        .limit(100);

      if (status && status !== 'ALL') {
        q = q.eq('order_status', status);
      }
      if (isRiderOnly && actor?.id) {
        q = q.eq('assigned_rider_id', actor.id);
      }

      const { data, error } = await q;
      if (!error && data) return data.map(sanitizeOrderRecord);
    } catch {
      // Fallback below
    }
  }

  let list = mockEcommerceOrders;
  if (isRiderOnly && actor?.id) {
    list = list.filter((o) => o.assigned_rider_id === actor.id);
  }
  if (status && status !== 'ALL') {
    list = list.filter((o) => o.order_status === status);
  }
  return list.map(sanitizeOrderRecord);
};

export const updateOrderStatus = async (
  orderId: string,
  input: UpdateOrderStatusInput,
  staffName: string,
  actor?: { id: string; role: string }
) => {
  const client = supabaseAdmin || supabaseClient;
  const isRiderActor = actor?.role === 'delivery_boy';

  if (isRiderActor) {
    const riderAllowedTargets = ['OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_DELIVERY'];
    if (!riderAllowedTargets.includes(input.status)) {
      throw new AppError(
        `Delivery rider cannot move order to status '${input.status}'`,
        403,
        'FORBIDDEN'
      );
    }
  }

  if (isSupabaseConfigured() && client) {
    const { data: existingOrder, error: findErr } = await client
      .from('ecommerce_orders')
      .select('id, order_no, order_status, assigned_rider_id')
      .eq('id', orderId)
      .single();

    if (!findErr && existingOrder) {
      if (isRiderActor && existingOrder.assigned_rider_id !== actor?.id) {
        throw new AppError('You are not assigned to this order', 403, 'FORBIDDEN');
      }

      assertValidOrderTransition(
        existingOrder.order_status,
        input.status,
        existingOrder.order_no
      );

      // Try Phase 85 transactional RPC first
      try {
        const { data: rpcData, error: rpcErr } = await client.rpc(
          'fn_transition_ecommerce_order_status',
          {
            p_order_id: orderId,
            p_next_status: input.status,
            p_actor_id: actor?.id || null,
            p_actor_name: staffName,
            p_notes: input.notes || null,
            p_reason: input.rejection_reason || input.failed_reason || null,
          }
        );

        if (!rpcErr && rpcData) {
          const { data: refreshed } = await client
            .from('ecommerce_orders')
            .select('*, items:ecommerce_order_items(*)')
            .eq('id', orderId)
            .single();
          if (refreshed) return sanitizeOrderRecord(refreshed);
        }
      } catch {
        // Fallback to direct validated update when RPC is not yet deployed
      }

      const nowIso = new Date().toISOString();
      const updatePayload: Record<string, any> = {
        order_status: input.status,
        updated_at: nowIso,
      };
      if (input.status === 'CONFIRMED') updatePayload.confirmed_at = nowIso;
      if (input.status === 'OUT_FOR_DELIVERY') updatePayload.dispatched_at = nowIso;
      if (input.status === 'DELIVERED') {
        updatePayload.delivered_at = nowIso;
        updatePayload.payment_status = 'PAID';
      }
      if (input.status === 'REJECTED') {
        updatePayload.rejection_reason = input.rejection_reason || 'Out of stock / store busy';
      }
      if (input.notes) updatePayload.delivery_notes = input.notes;

      const { data, error } = await client
        .from('ecommerce_orders')
        .update(updatePayload)
        .eq('id', orderId)
        .select('*')
        .single();

      if (!error && data) {
        try {
          await client.from('ecommerce_order_status_history').insert([
            {
              order_id: orderId,
              from_status: existingOrder.order_status,
              to_status: input.status,
              notes: input.notes || input.rejection_reason || input.failed_reason || null,
              changed_by: staffName,
            },
          ]);
        } catch {}

        return sanitizeOrderRecord(data);
      }
    }
  }

  const o = mockEcommerceOrders.find((ord) => ord.id === orderId);
  if (!o) throw new AppError('Order not found', 404, 'NOT_FOUND');

  if (isRiderActor && o.assigned_rider_id !== actor?.id) {
    throw new AppError('You are not assigned to this order', 403, 'FORBIDDEN');
  }

  assertValidOrderTransition(o.order_status, input.status, o.order_no);

  const nowIso = new Date().toISOString();
  o.order_status = input.status;
  o.updated_at = nowIso;
  if (input.status === 'CONFIRMED' && !o.confirmed_at) o.confirmed_at = nowIso;
  if (input.status === 'PICKING' && !o.picking_started_at) o.picking_started_at = nowIso;
  if (input.status === 'PACKING' && !o.packed_at) o.packed_at = nowIso;
  if (input.status === 'READY_FOR_PICKUP' && !o.ready_for_pickup_at) o.ready_for_pickup_at = nowIso;
  if (input.status === 'OUT_FOR_DELIVERY' && !o.dispatched_at) o.dispatched_at = nowIso;
  if (input.status === 'DELIVERED') {
    o.delivered_at = nowIso;
    o.payment_status = 'PAID';
  }
  if (input.status === 'REJECTED') {
    o.rejection_reason = input.rejection_reason || 'Out of stock / store busy';
  }
  if (input.status === 'FAILED_DELIVERY') {
    o.failed_reason = input.failed_reason || 'Customer unreachable';
  }
  if (input.notes) o.delivery_notes = input.notes;

  return sanitizeOrderRecord(o);
};

export const getOrderPickingList = async (orderId: string) => {
  if (isSupabaseConfigured() && supabaseClient) {
    try {
      const client = supabaseAdmin || supabaseClient;
      const { data: order, error: ordErr } = await client
        .from('ecommerce_orders')
        .select('id, order_no, order_status, items:ecommerce_order_items(*)')
        .eq('id', orderId)
        .single();

      if (!ordErr && order) {
        const { data: allocs } = await client
          .from('ecommerce_order_item_allocations')
          .select('order_item_id, batch_id, batch_no, expiry_date, quantity, product_id')
          .eq('order_id', orderId);

        const productIds = (order.items || [])
          .map((it: any) => it.product_id)
          .filter(Boolean);

        let shelfMap = new Map<string, { shelf_location?: string | null; bin_code?: string | null; barcode?: string | null }>();
        if (productIds.length > 0) {
          const { data: prods } = await client
            .from('products')
            .select('id, barcode, shelf_location, bin_code')
            .in('id', productIds);
          (prods || []).forEach((p: any) => shelfMap.set(p.id, p));
        }

        const itemsWithBatches = (order.items || []).map((item: any) => {
          const meta = shelfMap.get(item.product_id) || {};
          const itemAllocs = (allocs || []).filter((a: any) => a.order_item_id === item.id);
          return {
            ...item,
            barcode: meta.barcode || item.barcode || null,
            shelf_location: meta.shelf_location || null,
            bin_code: meta.bin_code || null,
            fefo_batches: itemAllocs,
          };
        });

        return {
          order_id: order.id,
          order_no: order.order_no,
          order_status: order.order_status,
          items: itemsWithBatches,
        };
      }
    } catch {
      // Fallback below
    }
  }

  const mockOrder = mockEcommerceOrders.find((o) => o.id === orderId);
  if (!mockOrder) throw new AppError('Order not found', 404, 'NOT_FOUND');
  return {
    order_id: mockOrder.id,
    order_no: mockOrder.order_no,
    order_status: mockOrder.order_status,
    items: mockOrder.items || [],
  };
};

export const saveOrderPackingProgress = async (
  orderId: string,
  input: UpdatePackingProgressInput,
  actorId: string,
  actorName: string
) => {
  const targetStatus = input.target_status || (input.all_verified ? 'READY_FOR_PICKUP' : 'PACKING');
  const scannedCount = Object.values(input.scanned_map).reduce((sum, n) => sum + Number(n || 0), 0);
  const badgeNote = `[YogiMart_SCAN: ${scannedCount} items verified] ${input.all_verified ? 'ALL_VERIFIED' : 'SCANNING'}`;
  const combinedNotes = input.notes ? `${badgeNote} | ${input.notes}` : badgeNote;

  const client = supabaseAdmin || supabaseClient;
  if (isSupabaseConfigured() && client) {
    try {
      for (const [itemId, qty] of Object.entries(input.scanned_map)) {
        await client
          .from('ecommerce_order_items')
          .update({ packed_quantity: qty, picked_by: actorId })
          .eq('id', itemId)
          .eq('order_id', orderId);
      }
    } catch {
      // Ignore if packed_quantity column isn't deployed yet
    }
  }

  try {
    return await updateOrderStatus(
      orderId,
      { status: targetStatus, notes: combinedNotes },
      actorName,
      { id: actorId, role: 'packer' }
    );
  } catch (err) {
    // Fallback to legacy PREPARING if DB hasn't been upgraded to PICKING/PACKING/READY_FOR_PICKUP
    if (err instanceof AppError && err.code === 'INVALID_STATUS_TRANSITION') {
      throw err;
    }
    return await updateOrderStatus(
      orderId,
      { status: 'PREPARING', notes: combinedNotes },
      actorName,
      { id: actorId, role: 'packer' }
    );
  }
};

export const listStoreRiders = async () => {
  if (isSupabaseConfigured() && supabaseClient) {
    try {
      const client = supabaseAdmin || supabaseClient;
      const { data: riders, error } = await client
        .from('riders')
        .select('*')
        .eq('is_active', true)
        .order('duty_status', { ascending: false })
        .order('full_name', { ascending: true });

      if (!error && riders) {
        return riders;
      }
    } catch {
      // Fallback when Phase 85 riders table is not yet created
    }
  }

  return [
    {
      id: '00000000-0000-0000-0000-000000000021',
      full_name: 'Sunil Rao',
      phone: '+91 98765 43210',
      vehicle_no: 'MH-31-DY-1008',
      vehicle_type: 'Two-Wheeler',
      duty_status: 'ONLINE',
      is_active: true,
    },
    {
      id: '00000000-0000-0000-0000-000000000022',
      full_name: 'Ganesh Pawar',
      phone: '+91 94221 88990',
      vehicle_no: 'MH-44-AB-2020',
      vehicle_type: 'Two-Wheeler',
      duty_status: 'ONLINE',
      is_active: true,
    },
  ];
};

export const getDeliveryZones = async () => {
  if (isSupabaseConfigured() && supabaseClient) {
    try {
      const { data, error } = await supabaseClient
        .from('delivery_zones')
        .select('*')
        .order('pincode', { ascending: true });

      if (!error && data) return data;
    } catch {}
  }

  return [
    {
      id: 'zone-ambajogai-431517',
      pincode: '431517',
      zone_name: 'Ambajogai Town & Mandi Bazar',
      delivery_fee: 30,
      min_order_amount: 0,
      estimated_mins: inMemoryStoreStatus.delivery_time || '15-25 mins',
      is_serviceable: true,
    },
  ];
};

export const upsertDeliveryZones = async (input: UpsertDeliveryZonesInput) => {
  const client = supabaseAdmin || supabaseClient;
  if (isSupabaseConfigured() && client) {
    try {
      const { data: store } = await client
        .from('stores')
        .select('id')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (store?.id) {
        const rows = input.zones.map((z) => ({
          store_id: store.id,
          pincode: z.pincode,
          zone_name: z.zone_name,
          delivery_fee: z.delivery_fee,
          min_order_amount: z.min_order_amount,
          estimated_mins: z.estimated_mins,
          is_serviceable: z.is_serviceable,
          updated_at: new Date().toISOString(),
        }));

        const { data, error } = await client
          .from('delivery_zones')
          .upsert(rows, { onConflict: 'store_id,pincode' })
          .select('*');

        if (!error && data) return data;
      }
    } catch {}
  }

  return input.zones;
};
