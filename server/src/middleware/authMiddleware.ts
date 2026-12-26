import { Request, Response, NextFunction } from 'express';
import { supabaseClient, isSupabaseConfigured } from '../config/supabase.js';
import { ENV } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { UserRole } from '../types/express.js';

import { isValidUuid } from '../utils/sanitize.js';

const ALL_VALID_ROLES: readonly UserRole[] = [
  'super_admin',
  'store_admin',
  'store_manager',
  'inventory_staff',
  'packer',
  'admin',
  'owner',
  'manager',
  'cashier',
  'delivery_boy',
  'customer',
];

export const isDevAuthAllowed = (): boolean => {
  return ENV.NODE_ENV === 'test' || (ENV.NODE_ENV === 'development' && ENV.ALLOW_DEV_AUTH);
};

export const normalizeUserRole = (rawRole?: string | null): UserRole => {
  if (!rawRole) return 'customer';
  const cleaned = rawRole.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (ALL_VALID_ROLES.includes(cleaned as UserRole)) {
    return cleaned as UserRole;
  }
  return 'customer';
};

export const authMiddleware = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('Authentication required. Missing Bearer token.', 401, 'UNAUTHORIZED');
    }

    const token = authHeader.split(' ')[1];
    if (!token) {
      throw new AppError('Authentication required. Empty Bearer token.', 401, 'UNAUTHORIZED');
    }

    // Strictly restrict dev-token-* mock authentication to test mode (or explicit local dev opt-in)
    if (token.startsWith('dev-token-')) {
      if (!isDevAuthAllowed()) {
        throw new AppError('Invalid or expired authentication token', 401, 'INVALID_TOKEN');
      }

      const rawSuffix = token.replace('dev-token-', '');
      const matchedRole = ALL_VALID_ROLES.find((r) => rawSuffix === r || rawSuffix.startsWith(`${r}-`));
      const role: UserRole = matchedRole || 'customer';

      // Deterministic UUIDs for automated tests
      let id = '00000000-0000-0000-0000-000000000009';
      if (token.includes('bob')) {
        id = '00000000-0000-0000-0000-000000000002';
      } else if (role === 'customer') {
        id = '00000000-0000-0000-0000-000000000001';
      } else if (role === 'delivery_boy') {
        id = token.includes('-2')
          ? '00000000-0000-0000-0000-000000000022'
          : '00000000-0000-0000-0000-000000000021';
      } else if (role === 'super_admin') {
        id = '00000000-0000-0000-0000-000000000099';
      }

      req.user = {
        id,
        email: `${role}@dairy.local`,
        role,
        fullName: `Dev ${role.charAt(0).toUpperCase() + role.slice(1)}`,
      };
      return next();
    }

    if (!isSupabaseConfigured() || !supabaseClient) {
      throw new AppError('Authentication service is not configured', 503, 'AUTH_SERVICE_UNAVAILABLE');
    }

    // Verify token with Supabase
    const { data: userData, error: authError } = await supabaseClient.auth.getUser(token);
    if (authError || !userData?.user) {
      throw new AppError('Invalid or expired authentication token', 401, 'INVALID_TOKEN');
    }

    if (!isValidUuid(userData.user.id)) {
      throw new AppError('Invalid user identifier in token', 401, 'INVALID_TOKEN');
    }

    // Fetch user profile from Supabase profiles table (matches either id or auth_user_id per Phase 12 schema)
    const { data: profile, error: profileError } = await supabaseClient
      .from('profiles')
      .select('id, full_name, role, is_active')
      .or(`id.eq.${userData.user.id},auth_user_id.eq.${userData.user.id}`)
      .limit(1)
      .maybeSingle();

    if (profileError || !profile) {
      // Never honor arbitrary privileged user_metadata roles if no profile exists;
      // only 'customer' or explicit rider metadata can fallback safely without profile elevation
      const rawMetaRole = userData.user.user_metadata?.role as string | undefined;
      const safeRole: UserRole = rawMetaRole === 'delivery_boy' ? 'delivery_boy' : 'customer';
      req.user = {
        id: userData.user.id,
        email: userData.user.email || '',
        role: safeRole,
        fullName: userData.user.user_metadata?.full_name || 'Customer',
      };
      return next();
    }

    if (profile.is_active === false) {
      throw new AppError('Account is suspended or inactive', 403, 'ACCOUNT_SUSPENDED');
    }

    const normalizedRole = normalizeUserRole(profile.role);

    req.user = {
      id: profile.id,
      email: userData.user.email || '',
      role: normalizedRole,
      fullName: profile.full_name || undefined,
    };

    next();
  } catch (error) {
    next(error);
  }
};

export const optionalAuthMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }
  try {
    await authMiddleware(req, res, () => next());
  } catch {
    // If optional auth fails, proceed as guest
    next();
  }
};

