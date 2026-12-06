import type { Metadata } from 'next';
import Link from 'next/link';
import {
  DEFAULT_LOCALE,
  SupportedLocale,
  formatInrFromPaise,
  getDictionary,
  isSupportedLocale,
} from '@hospital-website/shared';
import { Badge, Card } from '@/components/ui/primitives';
import { fetchHospitalSettings, fetchPackages } from '@/lib/bff-client';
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
    path: '/packages',
    title: `${dict.nav.packages} | ${hospital.hospitalName}`,
    description: dict.home.packagesTitle,
  });
}

export default async function PackagesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: SupportedLocale = isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const packages = await fetchPackages(locale);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">{dict.nav.packages}</h1>
      <div className="mt-8 grid gap-6 md:grid-cols-2">
        {packages.map((pkg) => (
          <Card key={pkg.id} className="flex flex-col justify-between">
            <div>
              <Badge>{pkg.idealFor}</Badge>
              <h2 className="mt-3 text-xl font-bold text-slate-900">{pkg.title}</h2>
              <p className="mt-2 text-sm text-slate-600">{pkg.description}</p>
              <p className="mt-3 text-xs text-slate-700">
                <strong>Tests:</strong> {pkg.testsIncluded}
              </p>
            </div>
            <div className="mt-6 flex items-center justify-between border-t pt-4">
              <div>
                <span className="text-xl font-bold text-sky-800">
                  {formatInrFromPaise((pkg.discountedPriceInr ?? pkg.priceInr) * 100)}
                </span>
                {pkg.discountedPriceInr && (
                  <span className="ml-2 text-sm text-slate-500 line-through">
                    {formatInrFromPaise(pkg.priceInr * 100)}
                  </span>
                )}
              </div>
              <Link
                href={`/${locale}/contact`}
                className="rounded-md bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
              >
                {dict.nav.contact}
              </Link>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
