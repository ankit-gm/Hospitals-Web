import crypto from 'node:crypto';

const base = 'http://127.0.0.1:4100/api/v1';
const meiliHost = 'http://127.0.0.1:7700';
const meiliKey = process.env.MEILI_MASTER_KEY || '';
const cmsWebhookSecret = process.env.CMS_WEBHOOK_SECRET || 'ci-cms-webhook-secret-123456';

try {
  // 1. Trigger signed CMS webhook -> Meilisearch sync
  const webhookBody = JSON.stringify({
    event: 'upsert',
    entityType: 'departments',
    id: 'ci-sync',
    slug: 'cardiology',
    timestamp: new Date().toISOString(),
  });
  const sig = crypto.createHmac('sha256', cmsWebhookSecret).update(webhookBody).digest('hex');
  const webhookRes = await fetch(`${base}/public/cms-webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cms-signature': sig },
    body: webhookBody,
  });
  if (!webhookRes.ok) {
    throw new Error(`cms-webhook failed: HTTP ${webhookRes.status} ${await webhookRes.text()}`);
  }
  console.log('Signed CMS webhook synced:', await webhookRes.json());

  // Allow Meilisearch background task queue to finish indexing
  await new Promise((r) => setTimeout(r, 2000));

  // 2. Verify search endpoint + Meilisearch index stats
  const searchRes = await fetch(`${base}/public/search?q=cardiology&locale=en`);
  if (!searchRes.ok) {
    throw new Error(`public/search failed: HTTP ${searchRes.status} ${await searchRes.text()}`);
  }
  const searchData = await searchRes.json();
  console.log('Public search verified:', { count: Array.isArray(searchData) ? searchData.length : searchData?.hits?.length ?? 'ok' });

  const statsRes = await fetch(`${meiliHost}/indexes/hospital_catalog_en/stats`, {
    headers: { Authorization: `Bearer ${meiliKey}` },
  });
  if (!statsRes.ok) {
    throw new Error(`Meilisearch stats failed: HTTP ${statsRes.status} ${await statsRes.text()}`);
  }
  const stats = await statsRes.json();
  if (!stats.numberOfDocuments || stats.numberOfDocuments < 1) {
    throw new Error(`Expected indexed docs > 0 in hospital_catalog_en, got ${JSON.stringify(stats)}`);
  }
  console.log('Meilisearch hospital_catalog_en stats verified:', stats);

  // 3. Verify MinIO S3 signed URL generation, download, and tampered rejection
  const reqOtp = await fetch(`${base}/auth/otp/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mobile: '+919819901001', captchaToken: 'dev-sandbox-pass' }),
  });
  if (!reqOtp.ok) {
    throw new Error(`OTP request failed: HTTP ${reqOtp.status} ${await reqOtp.text()}`);
  }

  const verOtp = await fetch(`${base}/auth/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mobile: '+919819901001', otp: '123456', dpdpConsent: true }),
  });
  if (!verOtp.ok) {
    throw new Error(`OTP verify failed: HTTP ${verOtp.status} ${await verOtp.text()}`);
  }

  const setCookies = verOtp.headers.getSetCookie();
  const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
  const { csrfToken } = await verOtp.json();

  const pdfMeta = await fetch(`${base}/portal/patients/mock-pat-john/reports/pdf`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookieHeader,
      'x-csrf-token': csrfToken,
    },
    body: JSON.stringify({ type: 'lab', recordId: 'lab-mock-pat-john-1' }),
  });
  if (!pdfMeta.ok) {
    throw new Error(`PDF meta request failed: HTTP ${pdfMeta.status} ${await pdfMeta.text()}`);
  }

  const body = await pdfMeta.json();
  if (body.storageBackend !== 's3' || !String(body.signedUrl).startsWith('http://localhost:9000/')) {
    throw new Error(`Expected S3/MinIO signedUrl, got: ${JSON.stringify(body)}`);
  }

  const pdfRes = await fetch(body.signedUrl);
  if (!pdfRes.ok) {
    throw new Error(`MinIO GET failed: HTTP ${pdfRes.status} ${await pdfRes.text()}`);
  }

  const pdfText = Buffer.from(await pdfRes.arrayBuffer()).subarray(0, 5).toString('utf8');
  if (pdfText !== '%PDF-') {
    throw new Error(`Expected %PDF- header from MinIO, got: ${pdfText}`);
  }

  const tampered = await fetch(`${body.signedUrl}0`);
  if (tampered.status !== 403) {
    throw new Error(`Expected tampered MinIO signature 403, got: ${tampered.status}`);
  }

  console.log('MinIO S3 signed URL verified:', {
    storageBackend: body.storageBackend,
    expiresInSeconds: body.expiresInSeconds,
    status: pdfRes.status,
  });
} catch (err) {
  const msg = String(err?.stack || err?.message || err).replace(/\s+/g, ' ').slice(0, 900);
  console.log(`::error::[ci-verify-compose] ${msg}`);
  process.exit(1);
}
