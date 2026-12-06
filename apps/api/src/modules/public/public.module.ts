import { Module } from '@nestjs/common';
import { CaptchaService } from '../../common/captcha/captcha.service';
import { CmsClientService } from './cms-client.service';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';

@Module({
  controllers: [PublicController],
  providers: [PublicService, CmsClientService, CaptchaService],
  exports: [PublicService],
})
export class PublicModule {}
