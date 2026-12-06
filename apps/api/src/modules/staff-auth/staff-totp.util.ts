import crypto from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

/**
 * Documented Password Hashing Parameters (OWASP Password Storage Cheat Sheet):
 * - Algorithm: Node crypto.scryptSync
 * - N (CPU/memory cost): 16384 (2^14)
 * - r (block size): 8
 * - p (parallelism): 1
 * - Derived key length: 64 bytes (512 bits)
 * - Per-user CSPRNG salt: 16 bytes (128 bits)
 * - maxmem: 32 MiB (well above N * 128 * r = ~16 MiB)
 * Storage format: scrypt$16384$8$1$<saltHex>$<hashHex>
 */
export const STAFF_SCRYPT_PARAMS = {
  N: 16384,
  r: 8,
  p: 1,
  keylen: 64,
  maxmem: 32 * 1024 * 1024,
} as const;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;

const WEAK_PASSWORDS = new Set([
  'password123!',
  'admin123456!',
  'hospital@2026!',
  'welcome@1234',
  'qwerty123456!',
]);

export function assertStaffPasswordPolicy(password: string, email?: string): void {
  if (typeof password !== 'string' || password.length < 12 || password.length > 200) {
    throw new BadRequestException(
      'Staff password must be between 12 and 200 characters',
    );
  }
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);
  if (!hasUpper || !hasLower || !hasDigit || !hasSpecial) {
    throw new BadRequestException(
      'Staff password must include uppercase, lowercase, numeric, and special characters',
    );
  }
  if (WEAK_PASSWORDS.has(password.toLowerCase())) {
    throw new BadRequestException('Staff password is too common; choose a unique passphrase');
  }
  if (email) {
    const localPart = email.split('@')[0]?.toLowerCase() || '';
    if (localPart.length >= 4 && password.toLowerCase().includes(localPart)) {
      throw new BadRequestException('Staff password must not contain your account email/username');
    }
  }
}

export function hashStaffPassword(password: string): string {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(
    password,
    saltHex,
    STAFF_SCRYPT_PARAMS.keylen,
    {
      N: STAFF_SCRYPT_PARAMS.N,
      r: STAFF_SCRYPT_PARAMS.r,
      p: STAFF_SCRYPT_PARAMS.p,
      maxmem: STAFF_SCRYPT_PARAMS.maxmem,
    },
  );
  return `scrypt$${STAFF_SCRYPT_PARAMS.N}$${STAFF_SCRYPT_PARAMS.r}$${STAFF_SCRYPT_PARAMS.p}$${saltHex}$${derived.toString('hex')}`;
}

export function verifyStaffPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const expectedHex = parts[5];
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p) || !saltHex || !expectedHex) {
    return false;
  }
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = crypto.scryptSync(password, saltHex, expected.length, {
    N,
    r,
    p,
    maxmem: STAFF_SCRYPT_PARAMS.maxmem,
  });
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecretBase32(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function generateTotpCode(secretBase32: string, stepOffset = 0, nowMs = Date.now()): {
  code: string;
  step: number;
} {
  const step = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS) + stepOffset;
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(step));

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binCode =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);

  const otp = String(binCode % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
  return { code: otp, step };
}

export function verifyTotpCode(
  secretBase32: string,
  submittedCode: string,
  window = 1,
  nowMs = Date.now(),
): { valid: boolean; matchedStep: number | null } {
  const clean = submittedCode.trim();
  if (!/^\d{6}$/.test(clean)) {
    return { valid: false, matchedStep: null };
  }
  for (let delta = -window; delta <= window; delta += 1) {
    const { code, step } = generateTotpCode(secretBase32, delta, nowMs);
    if (
      code.length === clean.length &&
      crypto.timingSafeEqual(Buffer.from(code), Buffer.from(clean))
    ) {
      return { valid: true, matchedStep: step };
    }
  }
  return { valid: false, matchedStep: null };
}

export function buildOtpAuthUri(params: {
  issuer: string;
  accountEmail: string;
  secretBase32: string;
}): string {
  const label = encodeURIComponent(`${params.issuer}:${params.accountEmail}`);
  const issuer = encodeURIComponent(params.issuer);
  return `otpauth://totp/${label}?secret=${params.secretBase32}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

function deriveAes256Key(keyMaterial: string): Buffer {
  return crypto.createHash('sha256').update(keyMaterial, 'utf8').digest();
}

export function encryptTotpSecret(secretBase32: string, keyMaterial: string): string {
  const key = deriveAes256Key(keyMaterial);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptTotpSecret(payload: string, keyMaterial: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1' || !parts[1] || !parts[2] || !parts[3]) {
    throw new Error('Malformed encrypted TOTP payload');
  }
  const key = deriveAes256Key(keyMaterial);
  const iv = Buffer.from(parts[1], 'hex');
  const authTag = Buffer.from(parts[2], 'hex');
  const ciphertext = Buffer.from(parts[3], 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function generateRecoveryCodes(count = 6): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5, 10)}`);
  }
  return codes;
}

export function hashRecoveryCode(code: string, pepper: string): string {
  const normalized = code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return crypto.createHmac('sha256', pepper).update(`recovery:${normalized}`).digest('hex');
}
