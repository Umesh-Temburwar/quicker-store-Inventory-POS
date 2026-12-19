import { supabaseAdmin, supabaseClient, isSupabaseConfigured } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import {
  UpdateStoreControlInput,
  UpdateRiderAdminStatusInput,
  SettleRiderCodInput,
  UpdateGlobalSettingsInput,
} from '../schemas/superAdminSchemas.js';
import { getStoreStatus, updateStoreStatus } from './ecommerceService.js';

const getDb = () => supabaseAdmin || supabaseClient;

export const listStores = async () => {
  const client = getDb();
  if (isSupabaseConfigured() && client) {
    try {
      const { data, error } = await client.from('stores').select('*').order('created_at', { ascending: true });
      if (!error && data && data.length > 0) return data;
    } catch {}
  }

  const status = await getStoreStatus();
  return [
    {
      code: 'QUICKER_MAIN',
      name: 'Quicker Store',
      city: 'India',
      pincode: '',
      is_open: status.is_open,
      delivery_eta: status.delivery_time,
      is_active: true,
    },
  ];
};

export const updateStoreControl = async (
  storeId: string,
  input: UpdateStoreControlInput,
  actorId: string
) => {
  const client = getDb();
  if (isSupabaseConfigured() && client) {
    try {
      const { data, error } = await client
        .from('stores')
        .update({ ...input, updated_at: new Date().toISOString() })
        .eq('id', storeId)
        .select('*')
        .single();

      if (!error && data) {
        if (typeof input.is_open === 'boolean' || input.delivery_eta) {
          await updateStoreStatus(
            input.is_open ?? data.is_open,
            undefined,
            '6:00 AM',
            input.delivery_eta ?? data.delivery_eta
          );
        }
        try {
          await client.from('audit_logs').insert([
            {
              store_id: storeId,
              actor_id: actorId,
              actor_role: 'super_admin',
              action: 'STORE_CONTROL_UPDATED',
              entity_type: 'stores',
              entity_id: storeId,
              new_data: input,
            },
          ]);
        } catch {}
        return data;
      }
    } catch {}
  }

  throw new AppError('Store not found or stores migration not applied yet', 404, 'STORE_NOT_FOUND');
};

export const getStorePerformance = async (storeId: string) => {
  const client = getDb();
  if (!isSupabaseConfigured() || !client) {
    return { store_id: storeId, total_orders: 0, delivered_orders: 0, total_revenue: 0 };
  }

  const { data: orders } = await client
    .from('ecommerce_orders')
    .select('id, order_status, total_amount, payment_method')
    .limit(500);

  const list = orders || [];
  const delivered = list.filter((o: any) => o.order_status === 'DELIVERED');
  const revenue = delivered.reduce((s: number, o: any) => s + Number(o.total_amount || 0), 0);

  return {
    store_id: storeId,
    total_orders: list.length,
    delivered_orders: delivered.length,
    active_orders: list.filter((o: any) =>
      ['PLACED', 'CONFIRMED', 'PICKING', 'PACKING', 'PREPARING', 'READY_FOR_PICKUP', 'RIDER_ASSIGNED', 'OUT_FOR_DELIVERY'].includes(
        o.order_status
      )
    ).length,
    total_revenue: Math.round(revenue * 100) / 100,
  };
};

export const getLiveOrdersOverview = async (status?: string) => {
  const client = getDb();
  if (!isSupabaseConfigured() || !client) return [];

  let q = client
    .from('ecommerce_orders')
    .select('id, order_no, customer_name, order_status, payment_method, total_amount, delivery_partner_name, created_at')
    .order('created_at', { ascending: false })
    .limit(100);

  if (status && status !== 'ALL') {
    q = q.eq('order_status', status);
  }

  const { data, error } = await q;
  if (error) throw new AppError(error.message, 500, 'DATABASE_ERROR', error);
  return data || [];
};

export const getRevenueAnalytics = async () => {
  const client = getDb();
  if (!isSupabaseConfigured() || !client) {
    return { pos_revenue: 0, ecommerce_revenue: 0, total_revenue: 0 };
  }

  const [{ data: salesRows }, { data: onlineRows }] = await Promise.all([
    client.from('sales').select('net_amount, payment_mode').eq('status', 'COMPLETED').limit(500),
    client.from('ecommerce_orders').select('total_amount, order_status').eq('order_status', 'DELIVERED').limit(500),
  ]);

  const posRevenue = (salesRows || []).reduce((s: number, r: any) => s + Number(r.net_amount || 0), 0);
  const ecommRevenue = (onlineRows || []).reduce((s: number, r: any) => s + Number(r.total_amount || 0), 0);

  return {
    pos_revenue: Math.round(posRevenue * 100) / 100,
    ecommerce_revenue: Math.round(ecommRevenue * 100) / 100,
    combined_sample_revenue: Math.round((posRevenue + ecommRevenue) * 100) / 100,
  };
};

