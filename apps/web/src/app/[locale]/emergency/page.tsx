import type { Metadata } from 'next';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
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
    path: '/emergency',
    title: `${dict.nav.emergency} | ${hospital.hospitalName}`,
    description: `${dict.common.emergencyBanner}: ${hospital.emergencyHelpline}`,
  });
}

export default async function EmergencyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const hospital = await fetchHospitalSettings(locale);

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 space-y-6">
      <Badge variant="emergency">{dict.common.emergencyBanner}</Badge>
      <h1 className="text-3xl font-bold text-slate-900">{dict.nav.emergency}</h1>

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="border-red-200 bg-red-50">
          <h2 className="text-xl font-bold text-red-900">{dict.common.ambulanceLabel} Dispatch</h2>
          <p className="mt-2 text-3xl font-extrabold text-red-700">{hospital.ambulanceHelpline}</p>
          <p className="mt-2 text-sm text-red-900">
            ACLS &amp; Cardiac Ambulances stationed at {hospital.address}.
          </p>
        </Card>
        <Card>
          <h2 className="text-xl font-bold text-slate-900">Emergency &amp; Trauma Triage Desk</h2>
          <p className="mt-2 text-2xl font-bold text-sky-800">{hospital.emergencyHelpline}</p>
          <p className="mt-2 text-sm text-slate-700">
            Un-gated emergency stabilization for acute chest pain, stroke, polytrauma, and pediatric emergencies.
          </p>
        </Card>
      </div>
    </div>
  );
}
