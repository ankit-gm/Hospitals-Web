import { expect, test } from '@playwright/test';

const BFF_URL = process.env.NEXT_PUBLIC_BFF_URL || 'http://127.0.0.1:4100/api/v1';

test.describe('Enquiry Submission & Negative Cases', () => {
  test('rejects invalid mobile and missing DPDP consent on the form', async ({ page }) => {
    await page.goto('/en/contact');

    await page.locator('#enquiry-name').fill('Aarav Mehta');
    await page.locator('#enquiry-mobile').fill('12345');
    await page.locator('#enquiry-message').fill('Need information about cardiology consultations.');
    await page.getByRole('button', { name: /Submit Enquiry/i }).click();

    await expect(page.getByText(/valid 10-digit Indian mobile/i)).toBeVisible();
    await expect(page.getByText(/Explicit DPDP consent is required/i)).toBeVisible();
  });

  test('submits a valid enquiry with DPDP consent and returns reference number', async ({ page }) => {
    await page.goto('/en/contact');

    await page.locator('#enquiry-name').fill('Riya Deshpande');
    await page.locator('#enquiry-mobile').fill('9876543210');
    await page.locator('#enquiry-email').fill('riya@example.com');
    await page.locator('#enquiry-message').fill('Requesting executive cardiac check-up details.');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /Submit Enquiry/i }).click();

    await expect(page.getByTestId('enquiry-success')).toContainText('ENQ-');
  });

  test('enforces rate limit (429) on excessive enquiry submissions', async ({ request }) => {
    let got429 = false;
    for (let i = 0; i < 8; i += 1) {
      const res = await request.post(`${BFF_URL}/public/enquiries`, {
        data: {
          type: 'GENERAL',
          name: `Rate Check ${i}`,
          mobile: '+919876543210',
          message: 'Testing rate limiter threshold enforcement on public enquiry.',
          dpdpConsent: true,
          captchaToken: 'dev-captcha-pass',
        },
      });
      if (res.status() === 429) {
        got429 = true;
        break;
      }
    }
    expect(got429).toBe(true);
  });
});