export const getInventoryAnalytics = async () => {
  const client = getDb();
  if (!isSupabaseConfigured() || !client) {
    return { total_products: 0, low_stock_products: 0, out_of_stock_products: 0 };
  }

  const { data: stockRows, error } = await client
    .from('v_product_stock')
    .select('id, stock_status, current_stock, purchase_price');

  if (error) throw new AppError(error.message, 500, 'DATABASE_ERROR', error);

  const items = stockRows || [];
  return {
    total_products: items.length,
    low_stock_products: items.filter((i: any) => i.stock_status === 'LOW').length,
    out_of_stock_products: items.filter((i: any) => i.stock_status === 'OUT_OF_STOCK').length,
    estimated_stock_value:
      Math.round(
        items.reduce((s: number, i: any) => s + Number(i.current_stock || 0) * Number(i.purchase_price || 0), 0) * 100
      ) / 100,
  };
};

export const listAllRiders = async () => {
  const client = getDb();
  if (!isSupabaseConfigured() || !client) return [];
  try {
    const { data, error } = await client.from('riders').select('*').order('created_at', { ascending: false });
    if (!error && data) return data;
  } catch {}
  return [];
};

export const updateRiderStatus = async (riderId: string, input: UpdateRiderAdminStatusInput) => {
  const client = getDb();
  if (!isSupabaseConfigured() || !client) throw new AppError('Database unavailable', 503);

  const { data, error } = await client
    .from('riders')
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq('id', riderId)
    .select('*')
    .single();

  if (error || !data) throw new AppError(error?.message || 'Rider not found', 404, 'NOT_FOUND');
  return data;
};

export const settleRiderCod = async (
  riderId: string,
  input: SettleRiderCodInput,
  actorId: string
) => {
  const client = getDb();
  if (!isSupabaseConfigured() || !client) throw new AppError('Database unavailable', 503);

  const { data: rider } = await client.from('riders').select('id, store_id').eq('id', riderId).single();
  if (!rider) throw new AppError('Rider not found', 404, 'NOT_FOUND');

  const { data, error } = await client
    .from('rider_cod_settlements')
    .insert([
      {
        rider_id: rider.id,
        store_id: rider.store_id,
        order_ids: input.order_ids,
        total_cash_collected: input.settled_amount,
        settled_amount: input.settled_amount,
        settled_by: actorId,
        settlement_status: 'SETTLED',
        notes: input.notes || null,
        settled_at: new Date().toISOString(),
      },
    ])
    .select('*')
    .single();

  if (error) throw new AppError(error.message, 500, 'DATABASE_ERROR', error);
  return data;
};

export const listCustomersSummary = async () => {
  const client = getDb();
  if (!isSupabaseConfigured() || !client) return [];

  const { data, error } = await client
    .from('ecommerce_orders')
    .select('customer_id, customer_name, customer_phone, total_amount, created_at')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) throw new AppError(error.message, 500, 'DATABASE_ERROR', error);

  const map = new Map<string, { customer_name: string; customer_phone: string; order_count: number; total_spend: number }>();
  (data || []).forEach((row: any) => {
    const key = row.customer_phone || row.customer_id || row.customer_name;
    const prev = map.get(key) || {
      customer_name: row.customer_name,
      customer_phone: row.customer_phone,
      order_count: 0,
      total_spend: 0,
    };
    prev.order_count += 1;
    prev.total_spend = Math.round((prev.total_spend + Number(row.total_amount || 0)) * 100) / 100;
    map.set(key, prev);
  });

  return Array.from(map.values());
};

export const getGlobalSettings = async () => {
  const storeStatus = await getStoreStatus();
  return { store_status: storeStatus };
};

export const updateGlobalSettings = async (input: UpdateGlobalSettingsInput) => {
  return updateStoreStatus(
    input.is_open ?? true,
    input.message,
    input.reopen_time,
    input.delivery_time
  );
};

export const getAuditLogs = async (limit = 100) => {
  const client = getDb();
  if (!isSupabaseConfigured() || !client) return [];
  try {
    const { data, error } = await client
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(Math.min(200, Math.max(1, limit)));
    if (!error && data) return data;
  } catch {}
  return [];
};
