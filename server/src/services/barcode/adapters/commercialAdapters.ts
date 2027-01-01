import {
  BarcodeLookupContext,
  ProviderLookupResult,
  StandardProductResponse,
} from '../../../types/barcode.js';
import { BaseBarcodeProviderAdapter } from './baseAdapter.js';
import { ProviderQuotaConfig } from '../rateLimiter.js';

export class UPCitemdbAdapter extends BaseBarcodeProviderAdapter {
  constructor() {
    super('upcitemdb');
  }

  private getApiKey(): string {
    return (process.env.UPCITEMDB_API_KEY || '').trim();
  }

  protected isConfigured(): boolean {
    return Boolean(this.getApiKey()) || process.env.UPCITEMDB_ENABLE_TRIAL === 'true';
  }

  protected isEnabledByDefault(): boolean {
    return Boolean(this.getApiKey()) || process.env.UPCITEMDB_ENABLE_TRIAL === 'true';
  }

  protected isCommercialUseApproved(): boolean {
    return Boolean(this.getApiKey()) || process.env.UPCITEMDB_ENABLE_TRIAL === 'true';
  }

  protected getQuotaConfig(): ProviderQuotaConfig {
    if (this.getApiKey()) {
      return { perMinuteLimit: 60, dailyLimit: null, monthlyLimit: null };
    }
    return { perMinuteLimit: 6, dailyLimit: 100, monthlyLimit: null };
  }

  async lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult> {
    const key = this.getApiKey();
    const code = ctx.parsed.cleanCode || ctx.rawBarcode.trim();
    const base = key
      ? 'https://api.upcitemdb.com/prod/v1/lookup'
      : 'https://api.upcitemdb.com/prod/trial/lookup';
    const url = `${base}?upc=${encodeURIComponent(code)}`;

    const res = await this.fetchJsonWithPolicy(url, {
      headers: key ? { user_key: key, key_type: '3scale' } : undefined,
      skipQuotaConsumeOn404: true,
    });

    if (!res.ok) {
      return { providerId: this.id, found: false, product: null, latencyMs: res.latencyMs, httpStatus: res.status, error: res.error };
    }

    const normalized = this.normalizeResponse(res.data, ctx);
    return { providerId: this.id, found: Boolean(normalized), product: normalized, latencyMs: res.latencyMs, httpStatus: res.status };
  }

  normalizeResponse(raw: unknown, ctx: BarcodeLookupContext): StandardProductResponse | null {
    const payload = raw as { items?: Array<Record<string, unknown>> } | null;
    const item = payload?.items?.[0];
    if (!item || typeof item.title !== 'string' || !item.title.trim()) return null;

    const barcode = String(item.ean || item.upc || ctx.parsed.cleanCode || '').trim();
    const out = this.createBaseProduct(barcode);
    out.product_name = item.title.trim();
    out.brand = typeof item.brand === 'string' ? item.brand.trim() : '';
    out.category = typeof item.category === 'string' ? item.category.trim() : 'General Retail';
    out.description = typeof item.description === 'string' ? item.description.trim() : '';
    out.quantity = typeof item.size === 'string' ? item.size.trim() : typeof item.weight === 'string' ? item.weight.trim() : '';
    const images = Array.isArray(item.images) ? (item.images as string[]) : [];
    out.image_url = (images[0] || '').replace(/^http:\/\//i, 'https://');
    out.source_url = `https://www.upcitemdb.com/upc/${encodeURIComponent(barcode)}`;
    return out;
  }
}

export class BarcodeLookupAdapter extends BaseBarcodeProviderAdapter {
  constructor() {
    super('barcode_lookup');
  }

  private getApiKey(): string {
    return (process.env.BARCODE_LOOKUP_API_KEY || '').trim();
  }

  protected isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  protected isEnabledByDefault(): boolean {
    return Boolean(this.getApiKey());
  }

  async lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult> {
    const key = this.getApiKey();
    const code = ctx.parsed.cleanCode || ctx.rawBarcode.trim();
    const url = `https://api.barcodelookup.com/v3/products?barcode=${encodeURIComponent(code)}&formatted=y&key=${encodeURIComponent(key)}`;
    const res = await this.fetchJsonWithPolicy(url, { skipQuotaConsumeOn404: true });

    if (!res.ok) {
      return { providerId: this.id, found: false, product: null, latencyMs: res.latencyMs, httpStatus: res.status, error: res.error };
    }

    const normalized = this.normalizeResponse(res.data, ctx);
    return { providerId: this.id, found: Boolean(normalized), product: normalized, latencyMs: res.latencyMs, httpStatus: res.status };
  }

