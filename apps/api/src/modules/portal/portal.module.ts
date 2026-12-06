import { Module } from '@nestjs/common';
import { PatientOwnershipGuard } from './patient-ownership.guard';
import { PortalController } from './portal.controller';
import { PortalService } from './portal.service';
import { ReportStorageService } from './report-storage.service';

@Module({
  controllers: [PortalController],
  providers: [PortalService, ReportStorageService, PatientOwnershipGuard],
  exports: [PatientOwnershipGuard, ReportStorageService],
})
export class PortalModule {}
