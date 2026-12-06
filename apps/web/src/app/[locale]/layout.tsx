import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { SUPPORTED_LOCALES, isSupportedLocale } from '@hospital-website/shared';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { fetchHospitalSettings } from '@/lib/bff-client';

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) {
    notFound();
  }

  const hospital = await fetchHospitalSettings(locale);

  return (
    <div lang={locale} data-locale={locale} className="flex min-h-screen flex-col">
      <SiteHeader locale={locale} hospital={hospital} />
      <main id="main-content" tabIndex={-1} className="flex-1">
        {children}
      </main>
      <SiteFooter locale={locale} hospital={hospital} />
    </div>
  );
}
