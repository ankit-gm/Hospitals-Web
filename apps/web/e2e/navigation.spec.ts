import { expect, test } from '@playwright/test';

test.describe('Navigation & Schema.org SEO', () => {
  test('navigates all public pages and verifies schema.org JSON-LD', async ({ page }) => {
    await page.goto('/en');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Compassionate Multi-Specialty Care',
    );
    const hospitalJsonLd = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(hospitalJsonLd).toContain('"@type":"Hospital"');

    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Departments' }).click();
    await expect(page).toHaveURL(/\/en\/departments$/);
    await expect(page.getByRole('heading', { name: 'Cardiology' })).toBeVisible();

    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Doctors' }).click();
    await expect(page).toHaveURL(/\/en\/doctors$/);
    await expect(page.getByTestId('doctor-card-dr-marcus-smith')).toBeVisible();

    await page.getByTestId('doctor-card-dr-marcus-smith').getByRole('link', { name: /View Profile/i }).click();
    await expect(page).toHaveURL(/\/en\/doctors\/dr-marcus-smith$/);
    const physicianJsonLd = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(physicianJsonLd).toContain('"@type":"Physician"');

    for (const [path, heading] of [
      ['/en/about', /About/i],
      ['/en/services', /Services/i],
      ['/en/packages', /Health Packages/i],
      ['/en/blog', /Health Blog/i],
      ['/en/careers', /Careers/i],
      ['/en/emergency', /Emergency/i],
      ['/en/insurance', /Insurance/i],
      ['/en/gallery', /Gallery/i],
      ['/en/privacy', /Privacy Policy/i],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(heading);
    }

    const faqJsonLd = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(faqJsonLd).toContain('"@type":"FAQPage"');
  });
});
