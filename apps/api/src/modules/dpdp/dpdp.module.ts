import { Module } from '@nestjs/common';
import { DpdpController } from './dpdp.controller';
import { DpdpService } from './dpdp.service';

@Module({
  controllers: [DpdpController],
  providers: [DpdpService],
})
export class DpdpModule {}
