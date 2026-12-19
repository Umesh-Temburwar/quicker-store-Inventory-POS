import { supabaseAdmin, supabaseClient, isSupabaseConfigured } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import {
  RiderDutyStatusInput,
  RiderLocationInput,
  RiderRejectAssignmentInput,
  RiderCompleteDeliveryInput,
  RiderFailDeliveryInput,
} from '../schemas/riderSchemas.js';
import {
  MAX_DELIVERY_OTP_ATTEMPTS,
  verifyDeliveryOtpHash,
  assertValidOrderTransition,
} from '../utils/orderLifecycle.js';
import { mockEcommerceOrders } from './ecommerceService.js';

const getDb = () => supabaseAdmin || supabaseClient;

const findRiderByActor = async (actorId: string) => {
  const client = getDb();
  if (isSupabaseConfigured() && client) {
    try {
      const { data } = await client
        .from('riders')
        .select('*')
        .or(`id.eq.${actorId},profile_id.eq.${actorId}`)
        .limit(1)
        .maybeSingle();
      if (data) return data;
    } catch {}
  }
  return null;
};

const verifyRiderAssignedToOrder = (order: Record<string, any>, actorId: string, riderRow: any) => {
  const matchesActor =
    order.assigned_rider_id === actorId ||
    (riderRow && order.assigned_rider_id === riderRow.id) ||
    (riderRow && order.delivery_partner_phone && order.delivery_partner_phone === riderRow.phone);

  if (!matchesActor) {
    throw new AppError(
      'Forbidden: This order is not assigned to your rider account',
      403,
      'FORBIDDEN'
    );
  }
};

export const getRiderProfile = async (actorId: string, actorEmail: string, fullName?: string) => {
  const rider = await findRiderByActor(actorId);
  if (rider) return rider;
  return {
    id: actorId,
    profile_id: actorId,
    full_name: fullName || 'Quicker Delivery Partner',
    email: actorEmail,
    duty_status: 'ONLINE',
    is_active: true,
    is_verified: true,
  };
};

export const updateRiderDutyStatus = async (actorId: string, input: RiderDutyStatusInput) => {
  const client = getDb();
  if (isSupabaseConfigured() && client) {
    try {
      const { data, error } = await client
        .from('riders')
        .update({ duty_status: input.duty_status, updated_at: new Date().toISOString() })
        .or(`id.eq.${actorId},profile_id.eq.${actorId}`)
        .select('*')
        .maybeSingle();

      if (!error && data) return data;
    } catch {}
  }
  return {
    rider_id: actorId,
    duty_status: input.duty_status,
    updated_at: new Date().toISOString(),
  };
};

export const getAssignedOrders = async (actorId: string, status?: string) => {
  const rider = await findRiderByActor(actorId);
  const client = getDb();

  if (isSupabaseConfigured() && client) {
    try {
      const riderIdFilter = rider?.id ? `assigned_rider_id.eq.${actorId},assigned_rider_id.eq.${rider.id}` : `assigned_rider_id.eq.${actorId}`;
      let q = client
        .from('ecommerce_orders')
        .select('id, order_no, customer_name, customer_phone, delivery_address, order_status, payment_method, payment_status, subtotal, delivery_fee, total_amount, assigned_rider_id, delivery_partner_name, delivery_notes, dispatched_at, rider_accepted_at, created_at, items:ecommerce_order_items(*)')
        .or(riderIdFilter)
        .order('created_at', { ascending: false })
        .limit(50);

      if (status && status !== 'ALL') {
        q = q.eq('order_status', status);
      }

      const { data, error } = await q;
      if (!error && data) return data;
    } catch {}
  }

  let list = mockEcommerceOrders.filter((o) => o.assigned_rider_id === actorId || (rider && o.assigned_rider_id === rider.id));
  if (status && status !== 'ALL') {
    list = list.filter((o) => o.order_status === status);
  }
  return list.map(({ delivery_otp_hash: _h, delivery_otp_encrypted: _e, ...safe }) => safe);
};

