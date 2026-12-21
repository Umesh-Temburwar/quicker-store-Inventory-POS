import { Request, Response, NextFunction } from 'express';
import { supabaseClient, isSupabaseConfigured } from '../config/supabase.js';
import { ENV } from '../config/env.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { LoginInput, RegisterInput, ForgotPasswordInput, PublicSignupInput } from '../schemas/authSchemas.js';
import { AppError } from '../utils/AppError.js';
import { UserRole } from '../types/express.js';
import { isDevAuthAllowed, normalizeUserRole } from '../middleware/authMiddleware.js';

export const login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email, password } = req.body as LoginInput;

    // Strictly restrict dev quick logins to test / explicit local dev environments
    if (isDevAuthAllowed() && email.endsWith('@dairy.local')) {
      let role: UserRole = 'admin';
      let fullName = 'Shop Admin';
      if (email.startsWith('cashier')) {
        role = 'cashier';
        fullName = 'Counter Cashier';
      } else if (email.startsWith('manager')) {
        role = 'manager';
        fullName = 'Stock Manager';
      } else if (email.startsWith('owner')) {
        role = 'owner';
        fullName = 'Shop Owner';
      } else if (email.startsWith('delivery')) {
        role = 'delivery_boy';
        fullName = 'Delivery Partner';
      } else if (email.startsWith('superadmin')) {
        role = 'super_admin';
        fullName = 'Super Admin';
      }

      sendSuccess(res, {
        user: {
          id: `dev-${role}-id`,
          email,
          fullName,
          role,
        },
        token: `dev-token-${role}`,
      }, 'Login successful');
      return;
    }

    if (!supabaseClient) {
      throw new AppError('Supabase client not initialized', 500);
    }

    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user || !data.session) {
      throw new AppError(error?.message || 'Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    // Fetch user profile
    const { data: profile } = await supabaseClient
      .from('profiles')
      .select('id, full_name, role, is_active')
      .eq('id', data.user.id)
      .single();

    if (profile && profile.is_active === false) {
      throw new AppError('Account is suspended or inactive', 403, 'ACCOUNT_SUSPENDED');
    }

    sendSuccess(res, {
      user: {
        id: data.user.id,
        email: data.user.email,
        fullName: profile?.full_name || data.user.user_metadata?.full_name || 'Staff User',
        role: normalizeUserRole(profile?.role || 'cashier'),
      },
      token: data.session.access_token,
    }, 'Login successful');
  } catch (error) {
    next(error);
  }
};

export const register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email, password, fullName, role } = req.body as RegisterInput;

    // Only authenticated store owners/admins/super_admin (or test mode) may assign staff roles
    const safeRole: UserRole =
      req.user && ['super_admin', 'owner', 'admin', 'store_admin'].includes(req.user.role)
        ? role
        : isDevAuthAllowed()
        ? role
        : 'cashier';

    if (isDevAuthAllowed() && (!isSupabaseConfigured() || !supabaseClient)) {
      sendSuccess(res, {
        user: {
          id: `dev-${safeRole}-id`,
          email,
          fullName,
          role: safeRole,
        },
        token: `dev-token-${safeRole}`,
      }, 'User registered (Dev Mode)', 201);
      return;
    }

    if (!isSupabaseConfigured() || !supabaseClient) {
      throw new AppError('Authentication service is not configured', 503, 'AUTH_SERVICE_UNAVAILABLE');
    }

    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          role: safeRole,
        },
      },
    });

    if (error || !data.user) {
      throw new AppError(error?.message || 'Registration failed', 400, 'REGISTRATION_FAILED');
    }

    sendSuccess(res, {
      user: {
        id: data.user.id,
        email: data.user.email,
        fullName,
        role: safeRole,
      },
      token: data.session?.access_token || null,
    }, `User registered successfully (${ENV.NODE_ENV})`, 201);
  } catch (error) {
    next(error);
  }
};

export const publicSignup = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { fullName, email, phone, countryCode, password } = req.body as PublicSignupInput;
    const cleanEmail = email.trim().toLowerCase();

    if (isDevAuthAllowed() && (!isSupabaseConfigured() || !supabaseClient)) {
      sendSuccess(
        res,
        {
          user: {
            id: `dev-owner-${Date.now()}`,
            email: cleanEmail,
            fullName: fullName.trim(),
            phone: phone?.trim() || null,
            countryCode: countryCode || '+91',
            role: 'owner',
          },
          token: 'dev-token-owner',
          needsEmailConfirmation: false,
          nextRoute: '/onboarding/business',
        },
        'Personal account created (Dev Mode)',
        201
      );
      return;
    }

    if (!isSupabaseConfigured() || !supabaseClient) {
      throw new AppError('Authentication service is not configured', 503, 'AUTH_SERVICE_UNAVAILABLE');
    }

    // Separate personal account signup: NEVER creates a store or assigns elevated roles
    const { data, error } = await supabaseClient.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          full_name: fullName.trim(),
          phone: phone?.trim() || null,
          country_code: countryCode || '+91',
          role: 'Owner',
          separate_onboarding: true,
          terms_accepted: true,
          terms_version: '2026-01',
          default_redirect_view: 'onboarding',
        },
      },
    });

    if (error || !data.user) {
      throw new AppError(error?.message || 'Account creation failed', 400, 'SIGNUP_FAILED');
    }

    sendSuccess(
      res,
      {
        user: {
          id: data.user.id,
          email: data.user.email,
          fullName: fullName.trim(),
          role: 'owner',
        },
        token: data.session?.access_token || null,
        needsEmailConfirmation: Boolean(data.user && !data.session),
        nextRoute: '/onboarding/business',
      },
      'Account created. Complete business setup after signing in.',
      201
    );
  } catch (error) {
    next(error);
  }
};

export const getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }
    sendSuccess(res, { user: req.user });
  } catch (error) {
    next(error);
  }
};

export const forgotPassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email } = req.body as ForgotPasswordInput;

    if (!isSupabaseConfigured() || !supabaseClient) {
      sendSuccess(res, null, `Password reset email sent to ${email} (Dev Mode)`);
      return;
    }

    const { error } = await supabaseClient.auth.resetPasswordForEmail(email);
    if (error) {
      throw new AppError(error.message, 400, 'PASSWORD_RESET_FAILED');
    }

    sendSuccess(res, null, `Password reset email sent to ${email}`);
  } catch (error) {
    next(error);
  }
};

export const logout = async (_req: Request, res: Response): Promise<void> => {
  sendSuccess(res, null, 'Logged out successfully');
};

