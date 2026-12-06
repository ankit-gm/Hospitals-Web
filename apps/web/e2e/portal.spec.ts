import { expect, test } from '@playwright/test';

const BFF_URL = process.env.NEXT_PUBLIC_BFF_URL || 'http://localhost:4100/api/v1';

test.describe('Patient Portal, Family Link, Ephemeral PDF, IDOR & DPDP Flows', () => {
  test('renders Hindi portal login UI cleanly', async ({ page }) => {
    await page.goto('/hi/portal/login');
    await expect(page.getByRole('heading', { name: /रोगी पोर्टल लॉगिन/i })).toBeVisible();
  });

  test('completes login, links & switches family profile, downloads ephemeral PDF, blocks IDOR, and runs DPDP export/logout', async ({
    page,
  }) => {
    await page.goto('/en/portal/login');

    await page.locator('#portal-mobile').fill('+919819901001');
    await page.getByTestId('portal-send-otp-btn').click();
    await expect(page.locator('#portal-otp')).toBeVisible();

    await page.locator('#portal-otp').fill('123456');
    await page.locator('#portal-consent').check();
    await page.getByTestId('portal-verify-otp-btn').click();

    await expect(page).toHaveURL(/\/en\/portal$/);
    await expect(page.locator('#family-switcher')).toBeVisible();

    // Link family member via UHID + mobile on HMS record and switch to new profile
    await page.locator('#link-uhid').fill('UHID-2026-000002');
    await page.locator('#link-mobile').fill('+919819901002');
    await page.locator('#link-rel').selectOption('SPOUSE');
    await page.getByTestId('link-family-btn').click();

    await expect(page.getByText(/Linked Ananya Doe/i)).toBeVisible({ timeout: 10_000 });

    // Switch back to primary profile John Doe and verify teleconsultation join
    await page.locator('#family-switcher').selectOption('mock-pat-john');
    await page.getByTestId('portal-tab-appointments').click();
    await expect(page.getByText('APT-2026-00001')).toBeVisible();
    await page.getByTestId('join-teleconsult-mock-apt-active-mock-pat-john').click();
    await expect(page.getByTestId('teleconsult-room-card')).toBeVisible({ timeout: 10_000 });

    // Generate ephemeral report PDF -> download once -> second request promptly rejected (404)
    await page.getByTestId('portal-tab-reports').click();
    await page.getByTestId('pdf-lab-lab-mock-pat-john-1').click();
    await expect(page.getByTestId('signed-pdf-banner')).toBeVisible({ timeout: 10_000 });

    const signedHref = await page.getByTestId('signed-pdf-link').getAttribute('href');
    expect(signedHref).toBeTruthy();
    expect(signedHref).not.toContain('John');
    expect(signedHref).not.toContain('UHID');

    const firstDownload = await page.request.get(signedHref!);
    expect(firstDownload.status()).toBe(200);
    expect(firstDownload.headers()['content-type']).toContain('application/pdf');
    const pdfBytes = await firstDownload.body();
    expect(pdfBytes.toString('utf8')).toContain('%PDF-');

    if (signedHref!.includes('/portal/reports/ephemeral/')) {
      const secondDownload = await page.request.get(signedHref!);
      expect(secondDownload.status()).toBe(404);
    } else {
      // MinIO/S3 presigned URL: enforce SigV4 signature + 60s expiry and reject tampered signatures
      expect(signedHref).toContain('X-Amz-Signature=');
      expect(signedHref).toContain('X-Amz-Expires=60');
      const tampered = await page.request.get(`${signedHref}0`);
      expect([403, 404]).toContain(tampered.status());
    }

    // IDOR check: authenticated user attempting to read another unlinked patient gets 403
    const idorStatus = await page.evaluate(async (bff) => {
      const res = await fetch(`${bff}/portal/patients/unauthorized-patient-999/visits`, {
        credentials: 'include',
      });
      return res.status;
    }, BFF_URL);
    expect(idorStatus).toBe(403);

    // Navigate to DPDP Privacy Center and run self-service data export
    await page.goto('/en/privacy-center');
    await page.getByTestId('dpdp-export-btn').click();
    await expect(page.getByTestId('dpdp-export-output')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('dpdp-export-output')).toContainText('UHID-2026-000001');

    // Log out everywhere cleanly
    await page.goto('/en/portal');
    await page.getByTestId('portal-logout-all-btn').click();
    await expect(page.getByText(/session has expired/i)).toBeVisible({ timeout: 10_000 });
  });
});
