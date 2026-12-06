import { expect, test } from '@playwright/test';

test.describe('Language Switching (en <-> hi)', () => {
  test('switches between English and Hindi while preserving the current route', async ({ page }) => {
    await page.goto('/en/doctors');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Doctors');

    await page.getByTestId('lang-switch-hi').click();
    await expect(page).toHaveURL(/\/hi\/doctors$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('डॉक्टर्स');

    await page.getByTestId('lang-switch-en').click();
    await expect(page).toHaveURL(/\/en\/doctors$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Doctors');
  });
});
