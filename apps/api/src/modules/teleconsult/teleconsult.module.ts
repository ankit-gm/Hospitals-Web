import { Module } from '@nestjs/common';
import { PortalModule } from '../portal/portal.module';
import { TeleconsultController } from './teleconsult.controller';
import { TeleconsultService } from './teleconsult.service';

@Module({
  imports: [PortalModule],
  controllers: [TeleconsultController],
  providers: [TeleconsultService],
})
export class TeleconsultModule {}
