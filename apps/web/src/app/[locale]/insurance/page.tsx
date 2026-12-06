import type { Metadata } from 'next';
import { DEFAULT_LOCALE, SupportedLocale, getDictionary, isSupportedLocale } from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
import { fetchHospitalSettings, fetchInsuranceTpas } from '@/lib/bff-client';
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
    path: '/insurance',
    title: `${dict.nav.insurance} | ${hospital.hospitalName}`,
    description: 'Cashless Insurance & Empaneled TPA Partners',
  });
}

export default async function InsurancePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const tpas = await fetchInsuranceTpas(locale);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">{dict.nav.insurance}</h1>
      <div className="mt-8 grid gap-5 md:grid-cols-2">
        {tpas.map((item) => (
          <Card key={item.id}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">{item.name}</h2>
              <Badge>{item.partnerType}</Badge>
            </div>
            <p className="mt-2 text-sm text-slate-700">
              Cashless Desk: {item.cashlessAvailable ? 'Available' : 'Reimbursement'}
            </p>
            {item.helplinePhone && (
              <p className="mt-1 text-xs text-slate-600">TPA Helpline: {item.helplinePhone}</p>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