  normalizeResponse(raw: unknown, ctx: BarcodeLookupContext): StandardProductResponse | null {
    const payload = raw as { products?: Array<Record<string, unknown>> } | null;
    const item = payload?.products?.[0];
    if (!item) return null;
    const title = String(item.title || item.product_name || '').trim();
    if (!title) return null;

    const barcode = String(item.barcode_number || ctx.parsed.cleanCode || '').trim();
    const out = this.createBaseProduct(barcode);
    out.product_name = title;
    out.brand = typeof item.brand === 'string' ? item.brand.trim() : '';
    out.manufacturer = typeof item.manufacturer === 'string' ? item.manufacturer.trim() : '';
    out.category = typeof item.category === 'string' ? item.category.trim() : 'General Retail';
    out.description = typeof item.description === 'string' ? item.description.trim() : '';
    out.quantity = typeof item.size === 'string' ? item.size.trim() : '';
    const images = Array.isArray(item.images) ? (item.images as string[]) : [];
    out.image_url = (images[0] || '').replace(/^http:\/\//i, 'https://');
    out.source_url = `https://www.barcodelookup.com/${encodeURIComponent(barcode)}`;
    return out;
  }
}

export class EANSearchAdapter extends BaseBarcodeProviderAdapter {
  constructor() {
    super('ean_search');
  }

  private getApiKey(): string {
    return (process.env.EAN_SEARCH_API_KEY || '').trim();
  }

  protected isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  protected isEnabledByDefault(): boolean {
    return Boolean(this.getApiKey());
  }

  async lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult> {
    const key = this.getApiKey();
    const code = ctx.parsed.cleanCode || ctx.rawBarcode.trim();
    const param = ctx.parsed.isbn13 || ctx.parsed.isbn10 ? 'isbn' : 'ean';
    const url = `https://api.ean-search.org/api?token=${encodeURIComponent(key)}&op=barcode-lookup&${param}=${encodeURIComponent(code)}&format=json`;
    const res = await this.fetchJsonWithPolicy(url, { skipQuotaConsumeOn404: false });

    if (!res.ok) {
      return { providerId: this.id, found: false, product: null, latencyMs: res.latencyMs, httpStatus: res.status, error: res.error };
    }

    const normalized = this.normalizeResponse(res.data, ctx);
    return { providerId: this.id, found: Boolean(normalized), product: normalized, latencyMs: res.latencyMs, httpStatus: res.status };
  }

  normalizeResponse(raw: unknown, ctx: BarcodeLookupContext): StandardProductResponse | null {
    const list = Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
    const item = list[0];
    if (!item || typeof item.name !== 'string' || !item.name.trim()) return null;

    const barcode = String(item.ean || item.isbn || ctx.parsed.cleanCode || '').trim();
    const out = this.createBaseProduct(barcode);
    out.product_name = item.name.trim();
    out.category = typeof item.categoryName === 'string' ? item.categoryName.trim() : 'General Retail';
    out.country = typeof item.issuingCountry === 'string' ? item.issuingCountry.trim() : '';
    out.source_url = `https://www.ean-search.org/?q=${encodeURIComponent(barcode)}`;
    return out;
  }
}

export class GoUPCAdapter extends BaseBarcodeProviderAdapter {
  constructor() {
    super('go_upc');
  }

  private getApiKey(): string {
    return (process.env.GO_UPC_API_KEY || '').trim();
  }

  protected isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  protected isEnabledByDefault(): boolean {
    return Boolean(this.getApiKey());
  }

  async lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult> {
    const key = this.getApiKey();
    const code = ctx.parsed.cleanCode || ctx.rawBarcode.trim();
    const url = `https://go-upc.com/api/v1/code/${encodeURIComponent(code)}`;
    const res = await this.fetchJsonWithPolicy(url, {
      headers: { Authorization: `Bearer ${key}` },
      skipQuotaConsumeOn404: true, // Go-UPC explicitly does not count 404 misses against quota
    });

    if (!res.ok) {
      return { providerId: this.id, found: false, product: null, latencyMs: res.latencyMs, httpStatus: res.status, error: res.error };
    }

    const normalized = this.normalizeResponse(res.data, ctx);
    return { providerId: this.id, found: Boolean(normalized), product: normalized, latencyMs: res.latencyMs, httpStatus: res.status };
  }

