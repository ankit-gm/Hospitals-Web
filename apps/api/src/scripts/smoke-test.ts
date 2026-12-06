import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';

async function runSmokeTest(): Promise<void> {
  const websiteDbUrl = process.env.WEBSITE_DATABASE_URL;
  const cmsDbUrl = process.env.CMS_DATABASE_URL;
  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';

  if (!websiteDbUrl || !cmsDbUrl) {
    throw new Error('WEBSITE_DATABASE_URL and CMS_DATABASE_URL must be set');
  }

  // 1. Verify website_db + Prisma migrations applied
  const prisma = new PrismaClient();
  await prisma.$connect();
  const tableCountResult = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(*)::bigint AS count
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
  `;
  const websiteTables = Number(tableCountResult[0]?.count ?? 0);
  if (websiteTables < 10) {
    throw new Error(`Expected migrated tables in website_db, found ${websiteTables}`);
  }
  await prisma.$disconnect();

  // 2. Verify cms_db connectivity
  const cmsPrisma = new PrismaClient({ datasources: { db: { url: cmsDbUrl } } });
  await cmsPrisma.$connect();
  await cmsPrisma.$queryRaw`SELECT 1`;
  await cmsPrisma.$disconnect();

  // 3. Verify Redis PING + roundtrip
  const redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
  await redis.connect();
  const pong = await redis.ping();
  if (pong !== 'PONG') {
    throw new Error(`Unexpected Redis PING response: ${pong}`);
  }
  await redis.set('smoke:check', 'ok', 'EX', 10);
  const val = await redis.get('smoke:check');
  if (val !== 'ok') {
    throw new Error('Redis roundtrip check failed');
  }
  await redis.quit();

  // 4. Optional Meilisearch / MinIO probe
  const meiliHost = process.env.MEILI_HOST;
  let meiliStatus = 'skipped (memory fallback)';
  if (meiliHost && process.env.SEARCH_MODE === 'meilisearch') {
    const res = await fetch(`${meiliHost}/health`);
    meiliStatus = res.ok ? 'healthy' : `unhealthy (${res.status})`;
  }

  console.log(
    JSON.stringify({
      status: 'smoke_passed',
      websiteDbTables: websiteTables,
      cmsDb: 'connected',
      redis: 'PONG',
      meilisearch: meiliStatus,
    }),
  );
}

runSmokeTest().catch((err) => {
  console.error('Smoke test failed:', err);
  process.exit(1);
});
