import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DEFAULT_LOCALE, SupportedLocale, isSupportedLocale } from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
import { fetchBlogDetail, fetchHospitalSettings } from '@/lib/bff-client';
import { buildLocalizedMetadata } from '@/lib/seo';

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const blog = await fetchBlogDetail(slug, locale);
  const hospital = await fetchHospitalSettings(locale);
  return buildLocalizedMetadata({
    locale,
    path: `/blog/${slug}`,
    title: `${blog?.title ?? slug} | ${hospital.hospitalName}`,
    description: blog?.excerpt ?? hospital.aboutSummary,
  });
}

export default async function BlogDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale: raw, slug } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const blog = await fetchBlogDetail(slug, locale);
  if (!blog) notFound();

  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <Card>
        <Badge>{blog.category}</Badge>
        <h1 className="mt-3 text-3xl font-bold text-slate-900">{blog.title}</h1>
        <p className="mt-2 text-xs text-slate-500">
          {blog.authorName} · {new Date(blog.publishedAt).toLocaleDateString('en-IN')}
        </p>
        <p className="mt-6 text-base leading-relaxed text-slate-800">{blog.contentText}</p>
      </Card>
    </article>
  );
}
