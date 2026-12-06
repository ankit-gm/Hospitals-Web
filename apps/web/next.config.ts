import type { NextConfig } from 'next';

const extraConnectOrigin = process.env.NEXT_PUBLIC_BFF_URL
  ? (() => {
      try {
        return new URL(process.env.NEXT_PUBLIC_BFF_URL).origin;
      } catch {
        return '';
      }
    })()
  : '';

const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com",
  "style-src 'self' 'unsafe-inline'",
  "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com",
  `connect-src 'self' http://localhost:4100 http://127.0.0.1:4100 ${extraConnectOrigin} https://api.razorpay.com https://lumberjack.razorpay.com`,
  "img-src 'self' data: https://*.razorpay.com",
  "object-src 'none'",
].join('; ');

const nextConfig: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@hospital-website/shared'],
  poweredByHeader: false,
  images: {
    remotePatterns: [
      {
        protocol: 'http',
        hostname: 'localhost',
      },
    ],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: CSP_POLICY },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      {
        source: '/:locale/admin/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Cache-Control', value: 'no-store, max-age=0' },
        ],
      },
    ];
  },
};

export default nextConfig;
