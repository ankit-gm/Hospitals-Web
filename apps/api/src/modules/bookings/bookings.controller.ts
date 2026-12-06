import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import {
  BookingOtpRequestSchema,
  BookingOtpVerifySchema,
  CancelBookingSchema,
  CreateBookingSchema,
  CreateSlotLockSchema,
  ReleaseSlotLockSchema,
  RescheduleBookingSchema,
} from '@hospital-website/shared';
import { BookingsService } from './bookings.service';

@ApiTags('Bookings')
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Get('slots')
  @ApiOperation({ summary: 'Get real-time available slots from HMS excluding active Redis locks' })
  getSlots(
    @Query('doctorId') doctorId: string,
    @Query('date') date: string,
    @Query('branchId') branchId?: string,
  ) {
    if (!doctorId || !date) {
      throw new BadRequestException('doctorId and date (YYYY-MM-DD) are required');
    }
    return this.bookingsService.getDoctorSlots(doctorId, date, branchId);
  }

  @Post('locks')
  @ApiOperation({ summary: 'Atomically acquire a 5-minute Redis slot lock' })
  acquireLock(@Body() body: unknown) {
    const parsed = CreateSlotLockSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.bookingsService.acquireSlotLock(parsed.data);
  }

  @Delete('locks/:lockToken')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Atomically release a Redis slot lock via Lua owner check' })
  async releaseLock(@Param('lockToken') lockToken: string, @Body() body: unknown) {
    const parsed = ReleaseSlotLockSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException('ownerToken is required');
    }
    await this.bookingsService.releaseSlotLock(lockToken, parsed.data.ownerToken);
  }

  @Post('otp/request')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Send mobile verification OTP before patient lookup or booking' })
  requestOtp(@Body() body: unknown, @Req() req: Request) {
    const parsed = BookingOtpRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.bookingsService.requestBookingOtp(
      parsed.data,
      req.ip || req.socket.remoteAddress || 'unknown',
    );
  }

  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Verify mobile OTP and issue short-lived booking OTP token' })
  verifyOtp(@Body() body: unknown) {
    const parsed = BookingOtpVerifySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.bookingsService.verifyBookingOtp(parsed.data);
  }

  @Post()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Confirm idempotent appointment booking via HmsAdapter' })
  createBooking(
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: Request,
  ) {
    const parsed = CreateBookingSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.bookingsService.createBooking(parsed.data, idempotencyKey, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.headers['user-agent'] || 'unknown',
    });
  }

  @Put(':bookingId/reschedule')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({ summary: 'Reschedule booking in HMS and reschedule BullMQ reminders' })
  rescheduleBooking(
    @Param('bookingId') bookingId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: Request,
  ) {
    const parsed = RescheduleBookingSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.bookingsService.rescheduleBooking(bookingId, parsed.data, idempotencyKey, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.headers['user-agent'] || 'unknown',
    });
  }

  @Patch(':bookingId/cancel')
  @ApiOperation({ summary: 'Cancel booking in HMS and cancel pending BullMQ reminders' })
  cancelBooking(
    @Param('bookingId') bookingId: string,
    @Body() body: unknown,
    @Req() req: Request,
  ) {
    const parsed = CancelBookingSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.bookingsService.cancelBooking(bookingId, parsed.data, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.headers['user-agent'] || 'unknown',
    });
  }
}
