import type { MetadataRoute } from 'next';
import { SUPPORTED_LOCALES } from '@hospital-website/shared';
import { fetchBlogs, fetchDepartments, fetchDoctors } from '@/lib/bff-client';

const STATIC_PATHS = [
  '',
  '/about',
  '/departments',
  '/doctors',
  '/services',
  '/packages',
  '/blog',
  '/careers',
  '/emergency',
  '/insurance',
  '/gallery',
  '/contact',
  '/privacy',
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3100';
  const entries: MetadataRoute.Sitemap = [];

  for (const locale of SUPPORTED_LOCALES) {
    for (const route of STATIC_PATHS) {
      entries.push({
        url: `${baseUrl}/${locale}${route}`,
        changeFrequency: route === '' ? 'daily' : 'weekly',
        priority: route === '' ? 1.0 : 0.8,
      });
    }
  }

  const [departments, doctorsRes, blogs] = await Promise.all([
    fetchDepartments('en'),
    fetchDoctors('en'),
    fetchBlogs('en'),
  ]);

  for (const locale of SUPPORTED_LOCALES) {
    for (const dept of departments) {
      entries.push({
        url: `${baseUrl}/${locale}/departments/${dept.slug}`,
        changeFrequency: 'weekly',
        priority: 0.7,
      });
    }
    for (const doc of doctorsRes.items) {
      entries.push({
        url: `${baseUrl}/${locale}/doctors/${doc.slug}`,
        changeFrequency: 'weekly',
        priority: 0.7,
      });
    }
    for (const blog of blogs) {
      entries.push({
        url: `${baseUrl}/${locale}/blog/${blog.slug}`,
        changeFrequency: 'monthly',
        priority: 0.6,
      });
    }
  }

  return entries;
}
