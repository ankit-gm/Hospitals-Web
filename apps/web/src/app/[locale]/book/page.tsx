import type { Metadata } from 'next';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { BookingWizard } from '@/components/booking/BookingWizard';
import { fetchDepartments, fetchDoctors, fetchHospitalSettings } from '@/lib/bff-client';
import { buildLocalizedMetadata } from '@/lib/seo';

export const dynamic = 'force-dynamic';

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
    path: '/book',
    title: `${dict.booking.pageTitle} | ${hospital.hospitalName}`,
    description: dict.booking.pageSubtitle,
  });
}

export default async function BookAppointmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ department?: string; doctor?: string }>;
}) {
  const { locale: raw } = await params;
  const { department = '', doctor = '' } = await searchParams;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);

  const [departments, doctorsRes] = await Promise.all([
    fetchDepartments(locale),
    fetchDoctors(locale),
  ]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <h1 className="text-3xl font-bold text-slate-900">{dict.booking.pageTitle}</h1>
      <p className="mt-2 text-base text-slate-600">{dict.booking.pageSubtitle}</p>
      <div className="mt-8">
        <BookingWizard
          locale={locale}
          departments={departments}
          doctors={doctorsRes.items}
          initialDepartmentSlug={department}
          initialDoctorSlug={doctor}
        />
      </div>
    </div>
  );
}
