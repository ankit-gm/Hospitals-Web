'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { SupportedLocale, getDictionary } from '@hospital-website/shared';
import { Button, Card, Input } from '@/components/ui/primitives';
import { BFF_BASE_URL } from '@/lib/portal-client';

export function PortalLoginClient({
  locale,
  expiredNotice = false,
}: {
  locale: SupportedLocale;
  expiredNotice?: boolean;
}) {
  const router = useRouter();
  const dict = getDictionary(locale);
  const [mobile, setMobile] = useState('');
  const [otp, setOtp] = useState('');
  const [dpdpConsent, setDpdpConsent] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    expiredNotice ? dict.portal.sessionExpiredBanner : null,
  );

  const handleRequestOtp = async () => {
    setError(null);
    if (!mobile.trim()) {
      setError(dict.portal.enterMobile);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${BFF_BASE_URL}/auth/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mobile, captchaToken: 'dev-captcha-pass' }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setError(data.message || 'Failed to send OTP');
        return;
      }
      setOtpSent(true);
    } catch {
      setError('Network error while requesting OTP');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!dpdpConsent) {
      setError(dict.portal.dpdpConsent);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${BFF_BASE_URL}/auth/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mobile, otp, dpdpConsent: true }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setError(data.message || 'Invalid OTP');
        return;
      }
      router.push(`/${locale}/portal`);
    } catch {
      setError('Network error while verifying OTP');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="mx-auto max-w-lg space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{dict.portal.otpLoginTitle}</h1>
        <p className="mt-1 text-sm text-slate-600">{dict.portal.otpLoginSubtitle}</p>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="portal-login-error"
          className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900"
        >
          {error}
        </div>
      )}

      <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-4">
        <div>
          <label htmlFor="portal-mobile" className="mb-1 block text-sm font-medium text-slate-900">
            {dict.portal.enterMobile}
          </label>
          <div className="flex gap-2">
            <Input
              id="portal-mobile"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="+919819901001"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleRequestOtp()}
              disabled={loading}
              data-testid="portal-send-otp-btn"
            >
              {dict.portal.sendOtp}
            </Button>
          </div>
        </div>

        {otpSent && (
          <>
            <div>
              <label htmlFor="portal-otp" className="mb-1 block text-sm font-medium text-slate-900">
                {dict.booking.otpLabel}
              </label>
              <Input
                id="portal-otp"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                placeholder="123456"
                maxLength={6}
              />
            </div>

            <label className="flex items-start gap-2 text-sm text-slate-800">
              <input
                id="portal-consent"
                type="checkbox"
                checked={dpdpConsent}
                onChange={(e) => setDpdpConsent(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-sky-700"
              />
              <span>{dict.portal.dpdpConsent}</span>
            </label>

            <Button type="submit" disabled={loading} data-testid="portal-verify-otp-btn">
              {dict.portal.verifyOtp}
            </Button>
          </>
        )}
      </form>
    </Card>
  );
}
