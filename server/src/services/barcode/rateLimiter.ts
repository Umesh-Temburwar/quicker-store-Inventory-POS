import { RateLimitStatus } from '../../types/barcode.js';

interface ProviderCounters {
  minuteTimestamps: number[];
  dayKey: string;
  dailyUsed: number;
  monthKey: string;
  monthlyUsed: number;
  cooldownUntilMs: number;
  headerRemaining: number | null;
  headerResetAt: string | null;
  totalCalls: number;
  successCount: number;
  hitCount: number;
  errorCount: number;
  totalLatencyMs: number;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
}

export interface ProviderQuotaConfig {
  perMinuteLimit: number | null;
  dailyLimit: number | null;
  monthlyLimit: number | null;
}

function getDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function getMonthKey(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export class ProviderRateLimiter {
  private readonly store = new Map<string, ProviderCounters>();

  private ensure(providerId: string): ProviderCounters {
    const now = new Date();
    const dayKey = getDayKey(now);
    const monthKey = getMonthKey(now);
    let entry = this.store.get(providerId);
    if (!entry) {
      entry = {
        minuteTimestamps: [],
        dayKey,
        dailyUsed: 0,
        monthKey,
        monthlyUsed: 0,
        cooldownUntilMs: 0,
        headerRemaining: null,
        headerResetAt: null,
        totalCalls: 0,
        successCount: 0,
        hitCount: 0,
        errorCount: 0,
        totalLatencyMs: 0,
        lastSuccessAt: null,
        lastErrorAt: null,
        lastErrorMessage: null,
      };
      this.store.set(providerId, entry);
      return entry;
    }

    if (entry.dayKey !== dayKey) {
      entry.dayKey = dayKey;
      entry.dailyUsed = 0;
    }
    if (entry.monthKey !== monthKey) {
      entry.monthKey = monthKey;
      entry.monthlyUsed = 0;
    }
    const cutoff = now.getTime() - 60_000;
    entry.minuteTimestamps = entry.minuteTimestamps.filter((ts) => ts > cutoff);
    return entry;
  }

  canAcquire(providerId: string, quota: ProviderQuotaConfig): { allowed: boolean; reason?: string } {
    const nowMs = Date.now();
    const c = this.ensure(providerId);

    if (c.cooldownUntilMs > nowMs) {
      return { allowed: false, reason: `Rate-limit cooldown active until ${new Date(c.cooldownUntilMs).toISOString()}` };
    }
    if (quota.perMinuteLimit !== null && c.minuteTimestamps.length >= quota.perMinuteLimit) {
      return { allowed: false, reason: `Per-minute limit (${quota.perMinuteLimit}) reached` };
    }
    if (quota.dailyLimit !== null && c.dailyUsed >= quota.dailyLimit) {
      return { allowed: false, reason: `Daily quota (${quota.dailyLimit}) exhausted` };
    }
    if (quota.monthlyLimit !== null && c.monthlyUsed >= quota.monthlyLimit) {
      return { allowed: false, reason: `Monthly quota (${quota.monthlyLimit}) exhausted` };
    }
    return { allowed: true };
  }

  recordAttempt(providerId: string): void {
    const c = this.ensure(providerId);
    c.minuteTimestamps.push(Date.now());
    c.dailyUsed += 1;
    c.monthlyUsed += 1;
    c.totalCalls += 1;
  }

  recordOutcome(
    providerId: string,
    opts: {
      ok: boolean;
      found?: boolean;
      latencyMs: number;
      errorMessage?: string;
      retryAfterSeconds?: number;
      remainingHeader?: number | null;
      resetHeaderIso?: string | null;
      skipQuotaConsume?: boolean;
    }
  ): void {
    const c = this.ensure(providerId);
    c.totalLatencyMs += Math.max(0, opts.latencyMs);

    if (opts.skipQuotaConsume && c.dailyUsed > 0) {
      // E.g. Go-UPC does not deduct monthly quota for 404 misses
      c.dailyUsed = Math.max(0, c.dailyUsed - 1);
      c.monthlyUsed = Math.max(0, c.monthlyUsed - 1);
    }

    if (typeof opts.remainingHeader === 'number' && Number.isFinite(opts.remainingHeader)) {
      c.headerRemaining = Math.max(0, opts.remainingHeader);
    }
    if (opts.resetHeaderIso) {
      c.headerResetAt = opts.resetHeaderIso;
    }

    if (opts.ok) {
      c.successCount += 1;
      if (opts.found) c.hitCount += 1;
      c.lastSuccessAt = new Date().toISOString();
    } else {
      c.errorCount += 1;
      c.lastErrorAt = new Date().toISOString();
      c.lastErrorMessage = opts.errorMessage || 'Provider request failed';
      if (opts.retryAfterSeconds && opts.retryAfterSeconds > 0) {
        c.cooldownUntilMs = Date.now() + opts.retryAfterSeconds * 1000;
      }
    }
  }

  getStatus(providerId: string, quota: ProviderQuotaConfig): RateLimitStatus {
    const c = this.ensure(providerId);
    const nowMs = Date.now();
    const isLimited =
      c.cooldownUntilMs > nowMs ||
      (quota.perMinuteLimit !== null && c.minuteTimestamps.length >= quota.perMinuteLimit) ||
      (quota.dailyLimit !== null && c.dailyUsed >= quota.dailyLimit) ||
      (quota.monthlyLimit !== null && c.monthlyUsed >= quota.monthlyLimit);

    // Strictly report remainingQuota ONLY when exposed via header or configured quota cap; never guess!
    let remainingQuota: number | null = c.headerRemaining;
    if (remainingQuota === null) {
      if (quota.dailyLimit !== null) {
        remainingQuota = Math.max(0, quota.dailyLimit - c.dailyUsed);
      } else if (quota.monthlyLimit !== null) {
        remainingQuota = Math.max(0, quota.monthlyLimit - c.monthlyUsed);
      }
    }

    return {
      providerId,
      perMinuteLimit: quota.perMinuteLimit,
      perMinuteUsed: c.minuteTimestamps.length,
      dailyLimit: quota.dailyLimit,
      dailyUsed: c.dailyUsed,
      monthlyLimit: quota.monthlyLimit,
      monthlyUsed: c.monthlyUsed,
      remainingQuota,
      isRateLimited: isLimited,
      resetAt: c.cooldownUntilMs > nowMs ? new Date(c.cooldownUntilMs).toISOString() : c.headerResetAt,
    };
  }

  getMetrics(providerId: string) {
    const c = this.ensure(providerId);
    return {
      totalCalls: c.totalCalls,
      successCount: c.successCount,
      hitCount: c.hitCount,
      errorCount: c.errorCount,
      avgLatencyMs: c.totalCalls > 0 ? Math.round(c.totalLatencyMs / c.totalCalls) : 0,
      lastSuccessAt: c.lastSuccessAt,
      lastErrorAt: c.lastErrorAt,
      lastErrorMessage: c.lastErrorMessage,
    };
  }

  resetAll(): void {
    this.store.clear();
  }
}

export const sharedRateLimiter = new ProviderRateLimiter();
