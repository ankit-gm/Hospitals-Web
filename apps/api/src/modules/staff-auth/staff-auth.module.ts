import { Global, Module } from '@nestjs/common';
import { StaffAuthController } from './staff-auth.controller';
import { StaffAuthGuard } from './staff-auth.guard';
import { StaffAuthService } from './staff-auth.service';
import { StaffCsrfGuard } from './staff-csrf.guard';
import { StaffIpAllowlistGuard } from './staff-ip-allowlist.guard';

@Global()
@Module({
  controllers: [StaffAuthController],
  providers: [StaffAuthService, StaffAuthGuard, StaffCsrfGuard, StaffIpAllowlistGuard],
  exports: [StaffAuthService, StaffAuthGuard, StaffCsrfGuard, StaffIpAllowlistGuard],
})
export class StaffAuthModule {}
