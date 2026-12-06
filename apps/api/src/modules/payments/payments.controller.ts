import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { CreatePaymentOrderSchema, VerifyPaymentCheckoutSchema } from '@hospital-website/shared';
import { AuthenticatedPortalRequest, PortalAuthGuard } from '../auth/portal-auth.guard';
import { PortalCsrfGuard } from '../auth/portal-csrf.guard';
import { PatientOwnershipGuard } from '../portal/patient-ownership.guard';
import { PaymentsService } from './payments.service';

@ApiTags('Payments & Billing')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('patients/:patientId/transactions')
  @UseGuards(PortalAuthGuard, PatientOwnershipGuard)
  @ApiOperation({ summary: 'List portal payment transactions for linked patient' })
  listTransactions(@Param('patientId') patientId: string) {
    return this.paymentsService.listPatientTransactions(patientId);
  }

  @Post('patients/:patientId/orders')
  @UseGuards(PortalAuthGuard, PortalCsrfGuard, PatientOwnershipGuard)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Create idempotent Razorpay test order from HMS invoice balance' })
  createOrder(
    @Param('patientId') patientId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: AuthenticatedPortalRequest,
  ) {
    const parsed = CreatePaymentOrderSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }

    return this.paymentsService.createOrder({
      portalUserId: req.portalUser!.sub,
      patientId,
      dto: parsed.data,
      idempotencyKey,
      meta: {
        ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
        userAgent: req.get('user-agent') || 'unknown',
      },
    });
  }

  @Post('patients/:patientId/verify')
  @HttpCode(HttpStatus.OK)
  @UseGuards(PortalAuthGuard, PortalCsrfGuard, PatientOwnershipGuard)
  @ApiOperation({ summary: 'Verify Razorpay Checkout HMAC signature on server' })
  verifyCheckout(
    @Param('patientId') patientId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedPortalRequest,
  ) {
    const parsed = VerifyPaymentCheckoutSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }

    return this.paymentsService.verifyCheckoutSignature({
      portalUserId: req.portalUser!.sub,
      patientId,
      dto: parsed.data,
      meta: {
        ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
        userAgent: req.get('user-agent') || 'unknown',
      },
    });
  }

  @Post('patients/:patientId/transactions/:transactionId/receipt-pdf')
  @HttpCode(HttpStatus.OK)
  @UseGuards(PortalAuthGuard, PortalCsrfGuard, PatientOwnershipGuard)
  @ApiOperation({ summary: 'Generate ephemeral signed PDF receipt for patient transaction' })
  receiptPdf(
    @Param('patientId') patientId: string,
    @Param('transactionId') transactionId: string,
    @Req() req: AuthenticatedPortalRequest,
  ) {
    const host = req.get('host') || 'localhost:4100';
    const proto = req.protocol || 'http';
    return this.paymentsService.createReceiptPdfSignedUrl({
      portalUserId: req.portalUser!.sub,
      patientId,
      transactionId,
      publicBaseUrl: `${proto}://${host}/api/v1`,
      meta: {
        ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
        userAgent: req.get('user-agent') || 'unknown',
      },
    });
  }

  @Post('webhooks/razorpay')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verified Razorpay raw-body webhook receiver with async BullMQ processing' })
  handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature: string | undefined,
    @Headers('x-razorpay-event-id') eventId: string | undefined,
    @Body() body: Record<string, any>,
  ) {
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(body || {}));
    return this.paymentsService.handleWebhook({
      rawBody,
      signatureHeader: signature,
      eventIdHeader: eventId,
      payload: body || {},
      meta: {
        ipAddress: req.ip || req.socket?.remoteAddress || 'unknown',
        userAgent: req.get('user-agent') || 'unknown',
      },
    });
  }
}
