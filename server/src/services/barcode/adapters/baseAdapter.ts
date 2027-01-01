import {
  BarcodeLookupContext,
  BarcodeProviderAdapter,
  ProviderAvailability,
  ProviderErrorInfo,
  ProviderLicenseClass,
  ProviderLookupResult,
  ProviderStatusSnapshot,
  RateLimitStatus,
  StandardProductResponse,
} from '../../../types/barcode.js';
import { getProviderMetadata } from '../providerRegistry.js';
import { sharedRateLimiter, ProviderQuotaConfig } from '../rateLimiter.js';
import { sharedCircuitBreaker } from '../circuitBreaker.js';

export interface AdapterRuntimeConfig {
  enabledOverride?: boolean;
  priorityOverride?: number;
  timeoutMs?: number;
}

const runtimeOverrides = new Map<string, AdapterRuntimeConfig>();

export function setProviderRuntimeOverride(providerId: string, config: AdapterRuntimeConfig): void {
  const prev = runtimeOverrides.get(providerId) || {};
  runtimeOverrides.set(providerId, { ...prev, ...config });
}

export function getProviderRuntimeOverride(providerId: string): AdapterRuntimeConfig {
  return runtimeOverrides.get(providerId) || {};
}

export function clearProviderRuntimeOverrides(): void {
  runtimeOverrides.clear();
}

