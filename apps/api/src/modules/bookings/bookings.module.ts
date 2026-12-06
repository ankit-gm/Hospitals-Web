import { Module } from '@nestjs/common';
import { CaptchaService } from '../../common/captcha/captcha.service';
import { HmsAdapterModule } from '../hms-adapter/hms-adapter.module';
import { PublicModule } from '../public/public.module';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';

@Module({
  imports: [HmsAdapterModule, PublicModule],
  controllers: [BookingsController],
  providers: [BookingsService, CaptchaService],
  exports: [BookingsService],
})
export class BookingsModule {}
