export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

interface CircuitRecord {
  state: CircuitState;
  consecutiveFailures: number;
  openedAtMs: number;
}

export class ProviderCircuitBreaker {
  private readonly store = new Map<string, CircuitRecord>();
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;

  constructor(failureThreshold = 4, resetTimeoutMs = 60_000) {
    this.failureThreshold = failureThreshold;
    this.resetTimeoutMs = resetTimeoutMs;
  }

  getState(providerId: string): CircuitState {
    const rec = this.store.get(providerId);
    if (!rec) return 'CLOSED';
    if (rec.state === 'OPEN' && Date.now() - rec.openedAtMs >= this.resetTimeoutMs) {
      rec.state = 'HALF_OPEN';
    }
    return rec.state;
  }

  canExecute(providerId: string): boolean {
    const state = this.getState(providerId);
    return state === 'CLOSED' || state === 'HALF_OPEN';
  }

  recordSuccess(providerId: string): void {
    this.store.set(providerId, {
      state: 'CLOSED',
      consecutiveFailures: 0,
      openedAtMs: 0,
    });
  }

  recordFailure(providerId: string): void {
    const prev = this.store.get(providerId) || {
      state: 'CLOSED' as CircuitState,
      consecutiveFailures: 0,
      openedAtMs: 0,
    };
    const nextFailures = prev.consecutiveFailures + 1;
    if (prev.state === 'HALF_OPEN' || nextFailures >= this.failureThreshold) {
      this.store.set(providerId, {
        state: 'OPEN',
        consecutiveFailures: nextFailures,
        openedAtMs: Date.now(),
      });
    } else {
      this.store.set(providerId, {
        state: 'CLOSED',
        consecutiveFailures: nextFailures,
        openedAtMs: 0,
      });
    }
  }

  resetAll(): void {
    this.store.clear();
  }
}

export const sharedCircuitBreaker = new ProviderCircuitBreaker();