export abstract class BaseBarcodeProviderAdapter implements BarcodeProviderAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly licenseClass: ProviderLicenseClass;
  readonly sourceLicense: string;
  readonly commercialAllowed: boolean;
  readonly attributionRequired: boolean;
  readonly attributionText: string | null;
  readonly termsUrl: string | null;
  readonly categoryScopes: readonly string[];
  readonly requiresApiKey: boolean;

  constructor(providerId: string) {
    const meta = getProviderMetadata(providerId);
    if (!meta) {
      throw new Error(`Unknown barcode provider metadata id: ${providerId}`);
    }
    this.id = meta.id;
    this.displayName = meta.displayName;
    this.licenseClass = meta.licenseClass;
    this.sourceLicense = meta.sourceLicense;
    this.commercialAllowed = meta.commercialAllowed;
    this.attributionRequired = meta.attributionRequired;
    this.attributionText = meta.attributionText;
    this.termsUrl = meta.termsUrl;
    this.categoryScopes = meta.categoryScopes;
    this.requiresApiKey = meta.requiresApiKey;
  }

  protected getUserAgent(): string {
    return (
      process.env.BARCODE_USER_AGENT ||
      'QuikerERP/1.0 (+https://quicker-store.vercel.app; contact@quiker-erp.app)'
    );
  }

  protected getTimeoutMs(): number {
    const override = getProviderRuntimeOverride(this.id).timeoutMs;
    if (override && override > 0) return override;
    return Number(process.env.BARCODE_PROVIDER_TIMEOUT_MS || 4500);
  }

  protected getQuotaConfig(): ProviderQuotaConfig {
    const meta = getProviderMetadata(this.id)!;
    return {
      perMinuteLimit: meta.perMinuteLimit,
      dailyLimit: meta.dailyLimit,
      monthlyLimit: meta.monthlyLimit,
    };
  }

  protected abstract isConfigured(): boolean;
  protected isEnabledByDefault(): boolean {
    return getProviderMetadata(this.id)?.defaultEnabled ?? false;
  }

  protected isCommercialUseApproved(): boolean {
    return this.commercialAllowed;
  }

  isEnabled(): boolean {
    const override = getProviderRuntimeOverride(this.id).enabledOverride;
    if (typeof override === 'boolean') return override;
    return this.isEnabledByDefault();
  }

  getPriority(): number {
    const override = getProviderRuntimeOverride(this.id).priorityOverride;
    if (typeof override === 'number') return override;
    return getProviderMetadata(this.id)?.defaultPriority ?? 100;
  }

  async checkAvailability(): Promise<ProviderAvailability> {
    const enabled = this.isEnabled();
    const configured = this.isConfigured();
    const commercialApproved = this.isCommercialUseApproved();
    const circuitState = sharedCircuitBreaker.getState(this.id);
    const rate = this.getRateLimitStatus();

    if (!enabled) {
      return { available: false, enabled, configured, commercialApproved, circuitState, reason: 'Provider disabled' };
    }
    if (!configured) {
      return { available: false, enabled, configured, commercialApproved, circuitState, reason: 'API credentials not configured' };
    }
    if (!commercialApproved) {
      return { available: false, enabled, configured, commercialApproved, circuitState, reason: 'Commercial use restricted by provider terms' };
    }
    if (circuitState === 'OPEN') {
      return { available: false, enabled, configured, commercialApproved, circuitState, reason: 'Circuit breaker open after repeated errors' };
    }
    if (rate.isRateLimited) {
      return { available: false, enabled, configured, commercialApproved, circuitState, reason: 'Provider rate limit or quota reached' };
    }
    return { available: true, enabled, configured, commercialApproved, circuitState };
  }

  getRateLimitStatus(): RateLimitStatus {
    return sharedRateLimiter.getStatus(this.id, this.getQuotaConfig());
  }

  getProviderStatus(): ProviderStatusSnapshot {
    return {
      id: this.id,
      displayName: this.displayName,
      licenseClass: this.licenseClass,
      sourceLicense: this.sourceLicense,
      commercialAllowed: this.commercialAllowed,
      attributionRequired: this.attributionRequired,
      attributionText: this.attributionText,
      termsUrl: this.termsUrl,
      categoryScopes: [...this.categoryScopes],
      enabled: this.isEnabled(),
      configured: this.isConfigured(),
      commercialApproved: this.isCommercialUseApproved(),
      requiresApiKey: this.requiresApiKey,
      priority: this.getPriority(),
      circuitState: sharedCircuitBreaker.getState(this.id),
      rateLimit: this.getRateLimitStatus(),
      metrics: sharedRateLimiter.getMetrics(this.id),
    };
  }

  handleProviderError(err: unknown, httpStatus?: number): ProviderErrorInfo {
    if (httpStatus === 404) {
      return { code: 'NOT_FOUND', message: 'Product not found in provider database', retryable: false, httpStatus };
    }
    if (httpStatus === 429) {
      return { code: 'RATE_LIMITED', message: 'Provider rate limit or quota exceeded', retryable: false, httpStatus };
    }
    if (httpStatus === 401 || httpStatus === 403) {
      return { code: 'AUTH_ERROR', message: 'Invalid or unauthorized provider API key', retryable: false, httpStatus };
    }
    if (httpStatus && httpStatus >= 500) {
      return { code: 'UNAVAILABLE', message: `Provider HTTP ${httpStatus}`, retryable: true, httpStatus };
    }
    const name = err instanceof Error ? err.name : '';
    const msg = err instanceof Error ? err.message : 'Unknown provider error';
    if (name === 'AbortError' || /timeout|aborted/i.test(msg)) {
      return { code: 'TIMEOUT', message: `Provider timed out after ${this.getTimeoutMs()}ms`, retryable: true };
    }
    return { code: 'UNAVAILABLE', message: msg, retryable: true, httpStatus };
  }

  protected createBaseProduct(barcode: string): StandardProductResponse {
    return {
      barcode,
      product_name: '',
      brand: '',
      category: '',
      description: '',
      image_url: '',
      manufacturer: '',
      country: '',
      quantity: '',
      unit: '',
      ingredients: [],
      nutrition: {},
      attributes: {},
      source: this.id,
      source_url: '',
      source_license: this.sourceLicense,
      verified: false,
      confidence_score: 0,
    };
  }

  protected async fetchJsonWithPolicy(
    url: string,
    opts?: {
      headers?: Record<string, string>;
      maxRetries?: number;
      skipQuotaConsumeOn404?: boolean;
    }
  ): Promise<{
    ok: boolean;
    status: number;
    data: unknown;
    latencyMs: number;
    error?: ProviderErrorInfo;
  }> {
    const quota = this.getQuotaConfig();
    const acquire = sharedRateLimiter.canAcquire(this.id, quota);
    if (!acquire.allowed) {
      return {
        ok: false,
        status: 429,
        data: null,
        latencyMs: 0,
        error: { code: 'RATE_LIMITED', message: acquire.reason || 'Rate limited', retryable: false, httpStatus: 429 },
      };
    }

    if (!sharedCircuitBreaker.canExecute(this.id)) {
      return {
        ok: false,
        status: 503,
        data: null,
        latencyMs: 0,
        error: { code: 'UNAVAILABLE', message: 'Circuit breaker open', retryable: false, httpStatus: 503 },
      };
    }

    const maxRetries = opts?.maxRetries ?? 1;
    const timeoutMs = this.getTimeoutMs();

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const started = Date.now();
      sharedRateLimiter.recordAttempt(this.id);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const res = await fetch(url, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            'User-Agent': this.getUserAgent(),
            ...(opts?.headers || {}),
          },
        });
        const latencyMs = Date.now() - started;

        const retryAfterRaw = res.headers?.get?.('retry-after');
        const retryAfterSeconds = retryAfterRaw && /^\d+$/.test(retryAfterRaw) ? Number(retryAfterRaw) : undefined;
        const remainingRaw =
          res.headers?.get?.('x-ratelimit-remaining') || res.headers?.get?.('x-quota-remaining');
        const remainingHeader = remainingRaw && /^\d+$/.test(remainingRaw) ? Number(remainingRaw) : null;

        if (res.status === 404) {
          sharedRateLimiter.recordOutcome(this.id, {
            ok: true,
            found: false,
            latencyMs,
            remainingHeader,
            skipQuotaConsume: opts?.skipQuotaConsumeOn404,
          });
          sharedCircuitBreaker.recordSuccess(this.id);
          return { ok: false, status: 404, data: null, latencyMs };
        }

        if (res.status === 429) {
          const errInfo = this.handleProviderError(new Error('HTTP 429'), 429);
          sharedRateLimiter.recordOutcome(this.id, {
            ok: false,
            latencyMs,
            errorMessage: errInfo.message,
            retryAfterSeconds: retryAfterSeconds ?? 60,
            remainingHeader: 0,
          });
          return { ok: false, status: 429, data: null, latencyMs, error: errInfo };
        }

        if (!res.ok) {
          const errInfo = this.handleProviderError(new Error(`HTTP ${res.status}`), res.status);
          sharedRateLimiter.recordOutcome(this.id, {
            ok: false,
            latencyMs,
            errorMessage: errInfo.message,
            remainingHeader,
          });
          if (errInfo.retryable) {
            sharedCircuitBreaker.recordFailure(this.id);
            if (attempt < maxRetries) {
              await new Promise((r) => setTimeout(r, 150 * Math.pow(2, attempt)));
              continue;
            }
          }
          return { ok: false, status: res.status, data: null, latencyMs, error: errInfo };
        }

        const data = await res.json();
        sharedCircuitBreaker.recordSuccess(this.id);
        sharedRateLimiter.recordOutcome(this.id, {
          ok: true,
          found: true,
          latencyMs,
          remainingHeader,
        });
        return { ok: true, status: res.status, data, latencyMs };
      } catch (err) {
        const latencyMs = Date.now() - started;
        const errInfo = this.handleProviderError(err);
        sharedRateLimiter.recordOutcome(this.id, {
          ok: false,
          latencyMs,
          errorMessage: errInfo.message,
        });
        sharedCircuitBreaker.recordFailure(this.id);
        if (errInfo.retryable && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 150 * Math.pow(2, attempt)));
          continue;
        }
        return { ok: false, status: 0, data: null, latencyMs, error: errInfo };
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      ok: false,
      status: 0,
      data: null,
      latencyMs: 0,
      error: { code: 'UNAVAILABLE', message: 'Exhausted retries', retryable: false },
    };
  }

  abstract lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult>;
  abstract normalizeResponse(raw: unknown, ctx: BarcodeLookupContext): StandardProductResponse | null;
}
