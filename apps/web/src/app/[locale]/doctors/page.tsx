import type { Metadata } from 'next';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { DoctorDirectoryClient } from '@/components/doctors/DoctorDirectoryClient';
import { fetchDepartments, fetchDoctors, fetchHospitalSettings } from '@/lib/bff-client';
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
    path: '/doctors',
    title: `${dict.nav.doctors} | ${hospital.hospitalName}`,
    description: hospital.aboutSummary,
  });
}

export default async function DoctorsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);

  const [doctorsRes, departments] = await Promise.all([
    fetchDoctors(locale),
    fetchDepartments(locale),
  ]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">{dict.nav.doctors}</h1>
      <div className="mt-8">
        <DoctorDirectoryClient
          locale={locale}
          doctors={doctorsRes.items}
          departments={departments}
        />
      </div>
    </div>
  );
}
