import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import {
  HospitalPublicSettings,
  PublicBlogDto,
  PublicCareerDto,
  PublicDepartmentDto,
  PublicDoctorDto,
  PublicFaqDto,
  PublicGalleryItemDto,
  PublicHealthPackageDto,
  PublicInsuranceTpaDto,
  PublicServiceDto,
  SupportedLocale,
} from '@hospital-website/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { getDefaultCatalog, PublicCatalogSnapshot } from './default-catalog';

interface PayloadListResponse<T> {
  docs?: T[];
}

function extractLexicalText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const record = node as Record<string, unknown>;
  if (typeof record.text === 'string') return record.text;
  if (Array.isArray(record.children)) {
    return record.children.map(extractLexicalText).filter(Boolean).join(' ');
  }
  if (record.root) {
    return extractLexicalText(record.root);
  }
  return '';
}

@Injectable()
export class CmsClientService {
  private readonly logger = new Logger(CmsClientService.name);
  private readonly CACHE_TTL_SECONDS = 300;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async getCatalog(locale: SupportedLocale): Promise<PublicCatalogSnapshot> {
    const cacheKey = `cms:catalog:${locale}`;
    const cached = await this.redis.getJson<PublicCatalogSnapshot>(cacheKey);
    if (cached) {
      return cached;
    }

    const fallback = getDefaultCatalog(locale);
    const cmsUrl = this.configService.get<string>('CMS_URL', 'http://localhost:3200');

    try {
      const liveSnapshot = await this.fetchLiveFromCms(cmsUrl, locale, fallback);
      await this.redis.setJson(cacheKey, liveSnapshot, this.CACHE_TTL_SECONDS);
      await this.persistStaleSnapshot(locale, liveSnapshot);
      return liveSnapshot;
    } catch (err) {
      this.logger.warn(
        `CMS unavailable (${(err as Error).message}); serving stale PostgreSQL/default cache`,
      );
      const stale = await this.loadStaleSnapshot(locale);
      if (stale) {
        await this.redis.setJson(cacheKey, stale, 60);
        return stale;
      }
      return fallback;
    }
  }

  async invalidateAll(): Promise<void> {
    await this.redis.deleteByPrefix('cms:catalog:');
  }

