import type { Metadata } from 'next';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { Card } from '@/components/ui/primitives';
import { fetchHospitalSettings } from '@/lib/bff-client';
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
    path: '/about',
    title: `${dict.nav.about} | ${hospital.hospitalName}`,
    description: hospital.aboutSummary,
  });
}

export default async function AboutPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const hospital = await fetchHospitalSettings(locale);

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">{dict.nav.about} — {hospital.hospitalName}</h1>
        <p className="mt-3 text-base text-slate-700">{hospital.aboutSummary}</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <h2 className="text-xl font-bold text-slate-900">Mission</h2>
          <p className="mt-2 text-sm text-slate-700">{hospital.mission}</p>
        </Card>
        <Card>
          <h2 className="text-xl font-bold text-slate-900">Vision</h2>
          <p className="mt-2 text-sm text-slate-700">{hospital.vision}</p>
        </Card>
      </div>

      <Card>
        <h2 className="text-xl font-bold text-slate-900">Campus & Contact</h2>
        <p className="mt-2 text-sm text-slate-700">{hospital.address}</p>
        <p className="mt-1 text-sm text-slate-700">
          {dict.common.helplineLabel}: {hospital.emergencyHelpline} · {hospital.email}
        </p>
      </Card>
    </div>
  );
}