  normalizeResponse(raw: unknown, ctx: BarcodeLookupContext): StandardProductResponse | null {
    const payload = raw as { code?: string; product?: Record<string, unknown> } | null;
    const item = payload?.product;
    if (!item || typeof item.name !== 'string' || !item.name.trim()) return null;

    const barcode = String(item.ean || item.upc || payload?.code || ctx.parsed.cleanCode || '').trim();
    const out = this.createBaseProduct(barcode);
    out.product_name = item.name.trim();
    out.brand = typeof item.brand === 'string' ? item.brand.trim() : '';
    out.category = typeof item.category === 'string' ? item.category.trim() : 'General Retail';
    out.description = typeof item.description === 'string' ? item.description.trim() : '';
    out.image_url = typeof item.imageUrl === 'string' ? item.imageUrl.trim().replace(/^http:\/\//i, 'https://') : '';
    out.source_url = `https://go-upc.com/search?q=${encodeURIComponent(barcode)}`;
    return out;
  }
}

export class OpenGtindbAdapter extends BaseBarcodeProviderAdapter {
  constructor() {
    super('opengtindb');
  }

  private getUserId(): string {
    return (process.env.OPENGTINDB_USER_ID || '').trim();
  }

  protected isConfigured(): boolean {
    return Boolean(this.getUserId());
  }

  protected isEnabledByDefault(): boolean {
    return Boolean(this.getUserId()) && process.env.OPENGTINDB_ENABLED === 'true';
  }

  async lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult> {
    const userId = this.getUserId();
    const code = ctx.parsed.cleanCode || ctx.rawBarcode.trim();
    const url = `https://opengtindb.org/?ean=${encodeURIComponent(code)}&cmd=query&queryid=${encodeURIComponent(userId)}`;

    const quota = this.getQuotaConfig();
    const acquire = (await import('../rateLimiter.js')).sharedRateLimiter.canAcquire(this.id, quota);
    if (!acquire.allowed) {
      return {
        providerId: this.id,
        found: false,
        product: null,
        latencyMs: 0,
        httpStatus: 429,
        error: { code: 'RATE_LIMITED', message: acquire.reason || 'Rate limited', retryable: false, httpStatus: 429 },
      };
    }

    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.getTimeoutMs());
    try {
      const res = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'text/plain', 'User-Agent': this.getUserAgent() },
      });
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        return { providerId: this.id, found: false, product: null, latencyMs, httpStatus: res.status };
      }
      const text = await res.text();
      const normalized = this.normalizeResponse(text, ctx);
      return {
        providerId: this.id,
        found: Boolean(normalized),
        product: normalized,
        latencyMs,
        httpStatus: res.status,
      };
    } catch (err) {
      return {
        providerId: this.id,
        found: false,
        product: null,
        latencyMs: Date.now() - started,
        error: this.handleProviderError(err),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  normalizeResponse(raw: unknown, ctx: BarcodeLookupContext): StandardProductResponse | null {
    if (typeof raw !== 'string' || !raw.includes('error=0')) return null;
    const fields = new Map<string, string>();
    for (const line of raw.split(/\r?\n/)) {
      const eq = line.indexOf('=');
      if (eq > 0) {
        fields.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
      }
    }
    const name = (fields.get('detailname') || fields.get('name') || '').trim();
    if (!name) return null;

    const barcode = ctx.parsed.cleanCode || ctx.rawBarcode.trim();
    const out = this.createBaseProduct(barcode);
    out.product_name = name;
    out.brand = (fields.get('vendor') || '').trim();
    out.category = (fields.get('maincat') || 'General Retail').trim();
    out.description = (fields.get('descr') || '').trim();
    out.country = (fields.get('origin') || '').trim();
    out.source_url = `https://opengtindb.org/index.php?cmd=ean1&ean=${encodeURIComponent(barcode)}`;
    return out;
  }
}
