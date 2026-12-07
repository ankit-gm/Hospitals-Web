import crypto from 'node:crypto';

const endpoint = (process.env.S3_ENDPOINT || 'http://minio:9000').replace(/\/+$/, '');
const region = process.env.S3_REGION || 'ap-south-1';
const accessKey = process.env.S3_ACCESS_KEY || 'minio_dev_admin';
const secretKey = process.env.S3_SECRET_KEY || 'minio_dev_secret_123';
const mediaBucket = process.env.S3_MEDIA_BUCKET || 'hospital-media';
const reportsBucket = process.env.S3_REPORTS_BUCKET || 'hospital-reports';

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

async function signedRequest(method, path, body = '') {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const url = new URL(`${endpoint}${path}`);
  const payloadHash = sha256Hex(body);
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const canonicalHeaders =
    `host:${url.host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    method,
    url.pathname,
    url.searchParams.toString(),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(url.toString(), {
    method,
    headers: {
      Host: url.host,
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      Authorization: authorization,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body || undefined,
  });
}

async function waitForMinio() {
  for (let i = 0; i < 30; i += 1) {
    try {
      const res = await fetch(`${endpoint}/minio/health/live`, {
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`MinIO not reachable at ${endpoint}`);
}

await waitForMinio();

for (const bucket of [mediaBucket, reportsBucket]) {
  const res = await signedRequest('PUT', `/${encodeURIComponent(bucket)}`);
  if (!res.ok && res.status !== 409) {
    throw new Error(`Failed creating bucket ${bucket}: HTTP ${res.status} ${await res.text()}`);
  }
  console.log(`Bucket ready: ${bucket} (status=${res.status})`);
}

const publicReadPolicy = JSON.stringify({
  Version: '2012-10-17',
  Statement: [
    {
      Effect: 'Allow',
      Principal: { AWS: ['*'] },
      Action: ['s3:GetObject'],
      Resource: [`arn:aws:s3:::${mediaBucket}/*`],
    },
  ],
});

const polRes = await signedRequest(
  'PUT',
  `/${encodeURIComponent(mediaBucket)}?policy=`,
  publicReadPolicy,
);
if (!polRes.ok) {
  throw new Error(`Failed setting policy on ${mediaBucket}: HTTP ${polRes.status}`);
}
console.log(`Public read policy applied to ${mediaBucket}; ${reportsBucket} remains private.`);

