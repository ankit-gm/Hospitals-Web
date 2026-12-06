import type { Metadata } from 'next';
import Link from 'next/link';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
import { fetchHospitalSettings, fetchSearchResults } from '@/lib/bff-client';
import { buildLocalizedMetadata } from '@/lib/seo';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const hospital = await fetchHospitalSettings(locale);
  return buildLocalizedMetadata({
    locale,
    path: '/search',
    title: `Search | ${hospital.hospitalName}`,
    description: hospital.aboutSummary,
  });
}

export default async function SearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string; type?: string }>;
}) {
  const { locale: raw } = await params;
  const { q = '', type = 'all' } = await searchParams;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const response = await fetchSearchResults(q, locale, type);

  return (
    <div className="mx-auto max-w-5xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">
        {dict.common.searchButton}: {q || '—'}
      </h1>
      <p className="mt-1 text-xs text-slate-500">Search engine mode: {response.mode}</p>

      {response.results.length === 0 ? (
        <p role="status" className="mt-6 rounded-lg border border-slate-200 p-8 text-center text-slate-600">
          {dict.common.noResults}
        </p>
      ) : (
        <div className="mt-6 space-y-4">
          {response.results.map((item) => (
            <Card key={`${item.type}-${item.id}`} data-testid={`search-result-${item.type}-${item.slug}`}>
              <Badge>{item.type}</Badge>
              <h2 className="mt-2 text-lg font-bold text-slate-900">{item.title}</h2>
              <p className="mt-1 text-sm text-slate-600">{item.subtitle}</p>
              <Link href={item.href} className="mt-3 inline-block text-sm font-semibold text-sky-700 hover:underline">
                Open →
              </Link>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
