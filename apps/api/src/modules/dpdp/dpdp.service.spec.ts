import { ConfigService } from '@nestjs/config';
import { RedisService } from '../../common/redis/redis.service';
import { DpdpService } from './dpdp.service';

describe('DpdpService (Consent Withdrawal, Export, Website-Only Deletion)', () => {
  it('supports consent withdrawal, personal data export, and deletes only website data while preserving HMS records under law', async () => {
    const config = {
      get: jest.fn((_k: string, def?: string) => def),
    } as unknown as ConfigService;
    process.env.SKIP_DB_CONNECT = 'true';
    const redis = new RedisService(config);

    let sessionRevoked = false;
    let linksDeleted = false;
    let userActive = true;
    let anonymizedMobile = '';

    const prisma: any = {
      portalUser: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'pu-1',
          mobileE164: '+919819901001',
          preferredLocale: 'en',
          createdAt: new Date(),
          patientLinks: [],
          consents: [],
          bookingIntents: [],
        }),
        update: jest.fn(async ({ data }: any) => {
          userActive = data.isActive;
          anonymizedMobile = data.mobileE164;
          return { id: 'pu-1', isActive: userActive };
        }),
      },
      patientLink: {
        deleteMany: jest.fn(async () => {
          linksDeleted = true;
          return { count: 1 };
        }),
      },
      consentRecord: {
        create: jest.fn(async ({ data }: any) => ({ id: 'c-1', ...data })),
      },
      dataPrivacyRequest: {
        create: jest.fn(async ({ data }: any) => ({ id: 'dpr-1', ...data })),
      },
      portalSession: {
        updateMany: jest.fn(async () => {
          sessionRevoked = true;
          return { count: 1 };
        }),
      },
      websiteAuditLog: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(async (cb: (tx: any) => Promise<any>) => cb(prisma)),
    };

    const service = new DpdpService(prisma, config, redis);

    const withdrawn = await service.withdrawConsent(
      'pu-1',
      { purpose: 'PORTAL_ACCESS' },
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );
    expect(withdrawn.granted).toBe(false);

    const exported = await service.requestAndGenerateExport(
      'pu-1',
      { notes: 'Unit test export' },
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );
    expect(exported.exportBundle.account.id).toBe('pu-1');

    const deletion = await service.requestDeletion(
      'pu-1',
      {},
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );
    expect(deletion.requestType).toBe('DELETION');
    expect(deletion.scope).toBe('WEBSITE_ONLY');
    expect(deletion.hmsClinicalRecordsRetainedUnderLaw).toBe(true);
    expect(deletion.retentionNotice).toContain('Hospital Management System (HMS)');
    expect(linksDeleted).toBe(true);
    expect(sessionRevoked).toBe(true);
    expect(userActive).toBe(false);
    expect(anonymizedMobile).toContain('erased.local');
  });
});
