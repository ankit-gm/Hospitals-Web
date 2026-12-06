import type { Metadata } from 'next';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
import { fetchHospitalSettings, fetchServices } from '@/lib/bff-client';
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
    path: '/services',
    title: `${dict.nav.services} | ${hospital.hospitalName}`,
    description: hospital.aboutSummary,
  });
}

export default async function ServicesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const services = await fetchServices(locale);

  return (
    <div className="mx-auto max-w-7xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">{dict.nav.services}</h1>
      <div className="mt-8 grid gap-6 md:grid-cols-3">
        {services.map((svc) => (
          <Card key={svc.id}>
            <Badge variant={svc.isEmergency ? 'emergency' : 'default'}>{svc.category}</Badge>
            <h2 className="mt-3 text-xl font-bold text-slate-900">{svc.title}</h2>
            <p className="mt-2 text-sm text-slate-600">{svc.summary}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}
