import { expect, test } from '@playwright/test';

const BFF_URL = process.env.NEXT_PUBLIC_BFF_URL || 'http://127.0.0.1:4100/api/v1';

test.describe('CMS Fallback & Security Checks', () => {
  test('rejects invalid CMS webhook HMAC signature with 401', async ({ request }) => {
    const res = await request.post(`${BFF_URL}/public/cms-webhook`, {
      headers: {
        'x-cms-signature': 'deadbeef0000',
      },
      data: {
        event: 'upsert',
        entityType: 'doctors',
      },
    });
    expect(res.status()).toBe(401);
  });

  test('serves public departments and pages even when CMS is unreachable', async ({
    page,
    request,
  }) => {
    const res = await request.get(`${BFF_URL}/public/departments?locale=en`);
    expect(res.status()).toBe(200);
    const body = (await res.json()) as Array<{ slug: string }>;
    expect(body.some((d) => d.slug === 'cardiology')).toBe(true);

    await page.goto('/en/departments');
    await expect(page.getByRole('heading', { name: 'Cardiology' })).toBeVisible();
  });
});
