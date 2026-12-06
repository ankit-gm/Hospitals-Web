import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  RefundApprovalDecisionSchema,
  RefundPaymentSchema,
  StaffPermission,
} from '@hospital-website/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { StaffAuthService } from '../staff-auth/staff-auth.service';
import { AuthenticatedStaffRequest, StaffAuthGuard } from '../staff-auth/staff-auth.guard';
import { StaffCsrfGuard } from '../staff-auth/staff-csrf.guard';
import { StaffIpAllowlistGuard } from '../staff-auth/staff-ip-allowlist.guard';
import { RequireStaffPermissions } from '../staff-auth/staff-permissions.decorator';
import { PaymentsService } from './payments.service';

@ApiTags('Staff Payment Reconciliation')
@Controller('admin/payments')
@UseGuards(StaffIpAllowlistGuard, StaffCsrfGuard, StaffAuthGuard)
export class AdminPaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly staffAuthService: StaffAuthService,
    private readonly prisma: PrismaService,
  ) {}

  private meta(req: AuthenticatedStaffRequest) {
    return {
      ipAddress: req.ip || req.socket?.remoteAddress || 'unknown',
      userAgent: req.get('user-agent') || 'unknown',
    };
  }

  private async auditAction(
    req: AuthenticatedStaffRequest,
    action: string,
    resourceType: string,
    resourceId: string,
    metadata?: Record<string, unknown>,
  ) {
    const meta = this.meta(req);
    await this.prisma.websiteAuditLog
      .create({
        data: {
          actorId: req.staffUser!.sub,
          actorType: 'STAFF',
          action,
          resourceType,
          resourceId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: (metadata || {}) as any,
        },
      })
      .catch(() => undefined);
  }

  @Get('reconciliations')
  @RequireStaffPermissions(StaffPermission.PAYMENT_RECONCILE_READ)
  @ApiOperation({ summary: 'List payment reconciliation discrepancies, DLQ items & refund approvals' })
  async list(@Req() req: AuthenticatedStaffRequest) {
    const [reconciliations, refundApprovals] = await Promise.all([
      this.paymentsService.listReconciliations(),
      this.paymentsService.listRefundApprovals(),
    ]);
    await this.auditAction(req, 'ADMIN_RECONCILIATIONS_VIEWED', 'PaymentReconciliationItem', 'list');
    return { ...reconciliations, refundApprovals };
  }

  @Post('reconcile/run')
  @HttpCode(HttpStatus.OK)
  @RequireStaffPermissions(StaffPermission.PAYMENT_RECONCILE_RUN)
  @ApiOperation({ summary: 'Trigger payment reconciliation against HMS billing records' })
  async runReconcile(@Req() req: AuthenticatedStaffRequest) {
    const result = await this.paymentsService.runReconciliation();
    await this.auditAction(
      req,
      'ADMIN_RECONCILE_EXECUTED',
      'PaymentReconciliationItem',
      'run',
      result,
    );
    return result;
  }

  @Post(':txId/retry-sync')
  @HttpCode(HttpStatus.OK)
  @RequireStaffPermissions(StaffPermission.PAYMENT_RETRY_SYNC)
  @ApiOperation({ summary: 'Retry HMS write-back for a DLQ/retrying payment transaction' })
  async retrySync(@Param('txId') txId: string, @Req() req: AuthenticatedStaffRequest) {
    await this.paymentsService.executeHmsWriteback(txId);
    await this.auditAction(req, 'ADMIN_HMS_RETRY_SYNC', 'PaymentTransaction', txId);
    return { retried: true, transactionId: txId, actorStaffId: req.staffUser!.sub };
  }

  @Post(':txId/refund')
  @HttpCode(HttpStatus.OK)
  @RequireStaffPermissions(StaffPermission.PAYMENT_REFUND)
  @ApiOperation({
    summary:
      'Issue refund (requires fresh 2FA step-up; requires second FINANCE/ADMIN approval above threshold)',
  })
  async refund(
    @Param('txId') txId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedStaffRequest,
  ) {
    const parsed = RefundPaymentSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }

    const staff = req.staffUser!;
    const meta = this.meta(req);
    await this.staffAuthService.verifyStepUp2fa({
      staffUserId: staff.sub,
      sessionId: staff.sid,
      totpCode: parsed.data.totpCode,
      recoveryCode: parsed.data.recoveryCode,
      meta,
    });

    return this.paymentsService.requestRefund({
      txId,
      dto: parsed.data,
      actorId: staff.sub,
      meta,
    });
  }

  @Post('refund-requests/:approvalId/decide')
  @HttpCode(HttpStatus.OK)
  @RequireStaffPermissions(StaffPermission.PAYMENT_REFUND_APPROVE)
  @ApiOperation({
    summary: 'Maker-checker approval/rejection by a second FINANCE or ADMIN user with fresh 2FA step-up',
  })
  async decideRefundApproval(
    @Param('approvalId') approvalId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedStaffRequest,
  ) {
    const parsed = RefundApprovalDecisionSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }

    const staff = req.staffUser!;
    const meta = this.meta(req);
    await this.staffAuthService.verifyStepUp2fa({
      staffUserId: staff.sub,
      sessionId: staff.sid,
      totpCode: parsed.data.totpCode,
      recoveryCode: parsed.data.recoveryCode,
      meta,
    });

    return this.paymentsService.decideRefundApproval({
      approvalId,
      approve: parsed.data.approve,
      rejectedReason: parsed.data.rejectedReason,
      approverStaffId: staff.sub,
      meta,
    });
  }
}
