import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const KEY_PAGES = [
  '/en',
  '/en/departments',
  '/en/doctors',
  '/en/doctors/dr-marcus-smith',
  '/en/book',
  '/hi/book',
  '/en/portal/login',
  '/hi/portal/login',
  '/en/portal',
  '/en/privacy-center',
  '/en/admin/payments',
  '/en/contact',
  '/en/emergency',
  '/en/privacy',
];

test.describe('WCAG 2.1 AA Accessibility (@axe-core/playwright)', () => {
  for (const route of KEY_PAGES) {
    test(`${route} has zero WCAG 2.1 AA violations`, async ({ page }) => {
      await page.goto(route);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      expect(results.violations).toEqual([]);
    });
  }
});
