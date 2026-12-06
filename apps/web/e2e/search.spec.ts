import { expect, test } from '@playwright/test';

test.describe('Site Search & Doctor Directory Filter', () => {
  test('searches across catalog via BFF and filters doctors by department', async ({ page }) => {
    await page.goto('/en');
    await page.locator('#site-search-input').fill('Neurology');
    await page.getByRole('button', { name: 'Search' }).click();

    await expect(page).toHaveURL(/\/en\/search\?q=Neurology/);
    await expect(page.getByTestId('search-result-department-neurology')).toBeVisible();

    await page.goto('/en/doctors');
    await page.locator('#doctor-department-filter').selectOption('neurology');
    await expect(page.getByTestId('doctor-card-dr-priya-nair')).toBeVisible();
    await expect(page.getByTestId('doctor-card-dr-marcus-smith')).toHaveCount(0);
  });
});
