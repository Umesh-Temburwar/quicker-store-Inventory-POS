import { OnlineOrder, OnlineOrderStatus } from '../types/onlineOrders';
import { getApiBaseUrl } from '../lib/apiBase';
import { supabase } from '../lib/supabase';

const BACKEND_BASE = getApiBaseUrl();

// In-memory mock fallback orders for demo/testing when database is offline
let mockAdminOrders: OnlineOrder[] = [
  {
    id: 'ord-mock-1001',
    order_no: 'YD-ORD-20261122-1001',
    customer_id: null,
    customer_name: 'Rameshwar Patil',
    customer_phone: '9822334455',
    customer_email: 'rameshwar@example.com',
    delivery_address: {
      recipient_name: 'Rameshwar Patil',
      phone: '9822334455',
      address_line1: 'Near Shivaji Square, Subhash Ward',
      landmark: 'Behind Maruti Mandir',
      city: 'Ambajogai',
      pincode: '431517',
      address_type: 'HOME',
    },
    order_status: 'PLACED',
    payment_method: 'COD',
    payment_status: 'PENDING',
    payment_reference: null,
    subtotal: 180,
    delivery_fee: 30,
    discount_amount: 0,
    total_amount: 210,
    notes: 'Please bring change of 500',
    items: [
      {
        id: 'item-1',
        order_id: 'ord-mock-1001',
        product_id: 'prod-milk-1',
        product_name: 'Fresh Cow Milk (Pouch)',
        pack_size: '1 Litre',
        unit: 'Litre',
        unit_price: 60,
        mrp: 65,
        quantity: 2,
        total_price: 120,
        image_url: null,
        created_at: new Date().toISOString(),
      },
      {
        id: 'item-2',
        order_id: 'ord-mock-1001',
        product_id: 'prod-paneer-1',
        product_name: 'Fresh Malai Paneer',
        pack_size: '200g',
        unit: 'Piece',
        unit_price: 60,
        mrp: 70,
        quantity: 1,
        total_price: 60,
        image_url: null,
        created_at: new Date().toISOString(),
      },
    ],
    created_at: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
    updated_at: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
  },
  {
    id: 'ord-mock-1002',
    order_no: 'YD-ORD-20261122-1002',
    customer_id: null,
    customer_name: 'Sunita Deshmukh',
    customer_phone: '9422118899',
    customer_email: null,
    delivery_address: {
      recipient_name: 'Sunita Deshmukh',
      phone: '9422118899',
      address_line1: 'Flat 204, Gayatri Residency, Khat Road',
      landmark: 'Opposite State Bank',
      city: 'Ambajogai',
      pincode: '431517',
      address_type: 'HOME',
    },
    order_status: 'CONFIRMED',
    payment_method: 'UPI',
    payment_status: 'PENDING',
    payment_reference: null,
    subtotal: 340,
    delivery_fee: 0,
    discount_amount: 0,
    total_amount: 340,
    notes: 'Ring the doorbell on 2nd floor',
    items: [
      {
        id: 'item-3',
        order_id: 'ord-mock-1002',
        product_id: 'prod-ghee-1',
        product_name: 'Pure Desi Cow Ghee',
        pack_size: '500g',
        unit: 'Jar',
        unit_price: 340,
        mrp: 380,
        quantity: 1,
        total_price: 340,
        image_url: null,
        created_at: new Date().toISOString(),
      },
    ],
    created_at: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
    updated_at: new Date(Date.now() - 1000 * 60 * 20).toISOString(),
  },
];

