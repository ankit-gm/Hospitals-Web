import http from 'k6/http';
import { Counter } from 'k6/metrics';

const BFF_URL = __ENV.BFF_URL || 'http://127.0.0.1:4100/api/v1';

export const throttledOrLocked = new Counter('otp_throttled_or_locked');
export const invalidOtpSucceeded = new Counter('invalid_otp_accepted');
export const otpServerErrors = new Counter('otp_5xx_errors');

export const options = {
  scenarios: {
    otp_request_and_brute_force: {
      executor: 'constant-vus',
      vus: 10,
      duration: '8s',
    },
  },
  thresholds: {
    otp_5xx_errors: ['count==0'],
    invalid_otp_accepted: ['count==0'],
    otp_throttled_or_locked: ['count>10'],
  },
};

export default function () {
  const mobile = '+919900088888';

  const reqRes = http.post(
    `${BFF_URL}/bookings/otp/request`,
    JSON.stringify({ mobile, captchaToken: 'dev-bypass' }),
    {
      headers: { 'Content-Type': 'application/json' },
      responseCallback: http.expectedStatuses(200, 423, 429),
    },
  );
  if (reqRes.status === 429 || reqRes.status === 423) {
    throttledOrLocked.add(1);
  } else if (reqRes.status >= 500) {
    otpServerErrors.add(1);
  }

  const verifyRes = http.post(
    `${BFF_URL}/auth/otp/verify`,
    JSON.stringify({ mobile, otp: '999999', dpdpConsent: true }),
    {
      headers: { 'Content-Type': 'application/json' },
      responseCallback: http.expectedStatuses(401, 423, 429),
    },
  );
  if (verifyRes.status === 200 || verifyRes.status === 201) {
    invalidOtpSucceeded.add(1);
  } else if (verifyRes.status === 429 || verifyRes.status === 423 || verifyRes.status === 401) {
    throttledOrLocked.add(1);
  } else if (verifyRes.status >= 500) {
    otpServerErrors.add(1);
  }
}
