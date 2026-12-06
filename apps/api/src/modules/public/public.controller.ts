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
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CreateEnquirySchema, CreateFeedbackSchema } from '@hospital-website/shared';
import { PublicService } from './public.service';

@ApiTags('Public')
@Controller('public')
export class PublicController {
  constructor(private readonly publicService: PublicService) {}

  @Get('hospital')
  @ApiOperation({ summary: 'Get hospital public settings, emergency helplines, and policy metadata' })
  getHospital(@Query('locale') locale?: string) {
    return this.publicService.getHospital(locale);
  }

  @Get('departments')
  @ApiOperation({ summary: 'List published hospital departments' })
  getDepartments(@Query('locale') locale?: string) {
    return this.publicService.getDepartments(locale);
  }

  @Get('departments/:slug')
  @ApiOperation({ summary: 'Get department details and associated doctors' })
  getDepartmentBySlug(@Param('slug') slug: string, @Query('locale') locale?: string) {
    return this.publicService.getDepartmentBySlug(slug, locale);
  }

  @Get('doctors')
  @ApiOperation({ summary: 'Search and filter doctors by department or query' })
  getDoctors(
    @Query('locale') locale?: string,
    @Query('department') department?: string,
    @Query('q') q?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.publicService.getDoctors({ locale, department, q, page, limit });
  }

  @Get('doctors/:slug')
  @ApiOperation({ summary: 'Get doctor public profile' })
  getDoctorBySlug(@Param('slug') slug: string, @Query('locale') locale?: string) {
    return this.publicService.getDoctorBySlug(slug, locale);
  }

  @Get('services')
  @ApiOperation({ summary: 'List clinical & diagnostic services' })
  getServices(@Query('locale') locale?: string) {
    return this.publicService.getServices(locale);
  }

  @Get('packages')
  @ApiOperation({ summary: 'List preventive health check-up packages' })
  getPackages(@Query('locale') locale?: string) {
    return this.publicService.getPackages(locale);
  }

  @Get('blogs')
  @ApiOperation({ summary: 'List published health articles' })
  getBlogs(@Query('locale') locale?: string) {
    return this.publicService.getBlogs(locale);
  }

  @Get('blogs/:slug')
  @ApiOperation({ summary: 'Get health article detail' })
  getBlogBySlug(@Param('slug') slug: string, @Query('locale') locale?: string) {
    return this.publicService.getBlogBySlug(slug, locale);
  }

  @Get('faqs')
  @ApiOperation({ summary: 'List frequently asked questions' })
  getFaqs(@Query('locale') locale?: string) {
    return this.publicService.getFaqs(locale);
  }

  @Get('careers')
  @ApiOperation({ summary: 'List open hospital career roles' })
  getCareers(@Query('locale') locale?: string) {
    return this.publicService.getCareers(locale);
  }

  @Get('gallery')
  @ApiOperation({ summary: 'List hospital campus and facility gallery items' })
  getGallery(@Query('locale') locale?: string) {
    return this.publicService.getGallery(locale);
  }

  @Get('insurance-tpa')
  @ApiOperation({ summary: 'List empaneled TPAs and insurance partners' })
  getInsuranceTpas(@Query('locale') locale?: string) {
    return this.publicService.getInsuranceTpas(locale);
  }

  @Get('search')
  @ApiOperation({ summary: 'Search doctors, departments, services, packages, blogs, and FAQs' })
  search(
    @Query('q') q = '',
    @Query('locale') locale?: string,
    @Query('type') type = 'all',
  ) {
    return this.publicService.search(q, locale, type);
  }

  @Post('enquiries')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Submit a public enquiry with CAPTCHA and DPDP consent' })
  createEnquiry(@Body() body: unknown, @Req() req: Request) {
    const parsed = CreateEnquirySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.publicService.createEnquiry(parsed.data, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.headers['user-agent'] || 'unknown',
    });
  }

  @Post('feedback')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Submit patient or visitor feedback with CAPTCHA and DPDP consent' })
  createFeedback(@Body() body: unknown, @Req() req: Request) {
    const parsed = CreateFeedbackSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.publicService.createFeedback(parsed.data, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.headers['user-agent'] || 'unknown',
    });
  }

  @Post('cms-webhook')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Receive Payload CMS publish/delete webhook to invalidate cache & reindex search' })
  handleCmsWebhook(
    @Body() body: Record<string, unknown>,
    @Headers('x-cms-signature') signature?: string,
  ) {
    return this.publicService.handleCmsWebhook(JSON.stringify(body), signature);
  }
}