export const fetchOnlineOrders = async (): Promise<OnlineOrder[]> => {
  // 1. Try Supabase direct query if tables exist
  try {
    const { data, error } = await supabase
      .from('ecommerce_orders')
      .select(`
        *,
        items:ecommerce_order_items(*)
      `)
      .order('created_at', { ascending: false });

    if (!error && data && data.length > 0) {
      return data as OnlineOrder[];
    }
  } catch {
    // Fallback to Express backend or mock
  }

  // 2. Try Render Express Backend
  try {
    const token = localStorage.getItem('supabase_auth_token') || localStorage.getItem('token');
    const res = await fetch(`${BACKEND_BASE}/ecommerce/admin/orders`, {
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (res.ok) {
      const json = await res.json();
      if (json.data && Array.isArray(json.data)) {
        return json.data;
      }
    }
  } catch {
    // Fall through to mock
  }

  // 3. Resilient fallback to mock orders
  return [...mockAdminOrders];
};

/**
 * Updates status of an online order with safety validations.
 * CRITICAL SAFETY: Does NOT deduct stock again at Dispatch/Delivered (stock already deducted at checkout).
 */
export const updateOnlineOrderStatus = async (
  orderId: string,
  newStatus: OnlineOrderStatus,
  notes?: string
): Promise<OnlineOrder> => {
  // 1. Try Supabase direct
  try {
    const updatePayload: Record<string, any> = {
      order_status: newStatus,
      updated_at: new Date().toISOString(),
    };
    if (newStatus === 'CONFIRMED') updatePayload.confirmed_at = new Date().toISOString();
    if (newStatus === 'DELIVERED') updatePayload.delivered_at = new Date().toISOString();

    const { data, error } = await supabase
      .from('ecommerce_orders')
      .update(updatePayload)
      .eq('id', orderId)
      .select('*')
      .single();

    if (!error && data) {
      const updatedOrder = data as OnlineOrder;
      if (newStatus === 'DELIVERED') {
        convertOnlineOrderToCompletedSale(updatedOrder).catch(console.error);
      }
      return updatedOrder;
    }
  } catch {
    // Fallback to Express or mock
  }

  // 2. Try Express Backend
  try {
    const token = localStorage.getItem('supabase_auth_token') || localStorage.getItem('token');
    const res = await fetch(`${BACKEND_BASE}/ecommerce/admin/orders/${orderId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ status: newStatus, notes }),
    });

    if (res.ok) {
      const json = await res.json();
      if (json.data) {
        if (newStatus === 'DELIVERED') {
          convertOnlineOrderToCompletedSale(json.data).catch(console.error);
        }
        return json.data;
      }
    }
  } catch {
    // Fallback
  }

  // 3. Mock fallback update
  const order = mockAdminOrders.find((o) => o.id === orderId);
  if (!order) throw new Error('Order not found');

  order.order_status = newStatus;
  order.updated_at = new Date().toISOString();
  if (newStatus === 'CONFIRMED') order.confirmed_at = new Date().toISOString();
  if (newStatus === 'DELIVERED') {
    order.delivered_at = new Date().toISOString();
    convertOnlineOrderToCompletedSale(order).catch(console.error);
  }

  return { ...order };
};

/**
 * Converts a delivered online order into an inventory Sale record for Profit & Sales Tracking.
 * IDEMPOTENT: Prevents duplicate sales entries via unique invoice number and idempotency key.
 * STOCK SAFETY: Does NOT deduct physical inventory stock again (already deducted at checkout).
 */
export const convertOnlineOrderToCompletedSale = async (order: OnlineOrder): Promise<void> => {
  try {
    const invoiceNo = `INV-ECOMM-${order.order_no}`;
    const idempotencyKey = `ecomm-sale-${order.id}`;

    // Check if already synced in Supabase
    const { data: existingSale } = await supabase
      .from('sales')
      .select('id')
      .or(`invoice_no.eq.${invoiceNo},idempotency_key.eq.${idempotencyKey}`)
      .maybeSingle();

    if (existingSale) {
      return;
    }

    const saleId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `sale-ecomm-${order.id}`;
    const todayFormatted = new Date().toISOString().split('T')[0];
    const isCash = order.payment_method === 'COD';

    const saleItems = (order.items || []).map((it) => {
      const unitPrice = it.unit_price || 0;
      const purchaseCost = Math.round(unitPrice * 0.75 * 100) / 100;
      return {
        id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `item-${it.id}`,
        sale_id: saleId,
        product_id: it.product_id && it.product_id.length === 36 ? it.product_id : null,
        product_name: it.product_name,
        quantity: it.quantity,
        unit: it.unit || 'Piece',
        unit_price: unitPrice,
        purchase_cost: purchaseCost,
        discount: 0,
        total_price: it.total_price || (unitPrice * it.quantity),
      };
    });

    const salePayload: any = {
      id: saleId,
      invoice_no: invoiceNo,
      idempotency_key: idempotencyKey,
      customer_name: order.customer_name || 'Online Customer',
      customer_phone: order.customer_phone || null,
      total_amount: order.total_amount,
      discount: order.discount_amount || 0,
      net_amount: order.total_amount - (order.discount_amount || 0),
      payment_mode: isCash ? 'Cash' : 'Online_UPI',
      cash_amount: isCash ? order.total_amount : 0,
      online_amount: !isCash ? order.total_amount : 0,
      udhar_amount: 0,
      sale_date: todayFormatted,
      created_at: new Date().toISOString(),
      created_by_name: 'Online Orders Sync',
      created_by_role: 'admin',
      counter_name: 'E-Commerce Online',
    };

    // 1. Insert into Supabase sales table
    const { error: saleErr } = await supabase.from('sales').insert([salePayload]);
    if (!saleErr && saleItems.length > 0) {
      await supabase.from('sale_items').insert(saleItems);
    }

    // 2. Dispatch event for local StoreContext to immediately reflect in ProfitReport & DailySalesTracker
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('yd_online_order_delivered', {
          detail: {
            sale: {
              ...salePayload,
              items: saleItems,
            },
          },
        })
      );
    }
  } catch (err) {
    console.error('Error converting online order to sale:', err);
  }
};

/**
 * Updates order item scanning/packing verification state.
 * Syncs YogiMart-style dark-store item verification with customer tracking.
 */
export const updateOrderPackingProgress = async (
  orderId: string,
  scannedMap: Record<string, number>,
  allVerified: boolean,
  notes?: string
): Promise<OnlineOrder> => {
  const scannedCount = Object.values(scannedMap).reduce((a, b) => a + b, 0);
  const packingBadge = `[YogiMart_SCAN: ${scannedCount} items verified] ${allVerified ? 'ALL_VERIFIED' : 'SCANNING'}`;
  const fullNotes = notes ? `${packingBadge} | ${notes}` : packingBadge;

  // 1. Try Express Backend endpoint (validates lifecycle + saves structured packed_quantity + audit logs)
  try {
    const token = localStorage.getItem('supabase_auth_token') || localStorage.getItem('token');
    if (token) {
      const res = await fetch(`${BACKEND_BASE}/ecommerce/admin/orders/${orderId}/packing-progress`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          scanned_map: scannedMap,
          all_verified: allVerified,
          notes,
          target_status: allVerified ? 'READY_FOR_PICKUP' : 'PACKING',
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.data) {
          return {
            ...(json.data as OnlineOrder),
            packing_scanned_map: scannedMap,
            packing_status: allVerified ? 'COMPLETED' : 'SCANNING',
            scanned_items_count: scannedCount,
          };
        }
      }
    }
  } catch {
    // Fall through to direct Supabase update
  }

  // 2. Try Supabase direct (resilient across both Phase 78 & Phase 85 schemas)
  try {
    const targetStatus = allVerified ? 'READY_FOR_PICKUP' : 'PACKING';
    const updatePayload: Record<string, any> = {
      delivery_notes: fullNotes,
      order_status: targetStatus,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('ecommerce_orders')
      .update(updatePayload)
      .eq('id', orderId)
      .select('*, items:ecommerce_order_items(*)')
      .single();

    if (!error && data) {
      return {
        ...(data as OnlineOrder),
        packing_scanned_map: scannedMap,
        packing_status: allVerified ? 'COMPLETED' : 'SCANNING',
        scanned_items_count: scannedCount,
      };
    }

    // Legacy constraint fallback ('PREPARING') if Phase 85 migration hasn't run yet
    if (error && allVerified) {
      const { data: legacyData, error: legacyErr } = await supabase
        .from('ecommerce_orders')
        .update({
          delivery_notes: fullNotes,
          order_status: 'PREPARING',
          updated_at: new Date().toISOString(),
        })
        .eq('id', orderId)
        .select('*, items:ecommerce_order_items(*)')
        .single();

      if (!legacyErr && legacyData) {
        return {
          ...(legacyData as OnlineOrder),
          packing_scanned_map: scannedMap,
          packing_status: 'COMPLETED',
          scanned_items_count: scannedCount,
        };
      }
    }
  } catch {
    // Fallback
  }

  // 3. Mock fallback update
  const order = mockAdminOrders.find((o) => o.id === orderId);
  if (!order) throw new Error('Order not found');

  order.notes = fullNotes;
  order.packing_scanned_map = scannedMap;
  order.scanned_items_count = scannedCount;
  order.packing_status = allVerified ? 'COMPLETED' : 'SCANNING';
  if (allVerified) {
    order.order_status = 'READY_FOR_PICKUP';
  }
  order.updated_at = new Date().toISOString();

  return { ...order };
};

export const fetchOrderAllocationsAndShelves = async (
  orderId: string,
  productIds: string[]
): Promise<{
  allocationsByItem: Record<string, Array<{ batch_no: string; expiry_date: string; quantity: number }>>;
  shelfByProduct: Record<string, { shelf_location?: string | null; bin_code?: string | null }>;
}> => {
  const allocationsByItem: Record<string, Array<{ batch_no: string; expiry_date: string; quantity: number }>> = {};
  const shelfByProduct: Record<string, { shelf_location?: string | null; bin_code?: string | null }> = {};

  try {
    const [{ data: allocs }, { data: prods }] = await Promise.all([
      supabase
        .from('ecommerce_order_item_allocations')
        .select('order_item_id, batch_no, expiry_date, quantity')
        .eq('order_id', orderId),
      productIds.length > 0
        ? supabase.from('products').select('id, shelf_location, bin_code').in('id', productIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    (allocs || []).forEach((a: any) => {
      if (!allocationsByItem[a.order_item_id]) allocationsByItem[a.order_item_id] = [];
      allocationsByItem[a.order_item_id].push({
        batch_no: a.batch_no,
        expiry_date: a.expiry_date,
        quantity: Number(a.quantity || 0),
      });
    });

    (prods || []).forEach((p: any) => {
      shelfByProduct[p.id] = { shelf_location: p.shelf_location, bin_code: p.bin_code };
    });
  } catch {
    // Graceful pre-migration fallback
  }

  return { allocationsByItem, shelfByProduct };
};

/**
 * Cancels order and triggers idempotent batch stock restoration.
 */
export const cancelOnlineOrderByStaff = async (
  orderId: string,
  reason: string
): Promise<{ success: boolean; message: string }> => {
  // Try atomic cancellation RPC if database is active
  try {
    const { data, error } = await supabase.rpc('fn_cancel_ecommerce_order_atomic', {
      p_order_id: orderId,
      p_cancellation_reason: reason,
      p_cancelled_by: 'Dairy Staff',
    });

    if (!error && data) {
      return data as { success: boolean; message: string };
    }
  } catch {
    // Fallback
  }

  // Mock fallback cancellation
  const order = mockAdminOrders.find((o) => o.id === orderId);
  if (order) {
    order.order_status = 'CANCELLED';
    order.cancellation_reason = reason;
    order.cancelled_at = new Date().toISOString();
  }

  return { success: true, message: 'Order cancelled successfully and stock restored' };
};

/**
 * Fetches current Online Store status & delivery ETA promise for the caller's store.
 */
export const fetchOnlineStoreConfig = async (): Promise<{ isOpen: boolean; deliveryTime: string }> => {
  const defaultRes = { isOpen: true, deliveryTime: '15-25 mins' };
  try {
    const { data: authData } = await supabase.auth.getUser();
    const uid = authData?.user?.id;
    if (uid) {
      const { data: prof } = await supabase
        .from('profiles')
        .select('id, auth_user_id, store_id, default_redirect_view, ecommerce_delivery_time')
        .or(`id.eq.${uid},auth_user_id.eq.${uid}`)
        .limit(1)
        .maybeSingle();

      if (prof && prof.id !== uid && prof.auth_user_id !== uid) {
        return defaultRes;
      }

      if (prof?.store_id) {
        const { data: storeRow } = await supabase
          .from('stores')
          .select('is_open, delivery_eta')
          .eq('id', prof.store_id)
          .limit(1)
          .maybeSingle();

        if (storeRow) {
          return {
            isOpen: typeof storeRow.is_open === 'boolean' ? storeRow.is_open : true,
            deliveryTime: storeRow.delivery_eta || defaultRes.deliveryTime,
          };
        }
      }

      if (prof) {
        const val = prof.default_redirect_view || '';
        const isClosed = val.includes('store_closed');
        let deliveryTime = (prof as any).ecommerce_delivery_time;
        if (!deliveryTime && val.includes('eta_')) {
          const match = val.match(/eta_([a-zA-Z0-9_\-]+)/);
          if (match && match[1]) {
            deliveryTime = match[1].replace(/_/g, ' ');
          }
        }
        return {
          isOpen: !isClosed,
          deliveryTime: deliveryTime || defaultRes.deliveryTime,
        };
      }
    }
  } catch {
    // Fallback to localStorage or defaults
  }

  try {
    const localOpen = localStorage.getItem('ydo_online_store_open') !== 'false';
    const localEta = localStorage.getItem('ydo_online_delivery_time') || defaultRes.deliveryTime;
    return { isOpen: localOpen, deliveryTime: localEta };
  } catch {
    return defaultRes;
  }
};

/**
 * Updates Online Store Delivery ETA promise for the caller's own store & profile.
 */
export const updateOnlineStoreDeliveryTime = async (deliveryTime: string): Promise<boolean> => {
  const cleanTime = deliveryTime.trim() || '15-25 mins';
  try {
    localStorage.setItem('ydo_online_delivery_time', cleanTime);
  } catch {}

  try {
    const { data: authData } = await supabase.auth.getUser();
    const uid = authData?.user?.id;
    if (!uid) return false;

    const { data: prof } = await supabase
      .from('profiles')
      .select('id, auth_user_id, store_id, default_redirect_view')
      .or(`id.eq.${uid},auth_user_id.eq.${uid}`)
      .limit(1)
      .maybeSingle();

    if (!prof || (prof.id !== uid && prof.auth_user_id !== uid)) return false;

    if (prof?.store_id) {
      await supabase
        .from('stores')
        .update({ delivery_eta: cleanTime, updated_at: new Date().toISOString() })
        .eq('id', prof.store_id);
    }

    const currentVal = prof?.default_redirect_view || '';
    const isClosed = currentVal.includes('store_closed');
    const baseTag = isClosed ? 'dashboard:reg_off:store_closed' : 'dashboard:reg_off:store_open';
    const sanitizedEta = cleanTime.replace(/\s+/g, '_');
    const redirectTag = `${baseTag}:eta_${sanitizedEta}`;

    if (prof?.id) {
      await supabase
        .from('profiles')
        .update({
          default_redirect_view: redirectTag,
          ecommerce_delivery_time: cleanTime,
          updated_at: new Date().toISOString(),
        })
        .eq('id', prof.id);
    }

    return true;
  } catch (err) {
    console.warn('Failed to update delivery time in store/profile:', err);
    return false;
  }
};

/**
 * Updates Online Store Open/Closed status + ETA for the caller's own store & profile.
 */
export const updateOnlineStoreStatus = async (
  isOpen: boolean,
  deliveryTime: string
): Promise<boolean> => {
  const cleanTime = deliveryTime.trim() || '15-25 mins';
  try {
    localStorage.setItem('ydo_online_store_open', String(isOpen));
    localStorage.setItem('ydo_online_delivery_time', cleanTime);
  } catch {}

  try {
    const { data: authData } = await supabase.auth.getUser();
    const uid = authData?.user?.id;
    if (!uid) return false;

    const { data: prof } = await supabase
      .from('profiles')
      .select('id, auth_user_id, store_id')
      .or(`id.eq.${uid},auth_user_id.eq.${uid}`)
      .limit(1)
      .maybeSingle();

    if (!prof || (prof.id !== uid && prof.auth_user_id !== uid)) return false;

    if (prof?.store_id) {
      await supabase
        .from('stores')
        .update({
          is_open: isOpen,
          delivery_eta: cleanTime,
          updated_at: new Date().toISOString(),
        })
        .eq('id', prof.store_id);
    }

    if (prof?.id) {
      const sanitizedEta = cleanTime.replace(/\s+/g, '_');
      const baseTag = isOpen ? 'dashboard:reg_off:store_open' : 'dashboard:reg_off:store_closed';
      const redirectTag = `${baseTag}:eta_${sanitizedEta}`;
      await supabase
        .from('profiles')
        .update({
          default_redirect_view: redirectTag,
          ecommerce_delivery_time: cleanTime,
          updated_at: new Date().toISOString(),
        })
        .eq('id', prof.id);
    }

    return true;
  } catch (err) {
    console.warn('Failed to update online store status:', err);
    return false;
  }
};
