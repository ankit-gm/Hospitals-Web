import type { Metadata } from 'next';
import Link from 'next/link';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
import { fetchBlogs, fetchHospitalSettings } from '@/lib/bff-client';
import { buildLocalizedMetadata } from '@/lib/seo';

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const hospital = await fetchHospitalSettings(locale);
  return buildLocalizedMetadata({
    locale,
    path: '/blog',
    title: `${dict.nav.blog} | ${hospital.hospitalName}`,
    description: dict.home.latestArticles,
  });
}

export default async function BlogListPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const blogs = await fetchBlogs(locale);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">{dict.nav.blog}</h1>
      <div className="mt-8 grid gap-6 md:grid-cols-2">
        {blogs.map((blog) => (
          <Card key={blog.id}>
            <Badge>{blog.category}</Badge>
            <h2 className="mt-3 text-xl font-bold text-slate-900">{blog.title}</h2>
            <p className="mt-2 text-sm text-slate-600">{blog.excerpt}</p>
            <p className="mt-3 text-xs text-slate-500">{blog.authorName}</p>
            <Link
              href={`/${locale}/blog/${blog.slug}`}
              className="mt-4 inline-block text-sm font-semibold text-sky-700 hover:underline"
            >
              Read more →
            </Link>
          </Card>
        ))}
      </div>
    </div>
  );
}
