export type ProductCategory = string;

export interface CategoryRecord {
  id: string;
  name: string;
  marathi_name?: string | null;
  hindi_name?: string | null;
  description?: string | null;
  image_url?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

export type ProductUnit = 
  | 'Litre' 
  | 'Kg' 
  | 'Packet (500ml)' 
  | 'Packet (1L)' 
  | 'Piece' 
  | 'Gram';

export interface Product {
  id: string;
  name: string;
  hindi_name?: string;
  marathi_name?: string;
  brand?: string;
  category: ProductCategory;
  unit: ProductUnit;
  pack_size?: string;
  purchase_price: number;
  selling_price: number;
  stock_quantity: number;
  min_stock_alert: number;
  shelf_life_days?: number;
  barcode?: string;
  image_url?: string;
  image_source?: string;
  image_status?: string;
  image_fetched_at?: string;
  image_attribution?: string;
  source?: string;
  source_code?: string;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
}

export interface ProductBarcode {
  id: string;
  product_id: string;
  barcode: string;
  barcode_type?: string;
  is_primary: boolean;
  source?: string;
  is_active: boolean;
  created_at: string;
}

export interface SaleItem {
  id: string;
  sale_id?: string;
  product_id: string;
  product_name: string;
  quantity: number;
  unit: string;
  unit_price: number;
  purchase_cost: number;
  discount?: number;
  total_price: number;
  subtotal?: number;
}

export type PaymentMode = 'Cash' | 'Online_UPI' | 'Split' | 'Udhar';

export type CustomerGender = 'Male' | 'Female' | 'Other';
export type CustomerAgeGroup = 'Kids (<18)' | 'Youth (18-25)' | 'Adults (26-45)' | 'Senior (45+)';

export interface Sale {
  id: string;
  invoice_no: string;
  customer_name: string;
  customer_phone?: string;
  customer_gender?: CustomerGender;
  customer_age_group?: CustomerAgeGroup;
  customer_age?: number;
  total_amount: number;
  discount: number;
  net_amount: number;
  payment_mode: PaymentMode;
  cash_amount: number;
  online_amount: number;
  udhar_amount: number;
  sale_date: string; // YYYY-MM-DD
  created_at: string;
  items: SaleItem[];
  created_by_name?: string;
  created_by_email?: string;
  created_by_role?: UserRole;
  admin_slot?: 1 | 2 | null;
  counter_name?: string;
  idempotency_key?: string;
}

export type ExpiryStatus =
  | 'EXPIRED'
  | 'EXPIRING_TODAY'
  | 'EXPIRING_TOMORROW'
  | 'EXPIRING_IN_3_DAYS'
  | 'EXPIRING_IN_7_DAYS'
  | 'FRESH';

export interface ProductBatch {
  id: string;
  product_id: string;
  product_name: string;
  batch_no: string;
  mfg_date: string; // YYYY-MM-DD
  expiry_date: string; // YYYY-MM-DD
  qty_received: number;
  qty_remaining: number;
  purchase_price: number;
  selling_price?: number;
  product?: Product;
  supplier_name?: string;
  notes?: string;
  created_at: string;
}

export interface Purchase {
  id: string;
  product_id: string;
  product_name: string;
  supplier_name: string;
  quantity: number;
  unit: string;
  purchase_price: number;
  total_amount: number;
  payment_mode: 'Cash' | 'Online_UPI' | 'Bank_Transfer' | 'Udhar';
  purchase_date: string; // YYYY-MM-DD
  invoice_number?: string;
  batch_no?: string;
  expiry_date?: string;
  notes?: string;
  created_at: string;
}

export type DamageReason = 
  | 'Doodh Fat Gya (Curdled)' 
  | 'Theli Phat Gayi (Leaked)' 
  | 'Expiry Date Over' 
  | 'Handling Spoilage' 
  | 'Customer Return Defective'
  | 'Other';

export interface DamageRecord {
  id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  unit: string;
  estimated_loss_amount: number;
  reason: DamageReason;
  damage_date: string; // YYYY-MM-DD
  notes?: string;
  created_at: string;
}

export interface UdharCustomer {
  id: string;
  name: string;
  phone: string;
  address?: string;
  total_credit: number;
  total_paid: number;
  current_balance: number;
  status: 'Active' | 'Cleared' | 'Overdue';
  last_transaction_date: string;
  notes?: string;
  created_at: string;
}

export interface UdharTransaction {
  id: string;
  customer_id: string;
  type: 'Credit_Given' | 'Payment_Received';
  amount: number;
  payment_mode: 'Cash' | 'Online_UPI';
  notes?: string;
  transaction_date: string;
  created_at: string;
}

export type ExpenseCategory = 
  | 'Dukan Rent' 
  | 'Light / Electricity Bill' 
  | 'Gadi Petrol / Diesel' 
  | 'Deep Chiller Maintenance' 
  | 'Staff Salary' 
  | 'Packaging / Theli' 
  | 'Shop Capital Investment' 
  | 'General Repair' 
  | 'Other';

export interface Expense {
  id: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  payment_mode: 'Cash' | 'Online_UPI' | 'Bank_Transfer' | 'Udhar';
  expense_date: string; // YYYY-MM-DD
  is_capital_investment: boolean;
  notes?: string;
  created_at: string;
}

export type TimeRangeFilter = 'today' | 'week' | 'month' | 'year' | 'all';

// Strictly restricted to Owner and Admin profiles only (No cashier/staff/guest profiles)
export type UserRole = 'Owner' | 'Admin';

export interface UserProfile {
  id: string;
  role: UserRole;
  adminSlot?: 1 | 2 | null;
  displayName: string;
  email: string;
  defaultRedirectView?: 'dashboard' | 'pos' | 'inventory';
}

// Product / Sales Return Management
export type ReturnReason = 
  | 'Customer Changed Mind'
  | 'Defective / Spoiled'
  | 'Wrong Product Taken'
  | 'Quality Issue'
  | 'Other';

export type RefundMode = 'Cash' | 'Online_UPI' | 'Udhar_Credit' | 'Replacement';

export type ReturnCondition = 'Resellable' | 'Damaged_Waste';

export interface ProductReturn {
  id: string;
  return_no: string; // e.g. RET-2026-0001
  sale_id?: string;
  invoice_no?: string;
  product_id: string;
  product_name: string;
  quantity: number;
  unit: string;
  unit_price: number;
  refund_amount: number;
  refund_mode: RefundMode;
  reason: ReturnReason;
  condition: ReturnCondition; // 'Resellable' (restocked) or 'Damaged_Waste' (waste/damage record)
  return_type?: 'Full' | 'Partial' | 'Direct';
  customer_name?: string;
  customer_phone?: string;
  admin_name?: string;
  admin_email?: string;
  counter_name?: string;
  notes?: string;
  return_date: string; // YYYY-MM-DD
  created_at: string;
}

// Supplier / Inward Goods Purchase Return (damaged/expired stock sent back to supplier)
export type SupplierReturnReason =
  | 'Damaged / Leaked on Delivery'
  | 'Expired on Delivery'
  | 'Curdled / Spoiled Milk'
  | 'Poor Quality / Bad Taste'
  | 'Short Expiry (Near Expiry)'
  | 'Wrong Product Delivered'
  | 'Other';

export type SupplierRefundStatus =
  | 'Pending'
  | 'Refund_Received'
  | 'Adjusted_In_Next_Bill'
  | 'Replacement_Received';

export interface SupplierReturn {
  id: string;
  return_no: string; // e.g. VRET-2026-0001
  supplier_name: string;
  product_id: string;
  product_name: string;
  batch_no?: string;
  purchase_id?: string;
  quantity: number;
  unit: string;
  purchase_price: number;
  total_refund_amount: number;
  reason: SupplierReturnReason;
  refund_status: SupplierRefundStatus;
  refund_mode?: 'Cash' | 'Online_UPI' | 'Credit_Deduction' | 'Replacement';
  refund_date?: string;
  return_date: string; // YYYY-MM-DD
  notes?: string;
  created_at: string;
}

// 2 Admins & Counter Activity Tracking
export type AdminActionType = 
  | 'SALE_CREATED'
  | 'SALE_UPDATED'
  | 'SALE_DELETED'
  | 'PRODUCT_ADDED'
  | 'PRODUCT_UPDATED'
  | 'STOCK_INWARD'
  | 'EXPENSE_ADDED'
  | 'DAMAGE_RECORDED'
  | 'CUSTOMER_RETURN'
  | 'CUSTOMER_FULL_RETURN'
  | 'CUSTOMER_PARTIAL_RETURN'
  | 'SUPPLIER_RETURN'
  | 'UDHAR_PAYMENT'
  | 'UDHAR_GIVEN';

export interface AdminActivity {
  id: string;
  admin_name: string;
  admin_email?: string;
  admin_role: UserRole;
  admin_slot?: 1 | 2 | null;
  counter_name: string;
  action_type: AdminActionType;
  title: string;
  details: string;
  amount?: number;
  reference_id?: string;
  reference_table?: string;
  created_at: string;
}

// Phase 78, 79 & 85: E-Commerce Customer Orders (Quick-Commerce Lifecycle)
export type EcommerceOrderStatus =
  | 'PLACED'
  | 'CONFIRMED'
  | 'PICKING'
  | 'PACKING'
  | 'PREPARING'
  | 'READY_FOR_PICKUP'
  | 'RIDER_ASSIGNED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'FAILED_DELIVERY'
  | 'CANCELLED'
  | 'REJECTED';

export interface StoreRider {
  id: string;
  profile_id?: string | null;
  store_id?: string | null;
  full_name: string;
  phone: string;
  vehicle_no?: string | null;
  vehicle_type?: string;
  duty_status: 'ONLINE' | 'BUSY' | 'OFFLINE';
  is_verified?: boolean;
  is_active: boolean;
  current_lat?: number | null;
  current_lng?: number | null;
}

export interface OrderFefoAllocation {
  order_item_id: string;
  batch_id: string;
  batch_no: string;
  expiry_date: string;
  quantity: number;
}

export type EcommercePaymentMethod = 'COD' | 'ONLINE_UPI' | 'RAZORPAY' | 'WALLET' | 'UPI' | 'ONLINE';
export type EcommercePaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';

export interface EcommerceOrderItem {
  id: string;
  order_id: string;
  product_id?: string | null;
  product_name: string;
  pack_size?: string | null;
  unit: string;
  unit_price: number;
  quantity: number;
  packed_quantity?: number;
  shelf_location?: string | null;
  total_price: number;
  created_at?: string;
}

export interface EcommerceDeliveryAddress {
  recipientName?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  landmark?: string;
  city?: string;
  state?: string;
  pincode?: string;
  addressType?: 'HOME' | 'WORK' | 'OTHER';
}

export interface EcommerceOrder {
  id: string;
  order_no: string;
  customer_id?: string | null;
  customer_name: string;
  customer_phone: string;
  customer_email?: string | null;
  delivery_address: EcommerceDeliveryAddress;
  order_status: EcommerceOrderStatus;
  payment_method: EcommercePaymentMethod;
  payment_status: EcommercePaymentStatus;
  payment_reference?: string | null;
  subtotal: number;
  delivery_fee: number;
  discount_amount: number;
  total_amount: number;
  estimated_delivery_time?: string;
  delivery_notes?: string | null;
  delivery_partner_name?: string | null;
  delivery_partner_phone?: string | null;
  delivery_partner_vehicle?: string | null;
  assigned_rider_id?: string | null;
  assigned_at?: string | null;
  picking_started_at?: string | null;
  packed_at?: string | null;
  ready_for_pickup_at?: string | null;
  rider_accepted_at?: string | null;
  dispatched_at?: string | null;
  delivery_otp_preview?: string | null;
  cod_collected_amount?: number | null;
  failed_reason?: string | null;
  rejection_reason?: string | null;
  cancellation_reason?: string | null;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  confirmed_at?: string | null;
  delivered_at?: string | null;
  created_at: string;
  updated_at?: string;
  items?: EcommerceOrderItem[];
}

// Phase 83: Promotional Banners & Posters for E-Commerce Slider
export interface PromotionalBanner {
  id: string;
  title: string;
  subtitle?: string | null;
  image_url: string;
  link_type?: 'CATEGORY' | 'BRAND' | 'PRODUCT' | 'EXTERNAL' | 'NONE';
  link_target?: string | null;
  display_order: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

// Phase 84: Brand Master Management & E-Commerce Realtime Sync
export interface BrandMaster {
  id?: string;
  name: string;
  logo_url?: string | null;
  description?: string | null;
  display_order: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}





