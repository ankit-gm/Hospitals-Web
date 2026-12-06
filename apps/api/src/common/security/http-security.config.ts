import type { HelmetOptions } from 'helmet';

export function buildAllowedOrigins(env: Record<string, string | undefined>): Set<string> {
  const origins = new Set<string>();
  const primary = env.WEB_ORIGIN || 'http://localhost:3100';
  origins.add(primary.trim());
  const extra = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const o of extra) {
    origins.add(o);
  }
  return origins;
}

export function createCorsOriginValidator(env: Record<string, string | undefined>) {
  const isProd = env.NODE_ENV === 'production';
  const allowed = buildAllowedOrigins(env);

  return (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    if (!origin) {
      // Allow server-to-server / health probes only; browser cross-site requests send Origin
      callback(null, !isProd || env.ALLOW_NON_BROWSER_ORIGIN === 'true');
      return;
    }
    if (allowed.has(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error(`Origin '${origin}' blocked by CORS policy`), false);
  };
}

export function buildSecurityHelmetConfig(isProd: boolean): HelmetOptions {
  return {
    contentSecurityPolicy: isProd
      ? {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
            frameSrc: ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
            connectSrc: ["'self'", 'https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
            imgSrc: ["'self'", 'data:', 'https://*.razorpay.com'],
            styleSrc: ["'self'", "'unsafe-inline'"],
            objectSrc: ["'none'"],
          },
        }
      : false,
  };
}
