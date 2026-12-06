'use client';

export const BFF_BASE_URL =
  process.env.NEXT_PUBLIC_BFF_URL || 'http://localhost:4100/api/v1';

export function readCsrfCookie(): string {
  if (typeof document === 'undefined') return '';
  const pairs = document.cookie.split(';');
  for (const pair of pairs) {
    const [k, ...rest] = pair.trim().split('=');
    if (k === 'csrf_token') {
      return decodeURIComponent(rest.join('='));
    }
  }
  return '';
}

export class SessionExpiredError extends Error {
  constructor(message = 'Session expired') {
    super(message);
    this.name = 'SessionExpiredError';
  }
}

export async function portalFetch<T>(
  path: string,
  init: RequestInit = {},
  allowRefresh = true,
): Promise<T> {
  const csrf = readCsrfCookie();
  const headers = new Headers(init.headers || {});
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (csrf) {
    headers.set('X-CSRF-Token', csrf);
  }

  const res = await fetch(`${BFF_BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && allowRefresh) {
    const refreshRes = await fetch(`${BFF_BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: csrf ? { 'X-CSRF-Token': csrf } : {},
      credentials: 'include',
    });
    if (refreshRes.ok) {
      return portalFetch<T>(path, init, false);
    }
    throw new SessionExpiredError('Session expired or revoked');
  }

  if (res.status === 401) {
    throw new SessionExpiredError('Session expired or unauthenticated');
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const payload = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) {
    const err = new Error(payload.message || `Request failed (${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }

  return payload;
}
