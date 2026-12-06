import type { Metadata } from 'next';
import Link from 'next/link';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
import { fetchDepartments, fetchHospitalSettings } from '@/lib/bff-client';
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
    path: '/departments',
    title: `${dict.nav.departments} | ${hospital.hospitalName}`,
    description: hospital.aboutSummary,
  });
}

export default async function DepartmentsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const departments = await fetchDepartments(locale);

  return (
    <div className="mx-auto max-w-7xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">{dict.nav.departments}</h1>
      <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {departments.map((dept) => (
          <Card key={dept.id} className="flex flex-col justify-between">
            <div>
              <Badge>{dept.code}</Badge>
              <h2 className="mt-3 text-xl font-bold text-slate-900">{dept.name}</h2>
              <p className="mt-2 text-sm text-slate-600">{dept.summary}</p>
              {dept.conditionsTreated && (
                <p className="mt-3 text-xs text-slate-500">{dept.conditionsTreated}</p>
              )}
            </div>
            <Link
              href={`/${locale}/departments/${dept.slug}`}
              className="mt-5 inline-block text-sm font-semibold text-sky-700 hover:underline"
            >
              {dict.common.viewDepartment} →
            </Link>
          </Card>
        ))}
      </div>
    </div>
  );
}
