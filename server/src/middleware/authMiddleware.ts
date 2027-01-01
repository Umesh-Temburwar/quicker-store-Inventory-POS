import { Request, Response, NextFunction } from 'express';
import { supabaseClient, isSupabaseConfigured, getEffectiveDbClient } from '../config/supabase.js';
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

    // Fetch user profile using service role OR caller's verified JWT so strict RLS on
    // `public.profiles` never blocks legitimate owners/cashiers and downgrades them to 'customer'.
    const dbClient = getEffectiveDbClient(token) || supabaseClient;
    const { data: profile, error: profileError } = await dbClient
      .from('profiles')
      .select('id, full_name, role, is_active, store_id')
      .or(`id.eq.${userData.user.id},auth_user_id.eq.${userData.user.id}`)
      .limit(1)
      .maybeSingle();

    if (profileError && profileError.code !== 'PGRST116') {
      throw new AppError('Unable to verify user profile authorization', 503, 'PROFILE_LOOKUP_FAILED');
    }

    if (!profile) {
      // Check multi-business memberships before falling back to customer
      const { data: membership } = await dbClient
        .from('business_memberships')
        .select('store_id, role')
        .eq('auth_user_id', userData.user.id)
        .eq('status', 'active')
        .limit(1)
        .maybeSingle();

      if (membership?.role) {
        req.user = {
          id: userData.user.id,
          authUserId: userData.user.id,
          email: userData.user.email || '',
          role: normalizeUserRole(membership.role),
          fullName: userData.user.user_metadata?.full_name || undefined,
          storeId: membership.store_id || undefined,
          accessToken: token,
        };
        return next();
      }

      // Never honor arbitrary privileged user_metadata roles if no profile/membership exists;
      // only 'customer' or explicit rider metadata can fallback safely without profile elevation
      const rawMetaRole = userData.user.user_metadata?.role as string | undefined;
      const safeRole: UserRole = rawMetaRole === 'delivery_boy' ? 'delivery_boy' : 'customer';
      req.user = {
        id: userData.user.id,
        authUserId: userData.user.id,
        email: userData.user.email || '',
        role: safeRole,
        fullName: userData.user.user_metadata?.full_name || 'Customer',
        accessToken: token,
      };
      return next();
    }

    if (profile.is_active === false) {
      throw new AppError('Account is suspended or inactive', 403, 'ACCOUNT_SUSPENDED');
    }

    let resolvedRoleText = profile.role;
    let resolvedStoreId = profile.store_id || undefined;
    if (!resolvedRoleText) {
      const { data: membership } = await dbClient
        .from('business_memberships')
        .select('store_id, role')
        .eq('auth_user_id', userData.user.id)
        .eq('status', 'active')
        .limit(1)
        .maybeSingle();
      if (membership?.role) resolvedRoleText = membership.role;
      if (!resolvedStoreId && membership?.store_id) resolvedStoreId = membership.store_id;
    }

    const normalizedRole = normalizeUserRole(resolvedRoleText);

    req.user = {
      id: profile.id,
      authUserId: userData.user.id,
      email: userData.user.email || '',
      role: normalizedRole,
      fullName: profile.full_name || undefined,
      storeId: resolvedStoreId,
      accessToken: token,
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

