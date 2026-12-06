import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

const RELEASE_LOCK_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end
`;

const EXTEND_LOCK_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("EXPIRE", KEYS[1], tonumber(ARGV[2]))
else
  return 0
end
`;

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private isConnected = false;
  private readonly fallbackLocks = new Map<string, { owner: string; expiresAt: number }>();
  private readonly fallbackCounters = new Map<string, { count: number; expiresAt: number }>();
  private readonly fallbackJson = new Map<string, { raw: string; expiresAt: number }>();

  constructor(private readonly configService: ConfigService) {}

  private isProduction(): boolean {
    return (
      this.configService.get<string>('NODE_ENV', process.env.NODE_ENV || 'development') ===
      'production'
    );
  }

  private assertFallbackAllowed(): void {
    if (this.isProduction()) {
      throw new ServiceUnavailableException(
        'Redis is unavailable and in-memory fallback is disabled when NODE_ENV=production',
      );
    }
  }

  async onModuleInit(): Promise<void> {
    if (process.env.SKIP_DB_CONNECT === 'true' && !this.isProduction()) {
      return;
    }
    const url = this.configService.get<string>('REDIS_URL', 'redis://127.0.0.1:6379');
    this.client = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2500,
    });
    this.client.on('error', (err) => {
      this.isConnected = false;
      this.logger.warn(`Redis connection warning: ${err.message}`);
    });
    try {
      await this.client.connect();
      await this.client.ping();
      this.isConnected = true;
    } catch (err) {
      this.isConnected = false;
      if (this.isProduction()) {
        this.logger.error(`Redis required in production; failing fast: ${(err as Error).message}`);
        await this.client.disconnect();
        throw err;
      }
      this.logger.warn(
        `Redis unavailable at startup; using dev/test fallback cache: ${(err as Error).message}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.quit().catch(() => undefined);
    }
  }

  async ping(): Promise<boolean> {
    if (!this.client || !this.isConnected) return false;
    try {
      return (await this.client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async getJson<T>(key: string): Promise<T | null> {
    if (this.client && this.isConnected) {
      try {
        const raw = await this.client.get(key);
        return raw ? (JSON.parse(raw) as T) : null;
      } catch (err) {
        if (this.isProduction()) {
          throw new ServiceUnavailableException(`Redis read failed: ${(err as Error).message}`);
        }
        return null;
      }
    }
    this.assertFallbackAllowed();
    const entry = this.fallbackJson.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.fallbackJson.delete(key);
      return null;
    }
    return JSON.parse(entry.raw) as T;
  }

  async setJson(key: string, value: unknown, ttlSeconds = 300): Promise<void> {
    if (this.client && this.isConnected) {
      try {
        await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
      } catch (err) {
        if (this.isProduction()) {
          throw new ServiceUnavailableException(`Redis write failed: ${(err as Error).message}`);
        }
      }
      return;
    }
    this.assertFallbackAllowed();
    this.fallbackJson.set(key, {
      raw: JSON.stringify(value),
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async deleteByPrefix(prefix: string): Promise<void> {
    if (this.client && this.isConnected) {
      try {
        const keys = await this.client.keys(`${prefix}*`);
        if (keys.length > 0) {
          await this.client.del(...keys);
        }
      } catch {
        // Non-fatal cache invalidation error
      }
      return;
    }
    this.assertFallbackAllowed();
    for (const k of this.fallbackJson.keys()) {
      if (k.startsWith(prefix)) {
        this.fallbackJson.delete(k);
      }
    }
  }

  /**
   * Atomically acquires a Redis lock using SET NX EX.
   */
  async acquireLock(key: string, ownerToken: string, ttlSeconds: number): Promise<boolean> {
    if (this.client && this.isConnected) {
      const res = await this.client.set(key, ownerToken, 'EX', ttlSeconds, 'NX');
      return res === 'OK';
    }
    this.assertFallbackAllowed();

    const now = Date.now();
    const existing = this.fallbackLocks.get(key);
    if (existing && existing.expiresAt > now) {
      return false;
    }
    this.fallbackLocks.set(key, { owner: ownerToken, expiresAt: now + ttlSeconds * 1000 });
    return true;
  }

  /**
   * Atomically releases a Redis lock only if held by ownerToken via Lua script.
   */
  async releaseLock(key: string, ownerToken: string): Promise<boolean> {
    if (this.client && this.isConnected) {
      const result = await this.client.eval(RELEASE_LOCK_LUA, 1, key, ownerToken);
      return Number(result) === 1;
    }
    this.assertFallbackAllowed();

    const existing = this.fallbackLocks.get(key);
    if (existing && existing.owner === ownerToken) {
      this.fallbackLocks.delete(key);
      return true;
    }
    return false;
  }

  /**
   * Atomically extends lock TTL only if held by ownerToken via Lua script.
   */
  async extendLock(key: string, ownerToken: string, ttlSeconds: number): Promise<boolean> {
    if (this.client && this.isConnected) {
      const result = await this.client.eval(EXTEND_LOCK_LUA, 1, key, ownerToken, String(ttlSeconds));
      return Number(result) === 1;
    }
    this.assertFallbackAllowed();

    const existing = this.fallbackLocks.get(key);
    if (existing && existing.owner === ownerToken && existing.expiresAt > Date.now()) {
      existing.expiresAt = Date.now() + ttlSeconds * 1000;
      return true;
    }
    return false;
  }

  async listKeysByPrefix(prefix: string): Promise<string[]> {
    if (this.client && this.isConnected) {
      return this.client.keys(`${prefix}*`);
    }
    this.assertFallbackAllowed();
    const now = Date.now();
    return Array.from(this.fallbackLocks.entries())
      .filter(([k, v]) => k.startsWith(prefix) && v.expiresAt > now)
      .map(([k]) => k);
  }

  /**
   * Atomically increments a fixed-window counter with TTL.
   */
  async incrementWithTtl(key: string, ttlSeconds: number): Promise<number> {
    if (this.client && this.isConnected) {
      const next = await this.client.incr(key);
      if (next === 1) {
        await this.client.expire(key, ttlSeconds);
      }
      return next;
    }
    this.assertFallbackAllowed();

    const now = Date.now();
    const existing = this.fallbackCounters.get(key);
    if (!existing || existing.expiresAt <= now) {
      this.fallbackCounters.set(key, { count: 1, expiresAt: now + ttlSeconds * 1000 });
      return 1;
    }
    existing.count += 1;
    return existing.count;
  }
}
