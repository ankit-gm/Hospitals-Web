import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { JoinTeleconsultSchema } from '@hospital-website/shared';
import { AuthenticatedPortalRequest, PortalAuthGuard } from '../auth/portal-auth.guard';
import { PortalCsrfGuard } from '../auth/portal-csrf.guard';
import { PatientOwnershipGuard } from '../portal/patient-ownership.guard';
import { TeleconsultService } from './teleconsult.service';

@ApiTags('Teleconsultation')
@Controller('portal/patients/:patientId/teleconsult')
@UseGuards(PortalAuthGuard, PortalCsrfGuard, PatientOwnershipGuard)
export class TeleconsultController {
  constructor(private readonly teleconsultService: TeleconsultService) {}

  @Post('join')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Create server-side Daily.co room and patient token inside active appointment window',
  })
  joinTeleconsult(
    @Param('patientId') patientId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedPortalRequest,
  ) {
    const parsed = JoinTeleconsultSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }

    return this.teleconsultService.joinAsPatient({
      portalUserId: req.portalUser!.sub,
      patientId,
      appointmentId: parsed.data.appointmentId,
      meta: {
        ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
        userAgent: req.get('user-agent') || 'unknown',
      },
    });
  }
}
