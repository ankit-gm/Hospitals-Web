import crypto from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { RefundPaymentSchema } from '@hospital-website/shared';
import { PaymentsService } from './payments.service';

@ApiTags('Staff Payment Reconciliation')
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly configService: ConfigService,
  ) {}

  private assertStaffKey(providedKey: string | undefined) {
    const expected = this.configService.get<string>(
      'STAFF_ADMIN_API_KEY',
      'dev-staff-admin-key-change-in-prod',
    );
    if (
      !providedKey ||
      providedKey.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(providedKey), Buffer.from(expected))
    ) {
      throw new ForbiddenException('Valid staff review credential required');
    }
  }

  @Get('reconciliations')
  @ApiOperation({ summary: 'List payment reconciliation discrepancies and DLQ write-back items' })
  list(@Headers('x-staff-key') staffKey: string | undefined) {
    this.assertStaffKey(staffKey);
    return this.paymentsService.listReconciliations();
  }

  @Post('reconcile/run')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Trigger payment reconciliation against HMS billing records' })
  runReconcile(@Headers('x-staff-key') staffKey: string | undefined) {
    this.assertStaffKey(staffKey);
    return this.paymentsService.runReconciliation();
  }

  @Post(':txId/retry-sync')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Retry HMS write-back for a DLQ/retrying payment transaction' })
  async retrySync(
    @Param('txId') txId: string,
    @Headers('x-staff-key') staffKey: string | undefined,
  ) {
    this.assertStaffKey(staffKey);
    await this.paymentsService.executeHmsWriteback(txId);
    return { retried: true, transactionId: txId };
  }

  @Post(':txId/refund')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Issue full or partial refund for a captured payment' })
  refund(
    @Param('txId') txId: string,
    @Body() body: unknown,
    @Headers('x-staff-key') staffKey: string | undefined,
    @Req() req: Request,
  ) {
    this.assertStaffKey(staffKey);
    const parsed = RefundPaymentSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.paymentsService.requestRefund({
      txId,
      dto: parsed.data,
      actorId: 'staff-reconciler',
      meta: {
        ipAddress: req.ip || req.socket?.remoteAddress || 'unknown',
        userAgent: req.get('user-agent') || 'unknown',
      },
    });
  }
}
