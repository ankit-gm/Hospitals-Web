import { Global, Module } from '@nestjs/common';
import { CaptchaService } from '../../common/captcha/captcha.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PortalAuthGuard } from './portal-auth.guard';
import { PortalCsrfGuard } from './portal-csrf.guard';

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, PortalAuthGuard, PortalCsrfGuard, CaptchaService],
  exports: [AuthService, PortalAuthGuard, PortalCsrfGuard],
})
export class AuthModule {}
