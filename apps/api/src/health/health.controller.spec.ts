import { ConfigService } from '@nestjs/config';
import { RedisService } from '../common/redis/redis.service';
import { SearchService } from '../modules/search/search.service';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('returns service health with mock adapter default and slot fallback disabled', async () => {
    const configService = {
      get: jest.fn((key: string, defaultVal?: string) => defaultVal),
    } as unknown as ConfigService;
    const redisService = {
      ping: jest.fn().mockResolvedValue(true),
    } as unknown as RedisService;
    const searchService = {
      getMode: jest.fn().mockReturnValue('memory'),
    } as unknown as SearchService;

    const controller = new HealthController(configService, redisService, searchService);
    const result = await controller.getHealth();

    expect(result.status).toBe('ok');
    expect(result.service).toBe('hospital-website-bff');
    expect(result.hmsAdapterMode).toBe('mock');
    expect(result.searchMode).toBe('memory');
    expect(result.redis).toBe('connected');
    expect(result.slotTemplateFallbackEnabled).toBe(false);
  });
});