  private async fetchJson<T>(url: string): Promise<T> {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      throw new Error(`CMS HTTP ${res.status} on ${url}`);
    }
    return (await res.json()) as T;
  }

  private async fetchLiveFromCms(
    cmsUrl: string,
    locale: SupportedLocale,
    fallback: PublicCatalogSnapshot,
  ): Promise<PublicCatalogSnapshot> {
    const qs = `locale=${locale}&depth=1&limit=100`;
    const [
      settingsRaw,
      deptsRaw,
      doctorsRaw,
      servicesRaw,
      packagesRaw,
      blogsRaw,
      faqsRaw,
      careersRaw,
      galleryRaw,
      tpasRaw,
    ] = await Promise.all([
      this.fetchJson<Record<string, unknown>>(`${cmsUrl}/api/globals/hospital-settings?locale=${locale}`),
      this.fetchJson<PayloadListResponse<Record<string, unknown>>>(`${cmsUrl}/api/departments?${qs}&sort=displayOrder`),
      this.fetchJson<PayloadListResponse<Record<string, unknown>>>(`${cmsUrl}/api/doctors?${qs}`),
      this.fetchJson<PayloadListResponse<Record<string, unknown>>>(`${cmsUrl}/api/services?${qs}`),
      this.fetchJson<PayloadListResponse<Record<string, unknown>>>(`${cmsUrl}/api/health-packages?${qs}`),
      this.fetchJson<PayloadListResponse<Record<string, unknown>>>(`${cmsUrl}/api/blogs?${qs}`),
      this.fetchJson<PayloadListResponse<Record<string, unknown>>>(`${cmsUrl}/api/faqs?${qs}&sort=sortOrder`),
      this.fetchJson<PayloadListResponse<Record<string, unknown>>>(`${cmsUrl}/api/careers?${qs}`),
      this.fetchJson<PayloadListResponse<Record<string, unknown>>>(`${cmsUrl}/api/gallery-items?${qs}&sort=sortOrder`),
      this.fetchJson<PayloadListResponse<Record<string, unknown>>>(`${cmsUrl}/api/insurance-tpas?${qs}`),
    ]);

    const hospital: HospitalPublicSettings = {
      hospitalName: String(settingsRaw.hospitalName ?? fallback.hospital.hospitalName),
      tagline: String(settingsRaw.tagline ?? fallback.hospital.tagline),
      city: String(settingsRaw.city ?? fallback.hospital.city),
      emergencyHelpline: String(settingsRaw.emergencyHelpline ?? fallback.hospital.emergencyHelpline),
      ambulanceHelpline: String(settingsRaw.ambulanceHelpline ?? fallback.hospital.ambulanceHelpline),
      email: String(settingsRaw.email ?? fallback.hospital.email),
      address: String(settingsRaw.address ?? fallback.hospital.address),
      accreditationText: (settingsRaw.accreditationText as string | null | undefined) ?? null,
      aboutSummary: String(settingsRaw.aboutSummary ?? fallback.hospital.aboutSummary),
      mission: String(settingsRaw.mission ?? fallback.hospital.mission),
      vision: String(settingsRaw.vision ?? fallback.hospital.vision),
      privacyPolicyVersion: String(settingsRaw.privacyPolicyVersion ?? fallback.hospital.privacyPolicyVersion),
      privacyPolicySummary: String(settingsRaw.privacyPolicySummary ?? fallback.hospital.privacyPolicySummary),
    };

    const departments: PublicDepartmentDto[] = (deptsRaw.docs ?? []).map((d) => ({
      id: String(d.id),
      hmsDepartmentId: String(d.hmsDepartmentId ?? d.id),
      code: String(d.code ?? ''),
      slug: String(d.slug ?? ''),
      name: String(d.name ?? ''),
      summary: String(d.summary ?? ''),
      conditionsTreated: d.conditionsTreated ? String(d.conditionsTreated) : undefined,
      isFeatured: Boolean(d.isFeatured),
      displayOrder: Number(d.displayOrder ?? 0),
    }));

    const doctors: PublicDoctorDto[] = (doctorsRaw.docs ?? []).map((doc) => {
      const dept = (doc.department && typeof doc.department === 'object'
        ? doc.department
        : {}) as Record<string, unknown>;
      return {
        id: String(doc.id),
        hmsDoctorId: String(doc.hmsDoctorId ?? doc.id),
        slug: String(doc.slug ?? ''),
        fullName: String(doc.fullName ?? ''),
        designation: String(doc.designation ?? ''),
        specialization: String(doc.specialization ?? ''),
        qualification: String(doc.qualification ?? ''),
        experienceYears: Number(doc.experienceYears ?? 0),
        consultationFeeInr: Number(doc.consultationFeeInr ?? 0),
        languagesSpoken: String(doc.languagesSpoken ?? ''),
        timingsSummary: String(doc.timingsSummary ?? ''),
        bioText: extractLexicalText(doc.bio),
        departmentId: String(dept.id ?? ''),
        departmentSlug: String(dept.slug ?? ''),
        departmentName: String(dept.name ?? ''),
        isFeatured: Boolean(doc.isFeatured),
      };
    });

    const services: PublicServiceDto[] = (servicesRaw.docs ?? []).map((s) => {
      const dept = (s.department && typeof s.department === 'object'
        ? s.department
        : {}) as Record<string, unknown>;
      return {
        id: String(s.id),
        slug: String(s.slug ?? ''),
        title: String(s.title ?? ''),
        category: String(s.category ?? ''),
        summary: String(s.summary ?? ''),
        isEmergency: Boolean(s.isEmergency),
        departmentSlug: dept.slug ? String(dept.slug) : undefined,
      };
    });

    const packages: PublicHealthPackageDto[] = (packagesRaw.docs ?? []).map((p) => ({
      id: String(p.id),
      slug: String(p.slug ?? ''),
      title: String(p.title ?? ''),
      description: String(p.description ?? ''),
      priceInr: Number(p.priceInr ?? 0),
      discountedPriceInr: p.discountedPriceInr ? Number(p.discountedPriceInr) : undefined,
      testsIncluded: String(p.testsIncluded ?? ''),
      idealFor: String(p.idealFor ?? ''),
    }));

    const blogs: PublicBlogDto[] = (blogsRaw.docs ?? []).map((b) => ({
      id: String(b.id),
      slug: String(b.slug ?? ''),
      title: String(b.title ?? ''),
      excerpt: String(b.excerpt ?? ''),
      contentText: extractLexicalText(b.content),
      authorName: String(b.authorName ?? 'Apollo Memorial Editorial Team'),
      category: String(b.category ?? 'Health'),
      publishedAt: String(b.publishedAt ?? new Date().toISOString()),
    }));

    const faqs: PublicFaqDto[] = (faqsRaw.docs ?? []).map((f) => ({
      id: String(f.id),
      question: String(f.question ?? ''),
      answer: String(f.answer ?? ''),
      category: String(f.category ?? 'General'),
      sortOrder: Number(f.sortOrder ?? 0),
    }));

    const careers: PublicCareerDto[] = (careersRaw.docs ?? []).map((c) => ({
      id: String(c.id),
      slug: String(c.slug ?? ''),
      title: String(c.title ?? ''),
      departmentName: String(c.departmentName ?? ''),
      location: String(c.location ?? ''),
      employmentType: (c.employmentType as PublicCareerDto['employmentType']) ?? 'FULL_TIME',
      experienceRequired: String(c.experienceRequired ?? ''),
      description: String(c.description ?? ''),
    }));

    const gallery: PublicGalleryItemDto[] = (galleryRaw.docs ?? []).map((g) => ({
      id: String(g.id),
      title: String(g.title ?? ''),
      caption: String(g.caption ?? ''),
      category: String(g.category ?? 'Campus'),
      imageUrl: String(g.imageUrl ?? '/images/gallery-ot.svg'),
      sortOrder: Number(g.sortOrder ?? 0),
    }));

    const insuranceTpas: PublicInsuranceTpaDto[] = (tpasRaw.docs ?? []).map((t) => ({
      id: String(t.id),
      name: String(t.name ?? ''),
      tpaCode: String(t.tpaCode ?? ''),
      partnerType: (t.partnerType as PublicInsuranceTpaDto['partnerType']) ?? 'TPA',
      cashlessAvailable: Boolean(t.cashlessAvailable ?? true),
      helplinePhone: t.helplinePhone ? String(t.helplinePhone) : undefined,
    }));

    return {
      hospital,
      departments: departments.length > 0 ? departments : fallback.departments,
      doctors: doctors.length > 0 ? doctors : fallback.doctors,
      services: services.length > 0 ? services : fallback.services,
      packages: packages.length > 0 ? packages : fallback.packages,
      blogs: blogs.length > 0 ? blogs : fallback.blogs,
      faqs: faqs.length > 0 ? faqs : fallback.faqs,
      careers: careers.length > 0 ? careers : fallback.careers,
      gallery: gallery.length > 0 ? gallery : fallback.gallery,
      insuranceTpas: insuranceTpas.length > 0 ? insuranceTpas : fallback.insuranceTpas,
    };
  }

  private async persistStaleSnapshot(
    locale: SupportedLocale,
    snapshot: PublicCatalogSnapshot,
  ): Promise<void> {
    if (process.env.SKIP_DB_CONNECT === 'true') return;
    try {
      await this.prisma.cmsSyncCache.upsert({
        where: {
          entityType_cmsId_locale: {
            entityType: 'CATALOG_SNAPSHOT',
            cmsId: 'default',
            locale,
          },
        },
        update: {
          payload: snapshot as unknown as Prisma.InputJsonValue,
          etag: new Date().toISOString(),
          syncedAt: new Date(),
        },
        create: {
          entityType: 'CATALOG_SNAPSHOT',
          cmsId: 'default',
          slug: `catalog-${locale}`,
          locale,
          payload: snapshot as unknown as Prisma.InputJsonValue,
          etag: new Date().toISOString(),
        },
      });
    } catch (err) {
      this.logger.warn(`Failed to persist stale CMS snapshot: ${(err as Error).message}`);
    }
  }

  private async loadStaleSnapshot(locale: SupportedLocale): Promise<PublicCatalogSnapshot | null> {
    if (process.env.SKIP_DB_CONNECT === 'true') return null;
    try {
      const record = await this.prisma.cmsSyncCache.findUnique({
        where: {
          entityType_cmsId_locale: {
            entityType: 'CATALOG_SNAPSHOT',
            cmsId: 'default',
            locale,
          },
        },
      });
      return record ? (record.payload as unknown as PublicCatalogSnapshot) : null;
    } catch {
      return null;
    }
  }
}
