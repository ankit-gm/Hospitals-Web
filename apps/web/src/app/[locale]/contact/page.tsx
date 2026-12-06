import type { Metadata } from 'next';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { EnquiryForm } from '@/components/contact/EnquiryForm';
import { Card } from '@/components/ui/primitives';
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
    path: '/contact',
    title: `${dict.nav.contact} | ${hospital.hospitalName}`,
    description: dict.contact.subtitle,
  });
}

export default async function ContactPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const [hospital, departments] = await Promise.all([
    fetchHospitalSettings(locale),
    fetchDepartments(locale),
  ]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">{dict.contact.title}</h1>
      <p className="mt-2 text-base text-slate-600">{dict.contact.subtitle}</p>

      <div className="mt-8 grid gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <EnquiryForm locale={locale} departments={departments} />
        </div>
        <Card className="h-fit space-y-3">
          <h2 className="text-lg font-bold text-slate-900">{hospital.hospitalName}</h2>
          <p className="text-sm text-slate-700">{hospital.address}</p>
          <p className="text-sm text-slate-700">
            <strong>{dict.common.helplineLabel}:</strong> {hospital.emergencyHelpline}
          </p>
          <p className="text-sm text-slate-700">
            <strong>{dict.common.ambulanceLabel}:</strong> {hospital.ambulanceHelpline}
          </p>
          <p className="text-sm text-slate-700">{hospital.email}</p>
        </Card>
      </div>
    </div>
  );
}
