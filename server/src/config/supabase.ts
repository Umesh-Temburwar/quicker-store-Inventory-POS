import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { ENV } from './env.js';

let supabaseClient: SupabaseClient | null = null;
let supabaseAdmin: SupabaseClient | null = null;

export const hasServiceRoleKey = (): boolean => {
  return Boolean(ENV.SUPABASE_SERVICE_ROLE_KEY && ENV.SUPABASE_SERVICE_ROLE_KEY.trim().length > 0);
};

export const isSupabaseConfigured = (): boolean => {
  // Isolate unit/integration tests from mutating or depending on the live production database
  if (ENV.NODE_ENV === 'test' && process.env.USE_LIVE_SUPABASE_IN_TESTS !== 'true') {
    return false;
  }
  return Boolean(ENV.SUPABASE_URL && (ENV.SUPABASE_ANON_KEY || ENV.SUPABASE_SERVICE_ROLE_KEY));
};

if (isSupabaseConfigured()) {
  const url = ENV.SUPABASE_URL;
  const anonKey = ENV.SUPABASE_ANON_KEY || ENV.SUPABASE_SERVICE_ROLE_KEY;
  supabaseClient = createClient(url, anonKey);

  if (ENV.SUPABASE_SERVICE_ROLE_KEY) {
    supabaseAdmin = createClient(url, ENV.SUPABASE_SERVICE_ROLE_KEY);
  } else {
    supabaseAdmin = supabaseClient;
  }
}

/**
 * Builds a short-lived Supabase client scoped to an authenticated caller's Bearer JWT
 * so PostgreSQL RLS (`auth.uid()`) authorizes reads/writes cleanly even when
 * `SUPABASE_SERVICE_ROLE_KEY` is not provisioned in local dev.
 */
export const createScopedSupabaseClient = (accessToken?: string): SupabaseClient | null => {
  if (!isSupabaseConfigured()) return null;
  if (!accessToken) return supabaseClient;
  const anonKey = ENV.SUPABASE_ANON_KEY || ENV.SUPABASE_SERVICE_ROLE_KEY;
  return createClient(ENV.SUPABASE_URL, anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
};

/**
 * Returns the strongest safe Supabase client available for server operations:
 * `supabaseAdmin` when `SUPABASE_SERVICE_ROLE_KEY` is configured, otherwise a
 * user-JWT-scoped RLS client when `accessToken` is supplied.
 */
export const getEffectiveDbClient = (accessToken?: string): SupabaseClient | null => {
  if (!isSupabaseConfigured()) return null;
  if (hasServiceRoleKey() && supabaseAdmin) return supabaseAdmin;
  if (accessToken) return createScopedSupabaseClient(accessToken);
  return supabaseAdmin || supabaseClient;
};

export { supabaseClient, supabaseAdmin };

