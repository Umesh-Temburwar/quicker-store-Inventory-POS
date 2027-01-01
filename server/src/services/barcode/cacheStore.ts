import { getEffectiveDbClient, isSupabaseConfigured } from '../../config/supabase.js';

interface MemoryCacheEntry<T> {
  value: T;
  expiresAtMs: number;
  createdAtMs: number;
}

export class BarcodeCacheStore {
  private readonly memoryCache = new Map<string, MemoryCacheEntry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly maxEntries: number;
  private totalCachedWrites = 0;

  constructor(maxEntries = 2000) {
    this.maxEntries = maxEntries;
  }

  private evictIfNeeded(): void {
    if (this.memoryCache.size < this.maxEntries) return;
    const oldestKey = this.memoryCache.keys().next().value;
    if (oldestKey) {
      this.memoryCache.delete(oldestKey);
    }
  }

  async get<T>(cacheKey: string, accessToken?: string): Promise<T | null> {
    const mem = this.memoryCache.get(cacheKey);
    if (mem) {
      if (mem.expiresAtMs > Date.now()) {
        // LRU refresh
        this.memoryCache.delete(cacheKey);
        this.memoryCache.set(cacheKey, mem);
        return mem.value as T;
      }
      this.memoryCache.delete(cacheKey);
    }

    const db = getEffectiveDbClient(accessToken);
    if (isSupabaseConfigured() && db) {
      try {
        const { data, error } = await db
          .from('api_response_cache')
          .select('response_payload, expires_at, hit_count')
          .eq('cache_key', cacheKey)
          .gt('expires_at', new Date().toISOString())
          .maybeSingle();

        if (!error && data?.response_payload) {
          const expiresAtMs = new Date(data.expires_at).getTime();
          this.evictIfNeeded();
          this.memoryCache.set(cacheKey, {
            value: data.response_payload,
            expiresAtMs,
            createdAtMs: Date.now(),
          });
          void db
            .from('api_response_cache')
            .update({ hit_count: Number(data.hit_count || 0) + 1, updated_at: new Date().toISOString() })
            .eq('cache_key', cacheKey);
          return data.response_payload as T;
        }
      } catch {
        // Graceful fallback to live lookup if cache table unavailable
      }
    }

    return null;
  }

  async set<T>(
    cacheKey: string,
    value: T,
    meta: {
      barcode: string;
      normalizedGtin: string | null;
      providerId: string;
      found: boolean;
      ttlSeconds: number;
      httpStatus?: number;
      accessToken?: string;
    }
  ): Promise<void> {
    const ttlMs = Math.max(60, meta.ttlSeconds) * 1000;
    const expiresAtMs = Date.now() + ttlMs;
    this.evictIfNeeded();
    this.memoryCache.set(cacheKey, {
      value,
      expiresAtMs,
      createdAtMs: Date.now(),
    });
    this.totalCachedWrites += 1;

    const db = getEffectiveDbClient(meta.accessToken);
    if (isSupabaseConfigured() && db) {
      try {
        await db.from('api_response_cache').upsert(
          [
            {
              cache_key: cacheKey,
              barcode: meta.barcode,
              normalized_gtin: meta.normalizedGtin,
              provider_id: meta.providerId,
              found: meta.found,
              http_status: meta.httpStatus ?? 200,
              response_payload: value as Record<string, unknown>,
              expires_at: new Date(expiresAtMs).toISOString(),
              updated_at: new Date().toISOString(),
            },
          ],
          { onConflict: 'cache_key' }
        );
      } catch {
        // Non-blocking cache persistence
      }
    }
  }

  async dedupeInflight<T>(dedupeKey: string, task: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(dedupeKey);
    if (existing) {
      return existing as Promise<T>;
    }
    const promise = task().finally(() => {
      this.inflight.delete(dedupeKey);
    });
    this.inflight.set(dedupeKey, promise);
    return promise;
  }

  getStats(): { memoryEntries: number; inflightCount: number; totalWrites: number } {
    return {
      memoryEntries: this.memoryCache.size,
      inflightCount: this.inflight.size,
      totalWrites: this.totalCachedWrites,
    };
  }

  clearMemory(): void {
    this.memoryCache.clear();
    this.inflight.clear();
    this.totalCachedWrites = 0;
  }
}

export const sharedBarcodeCache = new BarcodeCacheStore();
