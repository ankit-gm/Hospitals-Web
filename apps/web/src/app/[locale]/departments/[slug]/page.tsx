import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
import { fetchDepartmentDetail, fetchHospitalSettings } from '@/lib/bff-client';
import { buildLocalizedMetadata } from '@/lib/seo';

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const detail = await fetchDepartmentDetail(slug, locale);
  const hospital = await fetchHospitalSettings(locale);
  return buildLocalizedMetadata({
    locale,
    path: `/departments/${slug}`,
    title: `${detail?.department.name ?? slug} | ${hospital.hospitalName}`,
    description: detail?.department.summary ?? hospital.aboutSummary,
  });
}

export default async function DepartmentDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale: raw, slug } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const detail = await fetchDepartmentDetail(slug, locale);

  if (!detail) {
    notFound();
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 space-y-8">
      <div>
        <Badge>{detail.department.code}</Badge>
        <h1 className="mt-3 text-3xl font-bold text-slate-900">{detail.department.name}</h1>
        <p className="mt-3 text-base text-slate-700">{detail.department.summary}</p>
        {detail.department.conditionsTreated && (
          <p className="mt-3 text-sm text-slate-600">
            <strong>Conditions Treated:</strong> {detail.department.conditionsTreated}
          </p>
        )}
      </div>

      <section>
        <h2 className="text-2xl font-bold text-slate-900">{dict.nav.doctors}</h2>
        <div className="mt-4 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {detail.doctors.map((doc) => (
            <Card key={doc.id}>
              <h3 className="text-lg font-bold text-slate-900">{doc.fullName}</h3>
              <p className="text-sm text-sky-800">{doc.specialization}</p>
              <p className="mt-1 text-xs text-slate-600">{doc.qualification}</p>
              <Link
                href={`/${locale}/doctors/${doc.slug}`}
                className="mt-4 inline-block text-sm font-semibold text-sky-700 hover:underline"
              >
                {dict.common.viewProfile} →
              </Link>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
