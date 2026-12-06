import { z } from 'zod';

const INDIAN_MOBILE_E164_REGEX = /^\+91[6-9]\d{9}$/;
const INDIAN_MOBILE_RAW_REGEX = /^(?:\+91|91|0)?([6-9]\d{9})$/;
const INDIAN_PIN_REGEX = /^[1-9]\d{5}$/;
const ABHA_NUMBER_REGEX = /^\d{2}-\d{4}-\d{4}-\d{4}$/;

/**
 * Normalizes a 10-digit Indian mobile number into E.164 (+91XXXXXXXXXX).
 * Returns null when invalid.
 */
export function normalizeIndianMobile(input: string): string | null {
  const cleaned = input.replace(/[\s()-]/g, '');
  const match = INDIAN_MOBILE_RAW_REGEX.exec(cleaned);
  if (!match || !match[1]) {
    return null;
  }
  return `+91${match[1]}`;
}

export const IndianMobileSchema = z
  .string()
  .trim()
  .transform((val) => normalizeIndianMobile(val) ?? val)
  .refine((val) => INDIAN_MOBILE_E164_REGEX.test(val), {
    message: 'Enter a valid 10-digit Indian mobile number (+91)',
  });

export const IndianPinCodeSchema = z
  .string()
  .trim()
  .regex(INDIAN_PIN_REGEX, 'Enter a valid 6-digit Indian PIN code');

export const AbhaNumberSchema = z
  .string()
  .trim()
  .regex(ABHA_NUMBER_REGEX, 'ABHA ID must match XX-XXXX-XXXX-XXXX');

export function isValidAbhaNumber(value: string): boolean {
  return ABHA_NUMBER_REGEX.test(value.trim());
}

/**
 * Formats integer paise into Indian Rupee display string (e.g. 12500000 -> ₹1,25,000.00).
 */
export function formatInrFromPaise(amountPaise: number, showDecimals = false): string {
  const rupees = amountPaise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(rupees);
}

/**
 * Masks an E.164 mobile number for logs and non-clinical displays (+91 XXXXX X3210).
 */
export function maskMobile(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  const last4 = digits.slice(-4);
  return `+91 XXXXX X${last4}`;
}

/**
 * Masks an email address (a***@domain.com) for safe logs.
 */
export function maskEmail(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return '***';
  const [local, domain] = parts;
  return `${local[0]}***@${domain}`;
}
