import crypto from 'node:crypto';
import {
  Injectable,
  NotFoundException,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CreateEnquiryInput,
  CreateFeedbackInput,
  DEFAULT_LOCALE,
  DpdpPurpose,
  maskMobile,
  PublicSearchResultDto,
  SUPPORTED_LOCALES,
  SupportedLocale,
} from '@hospital-website/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { CaptchaService } from '../../common/captcha/captcha.service';
import { IndexedSearchDocument, SearchService } from '../search/search.service';
import { CmsClientService } from './cms-client.service';
import { PublicCatalogSnapshot } from './default-catalog';

@Injectable()
export class PublicService implements OnModuleInit {
  constructor(
    private readonly cmsClient: CmsClientService,
    private readonly searchService: SearchService,
    private readonly prisma: PrismaService,
    private readonly captchaService: CaptchaService,
    private readonly configService: ConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.reindexAllLocales();
  }

  normalizeLocale(locale?: string): SupportedLocale {
    if (locale === 'hi') return 'hi';
    return DEFAULT_LOCALE;
  }

  async reindexAllLocales(): Promise<void> {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = await this.cmsClient.getCatalog(locale);
      await this.indexSnapshot(locale, catalog);
    }
  }

  private async indexSnapshot(
    locale: SupportedLocale,
    catalog: PublicCatalogSnapshot,
  ): Promise<void> {
    const docs: IndexedSearchDocument[] = [
      ...catalog.doctors.map((d) => ({
        id: d.id,
        locale,
        type: 'doctor' as const,
        slug: d.slug,
        title: d.fullName,
        subtitle: `${d.specialization} · ${d.departmentName}`,
        keywords: `${d.qualification} ${d.designation} ${d.languagesSpoken}`,
        href: `/${locale}/doctors/${d.slug}`,
      })),
      ...catalog.departments.map((dept) => ({
        id: dept.id,
        locale,
        type: 'department' as const,
        slug: dept.slug,
        title: dept.name,
        subtitle: dept.summary,
        keywords: `${dept.code} ${dept.conditionsTreated ?? ''}`,
        href: `/${locale}/departments/${dept.slug}`,
      })),
      ...catalog.services.map((svc) => ({
        id: svc.id,
        locale,
        type: 'service' as const,
        slug: svc.slug,
        title: svc.title,
        subtitle: svc.summary,
        keywords: svc.category,
        href: `/${locale}/services`,
      })),
      ...catalog.packages.map((pkg) => ({
        id: pkg.id,
        locale,
        type: 'package' as const,
        slug: pkg.slug,
        title: pkg.title,
        subtitle: pkg.description,
        keywords: `${pkg.testsIncluded} ${pkg.idealFor}`,
        href: `/${locale}/packages`,
      })),
      ...catalog.faqs.map((faq) => ({
        id: faq.id,
        locale,
        type: 'faq' as const,
        slug: faq.id,
        title: faq.question,
        subtitle: faq.answer,
        keywords: faq.category,
        href: `/${locale}/privacy`,
      })),
      ...catalog.blogs.map((blog) => ({
        id: blog.id,
        locale,
        type: 'blog' as const,
        slug: blog.slug,
        title: blog.title,
        subtitle: blog.excerpt,
        keywords: blog.category,
        href: `/${locale}/blog/${blog.slug}`,
      })),
    ];

    await this.searchService.indexLocaleDocuments(locale, docs);
  }

  async getHospital(locale?: string) {
    const loc = this.normalizeLocale(locale);
    const catalog = await this.cmsClient.getCatalog(loc);
    return catalog.hospital;
  }

  async getDepartments(locale?: string) {
    const loc = this.normalizeLocale(locale);
    const catalog = await this.cmsClient.getCatalog(loc);
    return catalog.departments;
  }

  async getDepartmentBySlug(slug: string, locale?: string) {
    const loc = this.normalizeLocale(locale);
    const catalog = await this.cmsClient.getCatalog(loc);
    const department = catalog.departments.find((d) => d.slug === slug);
    if (!department) {
      throw new NotFoundException(`Department '${slug}' not found`);
    }
    const doctors = catalog.doctors.filter((doc) => doc.departmentSlug === slug);
    return { department, doctors };
  }

  async getDoctors(params: {
    locale?: string;
    department?: string;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    const loc = this.normalizeLocale(params.locale);
    const catalog = await this.cmsClient.getCatalog(loc);
    let items = catalog.doctors;

    if (params.department) {
      items = items.filter((d) => d.departmentSlug === params.department);
    }

    if (params.q && params.q.trim().length > 0) {
      const needle = params.q.trim().toLowerCase();
      items = items.filter((d) =>
        `${d.fullName} ${d.specialization} ${d.departmentName} ${d.qualification}`
          .toLowerCase()
          .includes(needle),
      );
    }

    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(Math.max(1, Number(params.limit) || 20), 50);
    const start = (page - 1) * limit;

    return {
      items: items.slice(start, start + limit),
      total: items.length,
      page,
      limit,
    };
  }

  async getDoctorBySlug(slug: string, locale?: string) {
    const loc = this.normalizeLocale(locale);
    const catalog = await this.cmsClient.getCatalog(loc);
    const doctor = catalog.doctors.find((d) => d.slug === slug);
    if (!doctor) {
      throw new NotFoundException(`Doctor '${slug}' not found`);
    }
    return doctor;
  }

  async getServices(locale?: string) {
    const loc = this.normalizeLocale(locale);
    return (await this.cmsClient.getCatalog(loc)).services;
  }

  async getPackages(locale?: string) {
    const loc = this.normalizeLocale(locale);
    return (await this.cmsClient.getCatalog(loc)).packages;
  }

  async getBlogs(locale?: string) {
    const loc = this.normalizeLocale(locale);
    return (await this.cmsClient.getCatalog(loc)).blogs;
  }

  async getBlogBySlug(slug: string, locale?: string) {
    const loc = this.normalizeLocale(locale);
    const blog = (await this.cmsClient.getCatalog(loc)).blogs.find((b) => b.slug === slug);
    if (!blog) {
      throw new NotFoundException(`Article '${slug}' not found`);
    }
    return blog;
  }

  async getFaqs(locale?: string) {
    const loc = this.normalizeLocale(locale);
    return (await this.cmsClient.getCatalog(loc)).faqs;
  }

  async getCareers(locale?: string) {
    const loc = this.normalizeLocale(locale);
    return (await this.cmsClient.getCatalog(loc)).careers;
  }

  async getGallery(locale?: string) {
    const loc = this.normalizeLocale(locale);
    return (await this.cmsClient.getCatalog(loc)).gallery;
  }

  async getInsuranceTpas(locale?: string) {
    const loc = this.normalizeLocale(locale);
    return (await this.cmsClient.getCatalog(loc)).insuranceTpas;
  }

  async search(query: string, locale?: string, type = 'all'): Promise<{
    mode: 'meilisearch' | 'memory';
    results: PublicSearchResultDto[];
  }> {
    const loc = this.normalizeLocale(locale);
    const results = await this.searchService.search(query, loc, type);
    return {
      mode: this.searchService.getMode(),
      results,
    };
  }

  async createEnquiry(
    input: CreateEnquiryInput,
    meta: { ipAddress: string; userAgent: string },
  ) {
    await this.captchaService.verify(input.captchaToken, meta.ipAddress);

    const policyVersion = this.configService.get<string>('DPDP_CONSENT_POLICY_VERSION', '2026.1');
    const referenceNo = `ENQ-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;
    const subjectHash = crypto
      .createHash('sha256')
      .update(input.mobile)
      .digest('hex');

    const enquiry = await this.prisma.$transaction(async (tx) => {
      const created = await tx.enquiry.create({
        data: {
          referenceNo,
          type: input.type,
          name: input.name,
          mobileE164: input.mobile,
          email: input.email || null,
          departmentSlug: input.departmentSlug || null,
          message: input.message,
          dpdpConsent: input.dpdpConsent,
          consentVersion: policyVersion,
        },
      });

      await tx.consentRecord.create({
        data: {
          subjectHash,
          purpose: DpdpPurpose.ENQUIRY,
          policyVersion,
          granted: true,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      await tx.websiteAuditLog.create({
        data: {
          actorId: subjectHash.slice(0, 16),
          actorType: 'ANON',
          action: 'ENQUIRY_SUBMIT',
          resourceType: 'Enquiry',
          resourceId: created.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            referenceNo,
            type: input.type,
            mobileMasked: maskMobile(input.mobile),
          },
        },
      });

      return created;
    });

    return {
      id: enquiry.id,
      referenceNo: enquiry.referenceNo,
      status: enquiry.status,
      createdAt: enquiry.createdAt,
    };
  }

  async createFeedback(
    input: CreateFeedbackInput,
    meta: { ipAddress: string; userAgent: string },
  ) {
    await this.captchaService.verify(input.captchaToken, meta.ipAddress);

    const policyVersion = this.configService.get<string>('DPDP_CONSENT_POLICY_VERSION', '2026.1');
    const subjectHash = crypto
      .createHash('sha256')
      .update(`${meta.ipAddress}:${meta.userAgent}`)
      .digest('hex');

    const feedback = await this.prisma.$transaction(async (tx) => {
      const created = await tx.feedback.create({
        data: {
          rating: input.rating,
          departmentSlug: input.departmentSlug || null,
          hmsDoctorId: input.doctorId || null,
          comment: input.comment || null,
          dpdpConsent: input.dpdpConsent,
        },
      });

      await tx.consentRecord.create({
        data: {
          subjectHash,
          purpose: DpdpPurpose.FEEDBACK,
          policyVersion,
          granted: true,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      await tx.websiteAuditLog.create({
        data: {
          actorId: 'visitor',
          actorType: 'ANON',
          action: 'FEEDBACK_SUBMIT',
          resourceType: 'Feedback',
          resourceId: created.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { rating: input.rating, departmentSlug: input.departmentSlug ?? null },
        },
      });

      return created;
    });

    return {
      id: feedback.id,
      status: feedback.status,
      createdAt: feedback.createdAt,
    };
  }

  async handleCmsWebhook(rawBody: string, signatureHeader?: string) {
    const secret = this.configService.get<string>(
      'CMS_WEBHOOK_SECRET',
      'dev-cms-webhook-secret-change-me',
    );
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

    if (
      !signatureHeader ||
      signatureHeader.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(signatureHeader), Buffer.from(expected))
    ) {
      throw new UnauthorizedException('Invalid CMS webhook signature');
    }

    await this.cmsClient.invalidateAll();
    await this.reindexAllLocales();
    return { ok: true, reindexedLocales: SUPPORTED_LOCALES };
  }
}
