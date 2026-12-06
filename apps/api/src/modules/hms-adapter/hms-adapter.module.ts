import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ExistingHmsAdapter } from './existing-hms.adapter';
import { HMS_ADAPTER_TOKEN } from './hms-adapter.interface';
import { MockHmsAdapter } from './mock-hms.adapter';

@Global()
@Module({
  providers: [
    MockHmsAdapter,
    ExistingHmsAdapter,
    {
      provide: HMS_ADAPTER_TOKEN,
      inject: [ConfigService, MockHmsAdapter, ExistingHmsAdapter],
      useFactory: (
        configService: ConfigService,
        mockAdapter: MockHmsAdapter,
        existingAdapter: ExistingHmsAdapter,
      ) => {
        const mode = configService.get<string>('HMS_ADAPTER_MODE', 'mock');
        return mode === 'existing' ? existingAdapter : mockAdapter;
      },
    },
  ],
  exports: [HMS_ADAPTER_TOKEN, MockHmsAdapter, ExistingHmsAdapter],
})
export class HmsAdapterModule {}
