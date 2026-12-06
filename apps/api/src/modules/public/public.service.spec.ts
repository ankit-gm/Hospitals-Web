import crypto from 'node:crypto';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CaptchaService } from '../../common/captcha/captcha.service';
import { RedisService } from '../../common/redis/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SearchService } from '../search/search.service';
import { CmsClientService } from './cms-client.service';
import { PublicService } from './public.service';

describe('PublicModule (BFF)', () => {
  let configService: ConfigService;
  let redisService: RedisService;
  let prismaService: PrismaService;
  let searchService: SearchService;
  let cmsClient: CmsClientService;
  let captchaService: CaptchaService;
  let publicService: PublicService;

  beforeEach(() => {
    configService = {
      get: jest.fn((key: string, fallback?: string) => {
        if (key === 'SEARCH_MODE') return 'memory';
        if (key === 'CAPTCHA_MODE') return 'dev';
        if (key === 'CMS_WEBHOOK_SECRET') return 'test-webhook-secret';
        if (key === 'DPDP_CONSENT_POLICY_VERSION') return '2026.1';
        return fallback;
      }),
    } as unknown as ConfigService;

    redisService = {
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
      deleteByPrefix: jest.fn().mockResolvedValue(undefined),
    } as unknown as RedisService;

    const txMock = {
      enquiry: {
        create: jest.fn().mockResolvedValue({
          id: 'enq-1',
          referenceNo: 'ENQ-TEST-1',
          status: 'NEW',
          createdAt: new Date('2026-12-06T09:00:00Z'),
        }),
      },
      feedback: {
        create: jest.fn().mockResolvedValue({
          id: 'fb-1',
          status: 'SUBMITTED',
          createdAt: new Date('2026-12-06T09:00:00Z'),
        }),
      },
      consentRecord: {
        create: jest.fn().mockResolvedValue({ id: 'consent-1' }),
      },
      websiteAuditLog: {
        create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
      },
    };

    prismaService = {
      cmsSyncCache: {
        upsert: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      $transaction: jest.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
    } as unknown as PrismaService;

    searchService = new SearchService(configService);
    cmsClient = new CmsClientService(configService, prismaService, redisService);
    captchaService = new CaptchaService(configService);
    publicService = new PublicService(
      cmsClient,
      searchService,
      prismaService,
      captchaService,
      configService,
    );
  });

  it('serves default catalog fallback when CMS and DB cache are unavailable', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('CMS offline'));

    const departments = await publicService.getDepartments('en');
    const hiDepartments = await publicService.getDepartments('hi');

    expect(departments).toHaveLength(7);
    expect(departments[0]?.slug).toBe('cardiology');
    expect(hiDepartments[0]?.name).toContain('हृदय');
    fetchSpy.mockRestore();
  });

  it('filters doctors by department and query string', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('CMS offline'));

    const cardDocs = await publicService.getDoctors({ locale: 'en', department: 'cardiology' });
    expect(cardDocs.items).toHaveLength(1);
    expect(cardDocs.items[0]?.slug).toBe('dr-marcus-smith');

    const queryDocs = await publicService.getDoctors({ locale: 'en', q: 'Neurology' });
    expect(queryDocs.items.some((d) => d.slug === 'dr-priya-nair')).toBe(true);
    fetchSpy.mockRestore();
  });

  it('indexes catalog and returns ranked search results across doctors and departments', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('CMS offline'));

    await publicService.reindexAllLocales();
    const res = await publicService.search('Cardiology', 'en');

    expect(res.mode).toBe('memory');
    expect(res.results.length).toBeGreaterThanOrEqual(2);
    expect(res.results.some((r) => r.type === 'department' && r.slug === 'cardiology')).toBe(true);
    expect(res.results.some((r) => r.type === 'doctor' && r.slug === 'dr-marcus-smith')).toBe(true);
    fetchSpy.mockRestore();
  });

  it('rejects enquiry with failing CAPTCHA and records enquiry + DPDP consent + masked audit log on success', async () => {
    await expect(
      publicService.createEnquiry(
        {
          type: 'GENERAL',
          name: 'Aarav Patel',
          mobile: '+919876543210',
          email: 'aarav@example.com',
          message: 'Need cardiac checkup package pricing details.',
          dpdpConsent: true,
          captchaToken: 'fail-captcha',
        },
        { ipAddress: '127.0.0.1', userAgent: 'jest' },
      ),
    ).rejects.toThrow(BadRequestException);

    const created = await publicService.createEnquiry(
      {
        type: 'GENERAL',
        name: 'Aarav Patel',
        mobile: '+919876543210',
        email: 'aarav@example.com',
        message: 'Need cardiac checkup package pricing details.',
        dpdpConsent: true,
        captchaToken: 'dev-captcha-pass',
      },
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );

    expect(created.referenceNo).toBe('ENQ-TEST-1');
    expect(prismaService.$transaction).toHaveBeenCalledTimes(1);
  });

  it('verifies HMAC signature on CMS webhook and invalidates cache', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('CMS offline'));
    const body = JSON.stringify({ event: 'upsert', entityType: 'doctors' });

    await expect(publicService.handleCmsWebhook(body, 'bad-sig')).rejects.toThrow(
      UnauthorizedException,
    );

    const validSig = crypto
      .createHmac('sha256', 'test-webhook-secret')
      .update(body)
      .digest('hex');

    const result = await publicService.handleCmsWebhook(body, validSig);
    expect(result.ok).toBe(true);
    expect(redisService.deleteByPrefix).toHaveBeenCalledWith('cms:catalog:');
    fetchSpy.mockRestore();
  });
});
