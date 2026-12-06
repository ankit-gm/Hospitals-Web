import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';

interface PortalAssertionContextValue {
  portalUserId: string;
}

const storage = new AsyncLocalStorage<PortalAssertionContextValue>();

export function runWithPortalAssertion<T>(portalUserId: string, fn: () => T): T {
  return storage.run({ portalUserId }, fn);
}

export function enterPortalAssertionContext(portalUserId: string): void {
  storage.enterWith({ portalUserId });
}

export function buildSignedPortalAssertionHeader(
  secret: string,
  patientId?: string,
): string | undefined {
  const ctx = storage.getStore();
  if (!ctx?.portalUserId) {
    return undefined;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const encoded = Buffer.from(
    JSON.stringify({
      portalUserId: ctx.portalUserId,
      ...(patientId ? { patientId } : {}),
      iat: nowSec,
      exp: nowSec + 60,
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}
