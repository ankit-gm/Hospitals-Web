import { Controller, Get, Header } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RedisService } from '../common/redis/redis.service';
import { PaymentsService } from '../modules/payments/payments.service';
import { SearchService } from '../modules/search/search.service';

@ApiTags('Operations')
@Controller('health')
export class HealthController {
  constructor(
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    private readonly searchService: SearchService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'BFF liveness and integration configuration status' })
  async getHealth() {
    const redisHealthy = await this.redisService.ping();
    return {
      status: 'ok',
      service: 'hospital-website-bff',
      hmsAdapterMode: this.configService.get<string>('HMS_ADAPTER_MODE', 'mock'),
      searchMode: this.searchService.getMode(),
      redis: redisHealthy ? 'connected' : 'unavailable',
      slotTemplateFallbackEnabled:
        this.configService.get<string>('ENABLE_SLOT_TEMPLATE_FALLBACK', 'false') === 'true',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4')
  @ApiOperation({ summary: 'Prometheus text metrics for payment DLQ alerts' })
  getMetrics() {
    return [
      '# HELP hospital_payment_dlq_total Total payment write-back jobs escalated to DLQ',
      '# TYPE hospital_payment_dlq_total counter',
      `hospital_payment_dlq_total ${PaymentsService.dlqAlertCount}`,
    ].join('\n');
  }
}
