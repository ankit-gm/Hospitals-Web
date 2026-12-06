import type { Metadata } from 'next';
import Link from 'next/link';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
import { fetchCareers, fetchHospitalSettings } from '@/lib/bff-client';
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
    path: '/careers',
    title: `${dict.nav.careers} | ${hospital.hospitalName}`,
    description: hospital.aboutSummary,
  });
}

export default async function CareersPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const careers = await fetchCareers(locale);

  return (
    <div className="mx-auto max-w-5xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">{dict.nav.careers}</h1>
      <div className="mt-8 space-y-4">
        {careers.map((job) => (
          <Card key={job.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold text-slate-900">{job.title}</h2>
              <Badge>{job.employmentType}</Badge>
            </div>
            <p className="mt-1 text-sm text-sky-800">
              {job.departmentName} · {job.location}
            </p>
            <p className="mt-2 text-sm text-slate-700">{job.description}</p>
            <p className="mt-2 text-xs text-slate-500">{job.experienceRequired}</p>
            <Link
              href={`/${locale}/contact`}
              className="mt-4 inline-block text-sm font-semibold text-sky-700 hover:underline"
            >
              Apply via Contact Desk →
            </Link>
          </Card>
        ))}
      </div>
    </div>
  );
}
