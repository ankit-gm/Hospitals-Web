import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from './redis.service';

describe('RedisService (Production Fail-Fast & Disabled Fallback)', () => {
  it('fails fast at startup when NODE_ENV=production and Redis is unreachable', async () => {
    const config = {
      get: jest.fn((key: string, fallback?: string) => {
        if (key === 'NODE_ENV') return 'production';
        if (key === 'REDIS_URL') return 'redis://127.0.0.1:49998';
        return fallback;
      }),
    } as unknown as ConfigService;

    const service = new RedisService(config);
    await expect(service.onModuleInit()).rejects.toThrow();
    await service.onModuleDestroy();
  });

  it('refuses in-memory lock, counter, and JSON fallback when NODE_ENV=production', async () => {
    const config = {
      get: jest.fn((key: string, fallback?: string) => {
        if (key === 'NODE_ENV') return 'production';
        return fallback;
      }),
    } as unknown as ConfigService;

    const service = new RedisService(config);

    await expect(service.acquireLock('slot_lock:1', 'owner-1', 60)).rejects.toThrow(
      ServiceUnavailableException,
    );
    await expect(service.incrementWithTtl('otp_rate:1', 60)).rejects.toThrow(
      ServiceUnavailableException,
    );
    await expect(service.getJson('some:key')).rejects.toThrow(ServiceUnavailableException);
    await expect(service.setJson('some:key', { a: 1 }, 60)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('permits in-memory fallback in non-production environments when disconnected', async () => {
    const config = {
      get: jest.fn((key: string, fallback?: string) => {
        if (key === 'NODE_ENV') return 'test';
        return fallback;
      }),
    } as unknown as ConfigService;

    const service = new RedisService(config);
    expect(await service.acquireLock('slot_lock:dev', 'owner-1', 60)).toBe(true);
    expect(await service.acquireLock('slot_lock:dev', 'owner-2', 60)).toBe(false);
    expect(await service.releaseLock('slot_lock:dev', 'owner-1')).toBe(true);
  });
});
