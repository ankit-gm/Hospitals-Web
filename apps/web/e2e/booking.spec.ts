import { expect, test } from '@playwright/test';

const BFF_URL = process.env.NEXT_PUBLIC_BFF_URL || 'http://127.0.0.1:4100/api/v1';

/**
 * Picks a deterministic future weekday (Mon-Fri) offset days ahead so tests never hit Sunday.
 */
function nextWeekdayIso(offsetDays = 4): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return d.toISOString().slice(0, 10);
}

test.describe('OPD Appointment Booking, Reschedule, Cancel & Concurrency', () => {
  test('renders Hindi booking UI cleanly', async ({ page }) => {
    await page.goto('/hi/book');
    await expect(page.getByRole('heading', { name: /ओपीडी अपॉइंटमेंट बुक करें/i })).toBeVisible();
    await expect(page.locator('#book-department')).toBeVisible();
    await expect(page.locator('#book-doctor')).toBeVisible();
  });

  test('completes full booking flow, reschedules, and cancels in English', async ({ page }) => {
    const targetDate = nextWeekdayIso(5);
    await page.goto('/en/book?doctor=dr-marcus-smith');

    await page.locator('#book-date').fill(targetDate);
    const enabledSlots = page.locator('[data-testid^="slot-"]:not([disabled])');
    await expect(enabledSlots.first()).toBeVisible({ timeout: 10_000 });
    const firstSlotId = await enabledSlots.nth(0).getAttribute('data-testid');
    expect(firstSlotId).toBeTruthy();

    await enabledSlots.nth(0).click();

    await page.locator('#book-first-name').fill('Ananya');
    await page.locator('#book-last-name').fill('Kulkarni');
    await page.locator('#book-mobile').fill('+919822334455');
    await page.locator('#book-reason').fill('Annual cardiology follow-up');
    await page.locator('#book-consent').check();

    await page.getByTestId('send-otp-btn').click();
    await expect(page.locator('#book-otp')).toBeVisible();
    await page.locator('#book-otp').fill('123456');
    await page.getByTestId('verify-otp-btn').click();
    await expect(page.getByTestId('otp-verified-badge')).toBeVisible();

    await page.getByTestId('confirm-booking-btn').click();
    await expect(page.getByTestId('booking-confirmed-card')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('booking-appointment-number')).toContainText(/APT-|BOOK-/i);

    // Reschedule to the next available slot
    await page.getByRole('button', { name: /^Reschedule$/i }).click();
    const reschedSlots = page.locator('[data-testid^="slot-"]:not([disabled])');
    await expect(reschedSlots.first()).toBeVisible({ timeout: 10_000 });
    const nextSlotId = await reschedSlots.first().getAttribute('data-testid');
    expect(nextSlotId).toBeTruthy();
    const expectedTime = nextSlotId!.replace('slot-', '');

    await reschedSlots.first().click();
    await expect(page.getByTestId(nextSlotId!)).toHaveAttribute('aria-pressed', 'true', {
      timeout: 10_000,
    });
    await page.locator('#resched-reason').fill('Prefer slightly later morning slot');
    await page.getByTestId('confirm-reschedule-btn').click();

    await expect(page.getByTestId('booking-confirmed-card')).toContainText(expectedTime);

    // Cancel appointment
    await page.getByRole('button', { name: /Cancel Appointment/i }).click();
    await page.locator('#cancel-reason').fill('Travel plan changed');
    await page.getByTestId('confirm-cancel-btn').click();

    await expect(page.getByTestId('booking-confirmed-card')).toContainText('CANCELLED');
  });

  test('prevents double booking when two browsers race for the same slot', async ({ browser }) => {
    const raceDate = nextWeekdayIso(7);
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    try {
      await Promise.all([
        pageA.goto('/en/book?doctor=dr-marcus-smith'),
        pageB.goto('/en/book?doctor=dr-marcus-smith'),
      ]);

      await Promise.all([
        pageA.locator('#book-date').fill(raceDate),
        pageB.locator('#book-date').fill(raceDate),
      ]);

      const enabledA = pageA.locator('[data-testid^="slot-"]:not([disabled])');
      await expect(enabledA.first()).toBeVisible({ timeout: 10_000 });
      const slotTestId = await enabledA.first().getAttribute('data-testid');
      expect(slotTestId).toBeTruthy();

      await expect(pageB.getByTestId(slotTestId!)).toBeEnabled({ timeout: 10_000 });

      // Browser A acquires Redis slot lock first and holds active selection
      await pageA.getByTestId(slotTestId!).click();
      await expect(pageA.getByTestId(slotTestId!)).toHaveAttribute('aria-pressed', 'true', {
        timeout: 10_000,
      });

      // Browser B attempts to click the same slot before refreshing and receives lock conflict alert
      await pageB.getByTestId(slotTestId!).click();
      await expect(
        pageB.locator('[role="alert"]').filter({ hasText: /held|unavailable|could not/i }),
      ).toBeVisible({ timeout: 10_000 });
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test('rejects stale or invalid slot lock on API confirm', async ({ request }) => {
    const otpReq = await request.post(`${BFF_URL}/bookings/otp/request`, {
      data: { mobile: '+919811112222', captchaToken: 'dev-captcha-pass' },
    });
    expect(otpReq.ok()).toBe(true);

    const otpVerify = await request.post(`${BFF_URL}/bookings/otp/verify`, {
      data: { mobile: '+919811112222', otp: '123456' },
    });
    expect(otpVerify.ok()).toBe(true);
    const { bookingOtpToken } = (await otpVerify.json()) as { bookingOtpToken: string };

    const confirmRes = await request.post(`${BFF_URL}/bookings`, {
      headers: { 'Idempotency-Key': `stale-lock-test-${Date.now()}` },
      data: {
        doctorId: 'dr-marcus-smith',
        departmentId: 'cardiology',
        branchId: 'default-branch',
        appointmentDate: nextWeekdayIso(8),
        startTime: '11:00',
        endTime: '11:15',
        firstName: 'Kabir',
        lastName: 'Verma',
        mobile: '+919811112222',
        reason: 'Expired slot lock verification test',
        bookingOtpToken,
        lockToken: 'expired-lock-token',
        ownerToken: 'expired-owner-token',
        dpdpConsent: true,
      },
    });
    expect(confirmRes.status()).toBe(409);
  });
});
