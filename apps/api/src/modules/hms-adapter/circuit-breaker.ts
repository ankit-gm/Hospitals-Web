export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export class CircuitOpenError extends Error {
  constructor(message = 'HMS circuit breaker is OPEN') {
    super(message);
    this.name = 'CircuitOpenError';
  }
}

export class HmsHttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'HmsHttpError';
  }
}

export class HmsCircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private failureCount = 0;
  private openedAt = 0;

  constructor(
    private readonly failureThreshold = 5,
    private readonly cooldownMs = 30_000,
    private readonly nowFn: () => number = () => Date.now(),
  ) {}

  getState(): CircuitState {
    if (this.state === 'OPEN' && this.nowFn() - this.openedAt >= this.cooldownMs) {
      this.state = 'HALF_OPEN';
    }
    return this.state;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    const current = this.getState();
    if (current === 'OPEN') {
      throw new CircuitOpenError();
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (err) {
      if (isTransientFailure(err)) {
        this.onTransientFailure();
      }
      throw err;
    }
  }

  private onSuccess(): void {
    this.failureCount = 0;
    this.state = 'CLOSED';
  }

  private onTransientFailure(): void {
    this.failureCount += 1;
    if (this.state === 'HALF_OPEN' || this.failureCount >= this.failureThreshold) {
      this.state = 'OPEN';
      this.openedAt = this.nowFn();
    }
  }
}

export function isTransientFailure(err: unknown): boolean {
  if (err instanceof HmsHttpError) {
    return err.statusCode >= 500 || err.statusCode === 429;
  }
  if (err instanceof CircuitOpenError) {
    return false;
  }
  return true; // Network errors, AbortError / TimeoutError
}

export async function withRetries<T>(params: {
  allowRetry: boolean;
  maxAttempts?: number;
  baseDelayMs?: number;
  fn: () => Promise<T>;
}): Promise<T> {
  const attempts = params.allowRetry ? (params.maxAttempts ?? 3) : 1;
  const baseDelay = params.baseDelayMs ?? 150;
  let lastError: unknown;

  for (let i = 0; i < attempts; i += 1) {
    try {
      return await params.fn();
    } catch (err) {
      lastError = err;
      if (!params.allowRetry || !isTransientFailure(err) || i === attempts - 1) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 40);
      await new Promise((r) => setTimeout(r, baseDelay * Math.pow(2, i) + jitter));
    }
  }

  throw lastError;
}
