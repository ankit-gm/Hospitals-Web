import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  formatInrFromPaise,
  getDictionary,
  isSupportedLocale,
  isValidAbhaNumber,
  maskEmail,
  maskMobile,
  normalizeIndianMobile,
} from '../index';

describe('@hospital-website/shared', () => {
  it('normalizes valid Indian mobile numbers to E.164', () => {
    expect(normalizeIndianMobile('9876543210')).toBe('+919876543210');
    expect(normalizeIndianMobile('+91 98765-43210')).toBe('+919876543210');
    expect(normalizeIndianMobile('09876543210')).toBe('+919876543210');
    expect(normalizeIndianMobile('1234567890')).toBeNull();
  });

  it('validates 14-digit ABHA ID format', () => {
    expect(isValidAbhaNumber('12-3456-7890-1234')).toBe(true);
    expect(isValidAbhaNumber('12345678901234')).toBe(false);
  });

  it('formats INR from integer paise using Indian numbering', () => {
    expect(formatInrFromPaise(12500000)).toBe('₹1,25,000');
    expect(formatInrFromPaise(50050, true)).toBe('₹500.50');
  });

  it('masks mobile and email for safe logging', () => {
    expect(maskMobile('+919876543210')).toBe('+91 XXXXX X3210');
    expect(maskEmail('patient@example.com')).toBe('p***@example.com');
  });

  it('loads English and Hindi dictionaries', () => {
    expect(SUPPORTED_LOCALES).toEqual(['en', 'hi']);
    expect(isSupportedLocale('hi')).toBe(true);
    expect(isSupportedLocale('mr')).toBe(false);
    expect(getDictionary('en').nav.doctors).toBe('Doctors');
    expect(getDictionary('hi').nav.doctors).toBe('डॉक्टर्स');
    expect(getDictionary(DEFAULT_LOCALE).common.bookAppointment).toBe('Book Appointment');
  });
});