export const acceptAssignedOrder = async (orderId: string, actorId: string) => {
  const rider = await findRiderByActor(actorId);
  const client = getDb();
  const nowIso = new Date().toISOString();

  if (isSupabaseConfigured() && client) {
    const { data: order, error } = await client
      .from('ecommerce_orders')
      .select('id, order_no, order_status, assigned_rider_id, delivery_partner_phone')
      .eq('id', orderId)
      .single();

    if (!error && order) {
      verifyRiderAssignedToOrder(order, actorId, rider);
      const { data: updated } = await client
        .from('ecommerce_orders')
        .update({ rider_accepted_at: nowIso, updated_at: nowIso })
        .eq('id', orderId)
        .select('id, order_no, order_status, rider_accepted_at')
        .single();
      return updated || { id: orderId, rider_accepted_at: nowIso };
    }
  }

  const mockOrder = mockEcommerceOrders.find((o) => o.id === orderId);
  if (!mockOrder) throw new AppError('Order not found', 404, 'NOT_FOUND');
  verifyRiderAssignedToOrder(mockOrder, actorId, rider);
  mockOrder.rider_accepted_at = nowIso;
  mockOrder.updated_at = nowIso;
  return { id: orderId, order_no: mockOrder.order_no, order_status: mockOrder.order_status, rider_accepted_at: nowIso };
};

export const rejectAssignedOrder = async (
  orderId: string,
  actorId: string,
  input: RiderRejectAssignmentInput
) => {
  const rider = await findRiderByActor(actorId);
  const client = getDb();
  const nowIso = new Date().toISOString();

  if (isSupabaseConfigured() && client) {
    const { data: order, error } = await client
      .from('ecommerce_orders')
      .select('id, order_no, order_status, assigned_rider_id, delivery_partner_phone')
      .eq('id', orderId)
      .single();

    if (!error && order) {
      verifyRiderAssignedToOrder(order, actorId, rider);
      const revertStatus = order.order_status === 'RIDER_ASSIGNED' ? 'READY_FOR_PICKUP' : order.order_status;
      const { data: updated } = await client
        .from('ecommerce_orders')
        .update({
          assigned_rider_id: null,
          delivery_partner_name: null,
          delivery_partner_phone: null,
          delivery_partner_vehicle: null,
          order_status: revertStatus,
          delivery_notes: `[Rider rejected assignment: ${input.reason}]`,
          updated_at: nowIso,
        })
        .eq('id', orderId)
        .select('id, order_no, order_status')
        .single();
      return updated || { id: orderId, order_status: revertStatus };
    }
  }

  const mockOrder = mockEcommerceOrders.find((o) => o.id === orderId);
  if (!mockOrder) throw new AppError('Order not found', 404, 'NOT_FOUND');
  verifyRiderAssignedToOrder(mockOrder, actorId, rider);
  mockOrder.assigned_rider_id = null;
  mockOrder.delivery_partner_name = null;
  if (mockOrder.order_status === 'RIDER_ASSIGNED') {
    mockOrder.order_status = 'READY_FOR_PICKUP';
  }
  mockOrder.delivery_notes = `[Rider rejected assignment: ${input.reason}]`;
  return { id: orderId, order_status: mockOrder.order_status };
};

