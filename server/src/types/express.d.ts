export type UserRole =
  | 'super_admin'
  | 'store_admin'
  | 'store_manager'
  | 'inventory_staff'
  | 'packer'
  | 'admin'
  | 'owner'
  | 'manager'
  | 'cashier'
  | 'delivery_boy'
  | 'customer';

export interface AuthUser {
  id: string;
  authUserId?: string;
  email: string;
  role: UserRole;
  fullName?: string;
  phone?: string;
  storeId?: string;
  accessToken?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

