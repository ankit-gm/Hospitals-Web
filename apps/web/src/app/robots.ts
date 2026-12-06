import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3100';
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/api/', '/en/portal/', '/hi/portal/', '/en/admin/', '/hi/admin/'],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