export const confirmOrderPickup = async (orderId: string, actorId: string, actorName: string) => {
  const rider = await findRiderByActor(actorId);
  const client = getDb();
  const nowIso = new Date().toISOString();

  if (isSupabaseConfigured() && client) {
    const { data: order, error } = await client
      .from('ecommerce_orders')
      .select('id, order_no, order_status, assigned_rider_id, delivery_partner_phone')
      .eq('id', orderId)
      .single();

    if (!error && order) {
      verifyRiderAssignedToOrder(order, actorId, rider);
      assertValidOrderTransition(order.order_status, 'OUT_FOR_DELIVERY', order.order_no);

      const { data: updated } = await client
        .from('ecommerce_orders')
        .update({
          order_status: 'OUT_FOR_DELIVERY',
          dispatched_at: nowIso,
          rider_accepted_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', orderId)
        .select('id, order_no, order_status, dispatched_at')
        .single();

      try {
        await client.from('ecommerce_order_status_history').insert([
          {
            order_id: orderId,
            from_status: order.order_status,
            to_status: 'OUT_FOR_DELIVERY',
            notes: 'Picked up by delivery partner',
            changed_by: actorName,
          },
        ]);
      } catch {}

      return updated || { id: orderId, order_status: 'OUT_FOR_DELIVERY', dispatched_at: nowIso };
    }
  }

  const mockOrder = mockEcommerceOrders.find((o) => o.id === orderId);
  if (!mockOrder) throw new AppError('Order not found', 404, 'NOT_FOUND');
  verifyRiderAssignedToOrder(mockOrder, actorId, rider);
  assertValidOrderTransition(mockOrder.order_status, 'OUT_FOR_DELIVERY', mockOrder.order_no);
  mockOrder.order_status = 'OUT_FOR_DELIVERY';
  mockOrder.dispatched_at = nowIso;
  return { id: orderId, order_no: mockOrder.order_no, order_status: 'OUT_FOR_DELIVERY', dispatched_at: nowIso };
};

export const recordRiderLocation = async (
  orderId: string,
  actorId: string,
  input: RiderLocationInput
) => {
  const rider = await findRiderByActor(actorId);
  const client = getDb();
  const nowIso = new Date().toISOString();

  if (isSupabaseConfigured() && client) {
    const { data: order } = await client
      .from('ecommerce_orders')
      .select('id, order_status, assigned_rider_id, delivery_partner_phone')
      .eq('id', orderId)
      .single();

    if (order) {
      verifyRiderAssignedToOrder(order, actorId, rider);
      if (['DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED_DELIVERY'].includes(order.order_status)) {
        throw new AppError(
          `GPS tracking stopped: order is in ${order.order_status} state`,
          400,
          'ORDER_TRACKING_ENDED'
        );
      }
      if (rider?.id) {
        await client
          .from('riders')
          .update({
            current_lat: input.latitude,
            current_lng: input.longitude,
            last_location_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', rider.id);

        await client.from('rider_location_logs').insert([
          {
            rider_id: rider.id,
            order_id: orderId,
            latitude: input.latitude,
            longitude: input.longitude,
            speed: input.speed ?? null,
          },
        ]);
      }
      return { order_id: orderId, ...input, recorded_at: nowIso };
    }
  }

  const mockOrder = mockEcommerceOrders.find((o) => o.id === orderId);
  if (!mockOrder) throw new AppError('Order not found', 404, 'NOT_FOUND');
  verifyRiderAssignedToOrder(mockOrder, actorId, rider);
  if (['DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED_DELIVERY'].includes(mockOrder.order_status)) {
    throw new AppError(
      `GPS tracking stopped: order is in ${mockOrder.order_status} state`,
      400,
      'ORDER_TRACKING_ENDED'
    );
  }
  mockOrder.rider_last_location = { ...input, recorded_at: nowIso };
  return { order_id: orderId, ...input, recorded_at: nowIso };
};

export const completeDeliveryWithOtp = async (
  orderId: string,
  actorId: string,
  actorName: string,
  input: RiderCompleteDeliveryInput
) => {
  const rider = await findRiderByActor(actorId);
  const client = getDb();
  const nowIso = new Date().toISOString();

  const validateAndFinish = async (order: Record<string, any>, isMock: boolean) => {
    verifyRiderAssignedToOrder(order, actorId, rider);
    assertValidOrderTransition(order.order_status, 'DELIVERED', order.order_no);

    if ((order.otp_attempt_count || 0) >= MAX_DELIVERY_OTP_ATTEMPTS) {
      throw new AppError(
        'Delivery OTP attempts exceeded. Ask Store Manager to reset/re-issue OTP.',
        429,
        'OTP_ATTEMPTS_EXCEEDED'
      );
    }

    if (order.delivery_otp_expires_at && new Date(order.delivery_otp_expires_at).getTime() < Date.now()) {
      throw new AppError('Delivery OTP has expired. Re-assign or request fresh OTP from store.', 400, 'OTP_EXPIRED');
    }

    if (!order.delivery_otp_hash) {
      throw new AppError('Delivery OTP was not initialized for this order', 400, 'OTP_NOT_INITIALIZED');
    }

    const isOtpValid = verifyDeliveryOtpHash(orderId, input.otp, order.delivery_otp_hash);
    if (!isOtpValid) {
      const nextAttempts = (order.otp_attempt_count || 0) + 1;
      if (isMock) {
        order.otp_attempt_count = nextAttempts;
      } else if (client) {
        await client
          .from('ecommerce_orders')
          .update({ otp_attempt_count: nextAttempts, updated_at: nowIso })
          .eq('id', orderId);
      }
      throw new AppError('Invalid delivery verification OTP', 400, 'INVALID_DELIVERY_OTP', {
        attempts_remaining: Math.max(0, MAX_DELIVERY_OTP_ATTEMPTS - nextAttempts),
      });
    }

    const codCollected =
      order.payment_method === 'COD'
        ? input.cod_collected_amount ?? Number(order.total_amount || 0)
        : 0;

    if (isMock) {
      order.order_status = 'DELIVERED';
      order.payment_status = 'PAID';
      order.delivered_at = nowIso;
      order.cod_collected_amount = codCollected;
      order.cod_collected_at = order.payment_method === 'COD' ? nowIso : null;
      const { delivery_otp_hash: _h, delivery_otp_encrypted: _e, ...safe } = order;
      return safe;
    }

    const { data: updated, error } = await client!
      .from('ecommerce_orders')
      .update({
        order_status: 'DELIVERED',
        payment_status: 'PAID',
        delivered_at: nowIso,
        cod_collected_amount: codCollected,
        cod_collected_at: order.payment_method === 'COD' ? nowIso : null,
        delivery_notes: input.notes || order.delivery_notes,
        updated_at: nowIso,
      })
      .eq('id', orderId)
      .select('id, order_no, order_status, payment_method, payment_status, total_amount, cod_collected_amount, delivered_at')
      .single();

    if (error || !updated) throw new AppError(error?.message || 'Failed to mark delivered', 500);

    try {
      await client!.from('ecommerce_order_status_history').insert([
        {
          order_id: orderId,
          from_status: order.order_status,
          to_status: 'DELIVERED',
          notes: `OTP verified delivery (${order.payment_method}${codCollected ? ` • COD ₹${codCollected}` : ''})`,
          changed_by: actorName,
        },
      ]);
    } catch {}

    return updated;
  };

  if (isSupabaseConfigured() && client) {
    const { data: order, error } = await client
      .from('ecommerce_orders')
      .select('*')
      .eq('id', orderId)
      .single();

    if (!error && order) {
      return validateAndFinish(order, false);
    }
  }

  const mockOrder = mockEcommerceOrders.find((o) => o.id === orderId);
  if (!mockOrder) throw new AppError('Order not found', 404, 'NOT_FOUND');
  return validateAndFinish(mockOrder, true);
};

export const reportFailedDelivery = async (
  orderId: string,
  actorId: string,
  actorName: string,
  input: RiderFailDeliveryInput
) => {
  const rider = await findRiderByActor(actorId);
  const client = getDb();
  const nowIso = new Date().toISOString();

  if (isSupabaseConfigured() && client) {
    const { data: order, error } = await client
      .from('ecommerce_orders')
      .select('id, order_no, order_status, assigned_rider_id, delivery_partner_phone')
      .eq('id', orderId)
      .single();

    if (!error && order) {
      verifyRiderAssignedToOrder(order, actorId, rider);
      assertValidOrderTransition(order.order_status, 'FAILED_DELIVERY', order.order_no);

      const { data: updated } = await client
        .from('ecommerce_orders')
        .update({
          order_status: 'FAILED_DELIVERY',
          failed_reason: input.reason,
          delivery_notes: input.notes || `[Failed delivery: ${input.reason}]`,
          updated_at: nowIso,
        })
        .eq('id', orderId)
        .select('id, order_no, order_status, failed_reason')
        .single();

      try {
        await client.from('ecommerce_order_status_history').insert([
          {
            order_id: orderId,
            from_status: order.order_status,
            to_status: 'FAILED_DELIVERY',
            notes: input.reason,
            changed_by: actorName,
          },
        ]);
      } catch {}

      return updated || { id: orderId, order_status: 'FAILED_DELIVERY', failed_reason: input.reason };
    }
  }

  const mockOrder = mockEcommerceOrders.find((o) => o.id === orderId);
  if (!mockOrder) throw new AppError('Order not found', 404, 'NOT_FOUND');
  verifyRiderAssignedToOrder(mockOrder, actorId, rider);
  assertValidOrderTransition(mockOrder.order_status, 'FAILED_DELIVERY', mockOrder.order_no);
  mockOrder.order_status = 'FAILED_DELIVERY';
  mockOrder.failed_reason = input.reason;
  mockOrder.updated_at = nowIso;
  return { id: orderId, order_no: mockOrder.order_no, order_status: 'FAILED_DELIVERY', failed_reason: input.reason };
};

export const getRiderEarningsAndCodBalance = async (actorId: string) => {
  const orders = await getAssignedOrders(actorId);
  const delivered = orders.filter((o: any) => o.order_status === 'DELIVERED');
  const codCollected = delivered
    .filter((o: any) => o.payment_method === 'COD')
    .reduce((sum: number, o: any) => sum + Number(o.cod_collected_amount ?? o.total_amount ?? 0), 0);

  let settledAmount = 0;
  const client = getDb();
  const rider = await findRiderByActor(actorId);

  if (isSupabaseConfigured() && client && rider?.id) {
    try {
      const { data: settlements } = await client
        .from('rider_cod_settlements')
        .select('settled_amount, settlement_status')
        .eq('rider_id', rider.id)
        .eq('settlement_status', 'SETTLED');
      settledAmount = (settlements || []).reduce(
        (sum: number, s: any) => sum + Number(s.settled_amount || 0),
        0
      );
    } catch {}
  }

  return {
    delivered_count: delivered.length,
    estimated_delivery_payout: delivered.length * 25, // Base per-drop payout summary
    total_cod_collected: Math.round(codCollected * 100) / 100,
    settled_cod_amount: Math.round(settledAmount * 100) / 100,
    pending_cod_settlement: Math.max(0, Math.round((codCollected - settledAmount) * 100) / 100),
  };
};
